"""Prepare, fit, and score the planar MFCAD machining-feature baseline."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import hashlib
import json
from pathlib import Path, PurePosixPath
import pickletools
import platform
from zipfile import ZipFile

import numpy as np

from mfcad_faces import FEATURES, describe_step


REVISION = "ef6d58a40164d5192666821ce98d0cc90e379fac"
SOURCE = f"https://codeload.github.com/hducg/MFCAD/zip/{REVISION}"
SOURCE_SHA = "5feed8b06e0ba780a718609588788f0a4e79d5d3854e6d605a322bc30b11af76"
SPLIT_URL = "https://uv-net-data.s3.us-west-2.amazonaws.com/MFCADDataset.zip"
SPLIT_ARCHIVE_SHA = "c72a28565db1451a46a87f5a3a42545318b17ed02220c732c16578b2766845fe"
RUN_ID = "reforge-mfcad-planar-v1"
SPLITS = ("train", "validation", "test")
CLASSES = (
    "rectangular through slot", "triangular through slot", "rectangular passage", "triangular passage",
    "six-sided passage", "rectangular through step", "two-sided through step", "slanted through step",
    "rectangular blind step", "triangular blind step", "rectangular blind slot", "rectangular pocket",
    "triangular pocket", "six-sided pocket", "chamfer", "stock face",
)
_source_archive = None


def file_hash(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def write_json(path, document):
    path.write_text(json.dumps(document, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def label_list(payload):
    # Decode this exact flat integer-list structure without running pickle bytecode.
    rows = list(pickletools.genops(payload))
    names = [op.name for op, _, _ in rows]
    if (len(names) < 7 or names[:4] != ["PROTO", "EMPTY_LIST", "BINPUT", "MARK"] or
            names[-2:] != ["APPENDS", "STOP"] or rows[-1][2] != len(payload)-1 or
            any(op != "BININT1" for op in names[4:-2])):
        raise ValueError("Unsupported MFCAD label format")
    labels = np.array([arg for _, arg, _ in rows[4:-2]], dtype=np.int64)
    if np.any((labels < 0) | (labels >= len(CLASSES))):
        raise ValueError("MFCAD label out of range")
    return labels


def open_worker(archive):
    global _source_archive
    _source_archive = ZipFile(archive)


def prepare_model(job):
    model, split, member, label_member = job
    try:
        labels = label_list(_source_archive.read(label_member))
        features, ids, fingerprint = describe_step(_source_archive.read(member), require_ids=True)
        face_indices = [number for _, number in ids]
        if sorted(face_indices) != list(range(len(labels))):
            raise ValueError("STEP face names do not match published integer labels")
        return model, split, fingerprint, features, labels[face_indices], None
    except (KeyError, ValueError, StopIteration) as error:
        return model, split, None, None, None, str(error)


def prepare(source, split_archive, output, workers):
    if file_hash(source) != SOURCE_SHA or file_hash(split_archive) != SPLIT_ARCHIVE_SHA:
        raise ValueError("MFCAD source or UV-Net split archive SHA-256 mismatch")
    with ZipFile(split_archive) as archive:
        split_raw = archive.read("split.json")
    official = json.loads(split_raw)
    split_map = {}
    for split in SPLITS:
        for key in official[split]:
            model = key.removesuffix("_color")
            if model in split_map:
                raise ValueError(f"Duplicate model in partition: {model}")
            split_map[model] = split

    jobs = []
    with ZipFile(source) as archive:
        members = set(archive.namelist())
        source_models = set()
        for member in sorted(members):
            path = PurePosixPath(member)
            if path.suffix != ".step" or path.parent.name != "step":
                continue
            if path.stem in source_models:
                raise ValueError(f"Duplicate model name: {path.stem}")
            source_models.add(path.stem)
            if path.stem in split_map:
                jobs.append((path.stem, split_map[path.stem], member, str(path.with_suffix(".face_truth"))))
        license_bytes = archive.read(f"MFCAD-{REVISION}/LICENSE")
    print(f"Reading {len(jobs):,} STEP models from predefined model-level partitions", flush=True)
    rejects = []
    records = []
    with ProcessPoolExecutor(max_workers=workers, initializer=open_worker, initargs=(source,)) as pool:
        for done, result in enumerate(pool.map(prepare_model, jobs, chunksize=32), 1):
            model, split, signature, features, labels, error = result
            if error is None:
                records.append((model, split, signature, features, labels))
            else:
                rejects.append({"model": model, "split": split, "reason": error})
            if done % 2000 == 0 or done == len(jobs):
                print(f"{done:,}/{len(jobs):,} models checked · {len(rejects):,} topology/label rejects", flush=True)

    copies = Counter(signature for _, _, signature, _, _ in records)
    # Exclude every occurrence across all splits. No copy of repeated geometry can reach test or train.
    keep = []
    for model, split, signature, features, labels in records:
        if copies[signature] == 1:
            keep.append((model, split, signature, features, labels))
        else:
            rejects.append({"model": model, "split": split, "reason": "duplicate geometry signature"})

    output.mkdir(parents=True, exist_ok=True)
    partition = {}
    arrays = {}
    for split in SPLITS:
        group = [row for row in keep if row[1] == split]
        if not group:
            raise ValueError(f"Empty partition: {split}")
        arrays[f"x_{split}"] = np.concatenate([row[3] for row in group])
        arrays[f"y_{split}"] = np.concatenate([row[4] for row in group])
        y = arrays[f"y_{split}"]
        partition[split] = {"models": len(group), "faces": len(y),
                            "byClass": np.bincount(y, minlength=len(CLASSES)).tolist()}
        print(f"{split}: {len(group):,} CAD models / {len(y):,} faces", flush=True)
    np.savez_compressed(output / "faces.npz", **arrays)
    manifest = {
        "pipeline": RUN_ID, "benchmark": "MFCAD (original)", "origin": "published synthetic STEP benchmark",
        "source": {"url": SOURCE, "sha256": SOURCE_SHA, "revision": REVISION, "license": "MIT repository license"},
        "splitSource": {"url": SPLIT_URL, "archiveSha256": SPLIT_ARCHIVE_SHA,
                        "splitJsonSha256": hashlib.sha256(split_raw).hexdigest()},
        "scope": "planar STEP faces with straight-edge loops and manifold adjacency",
        "publishedModels": len(source_models), "officialPartition": {split: len(official[split]) for split in SPLITS},
        "officialIdsWithoutExactSourceMatch": sorted(set(split_map) - source_models),
        "sourceIdsOutsidePublishedSplit": sorted(source_models - set(split_map)),
        "classes": CLASSES, "features": FEATURES, "partitions": partition,
        "rejectedByReason": dict(Counter(row["reason"] for row in rejects)),
        "descriptorSha256": file_hash(output / "faces.npz"),
    }
    write_json(output / "manifest.json", manifest)
    write_json(output / "audit.json", {"included": [{"model": model, "split": split, "sha256Geometry": signature}
                                                    for model, split, signature, _, _ in keep], "rejected": rejects})
    (output / "MFCAD-LICENSE.txt").write_bytes(license_bytes)


def evaluate(actual, predicted):
    from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support

    order = np.arange(len(CLASSES))
    precision, recall, f1, support = precision_recall_fscore_support(actual, predicted, labels=order, zero_division=0)
    matrix = confusion_matrix(actual, predicted, labels=order)
    union = matrix.sum(axis=0) + matrix.sum(axis=1) - matrix.diagonal()
    iou = np.divide(matrix.diagonal(), union, out=np.zeros(len(CLASSES)), where=union>0)
    return {"accuracy": float(accuracy_score(actual, predicted)), "macroF1": float(f1.mean()),
            "macroRecall": float(recall.mean()), "meanIoU": float(iou.mean()),
            "confusionMatrix": matrix.tolist(), "perClass": [
                {"category": category, "precision": float(precision[i]), "recall": float(recall[i]),
                 "f1": float(f1[i]), "iou": float(iou[i]), "support": int(support[i])}
                for i, category in enumerate(CLASSES)]}


def train(prepared, output, threads):
    import xgboost as xgb

    manifest = json.loads((prepared / "manifest.json").read_text(encoding="utf-8"))
    inputs = prepared / "faces.npz"
    if manifest["descriptorSha256"] != file_hash(inputs):
        raise ValueError("Prepared descriptor checksum mismatch")
    with np.load(inputs, allow_pickle=False) as archive:
        data = {split: (archive[f"x_{split}"], archive[f"y_{split}"]) for split in SPLITS}
    x, y = data["train"]
    classes = np.bincount(y, minlength=len(CLASSES))
    if len(y) < 100_000 or np.any(classes == 0):
        raise ValueError("Training requires at least 100,000 audited faces covering all classes")
    weight = np.sqrt(len(y) / (len(CLASSES) * classes[y]))
    settings = dict(n_estimators=180, max_depth=7, learning_rate=.16, tree_method="hist", max_bin=128,
                    subsample=.9, colsample_bytree=.9, early_stopping_rounds=18, random_state=2026,
                    eval_metric="mlogloss", objective="multi:softprob", n_jobs=threads)
    print(f"Fitting {len(y):,} faces with {threads} threads", flush=True)
    model = xgb.XGBClassifier(**settings)
    model.fit(x, y, sample_weight=weight/weight.mean(), eval_set=[data["validation"]], verbose=20)
    output.mkdir(parents=True, exist_ok=True)
    target = output / "model.ubj"
    model.save_model(target)
    majority = int(np.argmax(classes))
    report = {"modelId": RUN_ID, "task": "3D face machining-feature classification", "enabledInBrowser": False,
              "modelSha256": file_hash(target), "data": manifest["partitions"], "syntheticBenchmark": True,
              "algorithm": "XGBoost with geometry and adjacency features", "fit": settings,
              "bestIteration": model.best_iteration, "majorityClass": CLASSES[majority],
              "runtime": {"python": platform.python_version(), "numpy": np.__version__, "xgboost": xgb.__version__},
              "metrics": {split: {"model": evaluate(actual, model.predict(vectors)),
                                  "majority": evaluate(actual, np.full_like(actual, majority))}
                          for split, (vectors, actual) in data.items()}}
    write_json(output / "metrics.json", report)
    for filename in ("manifest.json", "audit.json", "MFCAD-LICENSE.txt"):
        (output / filename).write_bytes((prepared / filename).read_bytes())
    test = report["metrics"]["test"]["model"]
    print(f"Test accuracy {test['accuracy']:.3%} · macro-F1 {test['macroF1']:.3%}", flush=True)


def predict(model_file, step, output):
    import xgboost as xgb

    model = xgb.XGBClassifier()
    model.load_model(model_file)
    features, face_ids, _ = describe_step(step.read_bytes())
    probabilities = model.predict_proba(features)
    if probabilities.shape != (len(face_ids), len(CLASSES)):
        raise ValueError("Model classes do not match the MFCAD feature contract")
    ranked = [{"stepEntity": entity, "sourceFaceName": name, "label": CLASSES[int(np.argmax(scores))],
               "score": float(np.max(scores))} for (entity, name), scores in zip(face_ids, probabilities)]
    write_json(output, {"modelId": RUN_ID, "sourceSha256": file_hash(step),
                       "domain": "planar MFCAD-style CAD; uncalibrated ranking scores", "faces": ranked})
    print(f"Scored {len(ranked)} faces from {step.name}")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest="command", required=True)
    prep = commands.add_parser("prepare")
    prep.add_argument("--archive", type=Path, required=True)
    prep.add_argument("--split", type=Path, required=True)
    prep.add_argument("--out", type=Path, required=True)
    prep.add_argument("--workers", type=int, default=8)
    fit = commands.add_parser("train")
    fit.add_argument("--prepared", type=Path, required=True)
    fit.add_argument("--out", type=Path, required=True)
    fit.add_argument("--threads", type=int, default=8)
    infer = commands.add_parser("predict")
    infer.add_argument("--model", type=Path, required=True)
    infer.add_argument("--step", type=Path, required=True)
    infer.add_argument("--out", type=Path, required=True)
    args = cli.parse_args()
    if args.command == "prepare":
        prepare(args.archive, args.split, args.out, args.workers)
    elif args.command == "train":
        train(args.prepared, args.out, args.threads)
    else:
        predict(args.model, args.step, args.out)


if __name__ == "__main__":
    main()
