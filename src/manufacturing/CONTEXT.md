# src/manufacturing - Manufacturing Review

One job: replay an approved design on the CNC model and report the gates it passes or fails.

## Inputs
- Reference: `src/design/designContracts.ts`
- Reference: `src/cnc/cncEngine.ts`, `src/cnc/cncCatalog.ts`, `src/cnc/cncGeometry.ts`, `src/cnc/CncViewer.tsx`
- Reference: `src/setup/setupMath.ts`
- Reference: `design-fixtures/expected.json`, `design-fixtures/expected-complex.json`

## Process
1. `manufacturingEngine.ts` plans, simulates and evaluates gates; `manufacturing.worker.ts` runs it.
2. `ManufacturingReview.tsx` shows the same events and exports the review.
3. `manufacturing-datasets.json` records what was bundled and what was only referenced.

## Outputs
- The manufacturing review JSON a user exports.

## Check
`npm test`, then `npm run build` and `npm run test:manufacturing` pass.
