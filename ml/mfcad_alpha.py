"""Train and evaluate the offline REFORGE Alpha STEP face classifier."""

import argparse
from collections import Counter
import json
import platform
from pathlib import Path
from time import perf_counter

import numpy as np
import sklearn
import xgboost as xgb

from mfcad_faces import FEATURES, describe_step
from mfcad_train import CLASSES, SOURCE_SHA, SPLIT_ARCHIVE_SHA, SPLITS, evaluate, file_hash, write_json


MODEL_ID = "reforge-mfcad-planar-alpha-1"
RECIPES = {
    "depth7": {"max_depth": 7, "n_estimators": 180, "learning_rate": .16},
    "depth9": {"max_depth": 9, "n_estimators": 260, "learning_rate": .12},
}
SCORE_THRESHOLDS = (0., .5, .65, .75, .85, .9, .95, .98)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_inputs(prepared):
    manifest = read_json(prepared / "manifest.json")
    audit = read_json(prepared / "audit.json")["included"]
    input_file = prepared / "faces.npz"
    if (
        tuple(manifest["features"]) != FEATURES
        or tuple(manifest["classes"]) != CLASSES
        or manifest["source"]["sha256"] != SOURCE_SHA
        or manifest["splitSource"]["archiveSha256"] != SPLIT_ARCHIVE_SHA
        or manifest["descriptorSha256"] != file_hash(input_file)
    ):
        raise ValueError("Prepared descriptor provenance or schema mismatch")
    if any(len({row[key] for row in audit}) != len(audit) for key in ("model", "sha256Geometry")):
        raise ValueError("Duplicate models or geometry in partition audit")
    by_split = Counter(row["split"] for row in audit)
    with np.load(input_file, allow_pickle=False) as archive:
        data = {split: (archive[f"x_{split}"], archive[f"y_{split}"]) for split in SPLITS}
    for split, (vectors, labels) in data.items():
        expected = manifest["partitions"][split]
        if (
            by_split[split] != expected["models"]
            or vectors.shape != (expected["faces"], len(FEATURES))
            or labels.shape != (expected["faces"],)
            or not np.issubdtype(labels.dtype, np.integer)
            or not np.isfinite(vectors).all()
            or np.any((labels < 0) | (labels >= len(CLASSES)))
            or np.bincount(labels, minlength=len(CLASSES)).tolist() != expected["byClass"]
        ):
            raise ValueError(f"Partition does not match its manifest: {split}")
    return manifest, data


def selective_metrics(probabilities, actual, threshold):
    covered = probabilities.max(axis=1) >= threshold
    correct = probabilities.argmax(axis=1) == actual
    accepted = int(covered.sum())
    hits = int(np.count_nonzero(correct & covered))
    return {
        "threshold": threshold, "faces": len(actual), "accepted": accepted,
        "correctAccepted": hits, "coverage": accepted / len(actual),
        "accuracyAccepted": hits / accepted if accepted else None,
    }


def choose_threshold(probabilities, actual):
    for threshold in SCORE_THRESHOLDS:
        result = selective_metrics(probabilities, actual, threshold)
        if result["coverage"] >= .5 and result["accuracyAccepted"] >= .99:
            return threshold
    raise ValueError("No validation threshold meets 99% accepted accuracy and 50% coverage")


def train(prepared, output, threads):
    if output.exists():
        raise FileExistsError(f"Choose a new output directory: {output}")
    manifest, data = load_inputs(prepared)
    vectors, labels = data["train"]
    counts = np.bincount(labels, minlength=len(CLASSES))
    if len(labels) < 100_000 or min(counts) == 0:
        raise ValueError("At least 100,000 training faces with all classes are required")
    weights = np.sqrt(len(labels) / (len(CLASSES) * counts[labels]))
    validation_vectors, validation_labels = data["validation"]
    common = {
        "tree_method": "hist", "device": "cpu", "max_bin": 128, "subsample": .9,
        "colsample_bytree": .9, "early_stopping_rounds": 18, "random_state": 2026,
        "eval_metric": "mlogloss", "objective": "multi:softprob", "n_jobs": threads,
    }
    candidates = {}
    winner_rank = (-1., -1.)
    for name, recipe in RECIPES.items():
        settings = common | recipe
        candidate = xgb.XGBClassifier(**settings)
        started = perf_counter()
        print(f"Training {name} on {len(labels):,} faces", flush=True)
        candidate.fit(vectors, labels, sample_weight=weights / weights.mean(),
                      eval_set=[data["validation"]], verbose=25)
        scores = candidate.predict_proba(validation_vectors)
        metrics = evaluate(validation_labels, scores.argmax(axis=1))
        candidates[name] = {
            "settings": settings, "bestIteration": candidate.best_iteration,
            "accuracy": metrics["accuracy"], "macroF1": metrics["macroF1"],
            "fitSeconds": perf_counter() - started,
        }
        rank = (metrics["macroF1"], metrics["accuracy"])
        if rank > winner_rank:
            winner, winner_name, winner_rank, validation_scores = candidate, name, rank, scores
        print(f"{name}: validation macro-F1 {metrics['macroF1']:.3%}", flush=True)

    threshold = choose_threshold(validation_scores, validation_labels)
    output.mkdir(parents=True)
    artifact = output / "model.ubj"
    winner.save_model(artifact)
    loaded = xgb.XGBClassifier(n_jobs=threads)
    loaded.load_model(artifact)
    np.testing.assert_array_equal(validation_scores, loaded.predict_proba(validation_vectors))

    test_vectors, test_labels = data["test"]
    test_scores = loaded.predict_proba(test_vectors)
    test = evaluate(test_labels, test_scores.argmax(axis=1))
    report = {
        "modelId": MODEL_ID, "modelSha256": file_hash(artifact),
        "domain": manifest["scope"], "evidence": "published synthetic benchmark",
        "pipelineSha256": {filename: file_hash(Path(__file__).with_name(filename))
                           for filename in ("mfcad_alpha.py", "mfcad_train.py", "mfcad_faces.py")},
        "manifestSha256": file_hash(prepared / "manifest.json"),
        "auditSha256": file_hash(prepared / "audit.json"),
        "runtime": {"python": platform.python_version(), "numpy": np.__version__,
                    "scikitLearn": sklearn.__version__, "xgboost": xgb.__version__},
        "partitions": manifest["partitions"], "candidates": candidates, "selected": winner_name,
        "selection": "Maximum validation macro F1, then validation accuracy",
        "scorePolicy": {
            "definition": "Uncalibrated maximum class score. Below threshold, require review.",
            "selection": "Lowest listed validation threshold reaching 99% accepted accuracy at 50% or greater coverage",
            "thresholds": SCORE_THRESHOLDS, "threshold": threshold,
            "validation": selective_metrics(validation_scores, validation_labels, threshold),
            "test": selective_metrics(test_scores, test_labels, threshold),
        },
        "test": test, "reloadValidationPredictionsIdentical": True,
    }
    write_json(output / "metrics.json", report)
    for filename in ("manifest.json", "MFCAD-LICENSE.txt"):
        (output / filename).write_bytes((prepared / filename).read_bytes())
    print(f"Selected {winner_name}. Held-out test macro-F1 {test['macroF1']:.3%}", flush=True)


def predict(bundle, step, output):
    report = read_json(bundle / "metrics.json")
    artifact = bundle / "model.ubj"
    if report["modelId"] != MODEL_ID or report["modelSha256"] != file_hash(artifact):
        raise ValueError("Model bundle identity or checksum mismatch")
    vectors, ids, _ = describe_step(step.read_bytes())
    model = xgb.XGBClassifier(n_jobs=4)
    model.load_model(artifact)
    scores = model.predict_proba(vectors)
    if scores.shape != (len(ids), len(CLASSES)) or not np.isfinite(scores).all():
        raise ValueError("Model output does not match feature contract")
    threshold = report["scorePolicy"]["threshold"]
    faces = []
    for (entity, _), row in zip(ids, scores):
        label = int(row.argmax())
        score = float(row[label])
        faces.append({"stepEntity": entity, "label": CLASSES[label] if score >= threshold else None,
                      "score": score, "reviewRequired": score < threshold})
    write_json(output, {"modelId": MODEL_ID, "sourceSha256": file_hash(step),
                       "evidence": "offline synthetic benchmark model", "faces": faces})
    print(f"Scored {len(faces)} faces, {sum(row['reviewRequired'] for row in faces)} abstentions")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    fit = actions.add_parser("train")
    fit.add_argument("--prepared", type=Path, required=True)
    fit.add_argument("--out", type=Path, required=True)
    fit.add_argument("--threads", type=int, default=12)
    infer = actions.add_parser("predict")
    infer.add_argument("--bundle", type=Path, required=True)
    infer.add_argument("--step", type=Path, required=True)
    infer.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.action == "train":
        train(args.prepared, args.out, args.threads)
    else:
        predict(args.bundle, args.step, args.out)


if __name__ == "__main__":
    main()
