"""Check the saved Alpha weights and evaluate GD&T fields on existing NIST annotations."""

import argparse
from collections import Counter
from decimal import Decimal
from pathlib import Path
import re
from zipfile import ZipFile

import numpy as np
import xgboost as xgb

from gdt_data import FRAME, NIST_ARCHIVE, NIST_ROIS, load_nist
from gdt_fields import read_fields, split_frame
from mfcad_alpha import MODEL_ID, load_inputs, predict, read_json, selective_metrics
from mfcad_faces import describe_step
from mfcad_train import CLASSES, SOURCE_SHA, evaluate, file_hash, label_list, write_json


ROOT = Path(__file__).resolve().parent
SYMBOL = re.compile(r"\b(position|profile|perpendicularity|parallelism|flatness|runout|circularity)\b")
NUMBER = re.compile(r"(?:\d*\.\d+|\d+)")


def verify_step(bundle, prepared, archive):
    run = bundle / "step"
    metrics = read_json(run / "metrics.json")
    artifact = run / "model.ubj"
    inputs = {"modelSha256": artifact, "manifestSha256": prepared / "manifest.json",
              "auditSha256": prepared / "audit.json"}
    if metrics["modelId"] != MODEL_ID or any(file_hash(path) != metrics[key] for key, path in inputs.items()):
        raise ValueError("STEP artifact or dataset identity mismatch")
    for filename, digest in metrics["pipelineSha256"].items():
        if file_hash(ROOT / filename) != digest:
            raise ValueError(f"Pipeline changed since fitting: {filename}")
    _, data = load_inputs(prepared)
    test_vectors, test_labels = data["test"]
    threshold = metrics["scorePolicy"]["threshold"]
    model = xgb.XGBClassifier(n_jobs=4)
    model.load_model(artifact)
    scores = model.predict_proba(test_vectors)
    reproduced = evaluate(test_labels, scores.argmax(axis=1))
    if reproduced != metrics["test"] or selective_metrics(scores, test_labels, threshold) != metrics["scorePolicy"]["test"]:
        raise ValueError("Reloaded test predictions do not reproduce recorded metrics")

    baseline_path = ROOT / "mfcad-run"
    baseline_metrics = read_json(baseline_path / "metrics.json")
    baseline = xgb.XGBClassifier(n_jobs=4)
    if file_hash(baseline_path / "model.ubj") != baseline_metrics["modelSha256"]:
        raise ValueError("Baseline weights checksum mismatch")
    baseline.load_model(baseline_path / "model.ubj")
    comparison = evaluate(test_labels, baseline.predict(test_vectors))

    source = read_json(baseline_path / "sample-source.json")
    step = baseline_path / "sample.step"
    if file_hash(archive) != SOURCE_SHA or file_hash(step) != source["sha256"]:
        raise ValueError("Published archive or sample STEP checksum mismatch")
    with ZipFile(archive) as raw:
        truth = label_list(raw.read(str(Path(source["sourceMember"]).with_suffix(".face_truth").as_posix())))
    _, ids, fingerprint = describe_step(step.read_bytes(), require_ids=True)
    if fingerprint != source["sha256Geometry"]:
        raise ValueError("Unexpected sample geometry")
    classes = {entity: CLASSES[truth[index]] for entity, index in ids}
    path = run / "sample-prediction.json"
    predict(run, step, path)
    results = read_json(path)["faces"]
    if {face["stepEntity"] for face in results} != set(classes):
        raise ValueError("STEP inference entity IDs do not match labeled source")
    accepted = [face for face in results if not face["reviewRequired"]]
    unsupported = []
    with ZipFile(NIST_ARCHIVE) as nist:
        for member in nist.namelist():
            if not member.startswith("cad/"):
                continue
            try:
                describe_step(nist.read(member))
            except ValueError as error:
                unsupported.append({"file": member, "reason": str(error)})
    if not unsupported:
        raise ValueError("Expected the planar parser to reject out-of-domain NIST STEP inputs")
    return {
        "testMetricsReproduced": True,
        "baselineSameTest": {name: comparison[name] for name in ("accuracy", "macroF1")},
        "sample": {"cadId": source["model"], "faces": len(classes), "accepted": len(accepted),
                   "correctAccepted": sum(face["label"] == classes[face["stepEntity"]] for face in accepted)},
        "outOfDomainRejections": unsupported,
    }


def verify_fields(bundle):
    root = bundle / "gdt-fields"
    artifact = root / "model.json"
    if read_json(root / "metrics.json")["modelSha256"] != file_hash(artifact):
        raise ValueError("GD&T field weights checksum mismatch")
    model = read_json(artifact)["fields"]
    notes = {
        f"{case['id']}/page-{case['page']}/{index}": ref
        for case in read_json(NIST_ROIS)["documents"]
        for index, (label, ref, _) in enumerate(case["regions"], start=1) if label == FRAME
    }
    summaries = {}
    predictions = []
    for alignment, crops in load_nist(NIST_ARCHIVE).items():
        counts = Counter({"frames": 0, "anyPrediction": 0, "stackedFrames": 0, "stackedAbstained": 0,
                          "singleRowScorable": 0, "symbolCorrect": 0, "firstNumericCorrect": 0,
                          "bothCorrect": 0, "explicitDatumSequences": 0, "datumSequenceCorrect": 0})
        for crop in (crop for crop in crops if crop.label == FRAME):
            ref = notes[crop.id]
            fields = read_fields(model, split_frame(crop.image))
            counts["frames"] += 1
            counts["anyPrediction"] += fields is not None
            if "stacked" in ref:
                counts["stackedFrames"] += 1
                counts["stackedAbstained"] += fields is None
            else:
                symbol = SYMBOL.search(ref)[0]
                value = NUMBER.search(ref)[0]
                datums = ref.split(value, 1)[1].strip().split()
                symbol_ok = fields is not None and symbol == fields[0]
                value_ok = fields is not None and Decimal(value) == Decimal(NUMBER.search(fields[1].replace(",", "."))[0])
                counts["singleRowScorable"] += 1
                counts["symbolCorrect"] += symbol_ok
                counts["firstNumericCorrect"] += value_ok
                counts["bothCorrect"] += symbol_ok and value_ok
                if datums and all(re.fullmatch(r"[A-Z]", datum) for datum in datums):
                    counts["explicitDatumSequences"] += 1
                    counts["datumSequenceCorrect"] += fields is not None and fields[2:] == datums
            predictions.append({"roi": crop.id, "alignment": alignment, "annotationNote": ref, "fields": fields})
        summaries[alignment] = dict(counts)
    write_json(root / "nist-fields.json", {
        "source": "Four NIST drawing sheets with existing human-selected regions",
        "scope": "Single-row symbol and first numeric value only. Datum order is scored where explicit in the notes.",
        "includedModifiers": False, "wholeSheetLocalization": False,
        "sourceAnnotationsSha256": file_hash(NIST_ROIS), "modelSha256": file_hash(artifact),
        "summaries": summaries, "predictions": predictions,
    })
    return summaries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--prepared", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    args = parser.parse_args()
    result = {
        "step": verify_step(args.bundle, args.prepared, args.archive),
        "gdtFieldsExternal": verify_fields(args.bundle),
    }
    write_json(args.bundle / "verification.json", result)
    print(result)


if __name__ == "__main__":
    main()
