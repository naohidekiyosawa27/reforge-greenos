# REFORGE GreenOS · Design Studio Rev A

Basis implementasi adalah REFORGE Design Intelligence Implementation, Rev A, 3 Desember 2026. Design Studio menambah route `?view=design` pada aplikasi GreenOS yang sama. Build menyediakan `Buka-GreenOS.html` untuk demo tanpa instalasi dan isi `dist` untuk static hosting. Build dan berkas lampiran MVP terdahulu dipertahankan sebagai paket tersendiri. Data dari PDF spesifikasi pengguna dan berkas produksi tidak dibundel.

## Pembacaan GD&T dan penyorotan STEP

Desain yang diunggah dapat dipasangkan melalui **PDF / DXF** dan **STEP / STL**. Pemindaian GD&T dimulai otomatis setelah impor PDF, dengan batas 12 MB, 120 halaman, dan 50.000 segmen teks asli. PDF.js membaca teks asli. Tesseract.js memproses halaman tanpa teks asli dan sel yang didukung. Mesin OCR, data bahasa Inggris, dan gambar yang diproses berada di browser. Build statis mengambil aset OCR dari origin aplikasi. Build HTML offline membundelnya ke dalam file.

Pembaca komposit mendeteksi batas sel horizontal yang berbagi satu sel simbol. Setiap tingkat menyimpan zona, toleransi, modifier yang terbaca, dan urutan datum sendiri. Pengenalan bentuk membantu membaca simbol posisi, profil permukaan, dan tanda diameter yang digambar sebagai garis. Model gambar Cadsy membantu pada subset simbol dan sel yang didukung. Dua frame yang masing-masing memiliki sel simbol diperlakukan sebagai pembacaan terpisah. Hasil OCR bergantung pada kualitas dan orientasi scan. Sel yang gagal dibaca ditandai untuk ditinjau.

Setiap tingkat komposit menggunakan bukti leader dan kandidat fitur yang sama. Dinding bore silindris pada STEP dapat ditampilkan sebagai kandidat meski berada di bawah counterbore. Pemrosesan komposit mencatat isi frame untuk tinjauan padanan fitur. Evaluasi zona toleransi komposit dan konformansi ukuran bagian berada di luar cakupan.

Pasangan verifikasi sintetis DI-51 dan petunjuknya tersedia di [design-fixtures/independent-verification](../design-fixtures/independent-verification/README.md). Jalankan `npm run test:design-composite` sesudah build untuk membandingkan tiga baris dan empat muka STEP pada PDF vektor serta PDF hasil scan yang dipasangkan ulang ke STEP yang sama.

### Muka datum AP242

Worker raster mencari sel datum tersendiri dan menyelaraskan sel miring sebelum OCR. Tautan STEP mengikuti `DATUM`, `DATUM_FEATURE`, relasi shape aspect, dan `GEOMETRIC_ITEM_SPECIFIC_USAGE` sampai ke muka `ADVANCED_FACE`. Pemeriksaan permukaan dan verteks batas menentukan padanan unik di hasil tessellation Open Cascade. Untuk subset ini, satu solid dapat memiliki muka planar dan silindris yang dikenali. Hasil yang ambigu, datum target yang tidak didukung, dan file tanpa tautan PMI disajikan sebagai belum cocok. Panel dan ekspor JSON mencatat sumber bukti, label, ID muka STEP, serta ID muka viewer. Kamera mengikuti arah muka saat pengguna memilih datum. Pada muka silindris, sorotan menunjukkan permukaan yang membentuk datum dari sumbunya.

Jalankan `npm run test:design-datums` sesudah build untuk menguji PDF asli empat halaman dan salinan raster 300 dpi halaman pertama terhadap STEP AP242 FTC-08. Tes browser membandingkan lokasi tiga kotak sumber, tiga tautan topologi, dan warna muka dalam hasil render. Pengujian ini mencakup A, B, dan C pada benchmark FTC-08. [Sumber dan referensi geometri](../design-fixtures/nist-datums/README.md)

CTC-03 memperluas pengujian ke `ITEM_IDENTIFIED_REPRESENTATION_USAGE` dengan beberapa muka per datum, satuan yang diambil dari konteks geometri, dan bore yang dibagi ke dua muka silindris. Tes `npm run test:design-datum-research` memeriksa PDF asli, raster, serta kontrol AP203 geometri saja. [Catatan riset dan hasil](DATUM-RESEARCH.md)

Padanan CAD memakai nominal diameter yang terpisah dari nilai toleransi, satuan yang diketahui, dan kandidat geometri impor. Kandidat ganda dapat ditinjau pada model. Registrasi ortografis mengaitkan dua pusat fitur CAD dengan titik yang ditandai pada lembar. Ujung leader vektor yang terdeteksi secara unik atau titik yang ditandai memberi posisi tambahan. Semua tautan otomatis disimpan dengan status menunggu konfirmasi jika hasilnya ditambahkan ke register. Ekspor JSON mencatat kandidat, sumber posisi, dan keputusan reviewer. Lihat [sumber model pembaca gambar](../ml/README.md#2d-gdt-recognition-from-drawing-crops).

`npm run test:design-gdt` memeriksa impor PDF/STEP, nilai dan datum, ambiguitas diameter berulang, sorotan muka, serta gate konfirmasi. `npm test` memeriksa kasus geometri dan parser.

## Cakupan yang berfungsi

| Alur | Implementasi |
| --- | --- |
| Intake | PDF.js mengekstrak teks vektor dan bbox per halaman. PDF visual dapat di-zoom, digeser, dan diberi kotak manual. DXF ASCII mendukung LINE, ARC, CIRCLE, LWPOLYLINE tanpa bulge, dan TEXT sederhana dalam XY. Layer tetap mengikuti nama sumber. INSERT tidak diekspansi dan dicatat sebagai blok tak terselesaikan. |
| CAD | OCCT 7.6.1 melalui occt-import-js 0.0.23 membaca STEP di worker WASM. Three.js menampilkan kelompok segitiga yang menunjuk ke face ID sumber, hierarki impor, bounding box, orbit, isolasi komponen, section, dan tautan dua arah gambar–CAD. STL adalah mesh murni dan harus menyatakan mm atau inch saat impor. |
| Review | Kontrak TypeScript versi 1 menyimpan SHA-256, revisi, identitas, unit, transformasi, sumber bukti, nominal dan deviasi, referensi datum, modifier, metode asosiasi, dan riwayat review. Angka yang belum diketahui disimpan sebagai `null`. Bukti, otoritas, konflik, dan persetujuan individual menjadi gate snapshot. Edit membatalkan snapshot dan konteks yang telah dikirim. |
| Feature graph | Aturan deterministik menggunakan face group dan geometri tessellation dari OCCT. Kandidat upload mencakup lubang vertikal inward, pembeda through/blind dengan batas bawah dan cap, pocket persegi, slot lurus, serta kandidat datum planar. Face yang tidak cocok dipertahankan sebagai `unknown`. Chamfer dapat diberikan manual. Ukuran upload adalah estimasi tessellation yang memerlukan konfirmasi. Pada fixture sintetis, nilai analitik FreeCAD yang diperiksa dipasangkan ke face yang cocok. |
| Rencana proses | DAG review CNC 3-axis menyusun kandidat dari feature yang sudah disetujui, mencantumkan tool ID dan pemeriksaan, dan memeriksa prasyarat, akses, rentang toleransi, serta input bukti mesin, material, dan fixture. Nilai itu merupakan deklarasi reviewer. Laser ditahan sampai kontur tertutup, ketebalan, dan process window tersedia. Preview las DI-32 memakai dua titik sambungan dari edge CAD dan gate WPS. |
| Handoff | JSON versi 1 membawa snapshot, face/requirement IDs, bounds, DAG, dan blocker ke panel review Setup Studio, Path Studio, dan Resource AI. Job aktif pada tiap modul tetap independen dari konteks desain. Resource AI menunggu data gerak sebelum menghitung energi. |
| Eksport | JSON dan Markdown mencatat hash sumber, unit, versi model, asumsi, status dan audit persetujuan. JSON juga menyimpan evidence, hierarchy, dan face ranges. Machine program, feed, spindle, dan energi berbasis desain tetap kosong. |

### Data dan benchmark

Tujuh pasangan PDF/STEP sintetis dalam set verifikasi awal tetap tersedia. DI-01 adalah pelat empat lubang, DI-03 stepped shaft, DI-12 pocket block, DI-22 drafted cavity, dan DI-32 sambungan las T. DI-15 dan DI-48 memakai geometri bore D20, masing-masing dengan gambar D20 dan D25. `design-fixtures/expected.json` menyimpan pemetaan, bounds, nilai analitik, dan SHA-256 per berkas. Kedua hash dicek oleh aplikasi saat memuat fixture. Generator menjalankan pemeriksaan geometri, volume analitik, dan round-trip STEP di FreeCAD. Pemeriksaan ini bersifat numerik dan belum melibatkan validasi metrologi atau reviewer industri independen.

`src/design/design-datasets.json` mencatat akses, versi, lisensi, split bila tersedia, status artefak, dan penggunaan data. Referensi NIST merupakan calon conformance suite. MFCAD++ tercatat sebagai calon sumber label face dan MFCAD-VLM tercatat sebagai akses terbatas. Tidak ada model terlatih, unggahan ke cloud, atau hasil akurasi/data produksi Kiyometa KK dalam rilis ini.

### Perhitungan dan batas geometri

Satuan panjang internal mm, konversi inch 25,4, sudut requirement eksplisit dalam derajat. Interval ukuran memakai nominal + deviasi bawah/atas. Posisi 2D memakai diameter zona 2 × hypot(dx,dy). MMC internal menambahkan D terukur − batas ukuran bawah hanya ketika modifier eksplisit dan ukuran berada dalam interval. Contoh coplanar menghitung rentang proyeksi pada satu normal yang diketahui. Itu hanya pengujian ketebalan dengan normal tetap. Proyeksi ortografik fixture diuji dari transformasi referensi. Ketidakpastian dan Cpk tersedia sebagai kalkulasi inti dengan pemeriksaan domain, tanpa profil variasi atau kalibrasi pilot.

Kernel browser memaparkan hierarki impor dan triangulasi muka. Importir melaporkan subset hubungan datum semantik dan jumlah token PMI. Grafis PMI, PMI semantik umum, transformasi per instance independen, validasi topologi umum, pembacaan FCF penuh, minimum-zone flatness umum, dan kontrol mesin berada di luar subset ini. Analisis akses CAM, defleksi, multi-axis, dan tabrakan menyeluruh belum divalidasi.

### Isolasi sumber

Berkas masuk melalui allowlist ekstensi dan tanda tangan format dengan batas PDF/STEP/STL 12 MB, DXF 5 MB, PDF 120 halaman, CAD 160 mesh dan 220.000 segitiga. Parser dijalankan di worker lokal, dapat dibatalkan, dan memiliki batas waktu. Aksi dan anotasi PDF aktif dinonaktifkan di viewer. Referensi STEP eksternal umum ditolak. Parser bekerja dengan berkas yang dipilih. Clear mengosongkan state aplikasi, berkas yang dimuat, dan konteks handoff. Salinan sumber yang sudah tersimpan di perangkat serta laporan yang sudah diunduh dikelola pengguna.

Untuk hosting statis, `_headers` mengatur pembatasan koneksi ke origin hosting dan sumber blob/data yang digunakan oleh worker lokal. Build OCCT/Emscripten ini memerlukan evaluasi binding saat worker diinisialisasi. PDF.js memakai mode tanpa evaluasi JavaScript dan viewer tidak meneruskan instruksi dari dokumen.

## Pemeriksaan penerimaan

| ID | Status | Bukti |
| --- | --- | --- |
| A01 | PASS | PDF vektor menghasilkan bukti dengan bbox. PDF raster memunculkan status OCR dan menerima crop manual. |
| A02 | PASS | STEP DI-01 menghasilkan B-rep bertessellation 100 × 70 × 10 mm dan sepuluh kelompok face. |
| A03 | SUBSET | FTC-08 menyediakan pemeriksaan label A/B/C dan padanan muka AP242. Konformansi PMI umum berada di luar cakupan pengujian. |
| A04 | PASS | Unit DXF kosong menahan approval. STL membutuhkan pilihan unit di intake. |
| A05 | PASS | Satu inch menghasilkan 25,4 mm dalam geometri dan unit sumber dipertahankan. |
| A06 | PASS | Konflik D25 pada gambar dengan D20 pada CAD terlihat dan memblokir persetujuan. |
| A07 | PASS | Gambar C dan CAD D memblokir. Koreksi mencatat bukti review dan mengulang gate. |
| A08 | PASS | 20,000–20,021 mm menerima batas atas dan menolak 20,022 mm. |
| A09 | PASS | Δx 0,025 dan Δy 0,015 menghasilkan 0,05831 mm, lolos terhadap 0,10 dan gagal terhadap 0,05. |
| A10 | PASS | Bonus internal eksplisit 0,015 menghasilkan 0,065 mm. Tanpa modifier, batas tetap 0,050 mm. |
| A11 | SKIPPED | Solver minimum-zone belum tersedia. Uji subset flatness dengan normal Z tetap menghasilkan 0,000 mm pada sampel coplanar. |
| A12 | PASS | Asosiasi ambigu dan bentuk FCF unsupported tetap tertahan sampai review. |
| A13 | PASS | Snapshot dibekukan. Mengubah requirement menyebabkan snapshot dan handoff lama tidak dapat digunakan. |
| A14 | PASS | Requirement pada gambar menyorot kelompok face. Pilihan face dan daftar feature menyorot kembali bukti gambar. |
| A15 | PASS | DAG menolak reaming sebelum drilling, dependensi hilang, dan node duplikat. |
| A16 | PASS | Sambungan las DI-32 tanpa WPS tetap berstatus blocked. |
| A17 | PASS | DWG dan STEP dengan signature salah menghasilkan diagnostik. |
| A18 | PASS | Tes Setup, CNC, serta smoke modul lama lulus di Edge, termasuk playback, compiler rejection, Edge telemetry, dan remnant. |
| A19 | PASS | Skenario browser tidak membuat permintaan off-origin dan Clear menonaktifkan ekspor proyek. |
| A20 | PASS | JSON dan Markdown memuat provenance, unit, asumsi dan status. |

Baseline sebelum perubahan adalah 48 uji numerik lulus. Setelah perubahan, 61 lulus, termasuk 13 uji Design Studio. Skenario browser lulus dari file offline dan dari build statis dengan header produksi pada origin HTTPS terisolasi. Skenario menguji ketujuh pasangan, tiga handoff, upload file asli, tampilan 390 px, dan halaman desktop. Mode HTTPS terisolasi menghindari penambahan skrip oleh perangkat lunak antivirus pada HTTP lokal selama pengujian. Fitur P1–P5 menunggu implementasi dan validasi terpisah.

## Migrasi dan changelog

### Tiga studi GD&T kompleks

Design Studio memakai palet hitam, charcoal, dan silver yang sama dengan workspace utama. Dropdown **Complex GD&T studies** memuat **DI-51** blok mesin empat silinder (bore, counterbore, bolt pattern dan crank recess), **DI-52** cylinder head (valve-axis bores, ruang bakar dan cam cover rails), dan **DI-45** chassis las (RHS rails, crossmembers, gussets dan mounting pads). Registri kini berisi 52 entri dengan 10 pasangan siap pakai.

Masing-masing pasangan mempunyai PDF dua lembar dan STEP yang dapat diunduh. Tampak PDF dihasilkan dari B-rep menggunakan FreeCAD TechDraw. Lembar kedua menampilkan feature control frames, batas ukuran, dan legenda datum A/B/C. Klik teks requirement untuk menyorot kelompok face terkait. Kontrol perpendicularity, parallelism, dan surface profile disimpan sebagai persyaratan inspeksi. Model dan toleransi adalah bahan review sintetis tanpa hasil pengukuran GD&T.

Generator `design-fixtures/generate_complex.py` memeriksa validitas solid, ukuran envelope, jumlah solid, dan volume pada STEP round-trip. Korelasi face, teks, dan datum di browser menggunakan `design-fixtures/expected-complex.json`. Referensi istilah GD&T mengikuti [ASME Y14.5](https://www.asme.org/codes-standards/find-codes-standards/dimensioning-and-tolerancing).

Verifikasi pembaruan mencakup 62 uji numerik dan suite Edge pada build statis. Suite memeriksa kesepuluh pasangan, semua face binding dan bukti lembar kedua untuk tiga studi baru, perpindahan dari isolasi satu part ke seluruh rangka, dan kecocokan SHA-256 unduhan PDF/STEP.

Tidak ada migrasi penyimpanan atau perubahan backend. Static hosting memerlukan folder `dist` lengkap. Demo offline cukup dengan file `Buka-GreenOS.html`; pilih **Design Studio** dari menu. Node 24 diperlukan untuk membangun ulang. FreeCAD hanya diperlukan untuk membuat ulang pasangan sintetis dengan `design-fixtures/generate.py`. Perubahan mencakup route Design Studio, parser lokal, viewer gambar dan CAD, registri dan gate review, paket handoff, benchmark sintetis, serta ekspor. Vite memperingatkan ukuran bundle karena WASM, worker, dan font disertakan untuk mendukung demo offline.
