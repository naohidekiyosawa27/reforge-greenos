# src/cnc - CNC Studio

One job: simulate 3-axis milling jobs, tool changes and stock removal, and flag collisions.

## Inputs
- Reference: `src/setup/setupMath.ts`, `src/setup/setupTransfer.ts`
- Reference: `src/app/locale.ts`

## Process
1. `cncEngine.ts` builds segments and simulates; `cnc.worker.ts` runs it off the main thread.
2. `cncPhysics.ts` holds the formulas; `cncGeometry.ts` and `cncCatalog.ts` hold parts, tools and machines.
3. `cncRmir.ts` parses NC text. `cncSetup.ts` maps a setup into stock coordinates.
4. `crashDetection.ts` checks moves against fixtures.
5. `cnc-datasets.json` is the dataset registry, also read by `ml/train.py`.
6. `cnc-synthetic-job.json` is a sample record cited in the Rev. B report; no code loads it.

## Outputs
- The engine, catalog, geometry and viewer, reused by `src/manufacturing`.

## Check
`npm test`, then `npm run build` and `npm run test:cnc` pass.
