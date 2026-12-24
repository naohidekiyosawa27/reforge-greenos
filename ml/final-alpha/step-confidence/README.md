# STEP Alpha · Verifikasi keyakinan prediksi

Design Studio memakai kalibrator logistik untuk memutuskan kapan saran label STEP ditampilkan dan kapan muka diteruskan ke review. Kalibrator dipasang di atas 16 kelas model STEP Alpha 2. Inputnya mencakup skor kelas teratas, selisih dua skor teratas, entropi distribusi, dan kelas prediksi. Ambang untuk **skor kalibrasi** adalah `0,826`. Ketepatan label pada benchmark tercantum di bawah.

## Hasil pada data uji MFCAD

Kalibrator dan ambang dipilih pada 70.255 muka dari 3.090 part validasi. Evaluasi menggunakan partisi benchmark terpisah dengan 69.411 muka dari 3.094 part. Pose asli dan pose hasil rotasi diuji pada part yang sama sehingga hasil keduanya tidak dihitung sebagai dua sampel independen. Partisi uji ini sudah pernah dipakai sebagai tolok ukur Alpha 2.

| Metrik per pose | Alpha 2 · kebijakan awal | Alpha 2 · kalibrator baru |
| --- | ---: | ---: |
| Label yang lolos ambang | 67.499 | 66.646 |
| Cakupan label | 97,25% | 96,02% |
| Ketepatan di antara label yang lolos | 99,15% | 99,44% |
| Label keliru yang lolos | 574 | 374 |
| Diteruskan ke review | 1.912 | 2.765 |
| Macro-F1 kelas teratas pada seluruh muka | 97,28% | 97,28% |

Setelah coverage disamakan di 66.646 muka, pengurutan skor lama menghasilkan 394 label keliru dan kalibrator menghasilkan 374. Binary NLL kelas teratas turun dari 0,04349 ke 0,04285, sedangkan ECE 15-bin naik dari 0,108 ke 0,131 poin persentase. Target 99,5% digunakan saat memilih ambang pada validasi. Pada benchmark uji, ketepatan aktual label yang lolos adalah 99,44%. Percobaan temperature scaling gagal memenuhi syarat karena NLL uji memburuk. [Hasil per kelas dan per pose](verification.json) · [Pembanding temperature scaling](temperature-screening.json) · [Kontrak kalibrator](policy.json)

## Verifikasi di Design Studio

1. Buka build lokal. Di **Design Studio**, unggah [PDF sampel](../step/sample-drawing.pdf) dan [STEP sampel](../../mfcad-run/sample.step). Tunggu panel **STEP Alpha**.
2. Pilih salah satu entitas pada **Highlight STEP face**. Cocokkan muka yang menyala dengan label dan entitas pada [referensi Python](sample-predictions.json). Klik **Export design JSON** dan periksa `cadEvidence.stepAlpha`. Ekspor menyertakan hash model, ID kebijakan, ambang, entitas STEP, ID muka viewer, skor mentah, skor kalibrasi dan label atau status review.
3. Ganti CAD dengan [pose STEP yang diputar](../stock-frame/sample-rotated.step) dan ulangi pemeriksaan. Penguji membandingkan 13 muka pada tiap pose. Pada [contoh DI‑51](../../../design-fixtures/DI-51.step), viewer dapat membuka bentuk kompleks dan model planar harus abstain.
4. Verifikasi **GD&T** pada pasangan PDF dan STEP dengan PMI yang sesuai. Untuk FTC‑08, bandingkan datum A/B/C dengan relasi muka AP242 pada [referensi](../../../design-fixtures/nist-datums/expected.json). Untuk DI‑51, cocokkan setiap tingkat frame posisi, nilai toleransi, urutan datum, dan muka bore. Ulangi dengan PDF raster untuk menguji OCR. Pasangan yang salah dan STEP tanpa relasi PMI harus mempertahankan status belum terhubung. [Panduan benchmark GD&T](../../../docs/handover/W02_DESIGN_INTELLIGENCE.md)

## Uji yang dapat dijalankan ulang

```powershell
$py = ".\.venv\Scripts\python.exe"
& $py -B ml/calibrate_step_alpha.py --prepared rotation-prepared --out step-confidence-replay
npm run build
npm run test:design-alpha
npm run benchmark:design-slot
```

Gunakan deskriptor dan model yang checksum-nya dicatat pada [prosedur Alpha 2](../STOCK-FRAME.md). Jalankan fit ke direktori baru agar baseline tersimpan. Suite memeriksa skor TypeScript terhadap referensi Python, termasuk contoh di sekitar ambang, sebelum replay PDF–STEP di browser. Evaluasi produksi memerlukan pasangan drawing dan STEP berlabel yang disisihkan berdasarkan keluarga part, serta pemeriksaan independen terhadap label muka, GD&T dan datum. Hasil sintetis di sini berlaku untuk cakupan planar MFCAD.
