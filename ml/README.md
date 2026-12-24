# Offline ML baselines

## Final offline Alpha model

The [STEP Alpha 2 release report](final-alpha/STOCK-FRAME.md) describes the rotation-robust model used in Design Studio. The [original Alpha report](final-alpha/README.md) contains the baseline and separate GD&T benchmarks.

The [curved-feature pilot](curved-cadsynth/README.md) covers three additional face classes offline with labeled CADSynth graphs. Its input schema and holdout differ from STEP Alpha 2.

## MFCAD planar machining-feature classification

`mfcad_train.py` imports **MFCAD original**, distinct from the MFCAD++ candidate in the registry. The [pinned hducg release](https://github.com/hducg/MFCAD/tree/ef6d58a40164d5192666821ce98d0cc90e379fac) supplies the STEP files, the integer face identifiers and the labels. The [UV-Net MFCAD archive](https://github.com/AutodeskAILab/UV-Net#mfcad) supplies `split.json`. The [manifest](mfcad-run/manifest.json) gives both archive urls, revisions and SHA-256 hashes. [MFCAD license](mfcad-run/MFCAD-LICENSE.txt)

Labels map through the named `ADVANCED_FACE` identifier, with a bijection verified for each model. Features use boundary polygons, relative dimensions, outward normals and neighboring faces. The pipeline compares translation-normalized geometry fingerprints across partitions. The model learns 16 per-face classes, including slots, pockets, passages, steps, chamfers and stock faces.

| Partition | Model count | Face labels |
| --- | ---: | ---: |
| Training | 9,277 | 209,847 |
| Validation | 3,090 | 70,255 |
| Test | 3,094 | 69,411 |

The held-out **synthetic** test accuracy is **98.245%** and macro-F1 is **97.421%**. The [metrics](mfcad-run/metrics.json) include a majority baseline, per-class scores and confusion matrices. The [audit](mfcad-run/audit.json) lists the exact model IDs, partitions and geometry hashes. Scope is planar STEP with straight edges and manifold adjacency. Curved faces and production accuracy require separate evaluation. The offline classifier returns an uncalibrated score per STEP face for feature review. Browser review and geometry kernels continue to use their own deterministic checks.

From `GreenOS-v02`, download the archives at the manifest URLs and use Python 3.11+ with `ml/requirements.txt` installed. The prepared `.npz` can be kept outside the app.

```powershell
python -B ml/mfcad_train.py prepare --archive mfcad-source.zip --split uvnet-mfcad.zip --out mfcad-prepared
python -B ml/mfcad_train.py train --prepared mfcad-prepared --out mfcad-new-run
python -B ml/mfcad_train.py predict --model ml/mfcad-run/model.ubj --step ml/mfcad-run/sample.step --out mfcad-prediction.json
```

The [drawing source audit](drawing-data-sources.md) records verified 2D GD&T sources and candidate drawing-to-CAD corpora separately from these 3D labels.

## 2D GD&T recognition from drawing crops

[Cadsy technical drawings](https://huggingface.co/datasets/cadsy/cad-technical-drawings/blob/01a38048c5eaf09b777d7929df8e3c8a03e36965/README.md) provides 65 synthetic parts, 130 ASME/ISO-style sheets, paired STEP files, and 8,220 annotated regions including 290 feature control frames. Both sheets of each source part stay in the same partition. External crops were marked by hand from four NIST case PDFs. The [source lock](gdt_sources.json), [part split](gdt-run/cadsy_split.json) and [NIST ROI manifest](gdt_nist_rois.json) record reproducible inputs. [NIST reuse terms](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-0)

- **Frame classifier.** Fitted on 1,608 source crops drawn from 104 training sheets. The NIST check recognizes 6 of 30 input frames with axis-aligned crops and 16 of 30 after manual orientation rectification. Each run also contains 30 non-frame crops. See the [external results and controls](gdt-run/metrics.json).
- **Field reader.** Fits separate image classifiers for the characteristic, tolerance token and optional datum. Its fixed vocabulary covers four characteristics, a finite list of tolerance strings and datums A/B. It reads all fields exactly on **57 of 73** held-out Cadsy frames, including unsupported or mis-segmented frames in the denominator. It gets the symbol right on 59 of 73, the tolerance on 57 of 73, and the datum on 19 of 19 expected single-datum frames. See the [field metrics](gdt-run/fields/metrics.json) and [predictions by crop](gdt-run/fields/predictions.json).

The reader accepts a cropped, straight single row of two or three cells. The benchmark covers a known vocabulary on generated sheets. Full-sheet localization, new token values, multi-row frames, NIST transcription, and production drawings are outside the validation scope. The supplied `ADVANCED DRAWING.pdf` served as a layout reference.

```powershell
python -m pip install -r ml/gdt_requirements.txt
python -B ml/gdt_train.py fetch
python -B ml/gdt_train.py train
python -B ml/gdt_fields.py train
python -B ml/gdt_fields.py predict selected-frame.png
```

## NIST drawing-to-STEP retrieval

`nist_pairs.py` fits a CPU-only model that ranks candidate CAD files for a drawing.
The [source manifest](nist-pairs/manifest.json) lists the published PDF and AP203
geometry-only STEP file for each case, including revision, URL, archive member and
SHA-256. The 3.13 MB [input bundle](nist-pairs/sources.zip) contains the exact eleven
published pairs. It can be used offline. Credit goes to the National Institute of
Standards and Technology (NIST), MBE PMI Validation and Conformance Testing Project.
NIST permits unrestricted use of these files and asks for acknowledgement. See
the [NIST download terms](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-0)
and [drawing index](https://pages.nist.gov/CAD-PMI-Testing/models.html).

The published drawing and STEP files for the same NIST case and revision define
a positive pair. Other case IDs in the same split supply mismatched candidates.
The NIST annotation CSV and REFORGE synthetic fixtures are outside the fit and
evaluation. The PDF input is page one, rasterized in RGB with Poppler. The mask
keeps the main shaded part and applies a color filter for annotation ink.
Open CASCADE tessellates the STEP geometry in millimeters. The pipeline compares
the drawing mask at 24 in-plane rotations against 26 parallel CAD projections.
It keeps the best mask IoU, coarse Dice score and boundary F1 across view pairs.
The classifier standardizes those features on the training set and fits
class-balanced L2 logistic regression with fixed settings.

| Split | NIST cases | Matching / mismatched pairs |
| --- | --- | --- |
| Train | CTC-02, CTC-04, FTC-07, FTC-08, FTC-09, FTC-10 | 6 / 30 |
| Validation | CTC-01, FTC-06 | 2 / 2 |
| Test | CTC-03, CTC-05, FTC-11 | 3 / 6 |

CTC-02 and CTC-04 share an assembly group. FTC-07 through FTC-10 share
another. Both groups stay in training. Every candidate in each validation or
test pool is from that split. One CAD candidate is correct for each drawing.

| Split | Learned top-1 | Plain silhouette IoU top-1 | Learned pair ROC AUC |
| --- | --- | --- | --- |
| Train | 6/6 | 6/6 | 1.00 |
| Validation | 2/2 | 2/2 | 1.00 |
| Test | 3/3 | 3/3 | 1.00 |

The learned score tied plain IoU on top-1 retrieval. At a score threshold of
0.5 it also accepted one of 30 training mismatches. The test pool has three
drawings shared across nine pair comparisons, so the nine comparisons are
dependent. The measured result is confined to this small candidate pool.

From `GreenOS-v02`, with Python 3.10+, NumPy, Pillow, `pdftoppm` (Poppler),
Node and the project's local `occt-import-js` dependency available:

```powershell
python -B ml/nist_pairs.py train --out ml/nist-pairs/reproduction
python -B ml/nist_pairs.py score --drawing example.pdf --step candidate-a.stp --step candidate-b.stp
python -B -m unittest discover -s ml -p "test_*.py"
```

The score command defaults to the bundled
[model weights](nist-pairs/run/model.json). The
[evaluation report](nist-pairs/run/metrics.json) records the runtime versions,
rankings, pair metrics and plain IoU comparison. Scores rank a closed candidate
set and are uncalibrated. The color filter assumes shaded NIST-style views, and
scale normalization drops absolute part size. The benchmark leaves scanned
drawings, line-only drawings, missing matches, production generalization,
OCR, GD&T classification and annotation-to-face mapping unevaluated.

## CNC dataset pipelines

GreenOS uses the physics model in the browser. Train locally after acquiring and auditing data. Start with [the dataset registry](../cnc-datasets.json). Native model files and sample-level data belong outside the public deployment.

## Normalized imports

Use UTF-8 CSV and stable record IDs. Keep raw archives immutable. Put train, val, or test in every split field for a declared split. Otherwise leave every split field empty for deterministic group sampling. MFCAD++ requires its official split.

```text
features:
record_id,source_id,split,cad_model,feature,area_mm2,curvature_mm_inv,normal_x,normal_y,normal_z,adjacency_count,dihedral_mean_rad
energy:
record_id,source_id,split,job_family,measured_kwh,physics_kwh,cut_mm,rapid_mm,predicted_s,mean_rpm,feed_mm_min,engaged_mm3,tool_changes
wear:
record_id,source_id,split,tool_serial,wear_mm,prior_wear_mm,engaged_s,mean_rpm,feed_mm_min,vibration_rms,spindle_current_rms
rul:
record_id,source_id,split,tool_serial,rul_s,failure_observed,prior_wear_mm,engaged_s,mean_rpm,feed_mm_min,vibration_rms,spindle_current_rms
telemetry:
timestamp_utc,run_id,sensor_id,active_power_kw,sample_quality,calibration_id
```

- **Feature recognition, D02.** Extract per-face descriptors with a CAD kernel. Join original labels using versioned STEP face ordering and check matches before training. The CLI consumes normalized face descriptors for classification. B-rep extraction and a GNN are deferred.
- **Energy, D01 and D06.** Use a calibrated active-power channel and verified job boundaries. Generate the pre-job inputs from the same geometry, NC and physics assumptions used at prediction time. Review program and machine overlap before treating D06 as an external benchmark.
- **Wear and RUL, D03/D04/D05.** Align labels by cutter lifecycle, measurement method, and cut. Compute windowed RMS with documented units and without future samples. Record replacement and failure separately. The RUL regression uses observed endpoints only and records the resulting selection bias.

## Reproduce

```powershell
python -m pip install -r ml/requirements.txt
python ml/ingest.py energy --telemetry audited-meter.csv --max-gap-s 0.02
python ml/ingest.py manifest --metadata dataset-metadata.json --normalized audited-jobs.csv --raw source-archive.zip --out manifest.json
python ml/train.py energy --dataset D01 --csv audited-jobs.csv --manifest manifest.json --out output/energy
python ml/train.py features --dataset D02 --csv audited-faces.csv --manifest faces-manifest.json --out output/features
python ml/train.py wear --dataset D04 --csv audited-wear.csv --manifest wear-manifest.json --out output/wear
python -m unittest discover -s ml -p "test_*.py"
```

Metadata JSON requires source_id, source_url, version, license, unit_map, transform_version and the boolean is_synthetic_benchmark. D08 requires authorization_ref. D06 requires d01_overlap_audit. The manifest tool records raw and normalized SHA-256. Set the telemetry gap threshold to suit the audited measurement clock.

The CLI writes an XGBoost model and a model card containing source hashes, group counts, metrics for all three splits, and bootstrap uncertainty when there are enough independent test groups. Benchmarks remain confined to the data domain. Browser inference and ONNX export require separate validation.
