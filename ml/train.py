"""Offline CNC model training from audited, normalized CSV. No network access."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
import random

REGISTRY = Path(__file__).resolve().parents[1] / "src" / "cnc" / "cnc-datasets.json"
TASKS = {
    "features": ("cad_model", "feature", ("area_mm2", "curvature_mm_inv", "normal_x", "normal_y", "normal_z", "adjacency_count", "dihedral_mean_rad")),
    "energy": ("job_family", "measured_kwh", ("physics_kwh", "cut_mm", "rapid_mm", "predicted_s", "mean_rpm", "feed_mm_min", "engaged_mm3", "tool_changes")),
    "wear": ("tool_serial", "wear_mm", ("prior_wear_mm", "engaged_s", "mean_rpm", "feed_mm_min", "vibration_rms", "spindle_current_rms")),
    "rul": ("tool_serial", "rul_s", ("prior_wear_mm", "engaged_s", "mean_rpm", "feed_mm_min", "vibration_rms", "spindle_current_rms")),
}
SEED = 42


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def load_rows(path, task, dataset):
    group, target, features = TASKS[task]
    with path.open("r", newline="", encoding="utf-8-sig") as handle:
        table = csv.DictReader(handle)
        required = {"record_id", "source_id", "split", group, target, *features}
        if task == "rul":
            required.add("failure_observed")
        missing = required - set(table.fieldnames or [])
        if missing:
            raise ValueError(f"Missing columns: {', '.join(sorted(missing))}")
        rows = list(table)
    if not rows:
        raise ValueError("No normalized records. Training was not run.")
    ids = [row["record_id"] for row in rows]
    if len(ids) != len(set(ids)) or any(not row[group].strip() or not row["record_id"].strip() for row in rows):
        raise ValueError("Duplicate record IDs or missing group IDs")
    if any(row["source_id"] != dataset for row in rows):
        raise ValueError("Train one audited source per run. Test D01/D06 overlap before external evaluation.")
    if task == "rul":
        if any(row["failure_observed"] not in ("true", "false") for row in rows):
            raise ValueError("Censoring status must be explicit")
        rows = [row for row in rows if row["failure_observed"] == "true"]
    if not rows:
        raise ValueError("No observed end-of-life labels for RUL")
    for row in rows:
        for key in features + (() if task == "features" else (target,)):
            try:
                row[key] = float(row[key])
            except (ValueError, TypeError) as exc:
                raise ValueError(f"Missing or invalid {key} for {row['record_id']}") from exc
            if not math.isfinite(row[key]):
                raise ValueError(f"Nonfinite {key}")
        if task == "features":
            if not row[target].strip() or row["area_mm2"] <= 0 or row["adjacency_count"] < 0:
                raise ValueError("Invalid B-rep face or label")
        elif row[target] < 0 or any(row[key] < 0 for key in features):
            raise ValueError("Negative target or process measurement")
        if task == "wear" and row[target] < row["prior_wear_mm"]:
            raise ValueError("Wear decreased: check measurement or split at replacement/regrind")
    return rows


def split_rows(rows, group, official=False):
    declared = any(row["split"].strip() for row in rows)
    if official or declared:
        assignments = {}
        for row in rows:
            split = row["split"].strip().lower().replace("validation", "val")
            if split not in ("train", "val", "test") or assignments.setdefault(row[group], split) != split:
                raise ValueError("Missing or leaking declared group split")
    else:
        groups = sorted({row[group] for row in rows})
        if len(groups) < 3:
            raise ValueError("At least three independent groups are required")
        random.Random(SEED).shuffle(groups)
        holdout = max(1, len(groups) // 5)
        assignments = {key: "test" if i < holdout else "val" if i < 2 * holdout else "train"
                       for i, key in enumerate(groups)}
    parts = [[row for row in rows if assignments[row[group]] == split] for split in ("train", "val", "test")]
    if not all(parts):
        raise ValueError("Train, validation and test must each have an independent group")
    return parts


def audit_manifest(manifest, path, dataset):
    required = ("source_id", "source_url", "version", "license", "unit_map", "transform_version",
                "normalized_sha256", "raw_files")
    if any(not manifest.get(key) for key in required):
        raise ValueError("Missing source provenance or raw-file manifest")
    if manifest["source_id"] != dataset or manifest["normalized_sha256"] != digest(path):
        raise ValueError("Source ID or normalized SHA256 mismatch")
    for file in manifest["raw_files"]:
        token = file.get("sha256", "")
        if not file.get("name") or len(token) != 64 or any(c not in "0123456789abcdef" for c in token):
            raise ValueError("Raw manifest hashes must be audited SHA256 hex strings")
    if not isinstance(manifest.get("is_synthetic_benchmark"), bool):
        raise ValueError("Declare source provenance explicitly")
    if manifest["is_synthetic_benchmark"] != (dataset in ("D02", "D07")):
        raise ValueError("Data provenance does not match the registered source")
    if dataset == "D06" and not manifest.get("d01_overlap_audit"):
        raise ValueError("Document the D01 duplicate/program-family audit before using D06")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", choices=TASKS)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--csv", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    source = next((d for d in json.loads(REGISTRY.read_text(encoding="utf-8"))["datasets"]
                   if d["id"] == args.dataset), None)
    kind = "degradation" if args.task in ("wear", "rul") else args.task
    if source is None or (source["task"] != kind and args.dataset != "D08"):
        parser.error("Dataset is not registered for this task")
    if args.dataset == "D07":
        parser.error("Restricted benchmark is catalogued separately and not a training dependency")
    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        if args.dataset == "D08" and not manifest.get("authorization_ref"):
            raise ValueError("Partner consent reference is required for local calibration")
        audit_manifest(manifest, args.csv, args.dataset)
        rows = load_rows(args.csv, args.task, args.dataset)
        group, target, fields = TASKS[args.task]
        splits = split_rows(rows, group, official=args.dataset == "D02")
    except (OSError, ValueError, KeyError) as exc:
        parser.error(str(exc))
    train(args, manifest, splits, group, target, fields)


def train(args, manifest, splits, group, target, fields):
    import numpy as np
    from sklearn.dummy import DummyClassifier
    from sklearn.linear_model import LinearRegression, LogisticRegression
    from sklearn.metrics import f1_score, jaccard_score
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from xgboost import XGBClassifier, XGBRegressor

    x = [np.array([[row[key] for key in fields] for row in part]) for part in splits]
    y = [np.array([row[target] for row in part]) for part in splits]
    # Fixed hyperparameters. Neither validation nor test labels take part in model fit.
    config = {"n_estimators": 160, "max_depth": 4, "learning_rate": .05, "random_state": SEED, "n_jobs": 2}
    labels = None
    if args.task == "features":
        labels = sorted(set(y[0]))
        if len(labels) < 2:
            raise ValueError("Training data needs multiple feature classes")
        index = {label: i for i, label in enumerate(labels)}
        model = XGBClassifier(**config).fit(x[0], [index[label] for label in y[0]])
        majority = DummyClassifier(strategy="most_frequent").fit(x[0], y[0])
        linear = make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000)).fit(x[0], y[0])
        def predict(i):
            return {"majority": majority.predict(x[i]), "linear_classifier": linear.predict(x[i]),
                    "boosted_faces": np.asarray(labels)[np.asarray(model.predict(x[i])).astype(int)]}
        def metrics(observed, predicted):
            return {"macro_f1": float(f1_score(observed, predicted, average="macro", zero_division=0)),
                    "macro_face_iou": float(jaccard_score(observed, predicted, average="macro", zero_division=0))}
    else:
        offset = [a[:, 0] if args.task in ("energy", "wear") else np.zeros(len(a)) for a in x]
        floor = offset if args.task == "wear" else [np.zeros(len(a)) for a in x]
        model = XGBRegressor(**config).fit(x[0], y[0] - offset[0])
        linear = LinearRegression().fit(x[0], y[0])
        def predict(i):
            baseline = offset[i] if args.task != "rul" else np.full(len(x[i]), np.median(y[0]))
            return {"physics_or_persistence_baseline": baseline,
                    "linear_regression": np.maximum(floor[i], linear.predict(x[i])),
                    "boosted_residual": np.maximum(floor[i], offset[i] + model.predict(x[i]))}
        def metrics(observed, predicted):
            errors = predicted - observed
            nonzero = np.abs(observed) > 1e-9
            return {"mae": float(np.mean(np.abs(errors))), "rmse": float(np.sqrt(np.mean(errors**2))),
                    "bias": float(np.mean(errors)), "mape_percent": float(np.mean(np.abs(errors[nonzero]/observed[nonzero]))*100)
                    if np.all(nonzero) else None}
    key = "boosted_faces" if labels is not None else "boosted_residual"
    test_predictions = predict(2)
    errors = None if labels is not None else np.abs(test_predictions[key] - y[2])
    groups = sorted({row[group] for row in splits[2]})
    uncertainty = None
    if errors is not None and len(groups) > 1:
        indices = [[i for i,row in enumerate(splits[2]) if row[group] == key] for key in groups]
        rng = np.random.default_rng(SEED)
        samples = [float(errors[np.concatenate([indices[i] for i in rng.integers(len(groups), size=len(groups))])].mean())
                   for _ in range(400)]
        uncertainty = {"method": "held-out group bootstrap MAE", "interval95": np.quantile(samples,[.025,.975]).tolist()}
    output = {"status":"offline benchmark only", "task":args.task, "source_id":args.dataset, "target":target, "schema_version":1,
              "provenance":manifest, "features":fields, "classes":labels, "seed":SEED, "parameters":config,
              "split":{name:{"rows":len(part),"groups":len({row[group] for row in part})}
                       for name,part in zip(("train","validation","test"),splits)},
              "metrics":{name:{k:metrics(y[i], vals) for k, vals in (test_predictions if i==2 else predict(i)).items()}
                         for i,name in enumerate(("train","validation","test"))},
              "uncertainty":uncertainty, "limitations":["No controller validation", "Model is confined to the audited dataset domain",
                 "Uncertainty is unavailable with one held-out group", "RUL excludes censored examples and is subject to selection bias"]}
    args.out.mkdir(parents=True, exist_ok=True)
    model.save_model(str(args.out/"model.json"))
    (args.out/"model-card.json").write_text(json.dumps(output,indent=2,allow_nan=False),encoding="utf-8")


if __name__ == "__main__":
    main()
