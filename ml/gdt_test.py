"""Regression checks for the GD&T crop classifier and its data protocol."""

import unittest

import numpy as np
from PIL import Image, ImageDraw

from gdt_data import cadsy_splits, normalized_box, rectified_roi
from gdt_fields import split_frame
from gdt_train import evaluate, fit, margins


class GeometryTests(unittest.TestCase):
    def test_distinguishes_a_single_row_frame_from_stacked_rows(self):
        image = Image.new("L", (101, 31), 255)
        draw = ImageDraw.Draw(image)
        draw.rectangle((0, 0, 100, 30), outline=0)
        draw.line((42, 0, 42, 30), fill=0)
        draw.ellipse((12, 9, 29, 21), outline=0)
        draw.rectangle((55, 10, 83, 20), outline=0)
        cells = split_frame(image)
        self.assertEqual(len(cells), 2)
        self.assertTrue(np.isfinite(cells).all())
        draw.line((0, 15, 100, 15), fill=0)
        self.assertIsNone(split_frame(image))

    def test_normalized_xyxy_covers_fractional_edges(self):
        self.assertEqual(normalized_box([0.105, 0.205, 0.655, 0.755], (100, 200)),
                         (10, 41, 66, 151))
        with self.assertRaises(ValueError):
            normalized_box([0.65, 0.2, 0.1, 0.75], (100, 200))

    def test_rectification_keeps_order_and_removes_shear(self):
        image = Image.new("L", (80, 60), 255)
        draw = ImageDraw.Draw(image)
        draw.polygon([(15, 10), (55, 26), (55, 44), (15, 28)], fill=0)
        draw.line([(35, 18), (35, 36)], fill=255, width=4)
        result = np.asarray(rectified_roi(image, [15, 10, 55, 26, 0, 18]))
        self.assertLess(result[5, 5], 20)
        self.assertGreater(result[5, result.shape[1] // 2], 230)
        self.assertLess(result[-5, -5], 20)

    def test_part_assignment_is_repeatable_and_grouped(self):
        ids = [f"cadsy-part-{i}" for i in range(65)]
        first = cadsy_splits(ids)
        self.assertEqual(first, cadsy_splits(reversed(ids)))
        self.assertEqual(list(first.values()).count("test"), 13)
        with self.assertRaises(ValueError):
            cadsy_splits([*ids, ids[0]])


class ClassifierTests(unittest.TestCase):
    def test_fitted_weights_and_confusion_use_positive_margin(self):
        values = np.array([[-2.0], [-1.0], [1.0], [2.0]])
        truth = np.array([0, 0, 1, 1])
        scores = margins(fit(values, truth), values)
        metrics = evaluate(scores, truth)
        self.assertEqual(metrics["confusion"], {"tn": 2, "fp": 0, "fn": 0, "tp": 2})
        self.assertEqual(metrics["macro_f1"], 1.0)
        self.assertEqual(metrics["average_precision"], 1.0)
        self.assertEqual(evaluate(np.zeros(4), truth)["average_precision"], 0.5)


if __name__ == "__main__":
    unittest.main()
