"""Fit or run the offline NIST drawing-to-STEP retrieval baseline."""

import argparse
import hashlib
import json
from pathlib import Path
import platform
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import numpy as np
import PIL

from nist_silhouettes import FEATURES, cad_views, drawing_views, similarities
from train import digest

ROOT = Path(__file__).resolve().parent / "nist-pairs"
MODEL_ID = "nist-silhouette-logistic-v1"
SPLITS = ("train", "val", "test")
LEARNING_RATE = 0.2
L2 = 0.1
ITERATIONS = 500


def validate_cases(cases):
    groups = {}
    ids = set()
    hashes = set()
    for case in cases:
        case_id, group, split = case["id"], case["group"], case["split"]
        if not case_id or case_id in ids or split not in SPLITS:
            raise ValueError("Each NIST case needs a unique ID and a declared split")
        ids.add(case_id)
        if not group or groups.setdefault(group, split) != split:
            raise ValueError(f"Missing or leaking case group for {case_id}")
        for modality in ("drawing", "cad"):
            sha256 = case[modality]["sha256"]
            if sha256 in hashes:
                raise ValueError(f"Duplicate asset in case {case_id}")
            hashes.add(sha256)
    for split in SPLITS:
        if sum(case["split"] == split for case in cases) < 2:
            raise ValueError(f"Need at least two cases for {split} retrieval")


def within_split_pairs(ids):
    for drawing_id in ids:
        for cad_id in ids:
            yield drawing_id, cad_id, int(drawing_id == cad_id)


def load_features(manifest_path):
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    cases = manifest["cases"]
    validate_cases(cases)
    bundle = manifest["bundle"]
    archive = manifest_path.parent / bundle["path"]
    if digest(archive) != bundle["sha256"]:
        raise ValueError("Local NIST bundle SHA-256 mismatch")

    drawings = {}
    models = {}
    with ZipFile(archive) as files, TemporaryDirectory() as temp:
        for case in cases:
            # Use fixed temp filenames so archive member paths never become local paths.
            for modality, suffix, extractor, cache in (
                ("drawing", ".pdf", drawing_views, drawings), ("cad", ".stp", cad_views, models),
            ):
                info = case[modality]
                raw = files.read(info["path"])
                if hashlib.sha256(raw).hexdigest() != info["sha256"]:
                    raise ValueError(f"Input SHA-256 mismatch: {info['path']}")
                path = Path(temp) / f"input{suffix}"
                path.write_bytes(raw)
                cache[case["id"]] = extractor(path)

    datasets = {}
    for split in SPLITS:
        ids = sorted(case["id"] for case in cases if case["split"] == split)
        pairs = list(within_split_pairs(ids))
        values = np.array([similarities(drawings[drawing], models[cad]) for drawing, cad, _ in pairs])
        targets = np.array([label for _, _, label in pairs])
        if not np.isfinite(values).all():
            raise ValueError(f"Nonfinite silhouette features in {split}")
        datasets[split] = (pairs, values, targets)
    return datasets


def sigmoid(logits):
    return 1 / (1 + np.exp(-np.clip(logits, -40, 40)))


def fit(values, targets):
    mean = values.mean(axis=0)
    scale = values.std(axis=0)
    scale[scale < 1e-8] = 1
    x = (values - mean) / scale
    weights = np.zeros(x.shape[1], dtype=np.float64)
    intercept = 0.0
    # Give the positive and negative training pairs equal total weight.
    sample_weights = np.where(targets == 1, 0.5 / targets.sum(), 0.5 / (1 - targets).sum())

    for _ in range(ITERATIONS):
        residual = sample_weights * (sigmoid(x @ weights + intercept) - targets)
        weights -= LEARNING_RATE * (x.T @ residual + L2 * weights)
        intercept -= LEARNING_RATE * residual.sum()

    return {
        "id": MODEL_ID,
        "features": list(FEATURES),
        "scalerMean": mean.tolist(),
        "scalerScale": scale.tolist(),
        "weights": weights.tolist(),
        "intercept": float(intercept),
    }


def scores(model, values):
    if model.get("id") != MODEL_ID or model.get("features") != list(FEATURES):
        raise ValueError("Incompatible NIST retrieval model")
    standardized = (values - model["scalerMean"]) / model["scalerScale"]
    return sigmoid(standardized @ model["weights"] + model["intercept"])


def rank_metrics(pairs, predictions):
    by_query = {}
    for (drawing, cad, label), score in zip(pairs, predictions):
        by_query.setdefault(drawing, []).append((cad, label, float(score)))
    queries = []
    for drawing, candidates in by_query.items():
        ranked = sorted(candidates, key=lambda candidate: (-candidate[2], candidate[0]))
        correct_rank = next(i for i, (_, label, _) in enumerate(ranked, start=1) if label)
        queries.append({
            "drawingCase": drawing,
            "correctRank": correct_rank,
            "ranking": [{"cadCase": cad, "score": round(score, 8)} for cad, _, score in ranked],
        })
    top1 = sum(query["correctRank"] == 1 for query in queries)
    return {
        "correctTop1": top1,
        "top1": top1 / len(queries),
        "mrr": sum(1 / query["correctRank"] for query in queries) / len(queries),
        "queries": queries,
    }


def evaluate(model, pairs, values, targets):
    prediction = scores(model, values)
    positive = prediction[targets == 1]
    negative = prediction[targets == 0]
    comparisons = positive[:, None] - negative
    auc = ((comparisons > 0) + 0.5 * (comparisons == 0)).mean()
    n_cases = len(positive)
    return {
        "cases": sorted({drawing for drawing, _, _ in pairs}),
        "positivePairs": n_cases,
        "negativePairs": len(negative),
        "model": {
            **rank_metrics(pairs, prediction),
            "pairRocAuc": float(auc),
            "pairBalancedAccuracyAt0_5": float(((positive >= 0.5).mean() + (negative < 0.5).mean()) / 2),
        },
        "bestSilhouetteIoU": rank_metrics(pairs, values[:, 0]),
        "uniformRandomExpectedTop1": 1 / n_cases,
    }


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8", newline="\n")


def train_model(manifest, out):
    datasets = load_features(manifest)
    pairs, values, targets = datasets["train"]
    manifest_sha = digest(manifest)
    model = fit(values, targets)
    model.update({"trainingCases": sorted({drawing for drawing, _, _ in pairs}),
                  "sourceManifestSha256": manifest_sha})
    poppler = subprocess.run(["pdftoppm", "-v"], capture_output=True, text=True, check=True)
    occt_package = Path(__file__).resolve().parents[1] / "node_modules/occt-import-js/package.json"
    metrics = {
        "modelId": MODEL_ID,
        "sourceManifestSha256": manifest_sha,
        "runtime": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "pillow": PIL.__version__,
            "poppler": (poppler.stderr or poppler.stdout).splitlines()[0],
            "node": subprocess.check_output(["node", "--version"], text=True).strip(),
            "occtImportJs": json.loads(occt_package.read_text(encoding="utf-8"))["version"],
        },
        "fit": {
            "algorithm": "class-balanced L2 logistic regression",
            "iterations": ITERATIONS, "learningRate": LEARNING_RATE, "l2": L2,
        },
        "splits": {split: evaluate(model, *datasets[split]) for split in SPLITS},
    }
    out.mkdir(parents=True, exist_ok=True)
    write_json(out / "model.json", model)
    metrics["modelSha256"] = digest(out / "model.json")
    write_json(out / "metrics.json", metrics)
    for split, result in metrics["splits"].items():
        print(f"{split}: model top-1 {result['model']['correctTop1']}/{len(result['cases'])}, "
              f"IoU top-1 {result['bestSilhouetteIoU']['correctTop1']}/{len(result['cases'])}, "
              f"pair AUC {result['model']['pairRocAuc']:.3f}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    train = commands.add_parser("train")
    train.add_argument("--manifest", type=Path, default=ROOT / "manifest.json")
    train.add_argument("--out", type=Path, default=ROOT / "run")
    score = commands.add_parser("score")
    score.add_argument("--model", type=Path, default=ROOT / "run/model.json")
    score.add_argument("--drawing", type=Path, required=True)
    score.add_argument("--step", type=Path, action="append", required=True)
    args = parser.parse_args()
    if args.command == "train":
        train_model(args.manifest, args.out)
        return
    model = json.loads(args.model.read_text(encoding="utf-8"))
    drawing = drawing_views(args.drawing)
    values = np.array([similarities(drawing, cad_views(path)) for path in args.step])
    ranked = sorted(zip(args.step, scores(model, values)), key=lambda candidate: (-candidate[1], str(candidate[0])))
    print(json.dumps([{"step": str(path), "score": float(value)} for path, value in ranked], indent=2))


if __name__ == "__main__":
    main()
