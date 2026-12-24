# REFORGE AI GreenOS V0.3

## Mulai pitch tanpa instalasi
Ekstrak ZIP ke sebuah folder. Klik dua kali **Buka-GreenOS.html** di Chrome atau Edge dengan akselerasi grafis aktif. File tersebut memuat aplikasi, pustaka dan font lokal. Untuk hosting statis, unggah **isi dist** termasuk folder assets ke direktori yang sama.

## Alur presentasi (sekitar 3 menit)
1. Buka Path studio pada mode CNC milling. Drag model untuk orbit, gulir untuk zoom, klik ikon panah melingkar untuk reset kamera.
2. Klik Compare, lalu Play. Kedua lintasan memakai detik simulasi yang sama. Geser timeline ke akhir untuk melihat jalur optimasi selesai lebih dahulu. Pilih kecepatan hingga 8×.
3. Baca penurunan jarak rapid, selisih waktu siklus dan konsumsi energi per komponen lolos. Grafik memisahkan waktu proses dan perjalanan. Buka ikon pengaturan Monthly outlook lalu ubah tarif atau volume bulanan.
4. Ganti Laser cutting lalu Robotic welding. Mode las menampilkan lintasan ujung torch pada delapan sambungan crossmember–rail pada chassis tangga sintetis sepanjang sekitar 4,2 m untuk konteks sel 6-axis. Gerak sendi, orientasi torch, termal, percepatan, kerf, penghilangan material dan tabrakan belum dimodelkan.
5. Buka Universal Compiler untuk melihat RMIR per baris. Di Edge telemetry, pilih skenario sensor dan tinjau selisih daya terhadap job atau impor rekaman CSV. Circular materials memilih offcut persegi panjang terkecil yang sesuai material, dimensi dan rotasi 90°. [Panduan Physical AI Edge Observer](PHYSICAL-AI-IMPLEMENTATION.md)
6. Klik Export report untuk menyimpan JSON perbandingan job demo yang aktif beserta asumsi. Editor NC hanya untuk inspeksi dan tidak mengubah job demo.

## Dasar kalkulasi
Angka job demo berasal dari **simulasi sintetis**. Edge menandai sumber CSV yang diimpor dan menghitung energi dari sampel valid. Profil controller dan telemetri aktual Kiyometa KK masih menunggu verifikasi pilot.
- Posisi awal dan akhir tetap, dengan retract mengikuti job sintetis. Untuk maksimal 13 operasi independen, optimizer mencari rute travel minimum secara eksak. Job yang lebih besar memakai nearest-neighbor dan 2-opt. Urutan titik dan arah pada setiap operasi dipertahankan.
- Segmen lurus dalam mm. Waktu = panjang / kecepatan konstan (mm/s). Daya proses dan daya travel (kW) konstan sesuai profil di engine.ts. Energi = jumlah daya × durasi detik / 3600.
- Satu job menghasilkan satu kandidat part. kWh per accepted part = kWh/job / fraksi lolos. CO₂e = konsumsi tersebut × faktor emisi input. Faktor, yield dan tarif awal adalah asumsi pitch.
- Penghematan bulanan = selisih kWh/job × jumlah job diluncurkan × tarif. Simple payback = investasi / penghematan bulanan. Model hanya memasukkan biaya listrik.
- Remnant matching memakai stok sintetis tebal 4 mm dan bounding rectangle; tidak melakukan nesting atau pemeriksaan cacat.
- Tidak ada output NC, koneksi controller atau kendali perangkat. Validasi engineering independen, pemeriksaan keselamatan, dan persetujuan operator wajib sebelum aplikasi nyata.

## Subset NC untuk inspeksi
Deklarasikan G21 dan G90 pada baris terpisah sebelum gerak. Setiap baris gerak mulai dengan G0 atau G1 eksplisit, dilanjut kata X/Y/Z yang dipisah spasi. Sumbu yang absen mempertahankan posisi sebelumnya, dimulai pada (0,0,0). G1 pertama memerlukan F positif dalam mm/min, lalu feed bersifat modal. F pada G0 ditolak. Satuan mm absolut, huruf kecil diterima, komentar dimulai dengan titik koma. Batas magnitudo nilai 100000. Instruksi lain, duplikat, arc, siklus, macro dan baris gerak kosong ditolak seluruhnya. RMIR lokal menyimpan nomor baris, jenis gerak, posisi awal/akhir dan feed. Implementasi mandiri; ClearNC tidak digunakan.

## Untuk pengembang
Gunakan Node.js 24, buka terminal di folder ini. Jalankan `npm ci`, lalu `npm run dev` dan buka alamat lokal yang ditampilkan. `npm run build` memeriksa tipe TypeScript, membuat build Vite, dan mengemas demo satu file. `npm run preview` menyajikan folder dist.

## Jadwal Produksi

1. Di Studio Penyiapan, pilih **Simpan kandidat dan jadwalkan**. Kalender membuka formulir dengan geometri, job, jenis proses, dan revisi setup terisi. Untuk menjadwalkan part tanpa setup, buka **Jadwal Produksi → Tambah operasi**.
2. Isi nomor job, part, nama operasi, ID mesin, tanggal, jam mulai dan jam selesai. Untuk meneruskan part dari CNC ke welding, pakai nomor job yang sama dan pilih operasi CNC pada **Setelah operasi dalam job ini**.
3. Gunakan tampilan **Hari** atau **Minggu** dan filter proses untuk melihat alokasi mesin. Klik operasi untuk mengubah jam, memperbarui status, atau membuka kembali revisi setup yang ditautkan. Kalender menolak jam bertumpuk untuk ID mesin yang sama dan memeriksa urutan operasi yang ditautkan.
4. Pada kalender kosong, pilih **Muat contoh jadwal** untuk melihat alur laser, milling, welding, dan lathe. Nama hari mengikuti pilihan ID, EN, atau 日本語.

Jadwal memakai jam setempat di lokasi produksi, dengan satu tanggal per slot. Pecah shift yang melewati tengah malam menjadi dua slot. Status diisi oleh pengguna. Entri dan revisi setup tersimpan pada browser dan alamat aplikasi yang dipakai untuk membuatnya. Build lokal tidak memindahkan jadwal ke alamat Netlify.

## Pustaka
React, Vite, Three.js, React Three Fiber, Drei, Tailwind CSS dan Recharts menggunakan MIT; TypeScript Apache-2.0; ikon Lucide ISC, termasuk ikon turunan Feather MIT. Font DM Sans dan Barlow Condensed memakai SIL Open Font License. Pemberitahuan lisensi dependensi disertakan dalam THIRD-PARTY.txt.

ROI bersih 12 bulan = (12 × penghematan bulanan − investasi) / investasi × 100%. Jika investasi nol, ROI persentase tidak terdefinisi.

Model milling adalah cover gearbox dua dudukan bearing dengan counterbore, rusuk dan flange. Lintasan memperlihatkan finishing pada dua dudukan serta enam lubang baut di elevasi berbeda. Geometri memperlihatkan kondisi benda setelah pemesinan. Klik Travel pada legenda untuk menyembunyikan gerak pindah.

## Pilih geometri
Pada Path studio, pilih mesin lalu pilih Geometry. Pilihan tersimpan per mesin selama sesi. Selain tiga model awal, enam contoh diadaptasi dari geometry_library.json REFORGE Technical Package v1.0: CNC-02, CNC-05, LAS-03, LAS-06, WELD-04 dan WELD-17. Model menunjukkan komponen akhir dan lintasan inspeksi terpilih (kontur lubang, slot atau seam); jumlah operasi bergantung pada geometri. Detail yang tidak ditentukan dalam resep, seperti diameter lingkar baut, adalah asumsi visual demo. Ukuran menggunakan mm.

## Katalog dan indeks KPI
Terdapat 30 pilihan (10 per mesin), termasuk tiga model awal dan 27 adaptasi resep geometri. Contoh kompleks mencakup impeller, heat sink, living hinge, sprocket, tangki heliks dan rangka jari-jari. Lintasan menunjukkan operasi terpilih pada model akhir. Waktu sintetis mengabaikan orientasi, akses pahat dan dinamika. Indeks jarak travel, waktu siklus, dan energi per part lolos dihitung terpisah: 100 × nilai optimasi / nilai asli untuk job yang sama. Nilai 100 berarti sama; nilai 85 berarti penurunan 15%. Ketiga indeks dan nilai fisiknya disertakan dalam ekspor JSON.

## V0.3 · Engineering workspace
Buka Data lab untuk mencari 60 resep, 8 profil mesin/tool, 16 rumus, 12 sumber dataset dan 300 sampel sintetis dari Technical Package v1.0. Pilih Open in Path studio untuk 27 resep yang memiliki adaptasi 3D. Ada tiga model demo tambahan di viewer. Profil vendor adalah referensi; konstanta daya dan kecepatan pada simulasi berasal dari profil demo.
Pada Path studio, geser timeline dan buka Inspect current segment. Verification menghitung ulang kontinuitas, timestamp, jarak travel, dan energi per segmen serta membandingkan gerak proses dengan titik operasi yang diharapkan. Klik Download audit ZIP untuk menyimpan input, profil simulasi, model, dua RMIR, metrik, hasil pemeriksaan dan manifest SHA-256. Cakupan saat ini adalah model gerak linier pada kecepatan konstan; ketidakpastian belum dikalibrasi.
Untuk memperbarui registri, jalankan python import_reference.py diikuti path direktori paket lalu build ulang. Import memeriksa SHA-256 terhadap manifest yang disediakan. Sumber asli dan program generator tidak diubah. Tautan datasheet dan dataset mengarah ke sumber eksternal. Isi registri merupakan snapshot paket.

## Skenario konsumabel las TIG
Pilih Robotic welding. Panel Welding consumables membandingkan argon (L), filler (g), dan ekuivalen elektroda tungsten per job, lalu mengalikan selisih dengan volume bulanan. Argon memakai gabungan durasi arc dan jendela pre-flow/post-flow, ditambah asumsi purge ekstra pada sebagian waktu travel yang belum terhitung. Harga dan input sintetis dapat diubah. Filler mengikuti panjang las dan tungsten mengikuti waktu arc, sehingga keduanya tetap sama saat optimizer hanya mengubah urutan. Monthly outlook dan laporan menggabungkan selisih biaya listrik dan konsumabel. Model menggunakan asumsi demo, bukan pembacaan meter, rekomendasi setelan las, atau parameter WPS.

## CNC Lathe
Pilih CNC lathe dan salah satu dari enam profil benda putar. Level Easy: straight pin dan chamfered collar. Intermediate: stepped shaft dan tapered spindle. Complex: grooved hydraulic spool dan radiused shoulder mandrel. X adalah radius dan Z adalah posisi aksial. Viewer memakai bentuk jadi, chuck berputar ilustratif, dan lintasan finishing luar yang disederhanakan. Compare memakai pengurutan ulang bagian yang independen di model demo; pengukuran waktu, travel, dan energi mengikuti lintasan. Machining allowance, material removal, setting spindle, akses pahat dan tabrakan belum divalidasi.
## Setup Studio · MVP V 2.0

1. Buka **Buka-GreenOS.html** lalu pilih **Setup Studio** di menu. Pada situs publik gunakan alamat dengan akhiran `?view=setup`.
2. Pilih proses dan salah satu dari dua geometri demo. Pilih workpiece atau fixture lewat dropdown atau scene, lalu ubah posisinya dengan gizmo atau kolom koordinat. Gunakan **Baseline** dan **Candidate** untuk membandingkan dari sudut kamera yang sama.
3. Jalankan **Auto Position**. Periksa kandidat alternatif, perbandingan KPI, urutan setup, dan constraint. Pada laser, garis hijau putus-putus menunjukkan persegi panjang sisa terbesar sebelum kerf.
4. Gunakan **Export JSON** untuk menyimpan snapshot atau **Print setup sheet** untuk mencetak ke PDF dari dialog browser. **Send to Path AI** membawa koordinat mesin, batas fixture, peta kontak, dan revisi setup yang aktif ke Path Studio untuk review.

Buka [laporan implementasi](SETUP-STUDIO-IMPLEMENTATION.md) untuk rumus, kontrak, hasil uji, batas model dan changelog. Gunakan `npm test` untuk uji numerik. Setelah build, gunakan `npm run test:setup` dan `npm run test:regression` untuk uji Edge dengan Playwright.

## CNC Studio Rev. B

Buka **CNC Studio**, pilih stock dan strategi, lalu jalankan playback. Gunakan **Baseline** dan **Optimized** untuk membandingkan hasil pada operasi yang sama. Lihat [laporan Rev. B](CNC-STUDIO-REV-B.md), [registry dataset](cnc-datasets.json), dan [pipeline offline](ml/README.md). Untuk uji browser, jalankan `npm run test:cnc`.

## Design Studio · Rev A

1. Ekstrak paket, buka **Buka-GreenOS.html** di Edge atau Chrome, lalu pilih **Design Studio**. Mulai dengan **DI-01** dan klik **Load benchmark**. Gunakan **Fit page** untuk melihat lembar lengkap. Klik catatan diameter pada gambar atau lubang pada model untuk melihat pasangan yang disorot.
2. Isi **Reviewer name** dan **Project authority**. Uji setiap catatan dengan **Confirm selected links** dan **Approve requirement**. Jika Conflict queue kosong, klik **Approve design snapshot**.
3. Isi profil, fixture, material, bukti, dan kemampuan yang telah ditinjau untuk menyusun rencana review CNC. Kirim konteks ke Setup Studio, Path Studio, atau Resource AI. Untuk mendemokan penolakan, muat **DI-48** atau **DI-32**. DI-48 memblokir diameter yang bertentangan. DI-32 menampilkan seam sintetis dan gate WPS.
4. Untuk berkas sendiri, pilih **PDF / DXF** dan **STEP / STL**. PDF hingga 120 halaman dipindai otomatis setelah upload. Pada **GD&T Otomatis**, klik hasil untuk membuka halaman, melihat simbol, nilai toleransi, urutan datum, dan menyorot kandidat muka STEP. Gunakan **Selaraskan tampak ortografis** untuk membedakan fitur yang berulang dan **Tambahkan ke tinjauan** untuk menyimpan hasil sebagai draft. Gunakan **Export design JSON** atau **Export review report** sebelum menutup atau mengosongkan sesi.

Design Studio membaca teks PDF dan menjalankan OCR lokal pada halaman hasil scan. **GD&T Otomatis** menampilkan toleransi, zona, dan urutan datum dari tiap tingkat pada frame horizontal dengan satu sel simbol bersama. Buka **Teks OCR di halaman ini** untuk melihat potongan teks scan dan lokasinya pada gambar. Bagian frame yang belum bisa dibaca tetap ditandai untuk tinjauan.

Untuk mencoba, unggah [PDF blok mesin DI-51](design-fixtures/independent-verification/DI-51-composite-position.pdf) atau [PDF hasil scan](design-fixtures/independent-verification/DI-51-composite-position-raster.pdf), lalu unggah [DI-51.step](design-fixtures/DI-51.step). Pilih tingkat pada frame **Posisi**. Padanan STEP menggunakan dimensi nominal yang terpisah dari toleransi atau koordinat tampak yang diselaraskan. Sorotan kumpulan bore berulang menunjukkan kandidat untuk diperiksa. Gunakan **Gambar kotak** untuk bukti manual. STEP/STP menyediakan muka B-rep dan STL menyediakan mesh untuk tinjauan.

Pada bagian **NIST FTC-08** di Design Studio, pilih **Muat PDF asli + STEP** atau **Muat sampel OCR + STEP**. Tunggu pemindaian, lalu pilih A, B, atau C di panel **Muka datum** untuk melihat kotak sumber dan mengarahkan kamera ke muka STEP yang tersambung. Aset FTC-08 berasal dari benchmark publik NIST. Versi OCR menggunakan raster 300 dpi dari halaman pertama PDF asli. [Berkas sampel dan hasil yang diharapkan](design-fixtures/nist-datums/README.md)

[Sampel unggah CTC-03](design-fixtures/nist-ctc03/README.md) menguji dua muka per datum pada drawing publik lain. [Catatan riset datum](DATUM-RESEARCH.md) menjelaskan relasi AP242, perbedaan satuan pada pasangan file, dan pengujian muka bore yang terbagi.

Folder `dist` siap disajikan dari static hosting dengan route `?view=design&lang=en`. Aplikasi menyimpan berkas di memori sesi dan menjalankan parser di browser. Arsip build mencakup pemberitahuan lisensi CAD dan PDF. Design Studio memakai label rekayasa berbahasa Inggris. Lihat [laporan implementasi](DESIGN-STUDIO-IMPLEMENTATION.md) dan [registri dataset](design-datasets.json).

Di **Benchmark case → Complex GD&T studies**, pilih **DI-51** blok mesin, **DI-52** cylinder head, atau **DI-45** rangka las. Setelah memuat kasus, buka **Sheet 2 · GD&T and datums**. Klik teks requirement untuk menyorot face model dan melihat urutan datum pada inspector. **Download PDF** dan **Download STEP** menyimpan pasangan sintetis untuk diperiksa di luar aplikasi.

## Manufacturing Review · P0

Di Design Studio, muat **DI-01** atau **DI-12** dan setujui persyaratan serta snapshot. Pilih **Use synthetic CAPP inputs** pada bagian Process plan, lalu **Send review to Manufacturing Review**. Gunakan **Baseline** dan **Candidate** untuk melihat replay stok, waktu, listrik, dan pemeriksaan dari event yang sama. Pilih **Obstructed envelope** untuk melihat alasan penolakan. **Export manufacturing review** menyimpan rencana, dependensi, event, dan biaya listrik siklus berdasarkan tarif Path Studio. [Bukti pengujian CAPP](docs/handover/W02_CAPP.md) · [Rekonsiliasi event dan biaya](docs/handover/W03_PHYSICS_ECONOMICS.md)

## Layar muat dan bahasa

Layar pembuka menggunakan logo REFORGE yang disediakan dan indikator progres selama aplikasi dimuat. Pilih **ID**, **EN**, atau **日本語** dari sisi kanan atas. Untuk membuka mode Indonesia langsung, tambahkan `?lang=id` pada URL. Preferensi terakhir digunakan jika URL tidak menentukan bahasa. UI Bahasa Indonesia memakai IDR. Isi drawing/PDF, perintah NC, kode teknis, dan rekaman sumber tetap tersedia dalam format aslinya.

Jalankan `npm run test:locale` setelah build untuk menguji layar pembuka, label pada 11 tab, pergantian bahasa, dan persistensi pilihan.

Setelah `npm ci`, gunakan `npm test`, `npm run build`, dan `npm run test:design`. Uji browser memerlukan Microsoft Edge. Jalankan `npm run test:design -- --static` untuk memeriksa isi `dist` di origin HTTPS terisolasi. Untuk membuka pratinjau biasa, jalankan `npm run preview` lalu tambahkan `?view=design&lang=en` pada alamat yang ditampilkan.
