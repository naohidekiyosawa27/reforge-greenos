# src/path - Path Studio

One job: order operations, time them, and show baseline against optimized paths.

## Inputs
- Reference: `src/app/reference.json` (used by `audit.ts`)
- Reference: `src/setup/setupMotion.ts` (used by `Viewer.tsx`)

## Process
1. `engine.ts` holds machine profiles, routing, the optimizer and the NC subset parser.
2. `library.ts`, `parts.ts` and `lathe.ts` hold the part recipes.
3. `weldConsumables.ts` estimates argon, filler and tungsten.
4. `audit.ts` recomputes a run and builds the audit ZIP.
5. `Viewer.tsx`, `Workpieces.tsx` and `LatheView.tsx` draw the scene.

## Outputs
- Routes, metrics and recipes used by `src/app` and `src/setup`.

## Check
`npm run build`, then `npm run test:regression` passes.
