# Week 02 · CAPP · Slot 31 Desember–3 Januari

Manufacturing Review menjalankan rencana dari snapshot yang disetujui di Design Studio untuk **DI-01** dan **DI-12**. Rencana memuat operasi persiapan datum M01, lalu operasi fitur yang bergantung padanya. Gunakan **Asumsi CAPP sintetis** untuk memuat profil demo VMC, fixture 3-2-1, material AL-DEMO, dan band kemampuan asumsi 0,02 mm. Rekam persetujuan dan sumber PDF–STEP tetap diperlukan untuk menjalankan kedua contoh. [Roadmap](../ROADMAP.md) · [Panduan aplikasi](../../README.md)

## Handoff dan replay

| Sampel sintetis | Urutan kandidat | Waktu baseline → kandidat | Stok terbuang |
| --- | --- | ---: | ---: |
| DI-01 · pelat empat lubang | Datum → H1 → H3 → H4 → H2 | 221,76 → 221,25 s | 9.080 mm³ pada kedua urutan |
| DI-12 · pocket block | Datum → pocket | 450,62 → 450,62 s | 27.880 mm³ pada kedua urutan |

Ekspor menghubungkan setiap operasi replay ke ID operasi rencana, fitur, persyaratan, tool, aturan, dan operasi pendahulu. Uji browser memeriksa bahwa setiap operasi muncul tepat sekali, semua prasyarat selesai terlebih dahulu, dan event mencakup seluruh waktu yang dilaporkan. Hasil kedua build identik. Angka merupakan simulasi 3-axis dengan Z-map 1 mm. [Replay offline](../../benchmarks/alpha/capp-replay-offline.json) · [Replay build statis](../../benchmarks/alpha/capp-replay-static.json)

Manufacturing Review kini menghentikan handoff saat rencana terblokir, dependensinya melingkar, atau operasi, tool, profil, maupun hash sumber tidak cocok dengan rencana yang dapat direproduksi. Pada DI-12, pemeriksa memblokir kemampuan asumsi 0,08 mm terhadap persyaratan flatness 0,05 mm pada REQ-03. Browser juga menguji snapshot yang sudah kedaluwarsa serta fixture yang menghalangi lintasan. Konfigurasi fixture obstructed tetap dapat diputar sebagai bukti pemeriksaan lintasan gagal, mengikuti alur review yang ada.

## Pembanding penjadwalan

OR-Tools CP-SAT 9.15.6755 menguji keempat urutan dari dua sampel. Model pembanding memakai satu mesin demo dan durasi tiap operasi yang dibulatkan ke atas ke milidetik. Keempat jadwal feasible pada jendela yang memuat seluruh durasi. Setiap jadwal menjadi infeasible saat jendela dipersingkat satu milidetik atau saat ditambahkan dependensi melingkar dari operasi terakhir kembali ke datum. Kesimpulan optimal solver berlaku pada penjadwalan satu mesin dengan durasi tetap ini. [Hasil pembanding](../../benchmarks/alpha/capp-replay-oracle.json) · [Model kendala job shop OR-Tools](https://developers.google.com/optimization/scheduling/job_shop)

## Reproduksi

Build produksi, 108 uji otomatis, dan alur Manufacturing Review di build statis serta offline lulus. Regresi browser Design Studio juga lulus pada build statis, termasuk sepuluh pasangan fixture dan tiga handoff ke modul lain. Mulai dari source GreenOS dan lingkungan Python planning yang dipasang sesuai lockfile. Variabel REFORGE_CAPP_EVIDENCE dapat diisi dengan path keluaran untuk menangkap ringkasan uji browser saat menjalankan manufacturingBrowser.mjs, termasuk opsi --static untuk build web.

```powershell
npm run build
npm test
npm run test:manufacturing
node manufacturingBrowser.mjs --static
& ../evidence/planning-env/Scripts/python.exe -B benchmarks/alpha/capp-replay.py benchmarks/alpha/capp-replay-offline.json --static-evidence benchmarks/alpha/capp-replay-static.json
```

Slot 4–7 Januari memakai event yang sama untuk merekonsiliasi waktu, listrik, material dan biaya dari ekspor. Target final acceptance tetap 15 Januari 2027.
