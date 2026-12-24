# REFORGE · Physical AI Edge Observer

Versi `reforge-edge-observer-2` mendukung dua sumber di **Edge telemetry**. Path Studio memakai replay job aktif dan model kondisi beban dari data sintetis. Manufacturing Review mengirim kandidat CNC dengan event CAPP, desain, dan setup tertelusur. CSV rekaman tanpa identitas run menyediakan grafik kualitas dan energi observasi.

Untuk koneksi langsung ke satu controller simulator melalui adapter baca-saja, buka [Lab koneksi CNC](edge-lab/README.md). Lab menyajikan observasi lewat API lokal dan dapat mengekspor CSV untuk dianalisis di Edge Observer.

## Alur job terhubung

1. Selesaikan job [DI‑01 dari Design Studio sampai Manufacturing Review](docs/handover/W03_INTEGRATED_ALPHA.md). Pada kartu desain, klik **Tinjau kandidat di Edge**. Header menampilkan revisi setup dan ID run. Plot daya rencana mengikuti waktu tiap event CNC.
2. Uji **Beban berlebih** dan klik temuan untuk melihat ID event dan operasi. **Selisih jam** mendemonstrasikan sampel dekat pergantian event. Sampel ambigu diberi status transisi.
3. Klik **Unduh JSON pasangan** untuk mendapatkan contoh kontrak `reforge-edge-recording` v1 dengan `job-relative-seconds`. Impor rekaman menggunakan identitas lengkap tersebut. Ganti desain atau revisi setup untuk menguji penolakan rekaman lama.
4. Ekspor bukti Edge berisi durasi siklus deklaratif, selisih energi pada cakupan bersama, cakupan waktu rencana, interval hilang, dan event kandidat. Rekaman parsial menghasilkan cakupan dan energi pada interval yang valid. Selisih durasi siklus tersedia untuk rekaman yang dideklarasikan sebagai siklus lengkap dengan awal di detik nol.

ID run dibentuk dari hash input desain, persetujuan, setup, profil, dan replay CNC. Pencocokan memeriksa ID tersebut bersama mesin, snapshot dan revisi setup. Referensi aktif berada di sesi browser. Persetujuan baru menghasilkan ID run baru. Identitas rekaman dan keselarasan waktunya berasal dari deklarasi file. Komisioning pilot tetap memerlukan verifikasi jam dan sumber rekaman.

Pada replay job terhubung, batas residual daya dipelajari menggunakan 256 sampel sintetis terpisah. Uji deviasi mengecualikan jendela yang melintasi batas event berdasarkan periode sampel dan ketidakpastian waktu yang dideklarasikan. Temuan membutuhkan dua sampel valid berturut-turut pada event yang sama. Rekaman impor dengan sumber `recorded` dan identitas yang cocok mendapat pembandingan waktu dan energi. Penilaian anomali mesin fisik menunggu kalibrasi lapangan.

## Replay Path Studio dan impor CSV

1. Pilih mode dan geometri di **Path Studio**. Buka **Edge telemetry**. Geser timeline atau putar job.
2. Pada **Skenario sensor**, pilih **Beban berlebih** untuk menguji deviasi daya atau **Sampel hilang** untuk menguji kualitas sinyal. Klik temuan untuk pindah ke timestamp kejadian.
3. Klik **Ekspor bukti Edge**. JSON berisi ID profil dan job simulasi, waktu pengamatan, parameter model, daya nominal, daya observasi, estimasi kondisi, temuan, dan rekonsiliasi energi.
4. Untuk log sensor, unduh **templat CSV**, isi metadata dan sampel di bawah, lalu pilih **Impor CSV telemetri**. Grafik, cakupan, dan energi tersedia untuk file yang valid. Inferensi pada rekaman mesin menunggu kalibrasi dan penyelarasan job yang terverifikasi.

## Model dan kontrak data

Pada tiap mode, estimator mempelajari persentil 2,5 dan 97,5 dari 96 sampel daya sintetis berlabel per kondisi. Label yang didukung adalah mirip siaga, mirip gerak tanpa proses, dan mirip proses aktif. Jika satu pengukuran cocok dengan satu pita, estimator mengeluarkan kondisi tersebut. Pita yang tumpang tindih, nilai di luar pita, dan sampel invalid menghasilkan `unknown`. Model menerima daya sebagai input. Fase pada lintasan dipakai kemudian untuk mencari selisih terhadap rencana. Dua sampel valid berturut-turut di luar pita rencana menghasilkan temuan review.

Header CSV versi 1 menggunakan format berikut.

```csv
machine_id,source,process,sample_interval_s,t_s,power_kw,quality
KYM-EDGE-01,recorded,Welding,0.5,0,1.2,ok
KYM-EDGE-01,recorded,Welding,0.5,0.5,1.5,ok
KYM-EDGE-01,recorded,Welding,0.5,1,,invalid
```

- Gunakan satu mesin, proses, sumber dan periode nominal per file. Proses menggunakan `Milling`, `Lathe`, `Laser` atau `Welding`. Sumber memakai `synthetic` atau `recorded` sesuai deklarasi pengunggah.
- Gunakan detik relatif terhadap awal perekaman, urut naik dan tanpa duplikat. Masukkan daya aktif dalam kW dengan titik desimal. Sampel `invalid` memakai kolom daya kosong.
- Energi memakai daya sampel awal dikalikan durasi menuju sampel berikutnya. Kedua pembacaan harus valid dan interval maksimal 1,5 kali periode nominal. Cakupan dihitung dari interval yang masuk perhitungan dan rentang rekaman. Perbandingan terhadap rencana memakai irisan interval observasi yang valid dengan durasi event. Energi observasi di luar jendela rencana tetap tercatat dalam total observasi.

## Verifikasi menuju pilot

| Gerbang | Bukti yang diperiksa |
| --- | --- |
| Replay sintetis | Empat profil diuji pada job dan seed observasi yang berbeda dari kalibrasi. Uji mencakup fase beban, energi, deteksi beban berlebih dan paket hilang, serta penolakan format dan timestamp keliru. |
| Data akuisisi fisik | Cocokkan jam Edge dan catatan job, catat ID mesin, unit, serta kualitas sampel. Bandingkan integrasi kWh dengan meter referensi dan rekam pengulangan kondisi yang sama. |
| Validasi mesin | Fit pita pada sesi kalibrasi berlabel yang ditandai operator. Uji pada sesi dan job yang dipisahkan sebelum fit. Laporkan confusion matrix, coverage, temuan keliru per jam, dan waktu deteksi per proses. |
| Human review | Setiap temuan mendukung penyelidikan operator. Persetujuan penggunaan fisik memerlukan commissioning dan validasi engineering. Kinerja pada sensor atau controller Kiyometa masih menunggu pengukuran. |

Jalankan `npm test`, `npm run build`, `npm run test:physical-ai`, dan `npm run test:integrated-alpha`. Uji browser mencakup build offline serta statis, replay, ekspor bukti, impor CSV dan JSON pasangan, invalidasi setup, serta tampilan mobile EN/ID/JP. Jalur lanjutannya adalah adapter telemetri baca-saja yang mengirimkan kontrak pengamatan ini ke server melalui Wi‑Fi dan verifikasi kesetaraan apabila model akan dipindah ke perangkat Edge.
