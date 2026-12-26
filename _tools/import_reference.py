"""Build the offline registry from an explicitly supplied GreenOS package folder."""
import csv
import hashlib
import json
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
hashes = {}
for entry in (root / "SHA256SUMS.txt").read_text().splitlines():
    expected, name = entry.split(maxsplit=1)
    if Path(name).name != name:
        raise ValueError("Invalid manifest name")
    digest = hashlib.sha256((root / name).read_bytes()).hexdigest()
    if digest != expected:
        raise ValueError(f"Checksum mismatch: {name}")
    hashes[name] = digest

def read_csv(filename):
    with (root / filename).open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))

data = {"geometry": json.loads((root / "geometry_library.json").read_text(encoding="utf-8"))["geometries"],
        "machines": read_csv("machine_profiles.csv"), "formulas": read_csv("formula_registry.csv"),
        "datasets": read_csv("dataset_registry.csv"), "samples": read_csv("synthetic_labeled_examples.csv"),
        "hashes": hashes, "notice": (root / "NOTICE.txt").read_text(encoding="utf-8")}
for key, count in [("geometry",60),("machines",8),("formulas",16),("datasets",12),("samples",300)]:
    if len(data[key]) != count:
        raise ValueError(f"Unexpected count: {key}")
for row in data["samples"]:
    if row["data_status"] != "synthetic":
        raise ValueError("Sample must be synthetic")
    json.loads(row["input_json"])
(Path(__file__).resolve().parents[1] / "src" / "app" / "reference.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
print("Verified package and built offline reference.json")

