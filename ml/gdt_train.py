"""Train, evaluate or run the GreenOS 2D GD&T crop classifier."""

import argparse
from collections import Counter
import csv
import importlib.metadata
import json
import math
from pathlib import Path
import platform

import numpy as np
from PIL import Image, ImageOps

from gdt_data import (
    CADSY_CACHE, FRAME, LOCK, NIST_ARCHIVE, NIST_ROIS, RUN, SPLIT_SALT,
    fetch, load_cadsy, load_nist, read_json, sha256,
)


MODEL_ID = "gdt-frame-crop-ridge-v1"
SIZE = (64, 32)
CELL = 8
ORIENTATIONS = 8
RIDGE = 0.25
NON_FRAME = "non_frame"


def pixel_features(image):
    image = image.convert("L")
    pad = max(1, math.ceil(min(image.size) * 0.04))
    bordered = ImageOps.expand(image, border=pad, fill=255)
    ink = 1 - np.asarray(bordered.resize(SIZE, Image.Resampling.BILINEAR), dtype=float) / 255
    height, width = ink.shape
    rows, columns = height // CELL, width // CELL

    ink_density = ink.reshape(rows, CELL, columns, CELL).mean(axis=(1, 3))
    gy, gx = np.gradient(ink)
    magnitude = np.hypot(gx, gy)
    angles = np.arctan2(gy, gx) % np.pi
    bins = np.floor(angles * ORIENTATIONS / np.pi).astype(int) % ORIENTATIONS
    cell_ids = (np.arange(height)[:, None] // CELL) * columns + np.arange(width) // CELL
    histogram = np.bincount(
        (cell_ids * ORIENTATIONS + bins).ravel(),
        weights=magnitude.ravel(),
        minlength=rows * columns * ORIENTATIONS,
    ).reshape(-1, ORIENTATIONS)
    histogram /= np.linalg.norm(histogram, axis=1, keepdims=True) + 0.15
    return np.concatenate((ink_density.ravel(), histogram.ravel()))


def box_features(image):
    return np.log(image.size)


def fit(values, truth):
    """Fit a class-balanced ridge classifier with an unpenalized intercept."""
    counts = np.bincount(truth, minlength=2)
    if min(counts) == 0:
        raise ValueError("Training requires examples from both classes")
    weight = 0.5 / counts[truth]
    mean = np.average(values, axis=0, weights=weight)
    spread = np.sqrt(np.average((values - mean) ** 2, axis=0, weights=weight))
    spread[spread < 1e-8] = 1
    x = (values - mean) / spread
    targets = 2 * truth - 1
    normal_matrix = x.T @ (weight[:, None] * x) + RIDGE * np.eye(x.shape[1])
    weights = np.linalg.solve(normal_matrix, x.T @ (weight * targets))
    return {"mean": mean.tolist(), "scale": spread.tolist(), "weights": weights.tolist()}


def margins(model, values):
    return ((values - model["mean"]) / model["scale"]) @ model["weights"]


def safe_ratio(numerator, denominator):
    return float(numerator / denominator) if denominator else 0.0


def evaluate(scores, truth):
    predicted = scores > 0
    positive = truth == 1
    tp = np.count_nonzero(predicted & positive)
    tn = np.count_nonzero(~predicted & ~positive)
    fp = np.count_nonzero(predicted & ~positive)
    fn = np.count_nonzero(~predicted & positive)
    precision = safe_ratio(tp, tp + fp)
    recall = safe_ratio(tp, tp + fn)
    specificity = safe_ratio(tn, tn + fp)
    f1 = safe_ratio(2 * tp, 2 * tp + fp + fn)
    non_frame_f1 = safe_ratio(2 * tn, 2 * tn + fp + fn)

    average_precision = None
    roc_auc = None
    if tp + fn and tn + fp:
        order = np.argsort(-scores, kind="stable")
        ranked = scores[order]
        ends = np.r_[np.flatnonzero(ranked[:-1] != ranked[1:]), len(ranked) - 1]
        true_positives = np.cumsum(positive[order])[ends]
        false_positives = ends + 1 - true_positives
        tpr = np.r_[0, true_positives / (tp + fn)]
        fpr = np.r_[0, false_positives / (tn + fp)]
        average_precision = float(np.diff(tpr) @ (true_positives / (ends + 1)))
        roc_auc = float(np.trapezoid(tpr, fpr))

    return {
        "confusion": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "accuracy": safe_ratio(tp + tn, len(truth)),
        "balanced_accuracy": (recall + specificity) / 2,
        "frame_precision": precision,
        "frame_recall": recall,
        "frame_f1": f1,
        "macro_f1": (f1 + non_frame_f1) / 2,
        "average_precision": average_precision,
        "roc_auc": roc_auc,
    }


def summarize(crops, hashes):
    return {
        "part_groups": len({crop.group for crop in crops}),
        "sheets": len({crop.document for crop in crops}),
        "crop_instances": len(crops),
        "unique_grayscale_crop_hashes": len(set(hashes)),
        "counts_by_type": dict(sorted(Counter(crop.label for crop in crops).items())),
    }


def score_split(crops, name, model, training_hashes):
    hashes = [crop.pixel_hash for crop in crops]
    targets = np.array([crop.target for crop in crops])
    scores = {
        "pixels": margins(model["pixels"], np.stack([pixel_features(crop.image) for crop in crops])),
        "box_size": margins(model["box_size"], np.stack([box_features(crop.image) for crop in crops])),
        "majority": np.full(len(crops), 1 if model["majority"] else -1),
    }
    result = {**summarize(crops, hashes),
              "metrics": {key: evaluate(value, targets) for key, value in scores.items()}}
    if name == "cadsy_test":
        unseen = np.array([value not in training_hashes for value in hashes])
        if unseen.any():
            selected = [crop for crop, keep in zip(crops, unseen) if keep]
            result["without_exact_train_pixel_matches"] = {
                **summarize(selected, np.array(hashes)[unseen]),
                "metrics": {key: evaluate(value[unseen], targets[unseen]) for key, value in scores.items()},
            }
        styles = np.array([crop.style for crop in crops])
        result["metrics_by_style"] = {
            style: evaluate(scores["pixels"][styles == style], targets[styles == style])
            for style in sorted(set(styles))
        }

    rows = []
    for index, crop in enumerate(crops):
        rows.append({
            "evaluation": name, "crop_id": crop.id, "document": crop.document, "group": crop.group,
            "style": crop.style, "source_label": crop.label, "target_is_frame": crop.target,
            "x0": crop.box[0], "y0": crop.box[1], "x1": crop.box[2], "y1": crop.box[3],
            "pixel_sha256": hashes[index],
            "exact_train_pixel_match": int(hashes[index] in training_hashes),
            "pixel_margin": float(scores["pixels"][index]),
            "pixel_predicted_is_frame": int(scores["pixels"][index] > 0),
            "box_size_margin": float(scores["box_size"][index]),
            "majority_predicted_is_frame": model["majority"],
        })
    return result, rows


def save_json(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def train(cache, nist_archive, output):
    cadsy, sheets, inventory = load_cadsy(cache)
    training = cadsy["train"]
    targets = np.array([crop.target for crop in training])
    model = {
        "id": MODEL_ID,
        "ridge": RIDGE,
        "pixels": fit(np.stack([pixel_features(crop.image) for crop in training]), targets),
        "box_size": fit(np.stack([box_features(crop.image) for crop in training]), targets),
        "majority": int(targets.mean() > 0.5),
    }
    train_hashes = {crop.pixel_hash for crop in training}
    metrics = {
        "model_id": MODEL_ID,
        "task": "Binary classification of an already localized feature-control frame",
        "published_cadsy": inventory,
        "cadsy_selected": summarize(cadsy["train"] + cadsy["test"],
                                    [crop.pixel_hash for crop in cadsy["train"] + cadsy["test"]]),
        "cadsy_training": summarize(training, train_hashes),
        "split_method": f"Sort UUIDs by SHA-256 of {SPLIT_SALT}:<uuid>. First floor(n/5) are test.",
        "provenance": {
            "cadsy_revision": read_json(LOCK)["revision"],
            "cadsy_manifest_sha256": sha256(LOCK.read_bytes()),
            "nist_roi_manifest_sha256": sha256(NIST_ROIS.read_bytes()),
            "nist_archive_sha256": sha256(nist_archive.read_bytes()),
            "python": platform.python_version(),
            "dependencies": {name: importlib.metadata.version(name) for name in
                             ("numpy", "Pillow", "pypdfium2")},
        },
        "evaluation": {},
    }
    predictions = []
    external = load_nist(nist_archive)
    datasets = {"cadsy_test": cadsy["test"],
                "nist_axis_aligned": external["axis_aligned"],
                "nist_rectified": external["rectified"]}
    for name, crops in datasets.items():
        result, rows = score_split(crops, name, model, train_hashes)
        metrics["evaluation"][name] = result
        predictions.extend(rows)
        value = result["metrics"]["pixels"]
        print(f"{name}: {len(crops)} crops, accuracy={value['accuracy']:.4f}, "
              f"macro-F1={value['macro_f1']:.4f}, frame F1={value['frame_f1']:.4f}")

    output.mkdir(parents=True, exist_ok=True)
    save_json(output / "model.json", model)
    save_json(output / "cadsy_split.json", sheets)
    with (output / "predictions.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(predictions[0]))
        writer.writeheader()
        writer.writerows(predictions)
    save_json(output / "metrics.json", metrics)


def predict(model_path, image_path, box):
    model = read_json(model_path)
    if model.get("id") != MODEL_ID:
        raise ValueError("Incompatible GD&T crop model")
    with Image.open(image_path) as original:
        image = original.convert("L")
    if box:
        x0, y0, x1, y1 = box
        if not (0 <= x0 < x1 <= image.width and 0 <= y0 < y1 <= image.height):
            raise ValueError("Prediction box is outside the image or has no area")
        image = image.crop(tuple(box))
    score = float(margins(model["pixels"], pixel_features(image)))
    return {"label": FRAME if score > 0 else NON_FRAME, "margin": score}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    download = commands.add_parser("fetch", help="Download and verify the pinned CADsy files")
    download.add_argument("--cache", type=Path, default=CADSY_CACHE)
    training = commands.add_parser("train", help="Fit on CADsy and evaluate on held-out CADsy and NIST")
    training.add_argument("--cache", type=Path, default=CADSY_CACHE)
    training.add_argument("--nist-archive", type=Path, default=NIST_ARCHIVE)
    training.add_argument("--out", type=Path, default=RUN)
    inference = commands.add_parser("predict", help="Classify an existing crop or a box in an image")
    inference.add_argument("image", type=Path)
    inference.add_argument("--model", type=Path, default=RUN / "model.json")
    inference.add_argument("--box", nargs=4, metavar=("X0", "Y0", "X1", "Y1"), type=int)
    args = parser.parse_args()
    if args.command == "fetch":
        print(json.dumps(fetch(args.cache)))
    elif args.command == "train":
        train(args.cache, args.nist_archive, args.out)
    else:
        print(json.dumps(predict(args.model, args.image, args.box)))


if __name__ == "__main__":
    main()
