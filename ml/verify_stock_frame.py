"""Verify the candidate release gates and export a physically rotated STEP sample."""

import argparse
import json
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

import numpy as np
import xgboost as xgb

from mfcad_robust_train import MODEL_ID
from mfcad_stock_frame import FRAME_ID, describe_in_stock_frame, rotated_copy
from mfcad_train import CLASSES, SOURCE_SHA, file_hash, label_list, write_json


ROOT = Path(__file__).resolve().parent


def check_release(report):
    baseline = report["test"]["original"]["baseline"]["macroF1"]
    new_test = report["test"]["original"]["candidate"]["macroF1"]
    base_rotated = report["test"]["rotated"]["baseline"]["macroF1"]
    new_rotated = report["test"]["rotated"]["candidate"]["macroF1"]
    if new_test < baseline - .002 or new_rotated < base_rotated + .01:
        raise ValueError("Locked test does not support promoting this candidate")
    if abs(new_test - new_rotated) > .002:
        raise ValueError("Rotations substantially altered candidate performance")


def verify(bundle, dataset):
    report = json.loads((bundle / "metrics.json").read_text(encoding="utf-8"))
    weights = bundle / "model.ubj"
    if report["modelId"] != MODEL_ID or report["inputFrame"] != FRAME_ID or file_hash(weights) != report["modelSha256"]:
        raise ValueError("Candidate model bundle identity mismatch")
    check_release(report)
    if file_hash(dataset) != SOURCE_SHA:
        raise ValueError("Source archive checksum mismatch")
    sample_dir = ROOT / "mfcad-run"
    provenance = json.loads((sample_dir / "sample-source.json").read_text(encoding="utf-8"))
    source = sample_dir / "sample.step"
    if file_hash(source) != provenance["sha256"]:
        raise ValueError("Sample STEP checksum mismatch")
    with ZipFile(dataset) as archive:
        labels = label_list(archive.read(str(PurePosixPath(provenance["sourceMember"]).with_suffix(".face_truth"))))
    original = source.read_bytes()
    rotated_path = bundle / "sample-rotated.step"
    rotated = rotated_copy(original, 341801)
    rotated_path.write_bytes(rotated)
    model = xgb.XGBClassifier(n_jobs=4)
    model.load_model(weights)
    threshold = report["scorePolicy"]["threshold"]
    files = {}
    face_sets = {}
    for name, step, path in (("original",original,source),("rotated",rotated,rotated_path)):
        values, entities, _ = describe_in_stock_frame(step, require_ids=True)
        probabilities = model.predict_proba(values)
        faces = []
        for (entity, label_index), row in zip(entities, probabilities, strict=True):
            score = float(row.max())
            predicted = CLASSES[int(row.argmax())] if score >= threshold else None
            faces.append({"stepEntity": entity, "label": predicted, "score": score,
                          "publishedLabel": CLASSES[labels[label_index]]})
        face_sets[name] = {face["stepEntity"]: face["label"] for face in faces}
        files[name] = {"sha256": file_hash(path), "faces": faces}
    if face_sets["original"] != face_sets["rotated"]:
        raise ValueError("Same-part sample labels changed under rigid transform")
    report = {"modelId": MODEL_ID, "modelSha256": file_hash(weights), "sourceModel": provenance["model"],
              "sourcePartition": provenance["split"], "rotationSeed": 341801, "threshold": threshold, **files}
    write_json(bundle / "sample-predictions.json", report)
    print(f"Verified original and rotated STEP samples: {len(face_sets['original'])} entity labels identical")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--bundle", type=Path, required=True)
    cli.add_argument("--archive", type=Path, required=True)
    args = cli.parse_args()
    verify(args.bundle, args.archive)
