from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from ingest import build_manifest, integrate_power
from train import TASKS, audit_manifest, load_rows, split_rows


class PipelineGates(unittest.TestCase):
    def test_a13_official_split_cannot_leak_a_part(self):
        with self.assertRaisesRegex(ValueError, "leaking"):
            split_rows([{"part": "a", "split": "train"}, {"part": "a", "split": "test"}], "part", official=True)

    def test_a13_group_holdout_is_disjoint_and_repeatable(self):
        records = [{"cutter": str(i), "split": ""} for i in range(9) for _ in range(2)]
        parts = split_rows(records, "cutter")
        self.assertEqual(parts, split_rows(records, "cutter"))
        train, validation, test = [{row["cutter"] for row in split} for split in parts]
        self.assertFalse((train & validation) or (validation & test) or (train & test))

    def test_a13_no_training_with_empty_data_or_modified_manifest(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "empty.csv"
            raw = Path(folder) / "raw.txt"
            raw.write_text("manifest unit test", encoding="utf-8")
            for task, (group, target, fields) in TASKS.items():
                columns = ["record_id","source_id","split",group,target,*fields]
                if task == "rul":
                    columns.append("failure_observed")
                path.write_text(",".join(columns)+"\n", encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "No normalized records"):
                    load_rows(path, task, "D01")
            manifest = build_manifest({"source_id":"D01","source_url":"test","version":"test","license":"test",
                "unit_map":{"energy":"kWh"},"transform_version":"test","is_synthetic_benchmark":False}, path, [raw])
            audit_manifest(manifest, path, "D01")
            path.write_text("different bytes", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "SHA256"):
                audit_manifest(manifest, path, "D01")

    def test_power_gaps_cannot_be_silently_interpolated(self):
        now = datetime.now(timezone.utc)
        records = [(now, 2), (now+timedelta(seconds=90), 2)]
        self.assertAlmostEqual(integrate_power(records,90), .05)
        with self.assertRaises(ValueError):
            integrate_power(records,1)


if __name__ == "__main__":
    unittest.main()
