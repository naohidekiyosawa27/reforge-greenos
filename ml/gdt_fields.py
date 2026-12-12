"""Offline vocabulary reader for a localized, single-row CADsy-style GD&T frame."""

import argparse
from collections import Counter
import json
from pathlib import Path

import numpy as np
from PIL import Image

from gdt_data import CADSY_CACHE, FRAME, LOCK, RUN, load_cadsy, read_json, sha256
from gdt_train import pixel_features


def line_centers(dark_fraction):
    hits = np.flatnonzero(dark_fraction > .65)
    if len(hits) == 0:
        return []
    groups = np.split(hits, np.flatnonzero(np.diff(hits) > 1) + 1)
    return [int(np.rint(np.median(group))) for group in groups]


def split_frame(image):
    pixels = np.asarray(image.convert("L"))
    horizontal = line_centers((pixels < 210).mean(axis=1))
    vertical = line_centers((pixels < 210).mean(axis=0))
    height, width = pixels.shape
    if len(horizontal) != 2 or len(vertical) not in (3, 4):
        return None
    top, bottom = horizontal
    if top > height*.12 or bottom < height*.88-1 or vertical[0] > width*.08 or vertical[-1] < width*.92-1:
        return None
    cells = []
    for left, right in zip(vertical, vertical[1:]):
        if right-left < height*.4 or bottom-top < 4:
            return None
        cell = pixels[top+2:bottom-1,left+2:right-1]
        rows, cols = np.nonzero(cell < 200)
        if len(rows) == 0:
            return None
        # Use glyph shape plus aspect ratio. Keep edge count or number of boxes out of token classification.
        glyph = cell[rows.min():rows.max()+1,cols.min():cols.max()+1]
        cells.append(np.r_[pixel_features(Image.fromarray(glyph)), np.log(glyph.shape[1]/glyph.shape[0])])
    return cells


def fit_vocabulary(examples):
    values = np.array([row[0] for row in examples])
    labels = [row[1] for row in examples]
    vocabulary = sorted(set(labels))
    targets = np.array([vocabulary.index(label) for label in labels])
    sample_weights = 1 / (len(vocabulary) * np.bincount(targets)[targets])
    mean = np.average(values, axis=0, weights=sample_weights)
    delta = values - mean
    scale = np.sqrt(np.average(delta**2, axis=0, weights=sample_weights))
    scale[scale < 1e-6] = 1
    x = delta / scale
    one_hot = np.eye(len(vocabulary))[targets]
    matrix = x.T @ (sample_weights[:, None] * x) + .25 * np.eye(x.shape[1])
    weights = np.linalg.solve(matrix, x.T @ (sample_weights[:, None] * one_hot))
    return {"tokens": vocabulary, "mean": mean.tolist(), "scale": scale.tolist(), "weights": weights.tolist()}


def read_fields(models, cells):
    if cells is None:
        return None
    tokens = []
    for cell, model in zip(cells, models):
        rank = ((cell - model["mean"]) / model["scale"]) @ model["weights"]
        tokens.append(model["tokens"][int(np.argmax(rank))])
    return tokens


def train(cache, output):
    data, sheets, _ = load_cadsy(cache)
    labels = {s["document"]: read_json(cache / s["labels"])["annotations"] for s in sheets}
    frames = {split: [] for split in data}
    for split, crops in data.items():
        for crop in crops:
            if crop.label != FRAME:
                continue
            index = int(crop.id.rsplit("/", 1)[1])
            text = labels[crop.document][index]["text"]
            tokens = text.split("|")
            frames[split].append((crop.id, tokens, split_frame(crop.image)))

    fields = [[], [], []]
    train_readable = 0
    for _, tokens, cells in frames["train"]:
        if cells is None or len(cells) != len(tokens):
            continue
        train_readable += 1
        for field, cell, token in zip(fields, cells, tokens):
            field.append((cell, token))
    models = [fit_vocabulary(field) for field in fields]
    result = {"total": len(frames["test"]), "sameFieldCount": 0, "symbolExact": 0, "toleranceExact": 0,
              "allFieldsExact": 0, "datumExpected": 0, "datumExact": 0}
    errors = Counter()
    predictions = []
    for key, truth, cells in frames["test"]:
        predicted = read_fields(models, cells)
        predictions.append({"cropId":key,"publishedFields":truth,"predictedFields":predicted})
        if len(truth) == 3:
            result["datumExpected"] += 1
            result["datumExact"] += predicted is not None and len(predicted)==3 and predicted[2]==truth[2]
        if predicted is None or len(predicted) != len(truth):
            errors["unsupported or mis-segmented"] += 1
            continue
        result["sameFieldCount"] += 1
        result["symbolExact"] += predicted[0] == truth[0]
        result["toleranceExact"] += predicted[1] == truth[1]
        result["allFieldsExact"] += predicted == truth
        if predicted != truth:
            errors["at least one wrong field"] += 1
    output.mkdir(parents=True, exist_ok=True)
    artifact = output / "model.json"
    artifact.write_text(json.dumps({"modelId":"gdt-fields-cadsy-v1", "fields":models})+"\n",encoding="utf-8")
    report = {"task":"Closed-vocabulary symbol, tolerance and optional single datum from prelocalized rectified frames",
              "source":"CADsy synthetic drawing images", "trainFrames":len(frames["train"]),
              "trainSegmentedFrames":train_readable,"trainTokenCounts":[len(f) for f in fields],
              "vocabularies":[m["tokens"] for m in models],"test":result,"failureCounts":dict(errors),
              "sourceManifestSha256":sha256(LOCK.read_bytes()),"modelSha256":sha256(artifact.read_bytes()),
              "fullSheetDetection":False,"externalTranscriptionTest":False}
    (output / "metrics.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    (output / "predictions.json").write_text(json.dumps(predictions,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(result))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    cli = parser.add_subparsers(dest="mode", required=True)
    fit = cli.add_parser("train")
    fit.add_argument("--cache",type=Path,default=CADSY_CACHE)
    fit.add_argument("--out",type=Path,default=RUN / "fields")
    infer = cli.add_parser("predict")
    infer.add_argument("crop",type=Path)
    infer.add_argument("--model",type=Path,default=RUN / "fields" / "model.json")
    args = parser.parse_args()
    if args.mode == "train":
        train(args.cache,args.out)
    else:
        with Image.open(args.crop) as image:
            tokens=read_fields(read_json(args.model)["fields"],split_frame(image))
        print(json.dumps({"fields":tokens,"humanVerificationRequired":True}))


if __name__ == "__main__":
    main()
