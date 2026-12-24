# TARGET_ARCHITECTURE — REFORGE AI

Turunan dari **ROURGE — AI Agent Development Master Plan** dan keputusan percepatan Alpha. Struktur dan perilaku GreenOS saat ini menjadi titik masuk. Pembagian paket berikut adalah batas antarmodul yang dapat diperkenalkan bertahap lewat adapter.

## Alur pengembangan

```mermaid
flowchart TD
    A["MVP REFORGE yang ada"] --> B["Repository audit dan baseline uji"]
    B --> C{"Kesiapan modul"}
    C -->|"Reusable"| D["Pertahankan modul dan kontrak teruji"]
    C -->|"Belum lengkap"| E["Implementasi kritis sesuai scope Alpha"]
    D --> F["Integrasi Design, CAPP, Universal, Path, Physics, dan Economics"]
    E --> F
    F --> G{"Gerbang verifikasi dan review manusia"}
    G -->|"Gagal"| H["Debug, perbaiki, atau keluarkan fitur dari rilis"]
    H --> F
    G -->|"Lulus"| I["Alpha 15 Januari 2027"]
    I --> J["Advanced Scientific Intelligence"]
    J --> K["Physical AI dan Edge"]
    K --> L{"Validasi pilot industri"}
    L -->|"Perlu bukti"| K
    L -->|"Disetujui"| M["Commercial Beta"]
```

## Jalur kerja Alpha

1. **Intake & review.** Design Studio membaca gambar dan model, menyimpan unit, revisi, hash sumber, requirement serta asal bukti. Review manusia menyetujui `ApprovedSnapshot` dan mengesahkan `DesignHandoff`. Perubahan bukti atau requirement membuat persetujuan lama kedaluwarsa. [Design contracts](../../designContracts.ts)
2. **Plan & setup.** Manufacturing Review membentuk `ProcessPlan` dengan dependensi dan alasan aturan dari snapshot yang didukung. Setup Studio menyediakan revisi fixture dan referensi material. Kasus yang belum memiliki bukti bentuk atau proses menunggu review. Kalender memakai nomor job dan setup yang sama melalui tautan yang dapat ditelusuri. [Planner](../../manufacturingEngine.ts) · [Setup](../../setupEngine.ts) · [Schedule](../../schedule.ts)
3. **Compile & simulate.** Satukan keluaran parser pada kontrak RMIR bernama versi dengan adapter per cakupan. Pertahankan kerangka koordinat, unit, konteks tool, sumber blok, dan kejadian proses. Mesin lintasan menerima input yang lolos validasi. Kandidat diuji terhadap aturan dependensi, lintasan referensi, dan batas fixture model sebelum disajikan. [Parser dasar](../../engine.ts) · [Parser CNC](../../cncRmir.ts)
4. **Evidence & economics.** Rekam waktu, energi, konsumabel, material dan kuantitas part dengan satu batas job. Ringkas selisih data baseline vs kandidat dengan asumsi yang terlihat. Tautkan ekspor ke snapshot, versi algoritma, hasil uji, dan status persetujuan. Angka yang inputnya hilang berstatus belum diketahui. [Model CNC](../../cncPhysics.ts) · [Resource AI](../../ResourceAI.tsx)
5. **Orkestrasi.** Untuk Alpha, bungkus jalur review yang ada dalam kontrak TypeScript terversi. UI, worker, dan ekspor memanggil aturan yang sama. Backend dan API tetap bagian Fase IV. Endpoint pertama hanya layak dirilis setelah re-run, persistensi, penanganan kegagalan, dan kontrol akses lulus. Jalur lokal yang lolos bisa digunakan untuk Alpha apabila layanan belum siap.

## Kontrak yang dipertahankan dan yang akan diperkuat

| Batas | Ada sekarang | Target kontrak |
| --- | --- | --- |
| Design → CAPP | `ApprovedSnapshot`, `DesignHandoff`, `ProcessPlan` | `jobId`, ID sumber dan revisi, persetujuan, unit, dan rujukan face/feature konsisten. Persetujuan lama ditolak setelah perubahan input. |
| Setup / material → rencana | `Setup`, `SetupTransfer`, referensi proses dari beberapa modul | Peta eksplisit antara `weld` dan `welding`, peran mesin/profile, stok, kandidat fixture, batas model, dan ketersediaan. Matching remnant dan rencana nesting dicatat sebagai jenis hasil berbeda. |
| Compiler → optimizer | Baris `parseNC`, rekam `parseCncRmir`, motion internal | RMIR dengan versi skema, mesin/dialek yang dinyatakan, modal state, satuan internal mm, origin, tool, feed, arc, dan hasil diagnostik per baris. Instruksi di luar subset ditolak. |
| Simulator → Resource / Economics | `JobEvent`, rangkuman CNC, laporan Path dan Resource | Satu identitas run, waktu detik, daya kW, energi kWh, hasil accepted count, mata uang dan asumsi eksplisit. Sumber nilai dicatat sebagai input, hitung model, atau pengukuran. |
| Backend → job dan audit | Penyimpanan lokal untuk kalender/setup, ekspor browser | API versioned untuk lihat/review/run job dengan izin akses, audit event, dan antrean yang bisa diulang. Binari besar dan data pilot hanya pada penyimpanan berizin. |
| Edge → observasi | Replay sintetis dari job, estimasi kondisi beban, dan import CSV berisi ID mesin, waktu relatif, unit, dan kualitas pembacaan. | Adapter MTConnect/Edge baca-saja mengirim observasi, ID sesi dan kesehatan perangkat. Kalibrasi terikat profil mesin, proses, dan sesi lapangan yang terpisah. |

Masing-masing batas mempunyai uji kontrak untuk sukses, input tidak didukung, revisi tidak sinkron, dan input yang hilang. Import lama tetap dilayani melalui adapter sampai ada migrasi tervalidasi. Lokasi sekarang dapat bertahan pada root repo selama perubahan kontrak berlangsung.

## Enam fase master plan

| Fase | Baseline reusable | Lintasan implementasi dan riset |
| --- | --- | --- |
| I · Foundation & Design Intelligence | Design Studio, OCCT/PDF.js/Tesseract.js, NIST dan model offline | CadQuery untuk fixture data terkontrol. AAGNet/UV-Net sebagai pembanding fitur STEP. eDOCr2 sebagai pembanding OCR. Semua proposal model membawa ID sumber dan bisa ditolak reviewer. |
| II · Intelligent CAPP & Nesting | Aturan proses, beam DAG, data Circular dan fixture | Knowledge Graph dan rencana proses. OR-Tools untuk baseline optimasi terbatas. GFPack++ untuk eksperimen packing setelah lolos audit hak distribusi dan benchmark geometri. |
| III · Universal Compiler & Path AI | Parser, optimizer deterministik, simulasi CNC | RMIR versi dan pengujian kesetaraan. Referensi LinuxCNC untuk semantik subset, CAMotics sebagai pembanding simulasi 3-axis offline. |
| IV · Integrated MVP | GreenOS, Manufacturing Review, report dan kalender | Backend/API secara bertahap, jalur job terlacak, Economic Intelligence dan evaluasi kasus pilot. |
| V · Advanced Scientific Intelligence | Fixture search, termal/gaya analitis, Resource AI, jadwal | SmartFixture dan FEA dengan kasus berlabel, PhysicsNeMo untuk surrogate yang lulus benchmark, OR-Tools/FJSP untuk kapasitas dan energi. |
| VI · Physical AI & Industrial Validation | Replay Edge dan skenario las | Tesseract Robotics/MoveIt 2 dalam simulasi, penelitian WeldFusionNet, MTConnect/Edge read-only, protokol pilot dan penerimaan industri. |

## Fungsi objektif dan verifikasi teknik

Gunakan opsi multiobjektif dari lampiran tambahan setelah jalur deterministik lulus. Pertama saring kandidat terhadap kendala keras yang didukung, termasuk presedensi, batas mesin, toleransi dan geometri. Di antara kandidat feasible, bandingkan waktu, energi, biaya, setup dan risiko proses yang terdefinisi. Skor tertimbang menggunakan nilai dan bobot yang terdokumentasi. Pakai normalisasi terhadap baseline yang positif dengan satuan dan batas sama. Nilai yang belum tersedia dilaporkan terpisah, dengan tujuan terkait ditahan hingga input terpenuhi.

Untuk nesting, ukur utilisasi sebagai jumlah luas neto part yang sama dibagi luas sheet tersedia. Nilai remnant yang layak pakai, panjang cutting/travel, dan kerf dicatat terpisah dengan bentuk serta allowance yang dinyatakan. Pemeriksa mandiri memvalidasi containment, jarak antarpart, rotasi yang diizinkan dan tumpang tindih. Deformasi termal ditambahkan setelah ada model dan uji pembanding yang layak.

Untuk Path AI, ukur waktu gerak menggunakan profil yang dinyatakan. Jarak pendek tidak menjamin siklus pendek. Batas kecepatan, percepatan dan jerk perlu dibuktikan sebelum klaim mesin tertentu. Untuk physics-residual learning, residual adalah hasil ukur dikurangi prediksi analitis. Pembelajaran dimulai setelah ada pengukuran per job yang cocok dan holdout terpisah dari data latih. Model analitis tetap titik pembanding.

## Verifikasi dan persetujuan

Gunakan fixture versi tetap, kasus positif dan negatif, serta replay independen untuk memeriksa invariannya. Bandingkan baseline dan kandidat dengan input, batas proses, unit, dan definisi kualitas yang sama. Pisahkan hasil sintetis, benchmark publik, dan pengukuran pilot. Klaim ketelitian menyebut domain, jumlah kasus, metode, toleransi, serta kegagalan.

Mid/late-phase solver dan integrasi fisik perlu benchmark, hak data dan model, dan penerimaan engineering tersendiri. Rilis Alpha hanya mengeluarkan hasil untuk review teknis. Operator fasilitas dan reviewer teknik berwenang menyetujui penggunaan fisik. [Audit repository dan lisensi](../research/REPOSITORY_AUDIT.md) · [Gerbang dan jadwal rilis](../ROADMAP.md)
