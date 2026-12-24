# Kandidat Alpha · Integrasi 8–10 Januari 2027

Job CNC sintetis DI‑01 menghubungkan drawing PDF dan model STEP yang berpasangan, persyaratan desain yang disetujui, operasi CAPP, revisi Setup Studio, replay CNC 3D, dan ekspor JSON. Sumber terikat pada revisi dan checksum sampel. Operasi replay mempertahankan identitas fitur, alat, persyaratan inspeksi, dan presedensi dari CAPP.

## Cara menjalankan satu job

1. Buka **Design Studio** dan pilih **DI‑01 · Rectangular plate / four holes**. Klik **Load benchmark** dan tunggu konfirmasi verifikasi PDF dan STEP.
2. Isi **Reviewer name** dan pilih **Drawing** sebagai **Project authority**. Untuk **REQ‑01** dan **REQ‑02**, klik **Confirm selected links**, lalu **Approve requirement**. Klik **Use synthetic CAPP inputs** dan **Approve design snapshot**.
3. Klik **Send review to Setup Studio**, lalu **Prepare setup from CAPP**. Periksa kandidat stok 100 × 70 × 11 mm, mesin sintetis, tiga penyangga, dan batasan. Klik **Send setup to Manufacturing Review**.
4. Mainkan atau geser timeline di **Manufacturing Review**. Pilih **Baseline** atau **Candidate**, bandingkan hasil, lalu klik **Export manufacturing review**.

Edit setup membatalkan pengiriman untuk revisi sebelumnya. Pindah tab atau mengirim ulang snapshot desain yang sama tidak membuka ekspor sebelum setup terbaru dikirim. Perubahan persyaratan desain membatalkan alur persetujuan, CAPP, dan setup yang terikat.

## Hasil verifikasi

| Metrik | Baseline | Kandidat |
| --- | ---: | ---: |
| Setup dari event asumsi | 420,00 s | 420,00 s |
| Siklus dari event replay | 221,76 s | 221,25 s |
| Total setup dan siklus | 641,76 s | 641,25 s |
| Listrik setup dan siklus | 0,351907 kWh | 0,351644 kWh |
| Volume stok terbuang | 9.080 mm³ | 9.080 mm³ |
| Biaya listrik pada Rp1.500/kWh | Rp527,86 | Rp527,47 |

Kedua replay berisi 38 event. Urutan pengeboran kandidat berubah dan facing tetap mendahului semua lubang. Permukaan akhir model tetap sama pada grid 1 mm. Penguji membaca ulang event dari berkas yang diunduh, memeriksa kesinambungan waktu, menjumlahkan energi dan volume, lalu mencocokkan biaya. Tambahan 30 s untuk loading pada revisi berikutnya menghasilkan tambahan 0,016667 kWh dan Rp25. Event CNC tetap identik.

## Cakupan yang dibekukan

Kandidat lokal mencakup satu alur terhubung penuh untuk DI‑01. DI‑12 tetap tersedia pada alur Manufacturing Review mandiri. Tiga penyangga adalah proxy geometri untuk mendemonstrasikan posisi fixture. Pemeriksaan simulasi memakai AABB tool tegak dan fixture, serta posisi tool tip yang ditransformasikan ke frame perencanaan meja. Holding force, holder penuh, controller, kualitas part, dan hasil pengukuran mesin belum divalidasi. Biaya di sini hanya biaya listrik satu setup dan satu percobaan. Ekspor hanya laporan review. Persetujuan kandidat untuk rilis tetap mengikuti gate engineering 15 Januari.

Reproduksi memakai `npm test`, `npm run build`, dan `npm run test:integrated-alpha`. Uji browser menjalankan build offline dan statis di Edge. Variabel `REFORGE_ALPHA_EVIDENCE_DIR` dapat diarahkan ke folder untuk menyimpan ekspor dan screenshot dari uji. [Kode uji browser](../../integratedAlphaBrowser.mjs) · [Hasil dan manifest build](../../benchmarks/alpha/integrated-alpha-results.json)
