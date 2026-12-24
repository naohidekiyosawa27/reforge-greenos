# CURRENT_STATE — REFORGE AI

Audit 20 Desember 2026 WIB · Week 01, Session A · [Bukti dan handover](../handover/W01_SESSION_A.md)

**Keputusan audit** — Lanjut ke sprint core dengan target **Alpha 15 Januari 2027**. Pertahankan alur Design Studio → Manufacturing Review yang sudah bekerja, lalu perkuat kontrak dan pembuktian per job. Scope minimum adalah satu alur CNC berbasis kasus yang didukung dengan review manusia, simulasi, dan ekspor bukti.

## Baseline yang diuji

| Subjek | Observasi audit |
| --- | --- |
| Source | GitHub `main` menunjuk `4931ea61cc2c52a0f963d42a832c45e0f593beb4`. Audit juga memuat 14 file perubahan Schedule Planner dari checkout pengguna, termasuk delapan file belum terlacak di Git. |
| Produk | GreenOS merupakan aplikasi React/TypeScript dengan Vite, Three.js, worker browser, dan distribusi statis serta HTML offline. `package.json` bernomor 0.3.0. Label UI MVP V 2.0 dan target REFORGE AI v1.0 Alpha adalah penamaan yang berbeda. |
| Server | Konfigurasi Netlify menyajikan `dist`. Pencarian source dan konfigurasi belum menemukan API produk, database, sinkronisasi tim, atau pipeline GitHub Actions. |
| Verifikasi | Build Node 24 selesai. **101 uji JavaScript lulus**. Uji browser lulus untuk penjadwalan, setup, CNC, alur persetujuan Design → Manufacturing Review, dan datum FTC-08 PDF asli serta raster. 11 uji Python dan 5 uji GD&T lulus dengan runtime Python alternatif. |
| Workstation | Dell G16 7630, i9-13900HX, 31,69 GiB RAM terdeteksi, RTX 4070 Laptop 8.188 MiB. Aider 0.86.2 melalui Ollama 0.40.25 menghasilkan respons smoke test dengan Qwen2.5-Coder 7B. Ollama melaporkan 100% GPU dan 5,0 GB untuk model yang sedang dimuat. |
| Data pilot | Profil controller, log meter, hasil inspeksi fisik, dan protokol pilot yang disetujui belum tersedia pada baseline. Hasil model angka energi, hasil fixture, dan ROI demo berbasis asumsi. |

## Cakupan yang tersedia

| Modul | Status dan fungsi yang dapat dipakai | Batas dan keputusan Alpha |
| --- | --- | --- |
| Design Intelligence | Impor PDF/DXF dan STEP/STL, OCR subset GD&T, tinjauan requirement, relasi datum B-rep AP242 tertentu, serta snapshot yang disetujui. | Pakai ulang alur review dan kasus yang didukung. Manufacturing Review memakai pasangan DI-01/DI-12 yang dikunci hash. Evaluasi AAGNet, eDOCr2, UV-Net, dan CadQuery per domain. |
| Intelligent CAPP | Aturan dan dependensi menghasilkan operasi CNC terbatas dari snapshot, dengan pencarian kandidat beam. | Perluas fixture uji dan ketertelusuran aturan. Knowledge graph umum dan solver lintas mesin ada di roadmap. |
| Nesting dan Circular | Remnant persegi panjang terkecil yang muat, fixture layout, dan contoh kontur laser. | Tampilkan sebagai pencocokan sisa pelat. Nesting banyak part memerlukan pemeriksa bentuk, margin, rotasi, dan overlap tersendiri. |
| Universal Compiler | Parser dasar di Path/Compiler, parser RMIR lebih kaya di CNC Studio. | Dua cakupan input perlu didokumentasikan dan diuji terhadap kontrak simulasi. Controller adapter dan translasi produksi belum dibuktikan. |
| Path AI dan CNC Studio | Optimasi deterministik operasi independen, penjadwalan berpresedensi pada studi CNC, simulasi ATC dan Z-map, pemeriksaan kontak fixture pada volume model. | Pakai ulang lintasan yang terbukti. Simulasi lingkup model belum memberi clearance menyeluruh untuk mesin, holder, maupun robot. |
| Setup AI dan Physics | Pencarian pose dengan batas, kontak fixture sintetis, model waktu/energi, elastisitas analitis sederhana, dan referensi gas/las. | Pertahankan sebagai kalkulasi dan simulasi. SmartFixture, FEA, kalibrasi gaya/termal, dan PhysicsNeMo masuk riset berjenjang. |
| Resource dan Economic Intelligence | Evaluasi energi, konsumabel dan skenario biaya/payback. Kalender lokal menautkan revisi setup, waktu, dan satu operasi pendahulu, serta menolak bentrok mesin. | Satukan definisi batas energi, mata uang, dan denominator part lolos. Kalender bergantung pada browser. FJSP, telemetri aktual, dan jadwal bersama belum terintegrasi. |
| Quality AI | Pemeriksaan geometrik sempit, review GD&T, dan penolakan bila input/gate tidak didukung. | Pertahankan keputusan review. Prediksi cacat, hasil Cpk produksi, serta inspeksi berlabel masih agenda validasi. |
| Physical AI dan Edge | Replay daya tersinkron dengan job, model kondisi beban dari sampel sintetis, impor telemetri CSV, pendeteksian deviasi dan gap, serta ekspor bukti. | Adapter Edge baca-saja, commissioning per mesin, dan validasi fisik masuk fase VI. Lihat [kontrak Edge Observer](../../PHYSICAL-AI-IMPLEMENTATION.md). |

## Model riset dan aplikasi

- **Terukur pada benchmark offline.** MFCAD planar mencatat macro-F1 97,421% pada 69.411 muka uji dari 3.094 model sintetis. Pembaca field GD&T mencatat 57 dari 73 frame Cadsy secara exact match. Detektor frame NIST menemukan 6 dari 30 frame dengan crop biasa dan 16 dari 30 dengan pelurusan manual. Retrieval NIST mencatat 3 dari 3 dalam pool uji kecil dan menyamai pembanding IoU. Audit ini memeriksa artefak dan uji bantu. Pelatihan ulang berada di luar sesi ini. [Dokumentasi model dan benchmark](../../ml/README.md)
- **Teruji pada aplikasi.** Runtime memakai OCR, geometri, aturan deterministik, dan physics model. Manifest membedakan artefak riset dari feature model, energy residual dan wear/RUL yang belum dilatih untuk runtime. [Status model](../../ml/model-status.json)
- **Belum diukur di lapangan.** Pembacaan GD&T umum, penghematan energi aktual, kualitas las dan ROI pelanggan memerlukan bukti dari part, prosedur inspeksi, dan data pilot yang sesuai. [Manufaktur P0](../../MANUFACTURING-REVIEW-IMPLEMENTATION.md)

Lanjut ke [arsitektur target](TARGET_ARCHITECTURE.md), [audit repository dan dependensi](../research/REPOSITORY_AUDIT.md), dan [roadmap](../ROADMAP.md).
