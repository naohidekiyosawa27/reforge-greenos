# design-fixtures - drawing and CAD pairs with known answers

One job: hold the benchmark inputs and expected results that the app bundles and the tests read.

## Inputs
- Reference: `generate.py`, `generate_complex.py` (FreeCAD scripts that write the `DI-*` files here)

## Process
1. `DI-*.pdf` and `DI-*.step` in this folder are bundled into the app by `src/design/designFixtures.ts`.
2. `expected.json` and `expected-complex.json` carry the answers and file hashes. Regenerate them with the files; never edit one alone.
3. [nist-datums/](nist-datums/README.md) is bundled too. [nist-ctc03/](nist-ctc03/README.md) and [independent-verification/](independent-verification/README.md) are for tests and manual uploads.

## Outputs
- Bundled samples for `src/design` and `src/manufacturing`.

## Check
`npm test`, then `npm run build` and `npm run test:design` pass.
