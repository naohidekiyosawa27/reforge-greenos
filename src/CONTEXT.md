# src - app code, one folder per studio

`index.html` loads `app/main.tsx`, which mounts every studio. Open only the folder you are changing, plus the files it lists under Inputs.

| Folder | Job |
|---|---|
| [app/](app/CONTEXT.md) | Shell, language, shared reference data |
| [path/](path/CONTEXT.md) | Path Studio |
| [setup/](setup/CONTEXT.md) | Setup Studio |
| [cnc/](cnc/CONTEXT.md) | CNC Studio |
| [design/](design/CONTEXT.md) | Design Studio |
| [manufacturing/](manufacturing/CONTEXT.md) | Manufacturing Review |

## If you change this, check these

| Shared file | Used outside its folder by |
|---|---|
| `app/locale.ts` | setup, cnc, design, manufacturing |
| `app/reference.json` | path (`audit.ts`) |
| `path/engine.ts` | app, setup |
| `path/library.ts` | app, setup (`setupTransfer.ts`) |
| `path/weldConsumables.ts` | app |
| `setup/setupMath.ts` | cnc, manufacturing |
| `setup/setupMotion.ts` | app, path (`Viewer.tsx`) |
| `setup/setupTransfer.ts` | app, cnc |
| `cnc/cncEngine.ts`, `cnc/cncCatalog.ts`, `cnc/cncGeometry.ts`, `cnc/CncViewer.tsx` | manufacturing |
| `design/designContracts.ts` | app, manufacturing |

`path` and `setup` import each other. That predates this layout.
