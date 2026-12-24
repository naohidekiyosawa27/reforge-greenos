# Baseline dan pemetaan benchmark Alpha

Baseline dibekukan pada 22 Desember 2026 sebelum adapter ekspor RMIR ditambahkan. Source berada pada `4931ea61cc2c52a0f963d42a832c45e0f593beb4` dengan overlay Schedule Planner dari Week 01. Laporan menyimpan hash fixture dan source yang dihitung oleh runner. [Snapshot hasil](reference-results.json) · [Handover Week 01](../../docs/handover/W01_SESSION_A.md)

## Menjalankan ulang

Dari checkout REFORGE dengan Node 24 dan dependensi package-lock yang sudah tersedia:

```powershell
npm run benchmark:alpha
npm run benchmark:path
npm test
npm run build
```

Runner mencetak JSON dan keluar dengan kode gagal apabila pemeriksaan gagal. Fixture v1 yang dibekukan memuat **20 program dukungan**, dengan 30 pemeriksaan konversi dan 13 penolakan. Fixture v2 menambah kasus bidang G18, perubahan unit, dan penolakan F sebelum deklarasi unit. Hasil terbaru mencakup **34 pemeriksaan konversi, 14 pemeriksaan penolakan, empat resep lintasan, dan satu kasus kWh analitis**. Posisi dan feed analitis memakai toleransi absolut `1e-8`. Ekspektasi arc memakai pusat, arah, sweep bertanda dan panjang heliks analitis.

Path baseline memakai resep tetap Milling, Lathe, Laser dan Welding. Verifikasi mengulang pengecekan geometri operasi, kontinuitas waktu, jarak travel serta kWh dengan laju dan daya profil sintetis. Hasil mendukung regresi perangkat lunak pada domain tersebut. Pembanding eksternal, controller produksi, dan pengukuran pilot memerlukan data dan pengujian tersendiri.

## Universal Compiler

Pilih **Universal Compiler → Export RMIR preview**. Mode dasar dan lanjutan menghasilkan satu kontrak `reforge.rmir.nc-preview` versi 1. Dokumen JSON memuat sumber teks asli UTF-8 dan SHA-256, profil parser, frame preview, koordinat dalam mm, feed dalam mm/menit, state tool/spindle setpoint yang terbaca, serta metadata arc jika ada. Sumber yang ditolak menonaktifkan ekspor. State linear/arc tetap `UNKNOWN` untuk membedakan jenis gerak dari aktivitas pemotongan. Profil mesin dan transformasi ke mesin dibuat kosong sampai ada bukti valid. Kontrak ini mencakup tahap intake simulasi RMIR. Kontrak job lengkap, operasi manufaktur, constraints fisik, dan persetujuan tetap mengikuti arsitektur target.

Build dan **104 uji proyek** lulus, termasuk tiga uji adapter. Uji Edge desktop pada build statis dan HTML offline memverifikasi unduhan kedua mode, penolakan input dan konversi inci. Aider/Ollama lokal mengusulkan kasus inch, incremental, dan rejection. Contoh output model memasukkan G21 pada contoh inci, menghilangkan modal motion, dan memakai gerak linear pada kontrol canned-cycle. Fixture akhir dikoreksi menjadi G20, G1 eksplisit, dan G81, kemudian diperiksa terhadap ekspektasi analitis.

### Pembanding LinuxCNC offline

Jalankan `npm run benchmark:linuxcnc` dari Linux dengan `rs274` pada PATH atau tetapkan `REFORGE_RS274_BIN` ke binari interpreter. Di Windows, runner memakai WSL dan memerlukan `REFORGE_RS274_WSL_PREFIX` berisi path Linux ke direktori `usr` dari hasil ekstraksi LinuxCNC, dengan pustaka runtime Python 3.11 dan Boost.Python 3.11 pada prefix yang sama. `REFORGE_RS274_WSL_DISTRO` dapat mengganti distro default Ubuntu-24.04. `REFORGE_RS274_REFERENCE` mencatat versi paket yang diuji. Runner menolak hasil yang menyimpang dan menambah M2 hanya pada salinan fixture yang dikirim ke interpreter pembanding.

Replay acuan memakai Debian Bookworm `linuxcnc-uspace 2.9.0~pre1+git20230208.f1270d6ed7-1+deb12u2 amd64`, SHA-256 `6163f483df1c626a186bcf722b2e03115c0ad116a3a8411b311071cc3d52176c`. Dependensi yang diekstrak ialah `libboost-python1.74.0_1.74.0+ds1-21`, `libpython3.11`, `libpython3.11-minimal` dan `libpython3.11-stdlib` pada versi Python `3.11.2-6+deb12u8`. LinuxCNC dipakai sebagai alat uji eksternal. Trace kanonik mencetak empat desimal pada satuan aktif, sehingga pembanding jarak dan feed memakai toleransi 0,0013 mm dan 0,0013 mm/menit. Hasil setelah perbaikan ialah **34/34 pemeriksaan** pada 24 program, dengan offset nol. [Paket Debian](https://packages.debian.org/bookworm/linuxcnc-uspace) · [Manual rs274](https://linuxcnc.org/docs/2.9/html/man/man1/rs274.1.html) · [Hasil](linuxcnc-after.json)

Untuk replay CAMotics selanjutnya, mulai dengan fixture `linear-feed`, `coordinate-retention`, dan `xy-quarter-ccw` pada frame origin nol. Ketiganya sudah menyimpan input dan endpoint referensi yang sama. Tambahkan `inch-position-and-feed` untuk menguji normalisasi satuan. Bandingkan event dengan ekspektasi versi 2 dan catat fitur yang berbeda atau tidak didukung sebelum menambah kasus. Replay ini direncanakan untuk simulasi offline. [Fixture](nc-fixtures.json)

### Benchmark katalog Path

`npm run benchmark:path` membandingkan 37 job Milling, Lathe, Laser, dan Welding dengan input yang sama sebelum dan sesudah optimasi. Benchmark gagal bila ada perubahan isi operasi, jarak memburuk, atau jadwal yang memenuhi cakupan eksak tidak mencapai minimum pembanding. [Hasil sebelum upgrade](path-catalog-baseline.json) · [Hasil setelah upgrade](path-catalog-results.json) · [Handover Session B](../../docs/handover/W01_SESSION_B.md)

## Benchmark berikutnya per alur

| Domain | Dataset dan pembanding | Gerbang sebelum adopsi |
| --- | --- | --- |
| Design Intelligence | NIST FTC-08 dan CTC-03 asli/raster, kontrol AP203, split CADsy dan MFCAD per part. OCCT/PDF.js dan OCR saat ini menjadi baseline. | Periksa provenance dan hak data/bobot. Laporkan field exact match, tautan muka benar, macro-F1 per domain, serta abstention. Jalankan holdout yang belum dipakai untuk tuning. |
| CAPP dan graph proses | DI-01/DI-12 dan kasus siklus, presedensi salah, feature tak didukung dan kapasitas tidak feasible. Bandingkan graph sekarang dengan OR-Tools pada masalah kecil yang cocok. | Semua rencana yang diterima memenuhi aturan keras. Rekam rule provenance, status solver dan rencana infeasible. Evaluasi biaya, waktu, setup dan risiko hanya pada kandidat feasible. |
| Nesting | Bekukan poligon sintetis dengan lubang, orientasi terkunci, jarak dan margin, serta beberapa input infeasible. Gunakan penempatan deterministik sederhana dan ranking baseline. | Pengecek independen untuk containment, tumpang tindih, kerf dan spacing. Samakan part dan stock saat membandingkan utilisasi. Audit izin solver dan aset upstream sebelum pemakaian. |
| Universal & Path | Korpus lokal ini, lalu referensi semantik LinuxCNC/CAMotics pada subset bersama, dan pembanding Ruckig untuk fixture waktu gerak dengan limit yang diketahui. | Rekonsiliasi endpoint, unit, feed, arc dan urutan operasi. Semantik yang diterima harus cocok pada domain uji. Laporkan bounds, waktu, status dan kasus yang memburuk. |
| Physics dan Economics | Persamaan analitis untuk kWh, waktu, stock dan yield. Uji residual hanya setelah prediksi analitis dipasangkan dengan pengukuran dan split per job/mesin. | Ukur error baseline dan kandidat beserta domain, ukuran sampel dan ketidakpastian. Nilai yang hilang tetap terlihat. Review engineering diperlukan sebelum memakai hasil tervalidasi di luar domain uji. |
| Physical AI dan Edge | Replay observasi sintetis, lalu log berizin dengan unit, timestamp, profil mesin dan acceptance QC. Simulasi robot menggunakan model sel yang dipastikan. | Verifikasi pemetaan sensor, missing/late record, dan safety review fasilitas sebelum uji fisik. Pembacaan telemetri lebih dulu. |

Cadangan cloud mingguan tetap 5% menurut ketetapan master plan. Riwayat penggunaan akun berada di luar benchmark lokal. [Audit adopsi dan metadata upstream](../../docs/research/ALPHA_UPSTREAM_AUDIT.md)
