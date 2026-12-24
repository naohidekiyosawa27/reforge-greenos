"""Fit STEP Alpha confidence on validation parts and verify the frozen policy on test parts."""

import argparse
import json
from pathlib import Path

import numpy as np
from scipy.special import expit, logsumexp
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
import xgboost as xgb

from mfcad_stock_frame import describe_in_stock_frame
from mfcad_train import file_hash, write_json


CASES = ("canonical", "rotated")
MIN_VALIDATION_ACCURACY = .995
MIN_COVERAGE = .90
ROOT = Path(__file__).resolve().parent


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def raw_log_probabilities(margins):
    return margins - logsumexp(margins, axis=1, keepdims=True)


def confidence_features(margins):
    log_scores = raw_log_probabilities(margins)
    top = margins.argmax(axis=1)
    largest_two = np.partition(margins, -2, axis=1)[:, -2:]
    raw_score = np.exp(log_scores.max(axis=1))
    clipped = np.clip(raw_score, 1e-8, 1-1e-8)
    entropy = -np.sum(np.exp(log_scores)*log_scores, axis=1)
    values = np.column_stack((np.log(clipped)-np.log1p(-clipped), largest_two[:, 1]-largest_two[:, 0],
                              entropy, np.eye(margins.shape[1])[top]))
    return top, raw_score, values


def apply_policy(features, policy):
    return expit(features @ policy["coefficients"] + policy["intercept"])


def acceptance(scores, correct, threshold):
    accepted = scores >= threshold
    count = int(accepted.sum())
    misses = int(np.count_nonzero(accepted & ~correct))
    return {"faces": int(scores.size), "accepted": count, "review": int(scores.size)-count,
            "wrongAccepted": misses, "coverage": count/scores.size,
            "accuracyAccepted": (count-misses)/count if count else None}


def quality(top, scores, labels, threshold):
    correct = top == labels
    clipped = np.clip(scores, 1e-8, 1-1e-8)
    bins = np.minimum((scores*15).astype(int), 14)
    count = np.bincount(bins, minlength=15)
    error = np.bincount(bins, weights=scores-correct, minlength=15)
    return {
        "topLabelNLL": float(-np.where(correct, np.log(clipped), np.log1p(-clipped)).mean()),
        "topLabelECE15": float(np.abs(error).sum()/scores.size),
        "topLabelBrier": float(np.mean((scores-correct)**2)),
        "reliability": [{"count": int(n), "scoreMinusAccuracy": float(total/n) if n else None}
                        for n, total in zip(count, error, strict=True)],
        "macroF1": float(f1_score(labels, top, average="macro")),
        "byPredictedClass": [{"classIndex": i, **acceptance(scores[top == i], correct[top == i], threshold)}
                             for i in range(int(top.max())+1) if np.any(top == i)],
        **acceptance(scores, correct, threshold),
    }


def choose_threshold(predictions, labels, policy):
    results = [(apply_policy(values, policy), top == labels) for top, _, values in predictions.values()]
    for step in range(500, 1000):
        threshold = step/1000
        chosen = [acceptance(scores, correct, threshold) for scores, correct in results]
        if all(row["coverage"] >= MIN_COVERAGE and row["accuracyAccepted"] >= MIN_VALIDATION_ACCURACY for row in chosen):
            return threshold
    raise ValueError("No threshold met the validation accuracy and coverage gates")


def sample_predictions(bundle, model, manifest, policy):
    references = read_json(bundle / "sample-predictions.json")
    files = {"original": ROOT / "mfcad-run" / "sample.step", "rotated": bundle / "sample-rotated.step"}
    result = {"modelId": manifest["modelId"], "modelSha256": manifest["modelSha256"], "policyId": policy["policyId"]}
    for case, path in files.items():
        baseline = references[case]
        digest = file_hash(path)
        if digest != baseline["sha256"]:
            raise ValueError(f"Unexpected {case} STEP fixture")
        by_id = {row["stepEntity"]: row for row in baseline["faces"]}
        vectors, identities, _ = describe_in_stock_frame(path.read_bytes(), require_ids=True)
        margins = model.predict(vectors, output_margin=True).astype(np.float64)
        labels, raw, features = confidence_features(margins)
        calibrated = apply_policy(features, policy)
        if set(by_id) != {entity for entity, _ in identities}:
            raise ValueError(f"STEP entity list changed for {case}")
        result[case] = {"sha256": digest, "faces": [
            {"stepEntity": entity, "score": float(score), "rawScore": float(raw_score),
             "label": manifest["classes"][int(label)] if score >= policy["threshold"] else None,
             "publishedLabel": by_id[entity]["publishedLabel"]}
            for (entity, _), label, score, raw_score in zip(identities, labels, calibrated, raw, strict=True)
        ]}
    return result


def run(prepared, bundle, out, threads):
    manifest = read_json(bundle / "forest.alpha.json")
    baseline = read_json(bundle / "metrics.json")
    partition_path = prepared / "manifest.json"
    partitions = read_json(partition_path)
    vectors_path = prepared / "rotation-features.npz"
    weights = bundle / "model.ubj"
    if (file_hash(weights) != manifest["modelSha256"] or baseline["modelSha256"] != manifest["modelSha256"]
            or file_hash(bundle / "forest.alpha.gz") != manifest["forestSha256"]
            or file_hash(partition_path) != baseline["manifestSha256"]
            or file_hash(vectors_path) != partitions["descriptorSha256"]
            or partitions["classes"] != manifest["classes"] or partitions["inputFrame"] != manifest["inputFrame"]):
        raise ValueError("Unexpected model, descriptor corpus, feature frame or class order")

    model = xgb.XGBClassifier(n_jobs=threads)
    model.load_model(weights)
    with np.load(vectors_path, allow_pickle=False) as data:
        def partition(split):
            labels = data[f"labels_{split}"]
            expected = partitions["partitions"][split]["faces"]
            if labels.size != expected:
                raise ValueError(f"Unexpected face count in {split}")
            margins = {case: model.predict(data[f"{case}_{split}"], output_margin=True).astype(np.float64)
                       for case in CASES}
            return margins, {case:confidence_features(values) for case, values in margins.items()}, labels

        _, validation, labels = partition("validation")
        fit = LogisticRegression(C=1, max_iter=1000, tol=1e-7)
        fit.fit(np.concatenate([values for _, _, values in validation.values()]),
                np.concatenate([top == labels for top, _, _ in validation.values()]))
        policy = {"schemaVersion": 1, "policyId": "step-alpha-top-label-v1", "modelId": manifest["modelId"],
                  "modelSha256": manifest["modelSha256"], "forestSha256": manifest["forestSha256"],
                  "features": ["topProbabilityLogit", "marginGap", "softmaxEntropy", "predictedClassOneHot"],
                  "coefficients": fit.coef_[0].tolist(), "intercept": float(fit.intercept_[0]),
                  "minimumValidationAccuracy": MIN_VALIDATION_ACCURACY, "minimumCoverage": MIN_COVERAGE}
        threshold = choose_threshold(validation, labels, policy)
        policy["threshold"] = threshold

        def compare(predictions, target):
            return {case: {"baseline": quality(top, raw, target, manifest["threshold"]),
                           "candidate": quality(top, apply_policy(features, policy), target, threshold)}
                    for case, (top, raw, features) in predictions.items()}

        validation_report = compare(validation, labels)
        # No model or cutoff selection uses the test partition.
        test_margins, test, test_labels = partition("test")
        holdout_report = compare(test, test_labels)
        for case, (top, raw, _) in test.items():
            accepted = holdout_report[case]["candidate"]["accepted"]
            matched = np.argsort(-raw, kind="stable")[:accepted]
            holdout_report[case]["baselineAtMatchedCoverage"] = {
                "accepted": accepted, "wrongAccepted": int(np.count_nonzero(top[matched] != test_labels[matched])),
                "note": "Diagnostic rank comparison at the same coverage. It does not select a deployment threshold.",
            }
        def improves(row):
            old, new = row["baseline"], row["candidate"]
            return (new["topLabelNLL"] < old["topLabelNLL"]
                    and new["accuracyAccepted"] > old["accuracyAccepted"]
                    and new["wrongAccepted"] < old["wrongAccepted"]
                    and new["coverage"] >= MIN_COVERAGE
                    and new["macroF1"] == old["macroF1"])

        vectors = []
        for case, (top, raw, features) in test.items():
            scores = apply_policy(features, policy)
            spacing = np.linspace(0, scores.size-1, 24, dtype=int)
            near_cut = np.argsort(np.abs(scores-threshold))[:24]
            for i in np.unique(np.concatenate((spacing, near_cut))):
                vectors.append({"orientation": case, "row": int(i), "margins": test_margins[case][i].tolist(),
                                "classIndex": int(top[i]), "rawScore": float(raw[i]), "score": float(scores[i]),
                                "accepted": bool(scores[i] >= threshold)})
        result = {"policy": policy, "corpusSha256": partitions["descriptorSha256"],
                  "partitions": partitions["partitions"], "fitPartition": "validation only",
                  "scope": "Synthetic MFCAD planar benchmark. Two orientations of the same parts are dependent.",
                  "validation": validation_report, "test": holdout_report,
                  "promotionGatePassed": all(improves(row) for row in holdout_report.values())}
    out.mkdir(parents=True, exist_ok=False)
    write_json(out / "policy.json", policy)
    write_json(out / "verification.json", result)
    write_json(out / "sample-predictions.json", sample_predictions(bundle, model, manifest, policy))
    write_json(out / "confidence-vectors.json", vectors)
    print(json.dumps({"policy": policy, "test": {
        name: {variant: {k:v for k,v in row.items() if k not in {"reliability","byPredictedClass"}}
               for variant,row in cases.items()} for name,cases in holdout_report.items()},
        "promotionGatePassed": result["promotionGatePassed"]}))
    if not result["promotionGatePassed"]:
        raise SystemExit("Test gate failed. Keep the existing browser policy.")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--prepared", type=Path, required=True)
    cli.add_argument("--bundle", type=Path, default=ROOT / "final-alpha" / "stock-frame")
    cli.add_argument("--out", type=Path, required=True)
    cli.add_argument("--threads", type=int, default=6)
    options = cli.parse_args()
    run(options.prepared, options.bundle, options.out, options.threads)
