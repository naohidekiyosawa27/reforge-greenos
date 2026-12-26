# REFORGE GreenOS · CNC Studio

## Cara mendemokan

Buka **CNC Studio** dari menu. Pilih **Generic 3-axis demonstrator**, **Twin pocket plate**, dan **Zig-zag**. Tekan **Play** atau geser timeline. Gunakan tombol fase di **Operation sequence and tool changes** untuk melihat pengembalian pahat, indeks magazine, dan pemasangan pahat selanjutnya. Gunakan **Baseline** dan **Optimized** untuk membandingkan stok dan urutan kerja. **Export study JSON** menyimpan profil, parameter, semua segmen, pengurangan stok, dan hasil perbandingan untuk review.

## Cakupan implementasi

| Yang tersedia | Cakupan |
|---|---|
| Simulator milling vertikal 3-axis | Dua benda kerja sintetis, face milling, pocket milling berlapis, dan drilling silinder |
| Jalur numerik | Unidirectional, zig-zag, concentric offset. Di setiap perbandingan, strategi, pahat, dan geometri keluaran tetap sama. |
| ATC | Retract ke elevasi demo, pindah ke posisi pertukaran, pengembalian, indeks, pemasangan, dan perubahan pahat pada scene serta status. Durasi profil adalah durasi satu pergantian penuh. Fraksi per fase bersifat ilustratif. |
| Katalog | 47 operasi, 30 resep parametrik, 20 strategi, tujuh kategori mesin. Entri di luar cakupan simulator ditandai sebagai referensi. |
| Profil | Profil sintetis, Haas VF-2, Haas ST-20, Spinner U5-630, dan editor profil lokal. Parameter yang tidak tersedia berstatus unknown. |

ST-20 dan Spinner adalah referensi katalog. Turning tetap tersedia di modul Path Studio lama. Horizontal milling, rotary 4-axis, indexed 3+2, simultaneous 5-axis dan turn-mill belum memiliki solver di CNC Studio.

## Hasil contoh sintetis

Default **Twin pocket plate / Zig-zag / Generic 3-axis** mengevaluasi enam urutan yang memenuhi dependensi pekerjaan. Urutan awal FACE, POCKET-A, HOLE-A, POCKET-B, HOLE-B memerlukan lima pemuatan termasuk pemuatan pertama. Urutan kandidat FACE, POCKET-A, POCKET-B, HOLE-A, HOLE-B memerlukan tiga pemuatan.

| Metrik | Baseline | Kandidat |
|---|---:|---:|
| Pemuatan pahat | 5 | 3 |
| Durasi ATC | 25 s | 15 s |
| Estimasi cycle time | 391,68 s | 379,85 s |
| Stok terbuang pada grid | 22.104 mm³ | 22.104 mm³ |
| Estimasi energi total | 0,20665 kWh | 0,20057 kWh |

Tujuan pencarian adalah meminimalkan jumlah pemuatan sambil mempertahankan dependensi. Perubahan jarak, durasi, volume, dan energi dihitung kembali dari lintasan. Profil OEM tidak memiliki asumsi daya listrik terpasang, sehingga energi total tampil sebagai N/A.

## Metode dan batas model

- Lintasan dibuat di XYZ dalam mm. Durasi per segmen memakai model rest-to-rest segitiga atau trapesium saat percepatan tersedia dan kecepatan konstan saat belum tersedia.
- Stok memakai heightfield 2 mm. Sapu tip melingkar memperbarui tinggi sel dan volume yang baru dibuang. Model bor memakai penampang silinder. Bentuk visual tip pahat dapat berbeda dari simplifikasi yang dipakai untuk stok.
- Kecepatan spindle, feed, MRR, daya potong, dan torsi nominal memakai persamaan pada spesifikasi. Energi menggabungkan asumsi daya idle dan auxiliary dengan kerja penghilangan volume. Konversi memakai 1 kWh = 3,6 × 10⁹ N·mm. Volume discretized tidak mengukur scrap atau material reuse aktual.
- Ada flag untuk rentang perjalanan dan envelope fixture yang tersedia. Profil default tidak menyediakan fixture terukur. Status lain tetap unverified. Prediksi ini membutuhkan verifikasi holder, jalur aktual controller, fixturing, dan parameter proses.
- Semua perhitungan deterministik. Python/XGBoost, ONNX, dan kernel CAD bebas belum diaktifkan karena spesifikasi terlampir berakhir di tengah mekanika milling dan belum menyertakan model tervalidasi atau kriteria untuk fitur tersebut.
- Ekspor berbentuk laporan review dan memuat record lintasan, fase, energi, volume dan status pemeriksaan. Aplikasi menggunakan simulasi digital dan persetujuan operator sebelum perubahan produksi.

## Referensi mesin

- [Haas UK VF-2](https://www.haas.co.uk/machines/vf-2/) dan [spesifikasi Haas VF-2](https://legacy-aem.haascnc.com/content/haascnc/en/machines/vertical-mills/vf-series/models/small/vf-2.html).
- [Spesifikasi Haas ST-20](https://legacy-aem.haascnc.com/content/haascnc/en/machines/lathes/st/models/standard/st-20.html).
- [CNC machining data repository dan konfigurasi Spinner U5-630](https://pmc.ncbi.nlm.nih.gov/articles/PMC12269468/).

## Build dan pengujian

Node.js 24. Jalankan `npm ci`, `npm run build`, `npm test`, `npm run test:cnc`, `npm run test:setup`, dan `npm run test:regression`. Build statis berada di `dist`. Buka `Buka-GreenOS.html` tanpa instalasi tambahan atau pakai `npm run dev` saat mengedit source. Pengujian browser menggunakan Edge dan Playwright.
