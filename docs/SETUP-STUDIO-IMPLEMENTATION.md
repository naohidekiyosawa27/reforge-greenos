# REFORGE GreenOS · Setup Studio P0

Spesifikasi acuan adalah *REFORGE Setup AI Technical Implementation Brief*, Rev A, 3 Desember 2026. Implementasi ini memperluas aplikasi V 2.0 dengan perencanaan penempatan benda kerja dan fixture. Profil, stok, inventaris, dan geometri demo bersifat sintetis. Durasi kegiatan, daya, kecepatan, dan biaya adalah asumsi. Hasil kandidat, clearance, luas sisa, dan skenario biaya dihitung dari masukan tersebut. Belum ada pengukuran industri yang divalidasi.

## Hasil demo dengan seed 42

| Demo acuan | Dievaluasi | Lolos pemeriksaan geometri | Sebelum → sesudah |
|---|---:|---:|---|
| CNC 160 × 100 × 12 mm | 980 | 165 | Akses 2/3 → 3/3 operasi. Clearance envelope 0 → 56,11 mm. |
| Laser 300 × 200 mm, enam profil | 40 | 40 | Persegi panjang sisa terbesar 25.800 → 46.800 mm². Utilisasi tetap 16,77%. |
| Las rangka 300 × 180 mm | 980 | 136 | Akses 2/4 → 4/4 seam pada model proxy. Clearance envelope 0 → 55 mm. |

Durasi model setup tetap 325 s untuk CNC, 255 s untuk laser dan 280 s untuk las pada masing-masing pasangan. Penataan ulang dalam ketiga contoh mempertahankan jumlah kegiatan. Angka pelepasan kapasitas baru berubah bila asumsi kegiatan atau jumlah komponen berubah. Las mempertahankan panjang seam dan waktu arc dalam model. Penggunaan filler dan tungsten tetap sama, dan argon berubah hanya jika jendela aliran gas berubah.

## Metode dan persamaan

- Transformasi kaku memakai quaternion ternormalisasi untuk menghasilkan p_B = R·p_W + t. Ruang engineering XYZ menggunakan mm dan Z ke atas. Orbit, gizmo, angka inspector, pemeriksaan, dan laporan memakai pose yang sama.
- Pencarian terbatas mengevaluasi empat rotasi sudut siku terhadap orientasi awal, lima offset XY, dan sampai 49 slot untuk fixture aktif pertama yang dapat dipindah, atau dua layout laser. Komponen lain tetap di posisi semula pada tiap run. Seed menggeser urutan evaluasi slot dan memutus seri. Urutan skor leksikografis adalah waktu setup terkecil, sisa persegi panjang terbesar, dan clearance terbesar. Hasil menyimpan tiga kandidat tertinggi, waktu run, serta jumlah dan alasan penolakan. Worker mendukung progres dan pembatalan dengan cadangan pencarian berkala di utas utama.
- Pemeriksaan menilai envelope meja, inventaris, grid, pasangan fixture, segmen kerja dan gerak linier approach/retract terhadap AABB yang diperbesar. Kelonggaran dihitung pada envelope terluas. Pemeriksaan las tambahan memakai radius sferis dari origin sebagai proxy. Laser memeriksa profil persegi panjang, margin dan jumlah slat di bawah stok. Algoritme sisa mengevaluasi rentang X pada batas stok dan profil lalu memeriksa celah Y yang tidak ditempati.
- Utilisasi laser = jumlah luas profil / luas blank. Luas sisa bersifat geometris sebelum kerf dan inspeksi. Kredit reuse tetap kosong sampai penggunaan remnant dicatat.
- Setup memakai urutan loading, mounting, alignment, clamping bila berlaku, probing CNC, dan verification. Makespan = akhir terakhir dikurangi awal pertama. Waktu mesin terblokir menghitung gabungan interval. Energi = jumlah P[kW] × Δt[s] / 3600. Nilai bulanan menggunakan jam operator dan mesin dengan tarif serta faktor realisasi terpisah. Payback tersedia saat nilai bersih positif dan investasi diketahui.
- Bench kantilever memakai I = b·h³/12, δ = F·L³/(3·E·I), dan σ = F·L·h/(2·I). Model ini berlaku pada benda uji ideal tersendiri. Rank 3-2-1, ketaksamaan gesek skalar dan galat orientasi juga memiliki uji referensi. Kapasitas, restraint dan deformasi workpiece tetap UNKNOWN atau N/A.

## Kontrak dan integrasi

| Kontrak | Isi dan sumber |
|---|---|
| Setup v1 | ID job dan setup, revisi profil, mm, pose frame B dengan quaternion XYZW, stok, material, ID operasi, fixture dan parameter, asumsi. Data dibatasi pada model generik dan JSON yang dapat diperiksa. |
| FixturePreset | 50 resep parametrik, 20 CNC, 20 las, 10 laser. Masing-masing memiliki ID, mesh, AABB, titik dan normal kontak, anchor, konfigurasi mounting, dan rating nullable. |
| ConstraintResult | Status, lingkup, metode, alasan, nilai, ambang, satuan, dan bukti. UNKNOWN tetap tampil setelah kandidat lolos geometri. |
| SetupSheet | Snapshot baseline/candidate, WCS, input, metrik, diagnostik, fixture, keep-outs, peta kontak, langkah, checklist, bukti, dan kolom sign-off. JSON dapat dibuka kembali dengan revisi kerja baru. Versi cetak memakai watermark review. |
| PathRequest | Revisi setup, transform, tool radius, fitur di koordinat mesin, keep-outs, kontak dan support. Edit, undo, redo, ganti baseline, atau impor membatalkan handoff lama. |

Universal Compiler menampilkan record antara dalam mm untuk operasi handoff dan mempertahankan parser NC yang sudah ada. Path AI menyusun kembali preview linier dan memeriksa segmen terhadap volume fixture. Resource AI memisahkan energi setup per batch dari konsumsi lintasan. Circular menampilkan ukuran blank dan sisa persegi panjang yang dihitung, sementara Edge menampilkan event setup dan replay daya sintetis. Handoff tetap berupa data review.

## Verifikasi

| Perintah pada Node.js 24.12.0 | Hasil | Cakupan |
|---|---|---|
| `npm test` | 27 lulus | Transformasi, constraint, mekanika, ekonomi, geometri 50 preset, determinisme, setup tak layak, invariansi proses dan remnant. |
| `npm run test:setup` | Lulus di kedua ukuran | Playwright/Edge. Desktop 1440 × 900 dan mobile 390 × 844, pemilihan semua preset, gizmo, edit dan undo/redo, tiga pencarian, simpan/muat, round-trip, lembar cetak, lima integrasi, dan pembatalan handoff lama. |
| `npm run test:regression` | Lulus | Playwright/Edge. Launch offline, 3D, geometri, lathe, playback, lokalisasi, Resource AI, solver lintasan, parser, audit, Edge, dan Circular. |
| `npm run build` | Lulus | TypeScript, build production Vite, dan HTML offline. |

Bukti visual tersedia sebagai `docs/screenshots/setup-cnc.png`, `docs/screenshots/setup-laser.png`, `docs/screenshots/setup-welding.png`, dan `docs/screenshots/setup-mobile.png`. Validasi pilot dengan sensor, uji benda kerja, dan fixture nyata belum dijalankan.

## Batas P0 dan changelog

P0 memakai contoh generik, satu setup per skenario, dan proxy AABB yang konservatif. Format CAD bebas, nesting poligon umum, tip-up pascapotong, model holder lengkap, WPS, IK, force closure, FEA, computer vision dan model ML terlatih berada di luar cakupan P0. Fixture contact map adalah titik gambar untuk review. Profil controller dan rating Kiyometa KK belum tersedia.

Rilis ini menambah Setup Studio, enam geometri untuk tiga proses, katalog fixture parametrik, transform 3D, pencarian terbatas, analisis setup, lembar review, integrasi modul, dan uji browser serta numerik. Vite melaporkan peringatan ukuran bundle dan directive Lucide. Paket offline tetap berfungsi tanpa permintaan jaringan.
