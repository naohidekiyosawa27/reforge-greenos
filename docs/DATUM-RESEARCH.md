# Riset pencocokan datum drawing dan STEP

Studi ini membandingkan dua benchmark publik dengan PDF asli, salinan raster 300 dpi, dan model AP242 yang dipasangkan oleh NIST. Data PDF dan STEP diperiksa dengan checksum. Salinan raster menguji jalur OCR dengan piksel halaman tanpa lapisan teks. [Katalog benchmark NIST](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-0)

## Temuan teknis

- **Satuan geometri dan gambar bisa berbeda.** CTC-03 menyimpan geometri STEP dalam mm dan PMI ukuran dalam inci. Importir mengikuti konteks representasi B-rep dan faktor konversinya. [Manifest CTC-03](../design-fixtures/nist-ctc03/expected.json)
- **Satu datum bisa mempunyai beberapa muka.** FTC-08 menautkan setiap A, B, dan C ke satu muka. CTC-03 menautkan masing-masing ke dua muka melalui `ITEM_IDENTIFIED_REPRESENTATION_USAGE` dan `SET_REPRESENTATION_ITEM`. [Panduan praktik PMI AP242, Gambar 36](https://www.mbx-if.org/home/wp-content/uploads/2024/06/rec_pracs_pmi_v408.pdf#page=46)
- **Belahan silinder perlu dibedakan melalui batas trim.** Kedua muka yang membentuk satu bore CTC-03 berbagi sumbu, radius, dan posisi verteks pada sambungan. GreenOS menghitung titik pada busur terarah dalam STEP dan memeriksa apakah titik itu berada dalam toleransi tessellation pada sisi yang cocok. [Manifest CTC-03](../design-fixtures/nist-ctc03/expected.json)
- **Muka fisik dan datum turunan berbeda perannya.** Pada CTC-03, A menggunakan dua pad koplanar untuk mendefinisikan satu bidang. B dan C masing-masing menunjuk dinding bore yang sumbunya digunakan sebagai datum. Viewer menyorot muka fisik yang ditautkan. [Panduan kasus CTC-03](https://nvlpubs.nist.gov/nistpubs/ams/NIST.AMS.100-10.pdf#page=9)

## Referensi muka CTC-03

| Datum | Geometri | Entitas STEP | Muka viewer |
|---|---|---|---|
| A | Dua pad datar koplanar | `#1419`, `#1426` | `M1-F89`, `M1-F96` |
| B | Dua bagian dinding bore B | `#1343`, `#1342` | `M1-F13`, `M1-F12` |
| C | Dua bagian dinding bore C | `#1341`, `#1340` | `M1-F11`, `M1-F10` |

Tes membandingkan lokasi simbol yang dibaca dengan posisi kotak di PDF, hubungan PMI dengan ID B-rep, batas fisik muka terhadap manifest, dan warna muka di render browser. Gunakan `npm run test:design-datums` untuk FTC-08 dan `npm run test:design-datum-research` untuk CTC-03. [Sampel FTC-08](../design-fixtures/nist-datums/README.md) · [Sampel CTC-03](../design-fixtures/nist-ctc03/README.md)

| Pasangan yang diuji | Label di posisi sumber | Muka STEP untuk A, B, C | Render |
|---|---|---|---|
| FTC-08 PDF asli + AP242 | 3 dari 3 | 3 dari 3 | Warna tiap datum terdeteksi saat difokuskan |
| FTC-08 raster + AP242 | 3 dari 3 | 3 dari 3 | Warna tiap datum terdeteksi saat difokuskan |
| CTC-03 PDF asli + AP242 | 3 dari 3 | 6 dari 6 | Warna tiap datum terdeteksi saat difokuskan |
| CTC-03 raster + AP242 | 3 dari 3 | 6 dari 6 | Warna tiap datum terdeteksi saat difokuskan |
| CTC-03 raster + AP203 | 3 dari 3 | 0 sorotan | Kamera tetap pada tinjauan model umum |

Kontrol AP203 menggunakan drawing yang sama dengan model CTC-03 geometri saja. Pemeriksaannya memastikan ketiga label tetap terbaca, dengan muka STEP berstatus **Belum cocok** ketika relasi PMI tidak tersedia. [Berkas kontrol CTC-03](../design-fixtures/nist-ctc03/CTC-03-geometry-only.step)

Pemeriksaan eksplorasi pada STEP FTC-06 menemukan bahwa sebagian label memiliki relasi langsung ke geometri, sedangkan fitur datum lain membutuhkan struktur PMI yang berbeda. Cakupan implementasi ini berupa relasi muka eksplisit pada satu mesh. Datum target, assembly dengan penempatan per komponen, dan registrasi geometris PDF terhadap STEP tanpa PMI memerlukan bukti tambahan. Hasil pada tabel mengukur kotak datum dan padanan mukanya. Pembacaan menyeluruh terhadap frame GD&T miring serta zona toleransinya berada di luar hasil uji ini.
