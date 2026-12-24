"""Train reusable datum and digit readers on published CADsy glyph annotations."""

import argparse
from collections import Counter
import json
import math
from pathlib import Path
import re

import numpy as np
from PIL import Image
from sklearn.linear_model import LogisticRegression

from gdt_data import CADSY_CACHE, LOCK, NIST_ARCHIVE, NIST_ROIS, cadsy_splits, load_nist, normalized_box, read_json, verify_cache
from mfcad_train import file_hash, write_json


MODEL_ID = "reforge-gdt-cells-alpha-1"
GRID = (12, 16)
INK = 180
MIN_SCORE = .90
MIN_GAP = .55


def tight(image):
    yy, xx = np.nonzero(image < INK)
    return image[yy.min():yy.max()+1, xx.min():xx.max()+1] if xx.size else None


def trim_box(image):
    height, width = image.shape
    x, y = max(1, round(width*.2)), max(1, round(height*.2))
    return image[y:height-y, x:width-x]


def vector(glyph):
    height, width = glyph.shape
    xs = np.floor((np.arange(GRID[0]*3)+.5)*width/(GRID[0]*3)).astype(int)
    ys = np.floor((np.arange(GRID[1]*3)+.5)*height/(GRID[1]*3)).astype(int)
    sample = glyph[np.ix_(ys, xs)] < INK
    return np.r_[sample.reshape(GRID[1], 3, GRID[0], 3).mean(axis=(1, 3)).ravel(), math.log(width/height)]


def segments(image):
    columns = np.flatnonzero(np.any(image < INK, axis=0))
    if not len(columns):
        return []
    groups = np.split(columns, np.flatnonzero(np.diff(columns)>1)+1)
    return [tight(image[:, group[0]:group[-1]+1]) for group in groups]


def datum_from_box(image):
    glyph = tight(trim_box(image))
    return glyph if glyph is not None and min(glyph.shape)>=3 else None


def collect(cache):
    lock = read_json(LOCK)
    verify_cache(cache, lock)
    metadata = [json.loads(row) for row in (cache / "metadata.jsonl").read_text(encoding="utf-8").splitlines()]
    split = cadsy_splits(row["uuid"] for row in metadata)
    samples = {name: {"train": [], "test": []} for name in ("datum", "numeric")}
    for row in metadata:
        for style in ("asme", "iso"):
            with Image.open(cache / row[f"{style}_image"]) as png:
                page = np.array(png.convert("L"))
            labels = read_json(cache / row[f"{style}_labels"])["annotations"]
            for annotation in labels:
                token, kind = annotation["text"].strip(), annotation["type"]
                datum = kind in ("label", "datum_definition") and re.fullmatch("[A-F]", token)
                numeric = kind in ("label", "dimension") and re.fullmatch(r"\d{1,5}(?:[.,]\d{1,5})?", token)
                if not datum and not numeric:
                    continue
                x0, y0, x1, y1 = normalized_box(annotation["box"], (page.shape[1], page.shape[0]))
                roi = page[y0:y1, x0:x1]
                if datum:
                    glyph = datum_from_box(roi) if kind == "datum_definition" else tight(roi)
                    glyphs, task = [glyph], "datum"
                else:
                    glyphs, task = segments(roi), "numeric"
                    token = token.replace(",", ".")
                    if len(glyphs)!=len(token):
                        continue
                for label, glyph in zip(token, glyphs):
                    if glyph is not None and glyph.shape[0]>=2 and glyph.shape[1]>=2:
                        samples[task][split[row["uuid"]]].append((vector(glyph), label, row["uuid"]))
    return samples


def fit(rows):
    x = np.stack([row[0] for row in rows])
    y = [row[1] for row in rows]
    model = LogisticRegression(C=8, class_weight="balanced", max_iter=1000, random_state=2026).fit(x, y)
    return {"tokens": model.classes_.tolist(), "weights": model.coef_.tolist(), "bias": model.intercept_.tolist()}


def classify(model, features):
    scores = np.array(model["weights"]) @ features + model["bias"]
    order = np.argsort(-scores)
    prob = np.exp(scores - scores.max())
    prob /= prob.sum()
    first, second = order[:2]
    return model["tokens"][first] if prob[first]>=MIN_SCORE and prob[first]-prob[second]>=MIN_GAP else None


def assess(model, rows):
    predictions = [classify(model, features) for features, _, _ in rows]
    return {"total": len(rows), "accepted": sum(p is not None for p in predictions),
            "correct": sum(p==row[1] for p, row in zip(predictions, rows)),
            "support": dict(Counter(row[1] for row in rows))}


def train(cache, out):
    data = collect(cache)
    models = {task: fit(splits["train"]) for task, splits in data.items()}
    for task, alphabet in {"numeric": "0123456789.", "datum": "ABCDEF"}.items():
        if set(models[task]["tokens"])!=set(alphabet):
            raise ValueError(f"Incomplete training alphabet for {task}")
    out.mkdir(parents=True, exist_ok=True)
    model = {"modelId": MODEL_ID, "width": GRID[0], "height": GRID[1], "ink": INK,
             "minScore": MIN_SCORE, "minGap": MIN_GAP, **models}
    artifact = out / "model.json"
    write_json(artifact, model)
    notes = {f"{doc['id']}/page-{doc['page']}/{i}": ref.split()[0]
             for doc in read_json(NIST_ROIS)["documents"] for i, (kind, ref, _) in enumerate(doc["regions"], 1)
             if kind=="datum_definition"}
    external = []
    for crop in load_nist(NIST_ARCHIVE)["rectified"]:
        if crop.id not in notes:
            continue
        glyph = datum_from_box(np.asarray(crop.image))
        external.append({"id": crop.id, "truth": notes[crop.id],
                         "prediction": classify(models["datum"], vector(glyph)) if glyph is not None else None})
    report = {"modelId": MODEL_ID, "weightsSha256": file_hash(artifact),
              "sourceLockSha256": file_hash(LOCK), "provenance": "Published CADsy annotations, no generated glyphs",
              "trainingGroups": len({row[2] for v in data.values() for row in v["train"]}),
              "testGroups": len({row[2] for v in data.values() for row in v["test"]}),
              "training": {key: dict(Counter(row[1] for row in value["train"])) for key, value in data.items()},
              "cadsyHeldOut": {key: assess(models[key], value["test"]) for key, value in data.items()},
              "nistRectifiedDatum": {"total": len(external), "correct": sum(p["truth"]==p["prediction"] for p in external),
                                     "accepted": sum(p["prediction"] is not None for p in external), "predictions": external}}
    write_json(out / "metrics.json", report)
    print({key: report[key] for key in ("training", "cadsyHeldOut", "nistRectifiedDatum")})


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache", type=Path, default=CADSY_CACHE)
    cli.add_argument("--out", type=Path, required=True)
    args = cli.parse_args()
    train(args.cache, args.out)
