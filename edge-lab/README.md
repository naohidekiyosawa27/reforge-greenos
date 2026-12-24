# REFORGE Edge · Lab koneksi CNC

Lab ini menjalankan satu CNC virtual dan menampilkan datanya di dashboard REFORGE melalui adapter baca-saja. Data muncul langsung dari dua layanan lokal. Simulator menerbitkan observasi CNC. Adapter menarik observasi, mempertahankan cursor terakhir, dan menyajikan data ke dashboard melalui API lokal. Semua angka lab berasal dari simulator.

## Jalankan demo

1. Ekstrak paket lab. Dengan Node.js 24 di Windows, klik **Buka-Lab-REFORGE-Edge.cmd**. Browser akan membuka panel koneksi CNC. Biarkan jendela lab terbuka.
2. Job **CNC-PILOT-01** mulai delapan detik setelah lab siap. Amati perpindahan posisi, facing, pergantian pahat, drilling, dan retract. Setelah 26 detik simulasi, panel menampilkan status **Selesai**.
3. Klik **Ekspor bukti controller** untuk menyimpan run ID, waktu sumber, urutan pengamatan, status, RPM, operasi, daya, dan total energi. Untuk membaca log dengan Edge Observer, ekspor **CSV simulator**, pilih **Gunakan replay Path Studio**, lalu impor CSV.
4. Tekan **Ctrl+C** di jendela lab untuk menutup layanan. Buka lagi untuk membuat run baru. Log satu run disimpan di memori layanan. Ekspor log yang perlu dipertahankan.

Alamat standar adalah `http://127.0.0.1:8787/?view=edge&source=controller`. Untuk menjalankan dari repo, gunakan `npm ci`, `npm run build`, lalu `npm run edge:demo`. Tentukan `REFORGE_EDGE_LAB_PORT` di sesi shell jika port standar telah dipakai.

## Kontrak dan batas prototipe

- **Simulator** memakai kontrak HTTP JSON lokal `reforge-cnc-sim-v1`. Endpoint `GET /v1/cnc/observations?after=...` mengirim observasi setelah sequence yang diminta. Pengujian mula, putus, dan pulih memakai kontrol pada fixture simulator di dalam proses uji.
- **Adapter** memeriksa profil, identitas run, kecocokan timestamp, dan kesinambungan sequence. Saat controller tak merespons, dashboard memperlihatkan status mencoba ulang dan mempertahankan pembacaan terakhir. Setelah koneksi pulih, adapter mengejar data lewat sequence terakhir tanpa menggandakan sampel. Perubahan identitas controller dalam sesi yang sama memerlukan lab baru.
- **Dashboard** membaca `GET /api/edge/status` dari server yang menyajikan frontend. Controller dan dashboard terikat pada loopback Windows. Data job dari lab memakai run ID simulator, sedangkan pengaitan revisi desain atau setup menggunakan alur terpisah di Manufacturing Review.
- **Pilot Kiyometa** memakai normalisasi observasi yang sama setelah model controller dan antarmuka monitoring dikonfirmasi. Data fisik membawa identitas mesin, status kualitas, dan timestamp sumber yang diverifikasi.

## Verifikasi

Jalankan `npm test`, `npm run build`, lalu `npm run test:edge-lab`. Uji browser mengakses simulator dan API melalui HTTP lokal. Uji menunggu satu job berjalan, memutus koneksi contoh, melihat status pemulihan, memastikan sequence lengkap, membandingkan energi dengan perhitungan independen, dan menguji ekspor CSV ke Edge Observer. Fixture satu job menghasilkan 53 sampel dengan durasi 26 detik dan energi 64,1 kW·s atau sekitar 0,017806 kWh.

Contoh hasil pengujian tersedia sebagai [CSV telemetri sintetis](evidence/cnc-simulator-recording.csv), [rekaman controller](evidence/cnc-controller-evidence.json), dan [ringkasan verifikasi](evidence/VERIFIKASI.json).
