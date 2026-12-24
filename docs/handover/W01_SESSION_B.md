# Week 01 · Session B · Universal Compiler, Path AI, dan Nesting

**Status 22 Desember 2026 WIB.** Pekerjaan ini menyiapkan slot 23–27 Desember pada worktree terisolasi audit/w01-session-a. Target Integrated Alpha tetap **15 Januari 2027**, dengan final acceptance oleh Product Owner dan reviewer engineering. [Roadmap](../ROADMAP.md) · [Baseline Session A](W01_SESSION_A.md)

## 23–24 Desember · Universal Compiler

Dua adapter RMIR v1 diuji terhadap interpreter LinuxCNC rs274 offline dengan semua offset nol dan tabel tool sintetis. Korpus versi 2 berisi **24 program sintetis yang didukung**. Sepuluh di antaranya dijalankan pada dua adapter. Setelah koreksi, **34/34 pemeriksaan kesetaraan** lulus. Uji internal terpisah meluluskan **14/14 kontrol penolakan**, empat resep lintasan, dan satu perhitungan energi analitis. [Fixture dan perintah reproduksi](../../benchmarks/alpha/README.md) · [Hasil awal](../../benchmarks/alpha/linuxcnc-before.json) · [Hasil setelah koreksi](../../benchmarks/alpha/linuxcnc-after.json)

Satu kasus awal menghasilkan **2.540 mm/menit** di GreenOS saat LinuxCNC menghasilkan **100 mm/menit**. Parser lanjutan kini menghitung F dengan satuan yang berlaku sebelum blok G20/G21, lalu menerapkan satuan baru pada koordinat blok. Feed modal yang sudah dinormalisasi tetap sama saat blok berikutnya hanya mengganti satuan. Deklarasi satuan pertama harus berada di blok sebelum F pertama agar preview tidak bergantung pada kondisi awal controller. Uji browser memeriksa penolakan ini, serta endpoint dan feed yang diunduh lewat RMIR. [Urutan eksekusi LinuxCNC](https://linuxcnc.org/docs/2.9/html/gcode/overview.html#sec:order-of-execution) · [Parser](../../cncRmir.ts)

Trace dasar diperiksa untuk jenis dan urutan gerak, koordinat awal/akhir, serta feed. Trace lanjutan juga mencakup tool terpilih, setpoint spindle, dan busur IJK pada tiga bidang termasuk heliks. Ekspor RMIR memakai frame preview. Replay CAMotics dan kompatibilitas controller memerlukan pengujian tersendiri.

## 25–27 Desember · Path AI

Path Studio menggunakan pencarian deterministik eksak untuk paling banyak **13 operasi independen** dengan lintasan internal, arah, posisi awal/akhir, dan lift yang tetap. Job lebih besar memakai nearest-neighbor dan 2-opt. Pembanding terpisah menghitung jarak minimum pada cakupan yang sama. Semua angka berasal dari 37 job sintetis aplikasi. Waktu menggunakan profil gerak demo. [Hasil sebelum upgrade](../../benchmarks/alpha/path-catalog-baseline.json) · [Hasil setelah upgrade](../../benchmarks/alpha/path-catalog-results.json)

| Pemeriksaan | Hasil |
| --- | ---: |
| Cocok dengan jarak minimum dalam cakupan eksak | 35/35, sebelumnya 30/35 |
| Job di atas batas pencarian eksak | 2 |
| Non-cutting turun ≥15% dari rute asli | 23/37 |
| Waktu siklus estimasi turun ≥5% dari rute asli | 22/37 |
| Memenuhi kedua target | 22/37 |
| Rata-rata penurunan jarak dan waktu dari rute asli | 23,24% dan 8,39% |
| Rentang penurunan jarak dan waktu | 0–53,92% dan 0–25,10% |
| Jarak sama atau memburuk dari rute asli | 9 sama, 0 memburuk |

Lima job membaik dibanding optimizer sebelumnya. LAT-06 memberi selisih terbesar pada perbandingan tersebut dengan **426,20 → 334,20 mm**. Verifikasi menguji 37 job untuk kelengkapan operasi, geometri operasi, kontinuitas, titik kembali, dan rekonsiliasi metrik.

## 25–27 Desember · Nesting

Replay CP-SAT dan pemeriksa geometri mengulang **6 fixture sintetis** dengan hasil identik dengan snapshot terdahulu. Lima fixture memuat luas yang sama seperti first-fit. Pada poligon cekung, luas termuat meningkat dari **25 menjadi 70 mm²**, atau utilisasi lembar bruto **20,7% menjadi 57,9%**. UI Circular Materials menampilkan rekaman ini dan mengunduh bukti benchmark. Uji Edge memeriksa gambar, pilihan part, unduhan, dan tampilan mobile. Solver dibatasi pada grid, rotasi, dan aturan jarak fixture. [Fixture, batas geometri, dan hasil lengkap](../../benchmarks/alpha/CORE_RESEARCH.md)

Replay pembanding Ruckig juga menghasilkan keluaran identik dengan snapshot. Ketiga profil analitis satu sumbu cocok dengan Ruckig. Model waktu dan energi yang dipakai Path Studio mengikuti profil sintetis aplikasi. [Hasil Ruckig](../../benchmarks/alpha/motion/reference-results.json)

## 28–30 Desember · Masukan untuk Design Intelligence

Uji berikutnya memakai pipeline PDF/STEP dan model Alpha yang sudah ada. Gunakan pasangan STEP berlabel untuk mengukur lubang silindris dan fitur pocket berprofil melengkung pada holdout terpisah. Uji ulang GD&T bertingkat, datum A/B/C, dan perilaku saat bukti pasangan kurang. Laporan perlu menyimpan versi model, kelas fitur, hak data, split per part, serta hasil referensi manusia.

| Sumber kandidat | Temuan saat audit |
| --- | --- |
| MFCAD++ · Queen’s University Belfast | Metadata lisensi CC BY 4.0 terverifikasi. Berkas pada endpoint yang dicoba mengembalikan HTTP 403. [Repositori universitas](https://pure.qub.ac.uk/en/datasets/mfcad-dataset-dataset-for-paper-hierarchical-cadnet-learning-from/) · [DataCite](https://api.datacite.org/dois/10.17034/d1fec5a0-8c10-4630-b02e-b92dc81df823) |
| Dataset fitur pemesinan Victoria Miles · Durham | Arsip berlabel CC BY 4.0. Sambungan terputus saat transfer. [Repositori Durham](https://collections.durham.ac.uk/files/r26q182k16s) |

Keduanya tercatat sebagai kandidat riset. Training geometri melengkung dan pengukuran holdout dari arsip tersebut masih tertunda.

## Status kandidat

- Build produksi, **107 uji otomatis**, benchmark Alpha dan Path, serta uji browser offline dan Nesting lulus di worktree.
- Buka-GreenOS.html adalah build lokal. Dist berisi build web. Publikasi dan penetapan kandidat rilis berada pada gerbang review berikutnya.
- Alokasi master plan memakai cadangan cloud mingguan 5%. Komputasi benchmark sesi ini berjalan lokal.
