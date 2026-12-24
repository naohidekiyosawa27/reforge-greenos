# Week 03 · Rekonsiliasi fisika dan biaya · Slot 4–7 Januari

Rekonsiliasi memakai ekspor yang diunduh dari browser untuk Path Studio, CNC Studio, dan Manufacturing Review. Program pembanding Python membaca event dan deklarasi skenario, menghitung ulang hasil, lalu mencocokkannya dengan angka ekspor dan tampilan. [Roadmap](../ROADMAP.md) · [Pembanding Python](../../benchmarks/alpha/event-reconciliation.py)

## Hasil

**14 skenario untuk masing-masing build offline dan statis lulus** dengan hasil rekonsiliasi yang sama. Pemeriksa menjalankan 22.061 pembandingan, termasuk paritas JSON dengan audit ZIP. Empat kontrol yang mengubah timestamp, daya, volume material, dan biaya masing-masing terdeteksi pada kedua build. Build produksi dan 108 uji otomatis aplikasi juga lulus. [Hasil dan checksum ekspor](../../benchmarks/alpha/event-reconciliation-results.json)

| Skenario | Waktu dan energi dari event | Material dan biaya |
| --- | --- | --- |
| CNC Studio · kandidat dengan 6 percobaan dan 5 part lolos | 2.400,05 s dan 1,46318 kWh per batch. 0,29264 kWh per part lolos. | 22.456 mm³ atau 0,06063 kg chip per siklus. Biaya batch Rp569.741,95. |
| Manufacturing Review · kandidat DI-01 | 221,25 s dan 0,11831 kWh per siklus. | 9.080 mm³ terbuang. Biaya listrik siklus Rp177,47. |
| Path Studio · TIG pada 320 job/bulan | Selisih listrik bernilai Rp17.462,74/bulan. | Selisih konsumabel bernilai Rp83.288,11/bulan. Total Rp100.750,85/bulan. |

Kontrol mencakup nol percobaan bulanan pada Path Studio, nol part lolos pada CNC Studio, daya profil yang belum diketahui, dan rework tanpa data energi. Biaya tetap tersedia saat jumlah part lolos nol selama komponen biaya diketahui. Energi per part lolos pada kondisi itu tidak terdefinisi.

## Batas dan perhitungan

| Sumber | Rekonsiliasi dari event |
| --- | --- |
| Path Studio | Waktu dan jarak tiap segmen dari timestamp dan endpoint. Energi adalah integral daya konstan per segmen. kWh per part menggunakan yield skenario. Biaya bulanan menjumlahkan selisih listrik dan konsumabel. |
| Las TIG | Argon memakai gabungan interval pre-flow, arc, dan post-flow, ditambah purge yang diasumsikan. Filler mengikuti panjang seam dan tungsten mengikuti waktu arc. Listrik memakai jendela gerak simulasi. |
| CNC Studio | Mengulang perubahan tinggi tiap sel stok untuk mendapatkan volume dan massa chip. Energi menjumlahkan beban dasar dan kerja pemotongan. Biaya tooling memakai waktu yang menghasilkan perubahan stok serta parameter Taylor yang dimasukkan. |
| Batch CNC | Waktu dan listrik per siklus dikalikan jumlah percobaan, kemudian ditambah penyiapan dan rework per batch. Biaya material, tenaga kerja, setup dan rework adalah input skenario. Waktu, energi dan biaya yang diketahui tetap dilaporkan pada batas datanya. |
| Manufacturing Review | Waktu dan listrik diperiksa dari event CNC DI-01 dan DI-12. Volume terbuang direkonsiliasi dengan persediaan awal dan sisa stok. Biaya listrik per siklus memakai tarif dari Path Studio. Contoh laser terpisah menghitung gas pada interval pierce dan cut. |

Pemeriksa menghitung energi segmen dengan kW × detik ÷ 3.600. Chip memakai mm³ × densitas kg/m³ × 10⁻⁹. Perbandingan nilai mentah mengikuti toleransi absolut 10⁻⁸ dan relatif 10⁻¹⁰ pada pemeriksaan standar, dengan toleransi absolut 10⁻⁶ untuk beberapa selisih biaya dari agregasi. Nilai UI dibaca sesuai presisi yang ditampilkan, termasuk pembulatan harga ke satuan mata uang. Data seluruhnya sintetis.

## Bukti yang ditambahkan

- JSON Path Studio kini membawa event asli dan kandidat beserta kW. Audit ZIP memakai seri event yang sama. Pemeriksa membandingkan kedua format dan memverifikasi isi manifest ZIP.
- Ekspor batch CNC menyimpan rincian biaya IDR, definisi diameter tool dan densitas yang dipakai. Nilai biaya total hanya tersedia saat semua komponennya diketahui.
- Manufacturing Review menampilkan serta mengekspor biaya listrik siklus. Event gas aktif dengan laju aliran yang hilang mempertahankan status kuantitas tidak diketahui.

## Reproduksi

Jalankan build dari root GreenOS. Skrip penangkapan membuat ekspor Path Studio dan CNC Studio. Jalankan uji Manufacturing Review dengan variabel REFORGE_EVENT_EXPORT_DIR yang menunjuk folder ekspor yang sama. Gunakan folder berbeda untuk build statis. Uji Manufacturing Review menerima opsi --static. Pembanding memakai pustaka standar Python.

```powershell
npm run build
npm test
node benchmarks/alpha/capture-event-reports.mjs ../evidence/physics-slot/offline offline
node benchmarks/alpha/capture-event-reports.mjs ../evidence/physics-slot/static static
$env:REFORGE_EVENT_EXPORT_DIR=(Resolve-Path ../evidence/physics-slot/offline).Path
node manufacturingBrowser.mjs
$env:REFORGE_EVENT_EXPORT_DIR=(Resolve-Path ../evidence/physics-slot/static).Path
node manufacturingBrowser.mjs --static
python -B benchmarks/alpha/event-reconciliation.py ../evidence/physics-slot/offline ../evidence/physics-slot/static
```
