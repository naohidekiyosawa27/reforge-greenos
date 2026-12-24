# src/setup - Setup Studio

One job: place workpiece and fixtures, score the placement, and hand it to Path or CNC Studio.

## Inputs
- Reference: `src/path/engine.ts`, `src/path/library.ts`
- Reference: `src/app/locale.ts`

## Process
1. `setupEngine.ts` evaluates setups; `setupSearch.ts` runs the search in a worker.
2. `setupMath.ts` holds transforms and geometry. It must stay free of imports: its unit test compiles it alone.
3. `setupMotion.ts` checks travel against keep-out volumes. Its test also compiles it alone, so import only types.
4. `fixtureCatalog.ts` holds fixture presets; its test compiles it alone too.
5. `setupTransfer.ts` turns a setup into a Path Studio recipe.

## Outputs
- `SetupTransfer`, read by `src/app` and `src/cnc`.

## Check
`npm test`, then `npm run build` and `npm run test:setup` pass.
