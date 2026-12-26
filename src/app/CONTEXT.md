# src/app - the shell around the studios

One job: start the app, switch between studios, and hold language and shared reference data.

## Inputs
- Reference: `src/CONTEXT.md` for what depends on `locale.ts` and `reference.json`

Do NOT load: `locale-id.json` or `reference.json` in full; both are large. Search them.

## Process
1. `main.tsx` is the entry point: navigation, reports, and handoffs between studios.
2. Interface text goes through `locale.ts`; Indonesian strings live in `locale-id.json`.
3. `reference.json` is generated. Rebuild it with `python _tools/import_reference.py PACKAGE_FOLDER`; never edit it.
4. `ResourceAI.tsx` offers `REFORGE_Resource_AI_Rangkuman.tex` as a download.

## Outputs
- The mounted app. `index.html` in the root points at `main.tsx` and `startup-logo.jpg`.

## Check
`npm run build`, then `npm run test:locale` and `npm run test:regression` pass.
