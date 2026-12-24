"""Train and compare rotation-robust STEP classifiers on the audited MFCAD split."""

import argparse
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
import platform
from zipfile import ZipFile

import numpy as np
import sklearn
import xgboost as xgb

from mfcad_alpha import SCORE_THRESHOLDS, load_inputs, selective_metrics
from mfcad_faces import FEATURES, describe_step
from mfcad_stock_frame import FRAME_ID, describe_in_stock_frame, rotated_copy
from mfcad_train import CLASSES, REVISION, SOURCE_SHA, SPLITS, evaluate, file_hash, label_list, write_json


MODEL_ID = "reforge-mfcad-planar-alpha-2"
RECIPES = {
    "depth7": {"max_depth": 7, "n_estimators": 230, "learning_rate": .16},
    "depth8": {"max_depth": 8, "n_estimators": 370, "learning_rate": .09, "reg_lambda": 1.5},
}
WORKER_ARCHIVE = None


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def open_worker(path):
    global WORKER_ARCHIVE
    WORKER_ARCHIVE = ZipFile(path)


def process_model(job):
    number, entry = job
    member = f"MFCAD-{REVISION}/dataset/step/{entry['model']}"
    raw = WORKER_ARCHIVE.read(member + ".step")
    labels = label_list(WORKER_ARCHIVE.read(member + ".face_truth"))
    vectors, ids, _ = describe_in_stock_frame(raw, require_ids=True)
    original_labels = labels[[index for _, index in ids]]
    if set(index for _, index in ids) != set(range(len(labels))):
        raise ValueError(f"Face indices do not cover the published labels: {entry['model']}")
    changed = {}
    if entry["split"] != "train":
        rotated = rotated_copy(raw, 20261222 + number)
        baseline, baseline_ids, _ = describe_step(rotated, require_ids=True)
        candidate, candidate_ids, _ = describe_in_stock_frame(rotated, require_ids=True)
        if ids != baseline_ids or ids != candidate_ids:
            raise ValueError(f"Rigid transform changed STEP face IDs: {entry['model']}")
        changed = {"baseline_rotated": baseline, "rotated": candidate}
    return entry["split"], original_labels, {"canonical": vectors, **changed}


def prepare(raw, baseline_prepared, out, workers):
    if file_hash(raw) != SOURCE_SHA:
        raise ValueError("Unexpected MFCAD source archive")
    manifest, baseline_data = load_inputs(baseline_prepared)
    audit = read_json(baseline_prepared / "audit.json")["included"]
    grouped = {split: [] for split in SPLITS}
    print(f"Extracting {len(audit):,} unique STEP parts in their estimated stock frames", flush=True)
    with ProcessPoolExecutor(max_workers=workers, initializer=open_worker, initargs=(raw,)) as pool:
        for done, (split, labels, features) in enumerate(pool.map(process_model, enumerate(audit), chunksize=24), 1):
            grouped[split].append((labels, features))
            if done % 2000 == 0 or done == len(audit):
                print(f"{done:,}/{len(audit):,} checked", flush=True)
    output = {}
    for split, group in grouped.items():
        labels = np.concatenate([labels for labels, _ in group])
        np.testing.assert_array_equal(labels, baseline_data[split][1])
        output[f"labels_{split}"] = labels
        for name in group[0][1]:
            values = np.concatenate([features[name] for _, features in group])
            if values.shape != (len(labels), len(FEATURES)) or not np.isfinite(values).all():
                raise ValueError(f"Invalid {split} {name} descriptors")
            output[f"{name}_{split}"] = values
        if split != "train":
            output[f"baseline_{split}"] = baseline_data[split][0]
        print(f"{split}: {len(group):,} parts / {len(labels):,} faces", flush=True)
    out.mkdir(parents=True, exist_ok=False)
    np.savez_compressed(out / "rotation-features.npz", **output)
    write_json(out / "manifest.json", {
        "partitions": manifest["partitions"], "inputFrame": FRAME_ID, "features": FEATURES, "classes": CLASSES,
        "source": manifest["source"], "splitSource": manifest["splitSource"],
        "auditedManifestSha256": file_hash(baseline_prepared / "manifest.json"),
        "auditedPartitionSha256": file_hash(baseline_prepared / "audit.json"),
        "descriptorSha256": file_hash(out / "rotation-features.npz"),
        "rotation": "One seeded proper orthogonal transform and translation per validation and test part. Training uses original parts only.",
        "rotationSeed": "20261222 + index in the audited part inventory",
    })
    (out / "MFCAD-LICENSE.txt").write_bytes((baseline_prepared / "MFCAD-LICENSE.txt").read_bytes())


def performance(probabilities, labels, threshold):
    measured = evaluate(labels, probabilities.argmax(axis=1))
    return {**measured, "selective": selective_metrics(probabilities, labels, threshold)}


def train(prepared, baseline, out, threads):
    manifest = read_json(prepared / "manifest.json")
    archive = prepared / "rotation-features.npz"
    if file_hash(archive) != manifest["descriptorSha256"] or manifest["inputFrame"] != FRAME_ID:
        raise ValueError("Prepared rotation corpus identity mismatch")
    old = xgb.XGBClassifier(n_jobs=threads)
    old_report = read_json(baseline / "metrics.json")
    if file_hash(baseline / "model.ubj") != old_report["modelSha256"]:
        raise ValueError("Baseline model checksum mismatch")
    old.load_model(baseline / "model.ubj")
    with np.load(archive, allow_pickle=False) as data:
        y_train = data["labels_train"]
        y_val = data["labels_validation"]
        validation = {case: data[f"{case}_validation"] for case in ("canonical", "rotated")}
        baseline_val = {case: old.predict_proba(data[f"{case}_validation"]) for case in ("baseline", "baseline_rotated")}
        old_f1 = {case: evaluate(y_val, scores.argmax(axis=1))["macroF1"]
                  for case, scores in baseline_val.items()}
        print(f"Baseline validation macro-F1: original {old_f1['baseline']:.3%}, rotated {old_f1['baseline_rotated']:.3%}", flush=True)
        counts = np.bincount(y_train, minlength=len(CLASSES))
        if len(y_train)<100_000 or np.any(counts==0):
            raise ValueError("Training partition does not cover all classes")
        weights = np.sqrt(len(y_train)/(len(CLASSES)*counts[y_train]))
        train_vectors = data["canonical_train"]
        base = dict(tree_method="hist", device="cpu", max_bin=128, subsample=.9, colsample_bytree=.9,
                    early_stopping_rounds=20, random_state=2026, eval_metric="mlogloss", objective="multi:softprob", n_jobs=threads)
        candidates = {}
        winner_rank = (-1., -1.)
        for name, recipe in RECIPES.items():
            settings = base | recipe
            model = xgb.XGBClassifier(**settings)
            model.fit(train_vectors, y_train, sample_weight=weights/weights.mean(),
                      eval_set=[(validation["canonical"], y_val)], verbose=40)
            scores = {case: model.predict_proba(vectors) for case, vectors in validation.items()}
            f1 = {case: evaluate(y_val, score.argmax(axis=1))["macroF1"] for case, score in scores.items()}
            rank = (min(f1.values()), f1["canonical"])
            candidates[name] = {"settings": settings, "bestIteration": model.best_iteration, "validationMacroF1": f1}
            print(f"{name} validation: original {f1['canonical']:.3%}, rotated {f1['rotated']:.3%}", flush=True)
            if rank>winner_rank:
                winner, selected, winner_rank, val_scores = model, name, rank, scores
        chosen_val = candidates[selected]["validationMacroF1"]
        if chosen_val["canonical"] < old_f1["baseline"] - .002 or chosen_val["rotated"] < old_f1["baseline_rotated"]+.01:
            raise ValueError("Validation rejected the candidate: original quality or robustness improvement below threshold")
        threshold = next((value for value in SCORE_THRESHOLDS if all(
            (result["accuracyAccepted"] or 0) >= .99 and result["coverage"] >= .50
            for result in (selective_metrics(score, y_val, value) for score in val_scores.values())
        )), None)
        if threshold is None:
            raise ValueError("No acceptable score threshold on both validation orientations")
        out.mkdir(parents=True, exist_ok=False)
        weights_path = out / "model.ubj"
        winner.save_model(weights_path)
        reloaded = xgb.XGBClassifier(n_jobs=threads)
        reloaded.load_model(weights_path)
        np.testing.assert_array_equal(reloaded.predict_proba(validation["canonical"]), val_scores["canonical"])
        labels = data["labels_test"]
        test = {}
        for condition, old_type, new_type in (("original","baseline","canonical"),("rotated","baseline_rotated","rotated")):
            test[condition] = {
                "baseline": performance(old.predict_proba(data[f"{old_type}_test"]), labels, old_report["scorePolicy"]["threshold"]),
                "candidate": performance(reloaded.predict_proba(data[f"{new_type}_test"]), labels, threshold),
            }
        print(f"Locked test: " + repr({condition: {k: row["macroF1"] for k, row in models.items()}
                                       for condition, models in test.items()}), flush=True)
    report = {"modelId": MODEL_ID, "modelSha256": file_hash(weights_path), "inputFrame": FRAME_ID, "selected": selected,
              "candidates": candidates, "baselineModelSha256": old_report["modelSha256"], "baselineValidationMacroF1": old_f1,
              "selection": "Highest worst-orientation validation macro-F1; at most 0.2 pp original validation loss and at least 1 pp rotated validation improvement.",
              "scorePolicy": {"threshold": threshold, "selection": "99% accepted accuracy at ≥50% coverage on both validation conditions",
                              "validation": {case: selective_metrics(score, y_val, threshold) for case, score in val_scores.items()}},
              "test": test, "partitions": manifest["partitions"], "manifestSha256": file_hash(prepared / "manifest.json"),
              "runtime": {"python": platform.python_version(), "numpy": np.__version__,
                          "scikitLearn": sklearn.__version__, "xgboost": xgb.__version__}}
    write_json(out / "metrics.json", report)
    for filename in ("manifest.json", "MFCAD-LICENSE.txt"):
        (out / filename).write_bytes((prepared / filename).read_bytes())


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    actions = cli.add_subparsers(dest="mode", required=True)
    extract = actions.add_parser("prepare")
    extract.add_argument("--archive", type=Path, required=True)
    extract.add_argument("--baseline-prepared", type=Path, required=True)
    extract.add_argument("--out", type=Path, required=True)
    extract.add_argument("--workers", type=int, default=8)
    fit = actions.add_parser("train")
    fit.add_argument("--prepared", type=Path, required=True)
    fit.add_argument("--baseline", type=Path, required=True)
    fit.add_argument("--out", type=Path, required=True)
    fit.add_argument("--threads", type=int, default=12)
    args = cli.parse_args()
    if args.mode == "prepare":
        prepare(args.archive, args.baseline_prepared, args.out, args.workers)
    else:
        train(args.prepared, args.baseline, args.out, args.threads)
