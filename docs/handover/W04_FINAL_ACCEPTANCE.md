# REFORGE AI Integrated Alpha · Final acceptance 15 Januari 2027

Paket ini mendukung keputusan Product Owner dan reviewer engineering. Kandidat 8–10 Januari diuji ulang dari build offline dan statis yang cocok dengan checksum saat dikunci. Build ulang dari checkout bersih dan lockfile mengulang HTML offline serta seluruh 52 file statis secara identik sebelum perbaikan.

## Regresi dan perbaikan

| Pemeriksaan | Kandidat 8–10 Januari | Kandidat RC2 |
| --- | --- | --- |
| Edge setelah memilih lintasan asli di Path Studio | Indikator daya membaca lintasan optimasi, sementara timeline berakhir pada 248,83 s dari lintasan asli. Pengujian mereproduksi masalah di build offline dan statis. | Timeline memakai 186,36 s dari lintasan optimasi. Selama pengelasan, daya cocok dengan event ekspor, 6,1 kW. Pada akhir job, playback berhenti dan indikator menunjukkan 0,0 kW. |
| Uji Setup Studio statis | Runner lama membuat konteks browser offline untuk URL HTTP. Percobaan berikutnya menangkap skrip yang disisipkan oleh antivirus pada loopback HTTP. | Uji memakai origin pengujian terisolasi dengan file build dan header hosting yang sama. Pemeriksaan request eksternal tetap aktif. |

## Matriks penerimaan

| Gerbang | Bukti teknis yang diperiksa |
| --- | --- |
| G1 · Reproduksi | Checkout bersih, `npm ci`, `npm run build`, checksum artefak, source archive dari commit kandidat, dan pengujian browser offline serta statis. |
| G2 · Approval dan semantik | PDF–STEP DI‑01 sampai ekspor, persetujuan revisi, propagasi CAPP dan setup, penolakan paket usang dan file pasangan yang salah. Pembanding LinuxCNC rs274 meluluskan 34 pemeriksaan pada subset RMIR sintetis. |
| G3 · Kendala dan sains | Pembanding Path atas 37 job menemukan rute minimum pada 35/35 kasus dalam batas pencarian eksak. Pemeriksaan fixture, volume stok, presedensi, nesting dan waktu diulang. Pembanding fisika dan ekonomi membaca log browser untuk 14 skenario per distribusi, dengan 22.061 pembandingan dan empat kontrol negatif per distribusi. |
| G4 · Bukti dan persetujuan | Paket menyertakan sumber, lisensi komponen, checksum, ekspor event dan hasil verifikasi. Keputusan rilis tetap di tangan Product Owner dan reviewer engineering. |

Cakupan uji antarmuka mencakup Path Studio, Universal Compiler, Edge Telemetry, Circular Materials, Data Lab, Verification, Resource AI, Setup Studio, CNC Studio, Design Studio, Manufacturing Review, dan Schedule Planner. Uji tambahan mencakup startup, EN/ID/JP, tampilan mobile, sembilan animasi galeri, GD&T komposit dan OCR, datum A/B/C, kontrol STEP geometry-only, model Alpha, serta pembatalan hasil setelah perubahan desain atau setup.

DI‑01 tetap merupakan demo terintegrasi pada profil CNC sintetis. Geometri, daya dan biaya dihitung dari event simulasi dan input asumsi. Keakuratan teknik untuk mesin produksi, pencekaman dan holder penuh, pengukuran kualitas, kompatibilitas controller, dan telemetri fisik memerlukan validasi terpisah. Ekspor menghasilkan bukti review. Persetujuan operator dan validasi engineering diperlukan sebelum penggunaan fisik.

## Keputusan reviewer

| Pemeriksaan | Keputusan |
| --- | --- |
| Tinjau hasil uji dan ulangi demo DI‑01 dari persetujuan hingga ekspor | Menunggu reviewer engineering |
| Setujui cakupan demo Alpha, bahan distribusi, dan publikasi | Menunggu Product Owner |
| Catat keputusan akhir dan commit yang diotorisasi | Menunggu final acceptance 15 Januari |

Untuk reproduksi dari source archive, jalankan `npm ci`, `npm test`, `npm run build`, lalu `node benchmarks/alpha/acceptance-browser.mjs <folder-bukti>`. Laporan browser memisahkan hasil uji dari observasi penggunaan mesin. Kandidat 8–10 Januari tersimpan sebagai titik rollback lokal, dengan masalah timeline Edge yang tercatat di atas. [Prosedur demo DI‑01](W03_INTEGRATED_ALPHA.md) · [Runner uji browser](../../benchmarks/alpha/acceptance-browser.mjs)
