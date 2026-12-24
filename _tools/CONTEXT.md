# _tools - scripts that build or check the repo

Run each from the repository root.

| Script | Job |
|---|---|
| `offline.mjs` | Last step of `npm run build`: packs `dist/` into `Buka-GreenOS.html`, copies licences, writes `dist/_headers` |
| `import_reference.py` | Verifies a technical package folder and rebuilds `src/app/reference.json` |
| `links.py` | Checks Markdown links and contract inputs: `python -I _tools/links.py` |

`links.py` comes from icm-architect; its licence is in `links-LICENSE.txt`.

## Check
`npm run build` exits 0 and writes `Buka-GreenOS.html`.
