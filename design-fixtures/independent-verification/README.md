# DI-51 composite position verification

Pair `DI-51-composite-position.pdf` with `../DI-51.step`. Use sheet 3 for this check. Sheets 1 and 2 come from the original `../DI-51.pdf`. The supplement uses synthetic GD&T tolerance values and the existing model geometry.

1. Check for one three-tier frame with the ⌖ position symbol centered in a single merged characteristic cell. Compare the rows individually, including diameter-zone symbols and datum order. The tiers, from top to bottom, are `⌀0.24 | A | C | B`, `⌀0.12 | A | C`, and `⌀0.04` with an empty datum list.
2. Follow the common leader to the inside rim of the rightmost bore. The `4X Ø58.00 ±0.02` size callout applies to the four bore walls. Each tier applies to the same four faces. A result that identifies just the leadered bore covers one member of the pattern.
3. Verify the faces by their +Z axes, radius 29 mm, trim from Z=38 to Z=92 mm, and their four separate XY centers. Check against the STEP `ADVANCED_FACE` and `CYLINDRICAL_SURFACE` entity IDs in `expected.json`. The concentric Ø64 counterbore walls occupy Z=92 to Z=96 mm. The viewer face IDs are specific to the bundled Open Cascade importer.

| Center XY (mm) | STEP face | STEP cylinder | Viewer face |
| --- | --- | --- | --- |
| (58, 78) | `#2786` | `#2798` | `M1-F94` |
| (126, 78) | `#2803` | `#2815` | `M1-F95` |
| (194, 78) | `#2820` | `#2832` | `M1-F96` |
| (262, 78) | `#2837` | `#2849` | `M1-F97` |

Sheet 3 uses PDF points measured from the bottom left of a 960 × 620 pt page. The +Z view maps model XY to `(105 + 1.6X, 170 + 1.6Y)`. The leader tip at `(561.32, 322.64)` pt corresponds to `(285.2, 95.4, 92)` mm on `#2837`.

Regenerate and check the PDF with Python 3 from this directory. The generator uses the standard library and checks the original file hashes before appending the page.

```powershell
python generate.py
python generate.py --check
```

## OCR fixture

Use `DI-51-composite-position-raster.pdf` with the same `../DI-51.step` and the expected results above. The OCR PDF contains one page, so check PDF page 1 even though its image is labeled sheet 3. The page is a single losslessly compressed 4000 × 2584 grayscale image at approximately 300 dpi. OCR should recover the visible `UNITS mm` and `4X Ø58.00 ±0.02` labels along with the frame. The position and diameter marks are the original drawing's shapes rendered into the same image as the text, boxes, and leader.

Regenerate with Python 3 and Poppler's `pdftoppm` on PATH. Byte-for-byte checks use the same Poppler version, font setup, and zlib version. The supplied image was rendered with Poppler 26.11.0.

```powershell
python generate_raster.py
python generate_raster.py --check
```
