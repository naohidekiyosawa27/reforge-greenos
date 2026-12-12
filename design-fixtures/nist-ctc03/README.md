# NIST CTC-03 · Datum dengan beberapa muka

CTC-03 adalah benchmark rekayasa publik NIST dengan drawing revisi C dan STEP AP242 resmi. PDF raster memuat gambar halaman yang sama pada 300 dpi. [Katalog model NIST](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-0) · [Panduan benchmark NIST, Gambar 3](https://nvlpubs.nist.gov/nistpubs/ams/NIST.AMS.100-10.pdf#page=9)

| Berkas | Isi |
|---|---|
| [CTC-03.pdf](CTC-03.pdf) | Drawing asli |
| [CTC-03-raster.pdf](CTC-03-raster.pdf) | Salinan gambar tanpa lapisan teks |
| [CTC-03.step](CTC-03.step) | Model pasangan dengan PMI AP242 |
| [CTC-03-geometry-only.step](CTC-03-geometry-only.step) | Model AP203 geometri saja untuk kontrol pembanding |
| [expected.json](expected.json) | Asal berkas, checksum, lokasi simbol, relasi entitas, dan geometri muka referensi |

Di **Design Studio**, unggah salah satu PDF melalui **PDF / DXF** dan model melalui **STEP / STL**. Setelah pemindaian, pilih A, B, atau C di **Muka datum** untuk melihat lokasi simbol dan kumpulan muka. Jalankan `npm run test:design-datum-research` setelah `npm run build` untuk mengulang pengecekan.
