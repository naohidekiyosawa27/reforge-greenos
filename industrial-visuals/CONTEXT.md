# industrial-visuals - Blender sources for the app's 3D scenes

One job: render the stills and export the animated models in `public/industrial/`. Details are in [README.md](README.md).

## Inputs
- Reference: `industrial-visuals/render.py`, `industrial-visuals/animate.py`
- `animate.py` also reads `edge-studio.blend` from a `ROURGE-film` folder beside this repository. It is not included here.

## Outputs
- `public/industrial/`, loaded by `src/app/IndustrialVisuals.tsx` and packed by `_tools/offline.mjs`. Keep the file names.

## Check
`npm run build`, then `node tests/browser/industrialBrowser.mjs` passes.
