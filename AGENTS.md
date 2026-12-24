# REFORGE GreenOS - where everything lives

A browser app for reviewing simulated machining jobs. The build leaves two things: `dist/` for hosting and `Buka-GreenOS.html`, a single offline file.

## Where things live

| Folder | What it holds |
|---|---|
| [src/](src/CONTEXT.md) | App code, one folder per studio, and the map of what depends on what |
| [tests/](tests/CONTEXT.md) | Unit tests and Edge browser tests |
| [design-fixtures/](design-fixtures/CONTEXT.md) | Drawing and CAD pairs with expected results; bundled into the app |
| [ml/](ml/CONTEXT.md) | Offline Python training and the model files the app loads |
| [industrial-visuals/](industrial-visuals/CONTEXT.md) | Blender scenes behind `public/industrial/` |
| [docs/](docs/CONTEXT.md) | Implementation reports, research notes, screenshots |
| [_tools/](_tools/CONTEXT.md) | Offline packaging, registry import, link checker |
| [design-licenses/](design-licenses/README.md) | Notices copied into every build, with `THIRD-PARTY.txt` |

User guide and calculation basis (Indonesian): [README.md](README.md).

## Route by task

| If you are changing | Start at |
|---|---|
| Navigation, language, Data Lab, Resource AI, loading screen | [src/app](src/app/CONTEXT.md) |
| Path Studio, NC parsing, energy or lathe model | [src/path](src/path/CONTEXT.md) |
| Setup Studio, fixtures, placement search | [src/setup](src/setup/CONTEXT.md) |
| CNC Studio, stock simulation, crash checks | [src/cnc](src/cnc/CONTEXT.md) |
| Design Studio, PDF/STEP import, GD&T reading | [src/design](src/design/CONTEXT.md) |
| Manufacturing Review | [src/manufacturing](src/manufacturing/CONTEXT.md) |
| Hosting headers or deployment | `hosting-headers.json`, `netlify.toml` |

## The one rule

A change is done when the check named in its folder's `CONTEXT.md` passes. After moving or renaming a file, also run `python -I _tools/links.py`.
