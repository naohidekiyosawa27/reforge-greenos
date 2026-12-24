# CNC Studio Rev. B · Laporan implementasi

Sumber spesifikasi adalah *REFORGE CNC Studio AI Implementation*, Rev. B, 13 halaman. CNC Studio beroperasi di browser dan memakai perhitungan deterministik pada job sintetis. Data Kiyometa KK, verifikasi controller, dan pengukuran pilot belum diterima.

## Cara menjalankan

Ekstrak paket dan buka **Buka-GreenOS.html** di desktop dengan browser yang mendukung WebGL. Pilih **CNC Studio**, lalu pilih **Twin pocket plate** atau salah satu benchmark **C01–C10**. Tekan **Play**, geser timeline, atau lompat ke fase ATC melalui daftar di bawah grafik. Tombol Baseline dan Optimized memetakan waktu ke operasi yang sama secara proporsional. Gunakan **Result ghost**, opacity, dan **Stock cutaway** untuk memeriksa stok. Ekspor studi tersedia sebagai JSON dan CSV.

Bangun dari source dengan Node.js 24, `npm ci`, lalu `npm run build`. Vite menghasilkan `dist` dan build offline. Konfigurasi Netlify tersedia dalam source.

## Simulasi dan batas teknis

- Katalog berisi 47 operasi, 30 tipe pahat, 20 strategi, dan 50 entri geometri C01–C50. Sepuluh benchmark C01–C10 dan tiga pelat demonstrasi memiliki generator atau kajian yang dapat dijalankan. Empat puluh entri geometri lain ditandai Preview dan metadata yang belum tersedia tidak diberi ukuran rekaan.
- Tujuh strategi numerik tersedia pada subset geometri. P01 unidirectional, P02 zig-zag, P03 raster silang, P04 contour parallel dengan clearing interior, P05 concentric offset, P07 helix untuk masuk ke pocket C03, dan P08 linear ramp dengan batas sudut delapan derajat untuk pass yang cukup panjang. Fitur khusus memilih algoritme yang kompatibel, seperti raster bola untuk C10 dan pola lingkaran untuk C03. Opsi strategi katalog lain diberi status referensi.
- C01–C10 mencakup facing, pocket kotak dan lingkaran, slot, pola lubang, step/contour, pelat multi-fiturnya termasuk chamfer dan peck, counterbore, draft, serta finishing permukaan bola. Draft C09 didekati dengan irisan lapisan. Toolpath C10 merupakan contoh heightfield dengan kompensasi bola pada grid, bukan sertifikasi toleransi. Drilling memakai model silinder dengan point angle diabaikan.
- Satu model segmen menyuplai stok, proyeksi waktu, energi, dan viewport. Renderer memakai ketinggian sel simulasi dan mapping XYZ → X,Z,−Y. Gerak rest-to-rest memakai waktu dan posisi segitiga/trapesium. Busur dan helix dipecah menjadi segmen pendek untuk tampilan dan sweep stok. Perubahan material hanya terjadi pada segmen engaged. ATC menampilkan fase return, index, dan install sesuai durasi profil. Jenis pahat pada spindle mengikuti fase yang sama dengan status timeline.
- Optimizer hanya mengevaluasi urutan topologis yang memenuhi DAG. Job kecil dienumerasi, job besar memakai greedy dengan pertukaran yang diperiksa ulang. Sampai 12 urutan terbaik menurut jumlah tool load disimulasikan di samping baseline. Kandidat harus memiliki heightfield akhir yang sama serta bebas dari flag yang dimodelkan. Penentu seri adalah durasi model. Status INCOMPLETE berarti kondisi yang belum dimodelkan tetap memerlukan verifikasi.
- Setelah handoff dari Setup Studio melalui Path AI, CNC Studio bisa memakai envelope fixture bila ukuran stok cocok. Volume dipetakan balik ke frame stok. Energi setup per batch ditampilkan terpisah dari energi machining per job dan hanya ditambahkan sekali di skenario batch.
- Universal Compiler memiliki pilihan RMIR lanjutan untuk mm/inch, absolut/incremental, IJK arc G17/G18/G19, dan status T/M06. Macro, canned cycle, work offset tanpa konteks, dan sintaks di luar subset menghasilkan pesan dengan nomor baris. Impor ini hanya untuk inspeksi.
- Energi memakai asumsi idle/aux dan kerja penghilangan material. Model daya spindle kosong dan daya sumbu tidak tersedia secara terpisah. Massa chip menggunakan densitas yang dimasukkan. ESTIMASI batch memisahkan setup, machining berulang, dan rework. SEC atau biaya belum dihitung bila denominasi atau input relevan tidak tersedia.
- Skenario Taylor menghitung umur estimasi dari Vc·Tⁿ=C dan damage dari durasi segmen yang mengubah stok. Koefisien demo dan harga yang dimasukkan adalah asumsi. RUL tetap kosong. Kontak holder penuh, kondisi gaya, jalur controller dan penerimaan kualitas belum diuji fisik.
- Turning tetap tersedia sebagai demo terpisah di Path Studio. CNC Studio Rev. B menggunakan milling vertikal 3-axis. Multi-axis, NC produksi, kernel CAD bebas, dan inferensi model pihak ketiga tidak termasuk rilis ini.

## Hasil benchmark yang dihitung

Profil 3-axis sintetis, pahat pocket 8 mm, dan Zig-zag kecuali C03 menggunakan helix. Dataset demo `src/cnc/cnc-synthetic-job.json` memuat input lengkap dan ringkasan.

| Geometri | Baseline, s | Kandidat, s | Volume akhir terbuang, mm³ |
|---|---:|---:|---:|
| C01 | 188,55 | 188,55 | 8.000,00 |
| C02 | 348,44 | 348,44 | 21.140,00 |
| C03 | 289,57 | 289,57 | 14.320,00 |
| C04 | 241,19 | 241,19 | 11.232,00 |
| C05 | 220,06 | 219,52 | 9.080,00 |
| C06 | 422,96 | 422,96 | 21.400,00 |
| C07 | 659,53 | 646,26 | 40.141,59 |
| C08 | 273,97 | 273,97 | 11.300,00 |
| C09 | 423,53 | 423,53 | 29.384,00 |
| C10 | 654,75 | 654,75 | 36.856,54 |

Pada Twin pocket plate, pemuatan turun 5 → 3, durasi ATC 25 → 15 s, dan waktu model 394,67 → 382,84 s. Energi model berubah dari 0,20827 ke 0,20220 kWh dan volume terbuang tetap 22.456 mm³ di kedua urutan. Ini adalah perkiraan skenario sintetis dengan stok akhir setara pada grid.

## Data dan model

Registry D01–D08 mencatat tautan sumber, versi, lisensi atau status yang masih perlu audit, pembagian group dan cakupan. Pipeline offline mencakup klasifikasi fitur per muka, residual energi terhadap model fisika, dan degradasi/RUL dengan label wear atau end-of-life yang sesuai. Manifest menggunakan SHA-256. Lihat [panduan offline](../ml/README.md) untuk format CSV dan perintah. Tidak ada metrik model karena dataset raw belum dinormalisasi, dilatih, atau dievaluasi pada pekerjaan ini. File D07 dibatasi oleh repositori.

Sumber utama registry mencakup [D01 Mendeley v2](https://data.mendeley.com/datasets/gtvvwmz7r7/2), [D02 MFCAD++](https://pure.qub.ac.uk/en/datasets/mfcad-dataset-dataset-for-paper-hierarchical-cadnet-learning-from/), [D03 descriptor tool life](https://doi.org/10.1038/s41597-025-04923-y), [D04 NASA](https://data.nasa.gov/dataset/milling-wear), [D05 PHM](https://phmsociety.org/phm_competition/2010-phm-society-conference-data-challenge/), [D06 Mendeley v1](https://data.mendeley.com/datasets/7cghj7fffp/1) dan [D07 Zenodo](https://zenodo.org/records/14038050).

## Bukti dan perintah

48 uji JavaScript/TypeScript dan 4 uji Python lulus. Playwright/Edge melewati tiga ukuran CNC Studio, dua ukuran Setup Studio, serta smoke test modul lama. TypeScript, build Vite dan build offline berhasil.

| Gerbang | Perintah dan bukti |
|---|---|
| A01–A11 | `npm test` menjalankan panjang 13 mm, taper 10,62°, timing 1,10 s, milling 0,1 kW, drilling 502,65 mm³, helix 31,48 mm, scallop 0,025063 mm, stok 50 mm³, energi 0,05 kWh, transisi ATC 11 → 3, parser, dan penolakan fixture. |
| A12 | Tes mesh mencocokkan koordinat sel dan waktu dari solver. `npm run test:cnc` menguji viewer, seek, parameter, fixture handoff, dan ekspor di 1280 × 720, 1920 × 1080, dan 390 × 844. |
| A13 | `python -m unittest discover -s ml -p "test_*.py"` menguji split group, larangan leakage, data kosong, checksum, dan timestamp. Model card berstatus belum dilatih. |
| A14 | `npm run test:cnc` memeriksa ekspor JSON dan CSV termasuk versi, satuan, provenance, dan label review. |
| Regresi dan build | `npm run test:setup`, `npm run test:regression`, dan `npm run build`. |

Cuplikan visual berada di `docs/screenshots/cnc-preview.png`, `docs/screenshots/cnc-1280.png`, dan `docs/screenshots/cnc-mobile.png`. Peringatan build Vite yang terlihat terkait ukuran bundle dan directive Lucide.
