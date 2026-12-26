# ml - offline training, and the models the app loads

One job: train and evaluate models outside the browser. Details are in [README.md](README.md); GD&T training is in [gdt_readme.md](gdt_readme.md).

## Inputs
- Reference: `src/cnc/cnc-datasets.json` (registry read by `train.py`)
- Reference: `ml/gdt_sources.json`, `ml/nist-pairs/manifest.json`

Do NOT load: `mfcad-run/audit.json` or `mfcad-run/model.ubj`; both are large.

## Outputs
- `gdt-run/model.json` and `gdt-run/fields/model.json` are bundled by `src/design/designGdtRaster.ts`. Retraining changes app behaviour.
- `metrics.json` in `gdt-run/`, `gdt-run/fields/`, `nist-pairs/run/` and `mfcad-run/` is shown in `src/design/DesignStudio.tsx`.

## Check
`python -m unittest discover -s ml -p "test_*.py"` passes with the packages in `requirements.txt`. After changing a bundled model, also run the GD&T browser tests.
