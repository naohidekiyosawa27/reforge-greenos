# ROADMAP — REFORGE AI · Integrated Alpha

**Target 15 Januari 2027 WIB.** Waktu rilis tetap. Pada final acceptance, keluarkan fitur yang belum punya bukti memadai dari scope rilis. Pertahankan enam fase dan kelanjutan riset untuk rilis berikut. Penetapan jadwal Beta mengikuti bukti laboratorium, kesiapan pilot, dan penerimaan engineering.

## Percepatan 21 Desember–15 Januari

| Periode | Fokus dan keputusan repo | Luaran yang dapat diverifikasi | Pemilik |
| --- | --- | --- | --- |
| 21–22 Des | Audit, baseline Hybrid AI, worktree, dan CI minimum. Bekukan fixture dan kontrak antarmodul. | Audit ini sebagai masukan Session B. Snapshot yang direview, uji build bersih dan daftar acceptance tersimpan bersama commit kandidat. | A01, A07, A08 |
| 23–24 Des | Universal Compiler. Pertahankan dua parser sebagai adapter. Bandingkan subset terhadap dokumentasi LinuxCNC, siapkan fixture untuk CAMotics. Lark dievaluasi hanya untuk kebutuhan grammar yang terukur. | RMIR versi 1, matriks cakupan, unit/modal state, dan kontrol negatif untuk instruksi unsupported. | A06, A08 |
| 25–27 Des | Path dan Nesting. Uji baseline non-cutting dan pencocokan remnant. Buat pembanding pola nesting kecil. Ruckig, libnest2d dan GFPack++ masuk evaluasi bersyarat. | Perbandingan rute pada input sama, pemeriksaan independen layout untuk geometri yang didukung, serta laporan area dan batas model. Jika nesting belum lolos, tampilkan Circular dengan fungsi remnant yang sudah teruji. | A05, A06, A08 |
| 28–30 Des | Design Intelligence. Pakai OCCT, PDF.js, Tesseract.js, approval manusia, dan fixture NIST. Benchmark AAGNet/eDOCr2 secara terpisah bila environment dan aset siap. | Hasil known-case dengan face/feature ID, source hash, unit, kontrol mismatch dan abstention. | A03, A05, A08 |
| 31 Des–3 Jan | Intelligent CAPP. Pakai DAG/rule/beam yang ada. OR-Tools dan NetworkX merupakan pembanding calon, dijalankan jika menghasilkan bukti tambahan yang diperlukan. | Rencana DI-01/DI-12 tervalidasi, aturan terlacak, urutan sah, dan penolakan dependensi tidak feasible. | A05, A08 |
| 4–7 Jan | Fisika analitis dan Economic Intelligence. Samakan batas kejadian/job, unit energi, input yield dan asumsi biaya. Pertimbangkan SciPy sebagai pembanding. | Rekonsiliasi waktu, kWh, material dan biaya dari ekspor. Tidak ada residual XGBoost yang masuk scope sebelum data terukur dan holdout tersedia. | A04, A10, A08 |
| 8–10 Jan | Integrasikan alur vertikal, kunci scope release candidate. Gunakan kontrak lokal yang baru dan penempatan API secara bertahap. | Satu versi demo yang bisa diulang dari review desain melalui rencana, simulasi dan laporan. Kalender/setup tetap teruji. | A01, A07, A08 |
| 11–14 Jan | Regression, verifikasi ilmiah, bukti lisensi dan rollback. | Re-run browser, cross-check metode, matriks kasus, catatan pengecualian dan paket rilis. | A08, A02, A01 |
| **15 Jan** | **Final acceptance** oleh PO dan reviewer. | **REFORGE AI v1.0 Alpha** untuk alur yang lulus. Apabila gate inti gagal, versi demo terverifikasi dipertahankan dan status Alpha diumumkan sesuai hasil review. | PO, A01, A08 |

## Gerbang kelulusan Alpha

Bukti untuk slot 23–27 Desember tersedia di [handover Week 01 Session B](handover/W01_SESSION_B.md), termasuk hasil Universal Compiler, Path AI, dan Nesting.

Bukti untuk slot 28–30 Desember tersedia di [handover Week 02 Design Intelligence](handover/W02_DESIGN_INTELLIGENCE.md), termasuk replay PDF–STEP, kontrol keamanan pasangan, dan benchmark model fitur melengkung offline.

Bukti untuk slot 31 Desember–3 Januari tersedia di [handover Week 02 CAPP](handover/W02_CAPP.md), termasuk keterlacakan operasi dan hasil pembanding CP-SAT.

Bukti untuk slot 4–7 Januari tersedia di [rekonsiliasi fisika dan ekonomi](handover/W03_PHYSICS_ECONOMICS.md), termasuk hitung ulang dari event dan asumsi yang diekspor.

Bukti untuk slot 8–10 Januari dan 11–14 Januari tersedia di [integrasi DI‑01](handover/W03_INTEGRATED_ALPHA.md) dan [berkas final acceptance](handover/W04_FINAL_ACCEPTANCE.md).

- **G1 · Reproduksi.** Build dan suite wajib lulus dari commit dan lockfile release candidate. Jalankan Design/Manufacturing Review, Setup, CNC, Schedule, kontrol geometry-only, dan distribusi statis. Artefak build dapat direproduksi dan ditautkan ke sumber.
- **G2 · Approval dan semantik.** Satu studi CNC diulang dari input sumber sampai laporan. Semua program yang diterima pada suite RMIR mempertahankan unit, state, geometri, tool dan urutan yang disepakati. Uji negatif meliputi instruksi unsupported, revisi stale, geometri mismatch dan batas input.
- **G3 · Kendala dan sains.** Semua kandidat yang ditampilkan sebagai feasible lulus pemeriksaan independen untuk hard constraints dalam model yang dinyatakan. Perhitungan numerik memakai fixture dan toleransi yang dicatat sebelum pengujian. Dampak lintasan tetap ditampilkan bila penghematan kecil atau terjadi regresi.
- **G4 · Bukti dan publikasi.** Ekspor memuat versi, asumsi, sumber, metrik sebelum/sesudah, alasan penolakan dan nilai yang belum diketahui. Verifikasi notice dan batas penggunaan. PO dan reviewer menyetujui demo sebelum rilis. Penggunaan fisik mengikuti gerbang terpisah.

## KPI awal dari master plan

| Domain | Target dan denominator yang dicatat | Waktu keputusan |
| --- | --- | --- |
| Universal | Konversi ≥18/20 program di korpus dukungan dan 100% kesetaraan semantik atas program yang diterima. Kontrol unsupported gagal tertutup. | Alpha untuk subset rilis. |
| CAPP dan Design | ≥90% rencana valid pada korpus yang dibekukan, 100% kandidat yang diterima mematuhi presedensi. Design model ≥90% macro-F1 dan pembacaan field kritis ≥95% pada domain uji yang didefinisikan. | Alpha melaporkan aturan/akurasi benchmark yang memang diuji. Target model diputuskan setelah holdout representatif. |
| Nesting | Utilisasi lebih baik dari baseline pada korpus tetap, tanpa pelanggaran minimum spacing, containment, kerf atau orientasi yang ditetapkan. Laporkan hasil tiap kasus. | Gate pelepasan fitur nesting. Circular tetap terpisah. |
| Path | Target ≥15% penurunan non-cutting travel dan ≥5% waktu siklus untuk kasus yang ditetapkan, pada kondisi yang sama. Lapor rata-rata, rentang dan kasus yang tidak membaik. | Target performa, bukan dasar untuk menyembunyikan hasil. |
| Setup, Resource dan Quality | Target deformasi ≥10% lebih rendah, makespan ≥5% lebih rendah, macro-F1 quality ≥90% pada data held-out. | Fase V–VI dengan baseline laboratorium atau pilot yang sesuai. |
| Energy, Economic dan Software QA | Target MAPE energi ≤10% di domain terukur dengan aturan denominator yang ditetapkan. Manfaat bersih positif menjadi hipotesis pilot dan coverage core ≥80% menjadi target setelah instrumentasi. | Kemajuan Alpha melaporkan kalkulasi dan jumlah uji. Akurasi energi, ROI pelanggan dan coverage tidak disimpulkan dari jumlah uji. |

## Backlog 12 minggu

| Minggu | Periode | Luaran dengan syarat selesai |
| --- | --- | --- |
| W01 | 21–27 Des | Fase I dan percepatan III. Bekukan snapshot serta kontrak, dokumentasikan matriks lisensi/kasus, jalankan unit dan browser dari build bersih. |
| W02 | 28 Des–3 Jan | Fase I–II. Dua handoff CNC yang valid, satu kontrol abstain untuk mismatch atau PMI tanpa relasi, aturan CAPP dapat ditelusuri. |
| W03 | 4–10 Jan | Fase III–IV. Satu run end-to-end dapat direplay dan hasil waktu/energi/biaya cocok dengan kalkulasi dari ekspor. |
| W04 | 11–17 Jan | Fase IV. Final acceptance 15 Jan. Simpan commit dan bukti release candidate, atau catat pengecualian dan status rilis yang diputuskan. |
| W05 | 18–24 Jan | Keraskan schema job, setup dan history. Uji migrasi data lokal serta satu konflik penyuntingan/reservasi. Putuskan jalur backend. |
| W06 | 25–31 Jan | Fase II. Geometri nesting lebih lengkap. Bandingkan baseline dan kandidat pada lembar tetap dan jalankan independent geometry checks. |
| W07 | 1–7 Feb | Fase II. Bekukan knowledge graph versi pertama dan adapter CP-SAT bersyarat. Uji DAG valid, infeasible dan constraint mesin. |
| W08 | 8–14 Feb | Fase III. Tambah kasus per dialek yang didokumentasikan. Tulis hasil differential replay terhadap referensi offline. |
| W09 | 15–21 Feb | Fase III dan V. Bandingkan model lintasan. Mulai fixture/load-case analitis/FEA dan benchmark data tetap jika lisensi dan lingkungan siap. |
| W10 | 22–28 Feb | Fase V. POC FJSP dan rekonsiliasi jam mesin/energi. Nilai solver pada fixture kecil dengan batas shift, setup, dan dependensi. |
| W11 | 1–7 Mar | Fase V–VI. Validasi telemetri read-only simulasi/recorded. Periksa izin pilot, alat ukur, controller dan sumber data QC. |
| W12 | 8–14 Mar | Fase VI. Review kesiapan eksperimen, keamanan, kualitas data dan laporan. Tetapkan jadwal Beta berdasarkan bukti yang tersedia, termasuk keputusan scope Edge. |

Mulai **16 Januari–Februari**, jalur Advanced Scientific Intelligence mencakup SmartFixture, FEA, physics-residual learning dan PhysicsNeMo hanya setelah baseline dan izin siap. **Maret dan seterusnya**, Physical AI dan Edge mencakup simulasi robot, WeldFusionNet penelitian, MTConnect dan pilot baca-saja. Tanggal Beta diputuskan setelah persyaratan profil, kualitas telemetri dan penerimaan pilot terpenuhi.

## Pembagian Hybrid AI

| Agent | Peran dan platform | Luaran |
| --- | --- | --- |
| A01 | Chief Architect · ChatGPT/Codex | ADR, kontrak inti, releasability |
| A02 | Research Scientist · ChatGPT | Audit sumber, lisensi dan reproducibility |
| A03 | AI/ML Engineer · Codex + RTX 4070 | Benchmark, manifest, evaluasi domain |
| A04 | Computational Physicist · ChatGPT + numerical solvers | Model analitis, referensi numerik dan toleransi |
| A05 | Manufacturing Engineer · Codex | Aturan proses, fixture, nesting, asumsi produksi |
| A06 | Compiler Engineer · Codex | RMIR, parser, uji kesetaraan |
| A07 | Full-Stack Engineer · Qwen Coder 7B + Aider | Adapter, UI, API dan integrasi per domain |
| A08 | QA & Validation · Local AI + Codex | Suite, checklist bukti dan gate |
| A09 | Knowledge Intelligence · BGE-M3 + local RAG | Penelusuran dokumen berizin dan kutipan sumber |
| A10 | Economic Intelligence · Local AI + Python | Laporan biaya, asumsi, sensitivitas dan nilai yang dapat diuji |

Pemilik produk ROURGE bertindak sebagai CEO, Product Owner, dan final engineering reviewer. Sepuluh peran adalah pembagian tanggung jawab. Cloud menggunakan Plus atau skenario Pro $100 dari keputusan pengguna, dengan konsumsi yang dipantau pada akun aktual. Alokasi internal mingguan memakai **maksimal 95%** untuk pekerjaan terjadwal dan **5%** untuk perbaikan kritis. Pembagian awal 35% core coding, 25% uji/debug, 15% arsitektur, 10% integrasi, 5% riset, 5% dokumentasi. Catat penggunaan aktual dan kurangi scope atau pindahkan pekerjaan rutin ke lokal bila mendekati reserve.

Kerjakan per modul dalam worktree terisolasi. Simpan hasil uji dan handover tiap sesi. Gunakan model lokal untuk perubahan kecil dan pengujian dengan reviewer. Model ruang lingkup besar dilibatkan pada kontrak, bukti, dan review. GitHub `main` menerima perubahan setelah review manusia dan gate lulus. [Audit dan status lingkungan](handover/W01_SESSION_A.md)
