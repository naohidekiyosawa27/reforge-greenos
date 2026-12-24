"""Reproduce the offline curved-feature pilot using the public CADSynth graph release."""

import argparse
import hashlib
import json
import platform
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import sklearn
import xgboost as xgb
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix


ARCHIVE_SHA256 = "277076f382df4fedf05c3beb252e9173342506398333006096aacf295babc478"
LABELS = ("other", "through hole", "circular end pocket", "blind hole")
TARGET_IDS = (17, 21, 23)  # CADSynth paper, Figure 7.
SELF_COLUMNS = (
    "surface_type", "area", "loop_count", "degree",
    "trimmed_uv_fraction", "normal_concentration",
    "point_eigen_min", "point_eigen_mid", "point_eigen_max",
    "normal_eigen_min", "normal_eigen_mid", "normal_eigen_max",
)
PARTITIONS = ("train", "validation", "test")


def json_file(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def describe(row):
    n = row["n_faces"]
    attrs = np.asarray(row["faces_attr"], dtype=np.float64)
    uv = np.asarray(row["faces_uv"], dtype=np.float64)
    adj = np.asarray(row["adjacency"])
    if (row["schema_version"] != "2.0" or row["normalize"] != "unitcube"
        or n < 1 or attrs.shape != (n, 4) or uv.shape != (n, 7, 8, 8) or adj.shape != (n, n)
        or not np.all(np.isin(adj, (0, 1))) or not np.array_equal(adj, adj.T)
        or not np.all(np.isfinite(attrs)) or not np.all(np.isfinite(uv))):
        raise ValueError("Unexpected CADSynth geometry schema.")
    uv = uv.reshape(n, 7, 64)

    mask = uv[:, 6] > 0.5
    count = np.maximum(mask.sum(axis=1), 1)
    xyz, normals = uv[:, :3], uv[:, 3:6]
    center = (xyz * mask[:, None]).sum(axis=2) / count[:, None]
    normal_mean = (normals * mask[:, None]).sum(axis=2) / count[:, None]

    def spectrum(vectors):
        valid = vectors * mask[:, None]
        scatter = valid @ valid.transpose(0, 2, 1) / count[:, None, None]
        return np.maximum(np.linalg.eigvalsh(scatter), 0)

    face = np.column_stack((attrs, mask.mean(axis=1), np.linalg.norm(normal_mean, axis=1),
                            spectrum(xyz - center[:, :, None]), spectrum(normals)))
    neighbors = adj.astype(np.float64)
    np.fill_diagonal(neighbors, 0)
    degree = neighbors.sum(axis=1)
    average = neighbors @ face / np.maximum(degree[:, None], 1)
    return np.column_stack((face, degree, average)).astype(np.float32)


def read_labels(row):
    original = np.asarray(row["semantic_labels"])
    if (original.shape != (row["n_faces"],) or not np.issubdtype(original.dtype, np.integer)
        or np.any((original < 0) | (original > 24)) or not np.array_equal(original, row["labels"])):
        raise ValueError("Unexpected CADSynth label schema.")
    labels = np.zeros(len(original), dtype=np.int32)
    for label, source_id in enumerate(TARGET_IDS, 1):
        labels[original == source_id] = label
    return labels


def geometry_group(features):
    # Geometry-only, ordering-independent grouping for duplicate descriptors.
    # It uses no labels and may group distinct parts with the same descriptors.
    rounded = np.rint(features * 1e4).astype("<i8")
    normalized = b"".join(sorted(item.tobytes() for item in rounded))
    return hashlib.sha256(normalized).hexdigest()


def partition(group):
    bucket = int(hashlib.sha256(("reforge-cadsynth-v1:" + group).encode()).hexdigest()[:8], 16) % 100
    return "train" if bucket < 70 else "validation" if bucket < 85 else "test"


def score(y, prediction):
    report = classification_report(y, prediction, labels=range(len(LABELS)), target_names=LABELS,
                                   zero_division=0, output_dict=True)
    return {"accuracy": accuracy_score(y, prediction), "macroF1": report["macro avg"]["f1-score"],
            "classes": {name: report[name] for name in LABELS},
            "confusionMatrix": confusion_matrix(y, prediction, labels=range(len(LABELS))).tolist()}


def flagged_class(probabilities, label, threshold):
    return (probabilities.argmax(axis=1) == label) & (probabilities[:, label] >= threshold)


def acceptance_metrics(probabilities, y, label, threshold):
    accepted = flagged_class(probabilities, label, threshold) if threshold is not None else np.zeros(len(y), dtype=bool)
    true = y == label
    emitted, correct, support = int(accepted.sum()), int((accepted & true).sum()), int(true.sum())
    return {"emitted": emitted, "correct": correct, "support": support,
            "precision": correct / emitted if emitted else None,
            "recall": correct / support if support else None}


def acceptance_report(val_probabilities, val_y, test_probabilities, test_y):
    report = {}
    for label, name in enumerate(LABELS[1:], 1):
        threshold = None
        for trial in (0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95, 0.97, 0.99):
            outcome = acceptance_metrics(val_probabilities, val_y, label, trial)
            if outcome["emitted"] >= 25 and outcome["precision"] >= 0.90:
                threshold = trial
                break
        report[name] = {"threshold": threshold,
                        "validation": acceptance_metrics(val_probabilities, val_y, label, threshold),
                        "test": acceptance_metrics(test_probabilities, test_y, label, threshold)}
    return report


def predict_graph(graph, model_dir, out):
    metadata = json.loads((model_dir / "metrics.json").read_text(encoding="utf-8"))
    model_path = model_dir / "model.ubj"
    if hashlib.sha256(model_path.read_bytes()).hexdigest() != metadata["modelSha256"]:
        raise ValueError("Model bytes do not match the training report.")
    row = json.loads(graph.read_text(encoding="utf-8"))
    model = xgb.XGBClassifier()
    model.load_model(model_path)
    inputs = describe(row)[:, :len(metadata["featureColumns"])]
    candidates = []
    for index, scores in enumerate(model.predict_proba(inputs)):
        target = LABELS[int(scores.argmax())]
        score_value = float(scores.max())
        threshold = metadata["selectiveTargetMetrics"].get(target, {}).get("threshold")
        candidates.append({"faceIndex": index, "rawLabel": target, "modelScore": score_value,
                           "candidate": target if threshold is not None and score_value >= threshold else None})
    json_file(out, {"scope": "Offline graph research; face indices refer to the input graph.",
                    "graphSha256": hashlib.sha256(graph.read_bytes()).hexdigest(),
                    "modelSha256": metadata["modelSha256"], "faces": candidates})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--archive", type=Path)
    source.add_argument("--predict", type=Path)
    parser.add_argument("--model-dir", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.predict is not None:
        if args.model_dir is None:
            parser.error("--predict requires --model-dir.")
        predict_graph(args.predict, args.model_dir, args.out)
        return
    if args.model_dir is not None:
        parser.error("--model-dir applies only to --predict.")
    with args.archive.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != ARCHIVE_SHA256:
        parser.error("Archive does not match the pinned Zenodo SHA-256.")

    manifest = {}
    partitions = {name: [] for name in PARTITIONS}
    with ZipFile(args.archive) as archive:
        for path in sorted(archive.namelist()):
            if not path.endswith("_features.json"):
                continue
            row = json.loads(archive.read(path))
            part_id = row["file_name"]
            if part_id in manifest or Path(path).name != f"{part_id}_features.json":
                raise ValueError(f"Inconsistent part identity: {path}.")
            features, labels = describe(row), read_labels(row)
            group = geometry_group(features)
            split = partition(group)
            manifest[part_id] = {"split": split, "geometryGroup": group, "faces": len(labels)}
            partitions[split].append((features, labels))

    if len(manifest) != 6062:
        raise ValueError("Expected the 6,062 part release.")
    arrays = {}
    split_summary = {}
    for name, records in partitions.items():
        inputs, labels = zip(*records)
        features = np.concatenate(inputs)
        targets = np.concatenate(labels)
        counts = np.bincount(targets, minlength=len(LABELS))
        if not np.all(counts):
            raise ValueError(f"One or more classes are absent from {name}.")
        arrays[name] = (features, targets)
        split_summary[name] = {"parts": len(records), "faces": len(targets),
                               "support": dict(zip(LABELS, counts.tolist(), strict=True))}

    args.out.mkdir(parents=True, exist_ok=True)
    json_file(args.out / "part-splits.json", manifest)
    print(f"Loaded {len(manifest)} parts with pinned labels and geometry groups.", flush=True)
    train_x, train_y = arrays["train"]
    test_y = arrays["test"][1]
    count = np.bincount(train_y)
    weight = np.sqrt(len(train_y) / (len(LABELS) * count[train_y]))
    columns = {"face": len(SELF_COLUMNS), "face-and-neighbors": train_x.shape[1]}
    models = {}
    candidates = {}
    for name, width in columns.items():
        model = xgb.XGBClassifier(n_estimators=180, max_depth=6, learning_rate=0.08,
                                  tree_method="hist", random_state=42, n_jobs=8)
        model.fit(train_x[:, :width], train_y, sample_weight=weight)
        models[name] = model
        val_x, val_y = arrays["validation"]
        candidates[name] = {"validation": score(val_y, model.predict(val_x[:, :width]))}
    selected = max(candidates, key=lambda name: candidates[name]["validation"]["macroF1"])
    for name, model in models.items():
        candidates[name]["test"] = score(test_y, model.predict(arrays["test"][0][:, :columns[name]]))

    model = models[selected]
    width = columns[selected]
    model.save_model(args.out / "model.ubj")
    val_x, val_y = arrays["validation"]
    selected_metrics = acceptance_report(model.predict_proba(val_x[:, :width]), val_y,
                                         model.predict_proba(arrays["test"][0][:, :width]), test_y)
    full_columns = [*SELF_COLUMNS, "adjacent_face_count", *("neighbor_mean_" + key for key in SELF_COLUMNS)]
    report = {
        "dataset": {"originalDoi": "10.57760/sciencedb.17011", "graphReleaseDoi": "10.5281/zenodo.23602506",
                    "license": "CC-BY-4.0", "archiveSha256": digest,
                    "scope": "Synthetic graph descriptors and face labels; no raw STEP in this archive."},
        "versions": {"python": platform.python_version(), "numpy": np.__version__,
                     "scikitLearn": sklearn.__version__, "xgboost": xgb.__version__},
        "classes": dict(zip(LABELS, (None, *TARGET_IDS), strict=True)),
        "splitRule": "70/15/15 hash buckets by rounded ordering-independent geometry descriptors",
        "partsBySplit": split_summary,
        "distinctGeometryGroups": len({row["geometryGroup"] for row in manifest.values()}),
        "otherOnlyTest": score(test_y, np.zeros(len(test_y), dtype=np.int32)),
        "candidates": candidates,
        "selectedOnValidation": selected,
        "targetThresholdRule": "First validation threshold with precision >= 0.90 and at least 25 emissions per target class.",
        "selectiveTargetMetrics": selected_metrics,
        "modelSha256": hashlib.sha256((args.out / "model.ubj").read_bytes()).hexdigest(),
        "featureColumns": full_columns[:columns[selected]],
    }
    json_file(args.out / "metrics.json", report)
    print(f"{selected}: held-out macro-F1 {candidates[selected]['test']['macroF1']:.4f}", flush=True)


if __name__ == "__main__":
    main()
