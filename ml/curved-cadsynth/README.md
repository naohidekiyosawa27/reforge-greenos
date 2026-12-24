# Curved-feature pilot · CADSynth

This offline classifier scores face descriptors for through holes, circular end pockets, blind holes, and other faces. The labels and geometry come from 6,062 synthetic parts in the CADSynth graph release. Input rows carry graph face indices. Browser integration requires an extractor that reproduces these descriptors from uploaded STEP and verifies the mapping to face entities. [Training and inference code](../train_curved_cadsynth.py)

## Data and model

The archive comes from *Extracted B-Rep face graphs and UV grids for CADSynth and MFInstSeg* v1 by Hassan Mohammed, Moayad Alnammi, and Ahmed Azab. The original CADSynth data are by Shuming Zhang. Both records declare CC BY 4.0. CADSynth Figure 7 gives IDs 17, 21, and 23 for the three target classes. The offline runner verifies the published archive SHA-256 before reading labels. [Derived release](https://zenodo.org/records/23602506) · [Original dataset](https://doi.org/10.57760/sciencedb.17011) · [Class definitions](https://doi.org/10.1016/j.cagd.2024.102318)

Face descriptors summarize the surface attributes, trimmed UV grid, and rotation-invariant covariance of positions and normals. For the selected model, the averages of these descriptors across shared-edge neighbors provide context. Training used CPU XGBoost. Partitions keep part IDs and identical rounded geometry descriptors together. This check covers duplicates under the specified descriptor and rounding. Near-duplicate and generator-family overlap remain possible.

| Split | Parts | Faces |
| --- | ---: | ---: |
| Training | 4,223 | 117,687 |
| Validation | 895 | 25,287 |
| Held-out test | 944 | 26,589 |

The validation-selected model achieved **91.89% macro-F1** over the four classes on the test partition. The trained face-only baseline scored **67.10% macro-F1**. Raw blind-hole precision was **67%**. The model can defer target predictions using per-class thresholds selected only on validation. The test results below include this deferral in the recall denominator.

| Face class | Test support | Validation-selected threshold | Test precision | Test recall |
| --- | ---: | ---: | ---: | ---: |
| Through hole | 226 | 0.70 | 93.01% | 94.25% |
| Circular end pocket | 702 | 0.50 | 96.94% | 99.43% |
| Blind hole | 300 | 0.95 | 92.31% | 52.00% |

The scores are uncalibrated. The benchmark measures synthetic face labels. Instance grouping, dimensions, PDF-to-face correspondence, cross-dataset performance, and shop-floor data require separate evidence. [Metrics and confusion matrices](metrics.json) · [Part and group manifest](part-splits.json) · [XGBoost model](model.ubj)

## Reproduce

From the GreenOS source directory, use Python 3.11 and the runtime versions in the metrics file. Download **CadSynth feature.zip** from the Zenodo record to a local folder. The expected SHA-256 is in the metrics file and enforced by the runner.

```powershell
python -m pip install numpy==2.4.6 scikit-learn==1.9.0 xgboost==3.2.0
python -B ml/train_curved_cadsynth.py --archive "CadSynth feature.zip" --out curved-replay
python -B ml/train_curved_cadsynth.py --predict sample_features.json --model-dir ml/curved-cadsynth --out prediction.json
```

The prediction command accepts a single CADSynth feature graph with or without its label fields. It exports the face index, raw class and score, plus a candidate label when the target passes the saved threshold. For a check on the downloaded archive, held-out part 00002559 contains all three target labels. Loading its graph after removing the labels produced candidate detections for all three classes across 28 faces.
