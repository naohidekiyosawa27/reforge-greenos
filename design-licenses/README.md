# Design Studio third-party notices

| Component | Version | Notice and corresponding source |
| --- | --- | --- |
| PDF.js | 5.4.624 | Mozilla contributors, Apache License 2.0. See `PDF.js-Apache-2.0.txt` and [upstream source](https://github.com/mozilla/pdf.js/tree/v5.4.624). |
| occt-import-js | 0.0.23 | Viktor Kovács and contributors, GNU LGPL 2.1. See `occt-import-js-LGPL-2.1.txt` and [source including binding and build scripts](https://github.com/kovacsv/occt-import-js/tree/0.0.23). |
| Open CASCADE Technology | 7.6.1, submodule revision d2abb6d | Open CASCADE SAS and contributors, GNU LGPL 2.1 with the OCCT exception. See `occt-import-js-LGPL-2.1.txt`, `OCCT-LGPL-Exception.txt` and [corresponding OCCT source](https://github.com/Open-Cascade-SAS/OCCT/tree/d2abb6d). |

GreenOS uses the pinned package without patches. The application build loads the importer and its WASM in a browser worker. The bundled WASM is embedded for the single-file offline build. To rebuild or substitute it, use the linked wrapper source with the pinned OCCT submodule and its build instructions. After extracting the GreenOS source package and running `npm ci`, replace `node_modules/occt-import-js/dist/occt-import-js.js` and `occt-import-js.wasm` with the two corresponding local files, then run `npm run build`. Preserve the cited terms and notices when redistributing. The existing `THIRD-PARTY.txt` covers the rest of the app.
## Drawing OCR

Tesseract.js 7.0.0 and Tesseract.js-core are distributed under Apache-2.0. GreenOS bundles the LSTM WebAssembly build and the English LSTM data distributed through `@tesseract.js-data/eng` (npm package metadata lists MIT for the package). The recognition data comes from the Apache-2.0 [Tesseract training data project](https://github.com/tesseract-ocr/tessdata_best). See the bundled license texts and [Tesseract.js source](https://github.com/naptha/tesseract.js).

