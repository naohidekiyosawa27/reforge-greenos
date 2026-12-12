"""Hash audited data files or integrate a calibrated meter CSV."""
import argparse
import csv
from datetime import datetime
import json
import math
from pathlib import Path
from train import digest


def integrate_power(samples, max_gap_s):
    if not math.isfinite(max_gap_s) or max_gap_s <= 0 or len(samples) < 2:
        raise ValueError("At least two samples and an explicit maximum gap are required")
    energy = 0.0
    for (start, p0), (end, p1) in zip(samples, samples[1:]):
        dt = (end - start).total_seconds()
        if dt <= 0 or dt > max_gap_s or not all(math.isfinite(p) and p >= 0 for p in (p0, p1)):
            raise ValueError("Out-of-order timestamp, invalid power, or excessive sample gap")
        energy += (p0 + p1) / 2 * dt / 3600
    return energy


def energy_from_csv(path, max_gap_s):
    runs = {}
    with path.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.DictReader(file)
        required = {"timestamp_utc", "run_id", "sensor_id", "active_power_kw", "sample_quality", "calibration_id"}
        if not required.issubset(rows.fieldnames or []):
            raise ValueError("Missing telemetry fields")
        for row in rows:
            if row["sample_quality"] != "valid" or any(not row[key] for key in ("calibration_id","run_id","sensor_id")):
                raise ValueError("Telemetry quality, run ID, sensor and calibration must be audited")
            t = datetime.fromisoformat(row["timestamp_utc"].replace("Z", "+00:00"))
            if t.tzinfo is None:
                raise ValueError("Timestamp timezone is required")
            runs.setdefault((row["run_id"], row["sensor_id"], row["calibration_id"]), []).append((t, float(row["active_power_kw"])))
    if not runs or len(runs) != len({key[0] for key in runs}):
        raise ValueError("No usable rows or multiple meter/calibration groups within one run")
    return {run_id: integrate_power(samples, max_gap_s) for (run_id, _, _), samples in runs.items()}


def build_manifest(meta, normalized, sources):
    names = [path.name for path in sources]
    if len(names) != len(set(names)):
        raise ValueError("Raw manifest names must be unique")
    return {**meta, "normalized_sha256": digest(normalized),
            "raw_files": [{"name": path.name, "sha256": digest(path)} for path in sources]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    manifest = sub.add_parser("manifest")
    manifest.add_argument("--metadata", type=Path, required=True)
    manifest.add_argument("--normalized", type=Path, required=True)
    manifest.add_argument("--raw", type=Path, nargs="+", required=True)
    manifest.add_argument("--out", type=Path, required=True)
    energy = sub.add_parser("energy")
    energy.add_argument("--telemetry", type=Path, required=True)
    energy.add_argument("--max-gap-s", type=float, required=True)
    args = parser.parse_args()
    try:
        if args.action == "energy":
            print(json.dumps(energy_from_csv(args.telemetry, args.max_gap_s), indent=2))
        else:
            source = json.loads(args.metadata.read_text(encoding="utf-8"))
            output = build_manifest(source, args.normalized, args.raw)
            args.out.write_text(json.dumps(output, indent=2), encoding="utf-8")
    except (OSError, ValueError) as err:
        parser.error(str(err))


if __name__ == "__main__":
    main()
