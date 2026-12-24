# STEP Alpha dan GD&T di Design Studio

## Coba pasangan PDF dan STEP

1. Buka `Buka-GreenOS.html`, pilih **Design Studio**, lalu unggah [PDF sampel](step/sample-drawing.pdf) dan [STEP pasangannya](../mfcad-run/sample.step) melalui kedua tombol upload.
2. Pilih muka dari panel **STEP Alpha**. Viewer menghadap ke muka yang dipilih dan menyorotnya. **Export design JSON** menyimpan identitas model, skor, nomor entitas STEP dan ID muka viewer.
3. Untuk uji gambar bertingkat, unggah [PDF raster DI-51](../../design-fixtures/independent-verification/DI-51-composite-position-raster.pdf) dan [STEP DI-51](../../design-fixtures/DI-51.step). Pilih tiap tingkat pada **GD&T Otomatis** untuk melihat toleransi, urutan datum, dan kandidat bore yang sama.
4. Untuk uji datum, unggah [PDF NIST CTC-03](../../design-fixtures/nist-ctc03/CTC-03.pdf) dan [STEP AP242](../../design-fixtures/nist-ctc03/CTC-03.step). Pilih A, B atau C pada panel **Muka datum** untuk melihat semua muka dalam definisi datum itu. Pasangan PDF asli dan STEP FTC-08 juga tersedia dari Project intake. [Sumber NIST](https://pages.nist.gov/CAD-PMI-Testing/models.html)

## Integrasi dan hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| Inferensi forest TypeScript dibanding Python pada deskriptor uji MFCAD | 69.411 muka, semua label dan keputusan ambang cocok. Selisih skor maksimum 0,000000089. |
| Upload PDF + STEP planar di browser statis dan HTML offline | 13/13 label sesuai Python. Muka yang dipilih tampil di viewer. Tes memeriksa identitas kedua file dan tidak mencatat permintaan lintas asal. |
| Upload PDF vektor dan raster DI-51 + STEP | Tiga tingkat terbaca lengkap dan menyorot empat bore sebagai kandidat. Pembaca sel baru menghasilkan 8/8 nilai atau huruf yang cocok pada raster, dengan hasil OCR tetap menjadi masukan utama. |
| Upload PDF asli dan raster NIST CTC-03 + STEP AP242 | Datum A, B dan C memiliki dua muka masing-masing. Semua ID muka sesuai fixture verifikasi. |
| Upload PDF asli NIST FTC-08 + STEP AP242 | Datum A, B dan C disorot pada muka yang sesuai. |
| Kontrol negatif CTC-03 dengan STEP geometri saja | OCR membaca A, B dan C. Tidak ada muka yang ditetapkan tanpa tautan semantik. |

Worker memakai 34 deskriptor dari loop dan adjacency STEP dalam rangka benda untuk mengevaluasi forest XGBoost yang terlatih. Entitas dicocokkan dengan muka viewer melalui geometri trim dan skala, kemudian label disaring menggunakan ambang skor 0,75. Model hanya dipakai pada satu solid planar tertutup dalam batas ukuran yang didukung. CAD kompleks tetap bisa dibuka melalui Open Cascade. [STEP Alpha 2, hasil dan sampel rotasi](STOCK-FRAME.md)

## Pelatihan lanjutan GD&T

Pembaca sel melatih regresi logistik dari anotasi CADsy untuk 1.307 huruf A–F dan 3.011 karakter angka atau pemisah desimal. Pembagian menggunakan 52 part latih dan 13 part uji. Hasil pada glyph CADsy yang dipisahkan adalah 329/329 untuk huruf dan 748/748 untuk angka. CADsy menggunakan renderer yang sama pada kedua partisi. Pada 13 crop datum NIST yang sudah diluruskan manual, 10 benar dan tiga dikosongkan. Angka ini mengukur pembacaan glyph terlokalisasi. [CADsy](https://huggingface.co/datasets/cadsy/cad-technical-drawings) · [Metrik dan hasil per crop](../gdt-cell-run/metrics.json)

Design Studio memakai kandidat model baru ketika teks PDF dan OCR sel tidak tersedia. Urutan datum di tiap tingkat tetap dipertahankan. Bila STEP berisi hubungan datum AP242 yang dapat diverifikasi, panel menampilkan muka sesuai urutan tersebut. Pencocokan fitur yang dikontrol oleh frame masih merupakan kandidat geometris ketika pasangan memuat beberapa bore seukuran. Uji GD&T bertingkat DI-51 memakai fixture sintetis, sementara uji NIST memakai hubungan datum pada file AP242 publik. Belum ada validasi ujung-ke-ujung untuk GD&T bertingkat pada drawing produksi atau pembelajaran pemetaan muka tanpa PMI.

## Alur review pilot dengan STEP AP242

1. Unggah PDF dan STEP yang berasal dari part dan revisi yang sama. Pasangan contoh yang dicocokkan melalui hash dikenali otomatis. Untuk file lain, periksa kedua nama file dan identitas part, lalu pilih **Konfirmasi pasangan**.
2. Untuk frame yang miring, pilih **Baca frame miring**. Jika perlu, besarkan drawing. Tandai sudut kiri atas, kanan atas, lalu kiri bawah pada bingkai yang sama. Pada [FTC-08 asli](../../design-fixtures/nist-datums/FTC-08.pdf), gunakan halaman 2 dan bingkai dua tingkat yang bersebelahan dengan dimensi **10X Ø.218**.
3. Pada FTC-08, dua segmen terbaca sebagai posisi **⌀0,04 in (MMC)** dan **⌀0,02 in (MMC)** dengan datum **D → B → C**. Keduanya cocok dengan satu kontrol STEP AP242 `#61`, yang menautkan entitas `#5907–#5916` ke sepuluh muka viewer. Panel AP242 juga dapat menampilkan hubungan dari STEP langsung.
4. Ekspor JSON untuk menyimpan tautan kedua baris, muka yang dikontrol, dasar datum per baris, dan status menunggu tinjauan. Jika model dan OCR berbeda, sel ditinggalkan kosong. Pasangan yang belum dikonfirmasi, kontrol ganda dengan tanda tangan sama, dan STEP geometri saja tidak menghasilkan tautan otomatis.

Pengujian upload publik mencakup [tujuh PDF–STEP asli NIST dan satu STEP tambahan](pilot-nist-audit.json). Delapan STEP terbuka. Sebanyak 43 kontrol toleransi dan 24 definisi datum dapat ditelusuri dalam subset parser di seluruh arsip. Angka tersebut mengukur cakupan impor dan jumlah hubungan yang dipetakan, tanpa memberikan ukuran akurasi otomatis semua anotasi. Pemindaian halaman penuh masih terbatas, terutama pada pandangan isometrik. Uji kecocokan FTC-08 memakai pemilihan area tiga sudut oleh pengguna. Kesiapan ini berlaku untuk review teknik dengan pemeriksaan manusia. Persetujuan manufaktur untuk GD&T komposit dan evaluasi drawing produksi Kiyometa masih terbuka. [Arsip CAD NIST](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-0) · [Praktik representasi PMI AP242](https://www.mbx-if.org/home/wp-content/uploads/2024/06/rec_pracs_pmi_v406.pdf)

## Jalankan ulang

```powershell
$py = ".\.venv\Scripts\python.exe"
& $py -B ml/export_step_alpha.py --bundle ml/final-alpha/step --out ml/final-alpha/step/forest.alpha.gz
& $py -B ml/make_step_alpha_sample.py
& $py -B ml/train_gdt_cells.py --cache ml/gdt-run/cache/cadsy --out ml/gdt-cell-run
npm run build
npm run test:design-alpha
npm run test:design-pilot
node designGdtCompositeBrowser.mjs --static
node designGdtCompositeBrowser.mjs --static --ocr --inspect-learned
node designDatumBrowser.mjs --ctc03 --original --static
node designDatumBrowser.mjs --ctc03 --scan --static
node designDatumBrowser.mjs --ctc03 --scan --geometry-only --static
node designDatumBrowser.mjs --original --upload --static
```
