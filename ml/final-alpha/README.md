# REFORGE AI · Final Offline Alpha

[STEP Alpha 2](STOCK-FRAME.md) adalah model planar yang aktif di Design Studio. Laporan ini menyimpan pengukuran baseline Alpha 1 dan pengujian awal pembaca GD&T.

Pelatihan 22 Desember 2026 WIB. Model yang dibekukan untuk Alpha mengenali 16 kategori fitur per muka pada STEP planar dengan sisi lurus dan adjacency manifold. Model berjalan lokal melalui Python atau panel STEP Alpha di Design Studio. [Integrasi dan pengujian browser](DESIGN-STUDIO.md)

## Hasil model STEP 3D

| Partisi MFCAD | Model CAD | Muka berlabel |
| --- | ---: | ---: |
| Latih | 9.277 | 209.847 |
| Validasi | 3.090 | 70.255 |
| Uji | 3.094 | 69.411 |

MFCAD asli menyediakan STEP dan label sintetis yang dipublikasikan. Pipeline memakai pembagian UV-Net pada tingkat model, memeriksa duplikasi ID dan sidik geometri, dan mencocokkan setiap label ke entitas muka STEP. Arsip sumber dan partisi diverifikasi terhadap SHA-256 pada [manifest dataset](step/manifest.json). [MFCAD](https://github.com/hducg/MFCAD) · [UV-Net](https://github.com/AutodeskAILab/UV-Net#mfcad) · [Lisensi MFCAD](step/MFCAD-LICENSE.txt)

Dua konfigurasi XGBoost dilatih dari awal pada CPU dengan seed tetap. Kandidat depth 7 memperoleh macro-F1 validasi 97,560% dan kandidat depth 9 memperoleh 97,501%. Kandidat depth 7 dipilih sebelum evaluasi uji. Bobot model terpilih **identik byte demi byte** dengan baseline yang direproduksi.

| Pemeriksaan pada 69.411 muka uji | Hasil |
| --- | ---: |
| Akurasi semua muka | 98,245% |
| Macro-F1 semua muka | 97,421% |
| Akurasi pada prediksi yang diterima | 99,188% |
| Cakupan prediksi yang diterima | 97,284% (67.526 muka) |
| Muka yang diteruskan ke peninjauan | 1.885 |

Ambang 0,75 dipilih dari set validasi. Skor adalah skor maksimum keluaran model yang belum dikalibrasi. Satu contoh uji STEP menghasilkan 13 dari 13 muka dengan label benar setelah bobot dimuat ulang. Pengklasifikasi menolak 11 STEP kompleks publik NIST yang memakai lengkung atau permukaan di luar kontrak parser. Angka MFCAD di atas hanya mengukur domain benchmark sintetis yang sama.

[Bobot XGBoost](step/model.ubj) · [Metrik lengkap](step/metrics.json) · [Prediksi per entitas STEP](step/sample-prediction.json) · [Verifikasi](verification.json)

## Eksperimen GD&T 2D

Kedua model dilatih ulang dari berkas CADsy yang diverifikasi. CADsy berisi 65 part dengan 130 lembar yang dihasilkan penerbit. Kedua lembar untuk part yang sama tetap berada dalam partisi yang sama. Model pertama mengklasifikasi crop yang sudah dilokalisasi. Model kedua membaca kosakata simbol, nilai toleransi, dan satu datum dari bingkai satu baris. [CADsy](https://huggingface.co/datasets/cadsy/cad-technical-drawings/tree/01a38048c5eaf09b777d7929df8e3c8a03e36965) · [Lisensi CADsy](CADSY-LICENSE.txt) · [NIST](https://pages.nist.gov/CAD-PMI-Testing/models.html)

| Pemeriksaan | Hasil |
| --- | ---: |
| Deteksi bingkai pada crop CADsy uji setelah membuang satu crop duplikat | 432/432 klasifikasi benar |
| Semua field cocok pada bingkai CADsy uji | 57/73 |
| Bingkai NIST terdeteksi dari crop sumbu gambar | 6/30 |
| Bingkai NIST terdeteksi setelah penyelarasan manual | 16/30 |
| Simbol dan angka toleransi awal sama pada bingkai satu baris NIST yang diselaraskan | 0/27 |
| Urutan datum cocok ketika dicatat eksplisit pada crop NIST yang diselaraskan | 1/9 |

Uji eksternal menggunakan crop bertanda dari empat lembar NIST. Tiga crop bertingkat semuanya mendapat keluaran kosong. Pengujian kesamaan angka menilai nilai numerik pertama dan mengecualikan modifier serta pelokalan satu lembar penuh. Hasil ini menetapkan status eksperimen untuk GD&T, termasuk untuk membaca A–B–C bertingkat dan mencocokkan fiturnya ke model 3D. Model energi dan keausan menunggu label pengukuran yang sesuai. Belum ada validasi menggunakan pengukuran produksi Kiyometa.

[Model crop](gdt-crops/model.json) · [Metrik crop](gdt-crops/metrics.json) · [Model pembaca field](gdt-fields/model.json) · [Metrik CADsy](gdt-fields/metrics.json) · [Uji field NIST](gdt-fields/nist-fields.json)

## Jalankan prediksi lokal

Buka PowerShell di folder `GreenOS-v02`. Gunakan Python 3.11. Model contoh menghasilkan JSON dengan ID entitas STEP, label, dan status peninjauan untuk setiap muka.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ml/final-alpha/requirements.txt
.\.venv\Scripts\python.exe -B ml/mfcad_alpha.py predict --bundle ml/final-alpha/step --step ml/mfcad-run/sample.step --out reforge-alpha-prediction.json
```

## Ulangi pelatihan dan verifikasi

Simpan dua arsip yang tercantum dalam [manifest dataset](step/manifest.json) sebagai `mfcad-source.zip` dan `uvnet-mfcad.zip`. Jalankan dari `GreenOS-v02` dan gunakan direktori keluaran baru. Fetch CADsy membutuhkan internet untuk mengambil revisi yang dikunci. Prediksi dan fit STEP berjalan lokal.

```powershell
$py = ".\.venv\Scripts\python.exe"
& $py -B ml/mfcad_train.py prepare --archive mfcad-source.zip --split uvnet-mfcad.zip --out mfcad-prepared --workers 8
& $py -B ml/mfcad_alpha.py train --prepared mfcad-prepared --out ml/replay-alpha/step --threads 12
& $py -B ml/gdt_train.py fetch --cache ml/gdt-run/cache/cadsy
& $py -B ml/gdt_train.py train --cache ml/gdt-run/cache/cadsy --out ml/replay-alpha/gdt-crops
& $py -B ml/gdt_fields.py train --cache ml/gdt-run/cache/cadsy --out ml/replay-alpha/gdt-fields
& $py -B ml/verify_alpha.py --bundle ml/replay-alpha --prepared mfcad-prepared --archive mfcad-source.zip
```

Evaluasi model terpilih diulang dari deskriptor yang direkonstruksi dari arsip sumber. Verifikasi memuat ulang bobot dan mencocokkan metrik serta prediksi contoh dengan data berlabel asli. Sebanyak 16 uji Python dan 104 uji aplikasi lulus.
