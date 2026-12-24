"""Export the frozen XGBoost Alpha trees for the static browser worker."""

import argparse
import gzip
import json
from pathlib import Path
import struct

import xgboost as xgb

from mfcad_train import CLASSES, FEATURES, file_hash, write_json


def export(bundle, target):
    report = json.loads((bundle / "metrics.json").read_text(encoding="utf-8"))
    artifact = bundle / "model.ubj"
    if report["modelSha256"] != file_hash(artifact):
        raise ValueError("Alpha weights checksum mismatch")
    booster = xgb.Booster()
    booster.load_model(artifact)
    learner = json.loads(booster.save_raw(raw_format="json"))["learner"]
    params = learner["learner_model_param"]
    forest = learner["gradient_booster"]["model"]
    biases = json.loads(params["base_score"])
    stop = forest["iteration_indptr"][report["candidates"][report["selected"]]["bestIteration"] + 1]
    if (
        len(biases) != len(CLASSES)
        or int(params["num_feature"]) != len(FEATURES)
        or learner["objective"]["name"] != "multi:softprob"
        or learner["gradient_booster"]["name"] != "gbtree"
    ):
        raise ValueError("Unexpected Alpha forest contract")
    output = bytearray(b"RFA1")
    output.extend(struct.pack("<I", stop))
    output.extend(struct.pack(f"<{len(biases)}f", *biases))
    for tree, category in zip(forest["trees"][:stop], forest["tree_info"][:stop]):
        if any(tree["split_type"]) or tree["tree_param"]["size_leaf_vector"] != "1":
            raise ValueError("Only scalar numerical trees are supported")
        output.extend(struct.pack("<II", category, len(tree["left_children"])))
        for column, left, right, value in zip(tree["split_indices"], tree["left_children"],
                                               tree["right_children"], tree["split_conditions"], strict=True):
            output.extend(struct.pack("<iiif", column, left, right, value))
    target.write_bytes(gzip.compress(output, compresslevel=9, mtime=0))
    digest = file_hash(target)
    write_json(target.with_suffix(".json"), {"modelId": report["modelId"],
               "modelSha256": report["modelSha256"], "forestSha256": digest,
               "inputFrame": report.get("inputFrame", "file-axes"),
               "threshold": report["scorePolicy"]["threshold"], "classes": CLASSES})
    print(f"{stop:,} trees, {target.stat().st_size:,} compressed bytes, SHA-256 {digest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    export(args.bundle, args.out)
