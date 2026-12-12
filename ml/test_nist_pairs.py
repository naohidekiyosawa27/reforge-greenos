import unittest

import numpy as np

from nist_pairs import FEATURES, fit, scores, validate_cases, within_split_pairs


class PairedBaselineTests(unittest.TestCase):
    def test_partner_labels_stay_in_the_declared_split(self):
        groups = {split: [f"{split}-a", f"{split}-b"] for split in ("train", "val", "test")}
        for split, cases in groups.items():
            pairs = list(within_split_pairs(cases))
            self.assertEqual(len(pairs), 4)
            self.assertEqual(sum(label for _, _, label in pairs), 2)
            self.assertTrue(all(left.startswith(split) and right.startswith(split)
                                for left, right, _ in pairs))

    def test_rejects_split_assembly_and_duplicate_asset(self):
        cases = [
            {
                "id": f"{split}-{i}", "split": split, "group": f"{split}-{i}",
                "drawing": {"sha256": f"drawing-{split}-{i}"},
                "cad": {"sha256": f"cad-{split}-{i}"},
            }
            for split in ("train", "val", "test") for i in range(2)
        ]
        validate_cases(cases)
        original_group = cases[-1]["group"]
        cases[-1]["group"] = cases[0]["group"]
        with self.assertRaisesRegex(ValueError, "group"):
            validate_cases(cases)
        cases[-1]["group"] = original_group
        cases[-1]["cad"] = cases[0]["cad"]
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            validate_cases(cases)

    def test_fit_learns_weights_that_rank_a_new_match(self):
        features = np.tile([[0.2], [0.3], [0.8], [0.9]], (1, len(FEATURES)))
        model = fit(features, np.array([0, 0, 1, 1]))
        new_pairs = np.tile([[0.45], [0.75]], (1, len(FEATURES)))
        predictions = scores(model, new_pairs)
        self.assertLess(predictions[0], 0.5)
        self.assertGreater(predictions[1], 0.5)


if __name__ == "__main__":
    unittest.main()
