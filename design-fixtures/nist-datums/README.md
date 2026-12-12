# NIST FTC-08 · Datum A, B, C

FTC-08 berasal dari benchmark publik **NIST MBE PMI Validation and Conformance Testing**. Drawing resmi berisi empat halaman. Model pasangan resmi berisi geometri dan PMI AP242 Edition 2. Salinan OCR berisi raster halaman pertama pada 300 dpi dengan gambar dan tata letak yang sama. [Halaman data NIST](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-0) · [Indeks anotasi](https://pages.nist.gov/CAD-PMI-Testing/models.html)

| Berkas | Isi |
|---|---|
| [FTC-08.pdf](FTC-08.pdf) | Drawing NIST asli, revisi C |
| [FTC-08.step](FTC-08.step) | STEP AP242 Edition 2 asli |
| [FTC-08-raster.pdf](FTC-08-raster.pdf) | Halaman 1 dalam bentuk gambar RGB tanpa lapisan teks |
| [expected.json](expected.json) | Checksum, lokasi kotak datum, hubungan entitas STEP, dan hasil pemeriksaan geometri independen |

## Pemeriksaan

Di **Design Studio**, muat pasangan asli atau pasangan OCR dari bagian **NIST FTC-08**. Pilih masing-masing label di **Muka datum**. Gambar akan menunjukkan kotak sumber dan viewer akan menunjukkan muka yang ditautkan. ID muka viewer pada tabel ini mengikuti importer yang dibundel.

| Datum | Fitur pada drawing | Entitas STEP | Muka viewer |
|---|---|---|---|
| A | Bidang flange dudukan di Z = 0 mm | `#5858` | `M1-F4` |
| B | Dinding bore sisi X positif | `#5872` | `M1-F18` |
| C | Dinding bore sisi X negatif | `#5871` | `M1-F17` |

Tes browser tersedia melalui `npm run test:design-datums` setelah `npm run build`. Referensi muka dan lokasi kotak pada `expected.json` digunakan untuk menguji hasil, sedangkan aplikasi menghitung pembacaan dan padanan dari berkas yang dimuat.
