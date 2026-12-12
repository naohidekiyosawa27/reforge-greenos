import json
from pathlib import Path
import pickle
import re
import unittest

import numpy as np

from mfcad_faces import FEATURES, describe_step
from mfcad_train import label_list, file_hash


RUN = Path(__file__).parent / "mfcad-run"


class MfcadTests(unittest.TestCase):
    def test_face_names_are_join_keys_and_have_no_effect_on_geometry(self):
        source = RUN / "sample.step"
        original = source.read_bytes()
        vectors, ids, fingerprint = describe_step(original, require_ids=True)
        renamed = re.sub(rb"(ADVANCED_FACE\(')(\d+)(')",
                         lambda m: m[1] + str(len(ids)-1-int(m[2])).encode() + m[3], original)
        vectors2, ids2, fingerprint2 = describe_step(renamed, require_ids=True)
        self.assertNotEqual(ids, ids2)
        np.testing.assert_array_equal(vectors, vectors2)
        self.assertEqual(fingerprint, fingerprint2)
        self.assertEqual(vectors.shape[1], len(FEATURES))
        manifest = json.loads((RUN / "sample-source.json").read_text(encoding="utf-8"))
        self.assertEqual(file_hash(source), manifest["sha256"])
        self.assertEqual(fingerprint, manifest["sha256Geometry"])

    def test_rejects_unsupported_face_geometry(self):
        source = (RUN / "sample.step").read_bytes()
        curved = source.replace(b"= PLANE(", b"= CYLINDRICAL_SURFACE(")
        self.assertNotEqual(curved, source)
        with self.assertRaisesRegex(ValueError, "CYLINDRICAL_SURFACE"):
            describe_step(curved, require_ids=True)

    def test_only_decodes_mfcad_flat_integer_label_payload(self):
        np.testing.assert_array_equal(label_list(pickle.dumps([3,4,15], protocol=3)), [3,4,15])
        for invalid in (pickle.dumps(range(3), protocol=3), pickle.dumps([17], protocol=3),
                        pickle.dumps([1,2], protocol=3)+b"extra"):
            with self.assertRaises(ValueError):
                label_list(invalid)

    def test_saved_run_separates_test_models_and_reaches_sample_target(self):
        manifest = json.loads((RUN / "manifest.json").read_text(encoding="utf-8"))
        audit = json.loads((RUN / "audit.json").read_text(encoding="utf-8"))["included"]
        metrics = json.loads((RUN / "metrics.json").read_text(encoding="utf-8"))
        ids = {row["model"] for row in audit}
        hashes = {row["sha256Geometry"] for row in audit}
        self.assertEqual(len(audit), len(ids))
        self.assertEqual(len(audit), len(hashes))
        self.assertGreaterEqual(manifest["partitions"]["train"]["faces"], 100_000)
        self.assertEqual(metrics["modelSha256"], file_hash(RUN / "model.ubj"))
        self.assertGreater(metrics["metrics"]["test"]["model"]["macroF1"],
                           metrics["metrics"]["test"]["majority"]["macroF1"])
