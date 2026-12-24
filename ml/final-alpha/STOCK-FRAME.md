# STEP Alpha 2 · Ketahanan terhadap perubahan orientasi

Design Studio memakai STEP Alpha 2 untuk klasifikasi 16 kategori fitur pada muka STEP planar. Model memperkirakan sumbu benda dari pasangan normal muka yang ortogonal, memilih rangka yang mencakup luas permukaan terbesar, lalu menghitung 34 deskriptor dalam rangka tersebut. Label tetap ditautkan ke entitas STEP asli dan muka viewer, termasuk saat representasi satu solid memiliki penempatan akar yang diverifikasi terhadap hasil tessellation.

Angka di halaman ini mendokumentasikan kebijakan awal Alpha 2. Versi riset lokal berikutnya menambahkan kalibrator keputusan dan panduan verifikasi baru. [Hasil kalibrasi STEP Alpha](step-confidence/README.md)

## Pelatihan dan evaluasi

Alpha 2 dilatih lokal dengan XGBoost pada 209.847 muka dari 9.277 part MFCAD. Partisi validasi berisi 3.090 part. Partisi uji berisi 3.094 part atau 69.411 muka. Pipeline mempertahankan pembagian part dan audit duplikasi sebelumnya. Setiap part validasi dan uji juga dinilai pada satu pose yang diputar dan ditranslasikan dengan seed tetap. Transformasi mengubah koordinat asli tanpa mengubah label. Model dipilih dengan macro-F1 validasi terburuk dari kedua kondisi. Ambang 0,75 dipilih dari validasi sebelum set uji dinilai. [MFCAD](https://github.com/hducg/MFCAD) · [UV-Net](https://github.com/AutodeskAILab/UV-Net#mfcad)

| Kondisi uji MFCAD | Macro-F1 Alpha 1 | Macro-F1 Alpha 2 |
| --- | ---: | ---: |
| Orientasi asli | 97,42% | 97,28% |
| Part yang sama setelah rotasi dan translasi | 50,02% | 97,28% |

Pada kedua kondisi, Alpha 2 mencapai akurasi 98,15% sebelum penyaringan skor. Setelah ambang diterapkan, 67.499 dari 69.411 muka menerima prediksi dan 66.925 di antaranya benar. Akurasi pada prediksi yang diterima adalah 99,15% dengan cakupan 97,25%. Sebanyak 1.912 muka diteruskan untuk ditinjau.

## Verifikasi aplikasi

- Seluruh 69.411 deskriptor uji pada tiap kondisi menghasilkan kelas dan keputusan ambang yang sama pada forest TypeScript dan XGBoost Python.
- Pada 100 part uji, ekstraktor TypeScript dibandingkan dengan Python melalui 200 file STEP asli dan hasil rotasi independen. Kelas dan keputusan ambang cocok untuk 4.590 muka. Selisih skor mentah maksimum sekitar 0,00763 pada pemeriksaan file mentah.
- Upload [PDF sampel](step/sample-drawing.pdf) dengan [STEP asli](../mfcad-run/sample.step), lalu ganti CAD dengan [STEP yang diputar](stock-frame/sample-rotated.step). Uji browser membandingkan label dan skor pada 13 entitas dengan Python dan memeriksa sorotan muka. Build statis dan HTML offline menggunakan bobot yang sama.

Peningkatan ini mengukur stabilitas terhadap pose pada benchmark sintetis. Pelatihan tetap memakai solid planar tertutup dengan sisi lurus. Geometri kompleks di luar domain masih dapat ditinjau melalui viewer CAD dan alur AP242 yang ada. Kinerja pada CAD produksi Kiyometa masih memerlukan part berlabel dan verifikasi reviewer.

[Bobot](stock-frame/model.ubj) · [Metrik lengkap](stock-frame/metrics.json) · [Manifest browser](stock-frame/forest.alpha.json) · [Verifikasi lintas runtime](stock-frame/browser-parity.json)

## Ulangi pipeline

Gunakan arsip dan deskriptor sumber pada [panduan Alpha 1](README.md) dan lingkungan Python yang sama. Gunakan folder keluaran baru.

```powershell
$py = ".\.venv\Scripts\python.exe"
& $py -B ml/mfcad_robust_train.py prepare --archive mfcad-source.zip --baseline-prepared mfcad-prepared --out rotation-prepared --workers 10
& $py -B ml/mfcad_robust_train.py train --prepared rotation-prepared --baseline ml/final-alpha/step --out ml/replay-stock-frame --threads 12
& $py -B ml/verify_stock_frame.py --bundle ml/replay-stock-frame --archive mfcad-source.zip
& $py -B ml/export_step_alpha.py --bundle ml/replay-stock-frame --out ml/replay-stock-frame/forest.alpha.gz
npm run build
npm run test:design-alpha
```
