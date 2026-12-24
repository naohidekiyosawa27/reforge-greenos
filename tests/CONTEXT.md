# tests - prove the app still works

One job: check the engines directly and the built app in Microsoft Edge.

## Inputs
- Reference: `src/`, `design-fixtures/`
- Working: `dist/` and `Buka-GreenOS.html`, made by `npm run build`

## Process
1. `npm test` runs `unit/`. No build needed.
2. Run `npm run build` before anything in `browser/`; those tests open the built files.
3. Each `test:*` script in `package.json` runs one browser suite. `browser/industrialBrowser.mjs` has no script: run `node tests/browser/industrialBrowser.mjs`.
4. Run everything from the repository root. A new unit test must be added to the `test` script by name.

## Outputs
- Browser suites overwrite images in `docs/screenshots/` and previews in `design-fixtures/`. Commit those only when the look was meant to change.

## Check
The command exits 0.
