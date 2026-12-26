# src/design - Design Studio

One job: read a drawing and a CAD model, link requirements to faces, and produce a reviewed snapshot.

## Inputs
- Reference: `design-fixtures/expected.json`, `design-fixtures/expected-complex.json`
- Reference: `ml/gdt-run/model.json`, `ml/gdt-run/fields/model.json`
- Reference: `src/app/locale.ts`

Do NOT load: the PDF, STEP or model files as text.

## Process
1. `designContracts.ts` defines the shared types. Start there.
2. Import: `designImport.ts`, `designPdf.ts`, `designKernel.ts`, `designStepDatums.ts`; `design.worker.ts` runs the parsers.
3. GD&T: `designGdtScan.ts` coordinates `designGdtVector.ts`, `designGdtRaster.ts`, `designGdtOcr.ts` and `designGdtLeader.ts`; `designGdtLinks.ts` suggests faces.
4. Review rules are in `designEngine.ts`; feature finding is in `designFeatures.ts`.
5. `DesignStudio.tsx` composes the panels. `designSources.ts` writes the report from `design-datasets.json`.

`designGdtOcr.ts` and `designDatumSamples.ts` import files by relative path into `node_modules/` and `design-fixtures/`. `_tools/offline.mjs` finds their build output by file name, so keep those names.

## Outputs
- `DesignHandoff`, read by `src/app` and `src/manufacturing`.

## Check
`npm test`, then `npm run build` and `npm run test:design` pass. For GD&T or datum changes, also run `npm run test:design-gdt`, `npm run test:design-composite` and `npm run test:design-datums`.
