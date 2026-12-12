# GreenOS 2D GD&T crop baseline

The model classifies an already localized annotation as a **feature-control frame** (FCF) or **non-frame**. The negative class covers dimensions, callouts, and datum definitions. Run inference on a tight crop or pass its pixel coordinates on a sheet. The score is a signed margin with a fixed decision threshold at zero.

## Reproduce the run

Run from `GreenOS-v02` with Python 3.11 or 3.12. The reference run used Python 3.12.14.

```powershell
python -m pip install -r ml/gdt_requirements.txt
python -B ml/gdt_test.py
python -B ml/gdt_train.py fetch
python -B ml/gdt_train.py train
python -B ml/gdt_train.py predict ml/gdt-run/cache/cadsy/samples/part_0001/asme.png --box 601 357 721 409
```

`fetch` anonymously retrieves the pinned files to `ml/gdt-run/cache/cadsy`. It checks the size and SHA-256 of each file against [gdt_sources.json](gdt_sources.json). Cached files with matching hashes are reused. `train` verifies the complete cache and reads the existing `ml/nist-pairs/sources.zip`. It checks the archive and each used PDF against [gdt_nist_rois.json](gdt_nist_rois.json). Use `--out` to write a second run, or `--nist-archive` to supply the same archive from a different location. The pipeline parses JSON metadata and uses PNG and PDF raster data. STEP hashes establish source part identity.

## Sources and counts

CADsy published 65 original STEP parts with one ASME-style and one ISO-style generated sheet per part. The run verified 328 files, including 65 byte-distinct STEP files, 130 byte-distinct sheets, 130 label files, metadata, the dataset card, and the license. The public Apache-2.0 revision is `01a38048c5eaf09b777d7929df8e3c8a03e36965`. The upstream CAD geometry comes from Autodesk Zero-to-CAD-100k, also Apache-2.0. [Pinned CADsy card](https://huggingface.co/datasets/cadsy/cad-technical-drawings/blob/01a38048c5eaf09b777d7929df8e3c8a03e36965/README.md) · [CADsy license](https://huggingface.co/datasets/cadsy/cad-technical-drawings/blob/01a38048c5eaf09b777d7929df8e3c8a03e36965/LICENSE) · [Autodesk dataset](https://huggingface.co/datasets/ADSKAILab/Zero-To-CAD-100k)

| Sample | Original part groups | Sheets | FCF | Dimension | Callout | Datum definition | Total crops |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| CADsy selected from 8,220 published annotation boxes | 65 | 130 | 290 | 1,170 | 505 | 76 | 2,041 |
| CADsy train | 52 | 104 | 217 | 927 | 405 | 59 | 1,608 |
| CADsy held out | 13 | 26 | 73 | 243 | 100 | 17 | 433 |
| NIST external | 4 | 4 | 30 | 5 | 12 | 13 | 60 |

CADsy contributed 2,040 distinct selected grayscale crop hashes. One held-out datum crop matched a training crop byte for byte after grayscale cropping. On the 432 held-out crops excluding that match, accuracy and macro F1 were both 1.000. CADsy part UUIDs determine the split, so the ASME and ISO sheets for an original STEP stay together. [Split manifest](gdt-run/cadsy_split.json)

The CADsy sheets are publisher-generated. This run generated **zero training augmentations**. The published frames cover cylindricity (150), perpendicularity (58), parallelism (50), flatness (28), and position (4). Those counts motivated a binary task. They include both drawing profiles.

The external sample uses the first illustrated page of NIST cases CTC-03, FTC-06, FTC-08, and FTC-11. We marked 60 legible regions by visual inspection and used a single region for each selected stack of touching FCFs. Each region is evaluated twice. The axis-aligned crop encloses its marked parallelogram. The rectified crop uses the marked corners to straighten it. Both sets represent the same 60 annotation instances. NIST published the cases for CAD conformance testing and permits their use with acknowledgement requested. [NIST case index](https://pages.nist.gov/CAD-PMI-Testing/models.html) · [NIST downloads and reuse terms](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-0)

## Training and results

The classifier uses a class-balanced ridge fit over 288 features. It resizes the padded grayscale crop to 64 × 32 and measures cell ink density and unsigned gradient-orientation histograms. The training split fits the feature scaling and weights. The comparison models use a separate ridge fit over log pixel width and height, or the most frequent training class. Model settings and the zero threshold were fixed before external scoring.

| Evaluation | Model | Accuracy | Macro F1 | Frame F1 | Frame AP | TP / FP / FN / TN |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| CADsy held out | Pixels | 100.0% | 1.000 | 1.000 | 1.000 | 73 / 0 / 0 / 360 |
| CADsy held out | Box size | 90.8% | 0.863 | 0.785 | 1.000 | 73 / 40 / 0 / 320 |
| CADsy held out | Majority | 83.1% | 0.454 | 0.000 | 0.169 | 0 / 0 / 73 / 360 |
| NIST axis-aligned | Pixels | 60.0% | 0.524 | 0.333 | 0.801 | 6 / 0 / 24 / 30 |
| NIST axis-aligned | Box size | 51.7% | 0.369 | 0.674 | 0.857 | 30 / 29 / 0 / 1 |
| NIST axis-aligned | Majority | 50.0% | 0.333 | 0.000 | 0.500 | 0 / 0 / 30 / 30 |
| NIST rectified | Pixels | 76.7% | 0.753 | 0.696 | 0.999 | 16 / 0 / 14 / 30 |
| NIST rectified | Box size | 76.7% | 0.753 | 0.811 | 0.888 | 30 / 14 / 0 / 16 |
| NIST rectified | Majority | 50.0% | 0.333 | 0.000 | 0.500 | 0 / 0 / 30 / 30 |

The CADsy profiles share one renderer and consistent annotation conventions. Their held-out score reflects that setting. The rectified NIST score uses hand-marked orientations. At the fixed threshold, the pixel model missed 24 of 30 NIST frames from ordinary crops and 14 of 30 from rectified crops. Average precision evaluates ranking across thresholds. The external test is a small, deliberately balanced convenience sample, so its accuracy and precision are specific to those four selected sheets and regions. Whole-sheet localization and characteristic recognition are outside the measured task.

- [Model weights](gdt-run/model.json)
- [Full metrics and provenance](gdt-run/metrics.json)
- [Per-crop predictions](gdt-run/predictions.csv)
- [NIST ROI annotations](gdt_nist_rois.json)
