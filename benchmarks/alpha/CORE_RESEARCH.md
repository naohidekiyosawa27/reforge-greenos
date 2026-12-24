# Riset Nesting, CAPP, dan Path AI untuk Alpha

Eksperimen ini melanjutkan cakupan TD-04, TD-03, serta pembanding waktu Path AI dalam roadmap. Seluruh input sintetis. Hasil menyimpan hash fixture, hash runner, versi Python dan versi pustaka. Setiap runner menghasilkan laporan yang sama dalam dua eksekusi. [Roadmap](../../docs/ROADMAP.md) · [Baseline Alpha](README.md)

## Nesting 2D

First-fit dan CP-SAT memakai sheet, urutan input, pilihan rotasi dan grid penempatan yang sama. First-fit mengikuti urutan fixture. CP-SAT memaksimalkan luas nominal part yang dimuat. Jarak minimum antarpart adalah kerf nominal ditambah web yang disisakan. Margin tepi diperiksa terpisah. Pemeriksa hasil membangun ulang tiap poligon dari vertex mentah dan menguji rotasi, margin, luas irisan serta jarak. Pencarian dan pemeriksa memakai GEOS sebagai kernel geometri bersama. [Fixture](planning/fixtures.json) · [Hasil](planning/reference-results.json)

| Fixture | Luas first-fit | Luas CP-SAT |
| --- | ---: | ---: |
| Dua part dengan margin dan jarak minimum | 32 mm² | 32 mm² |
| Rotasi 90° diperlukan | 40 mm² | 40 mm² |
| Poligon cekung | 25 mm² | 70 mm² |
| Part di dalam lubang pada fixture sintetis | 52 mm² | 52 mm² |
| Segitiga bersentuhan di diagonal pada jarak nol | 16 mm² | 16 mm² |
| Part lebih besar dari area yang bisa dipakai | 0 mm² | 0 mm² |

Pada kasus cekung, utilisasi berdasarkan luas sheet bruto naik dari **20,7% ke 57,9%**. CP-SAT membuktikan optimum pada kandidat grid per fixture. Kasus dengan luas sama tetap dicatat. Kontrol negatif mencakup pelanggaran margin, orientasi, jarak, dan overlap interior. Slot geometris di dalam lubang masih memerlukan verifikasi urutan potong dan penopang untuk proses fisik.

## Penjadwalan CAPP

Pembanding greedy memilih operasi siap menurut urutan fixture dan menempatkannya pada mesin yang memberi waktu selesai paling awal. CP-SAT meminimalkan makespan lalu energi pada makespan optimum. Pemeriksa menyusun ulang perhitungan waktu dan energi dari penugasan dan memeriksa presedensi, kelayakan mesin, durasi, horizon serta konflik mesin. Nilai energi adalah parameter fixture per pilihan mesin dalam Wh. [Model job shop OR-Tools](https://developers.google.com/optimization/scheduling/job_shop)

| Fixture | Greedy | CP-SAT |
| --- | --- | --- |
| Mesin alternatif dan persaingan kapasitas | 6 s, 18 Wh | **4 s, 15 Wh** |
| Durasi sama dengan biaya energi berbeda | 4 s, 10 Wh | **4 s, 4 Wh** |
| Rantai tiga operasi | 7 s, 11 Wh | 7 s, 11 Wh |
| Ketergantungan melingkar | Tanpa jadwal | `INFEASIBLE` |
| Horizon lebih pendek dari durasi minimum | Tanpa jadwal | `INFEASIBLE` |

Pemeriksa juga menolak penugasan contoh dengan bentrok mesin, presedensi salah, dan mesin di luar daftar operasi. Riset ini mulai dari operasi yang sudah ditentukan. Langkah inferensi operasi dari CAD dan ketersediaan mesin bengkel belum diuji menggunakan eksperimen ini. [Runner](planning/run.py) · [Penugasan lengkap dan hasil kontrol](planning/reference-results.json)

## Waktu gerak dengan batas jerk

Tiga fixture gerak satu sumbu memakai posisi awal dan akhir diam. Bentuk profil analitis mencakup ramp jerk simetris, plateau percepatan, dan cruise. Sebagai cek referensi pertama, empat ramp masing-masing 0,5 s pada jerk 2 mm/s³ menghasilkan perpindahan 0,5 mm dan durasi 2 s. Untuk fixture plateau, fase akselerasi berdurasi 3 s dan kecepatan puncak 4 mm/s sehingga perpindahan pergi-rem mencapai 12 mm. Fixture cruise menambah 8 mm pada 4 mm/s.

| Fixture | Waktu `moveSeconds` GreenOS | Waktu analitis dengan jerk | Ruckig |
| --- | ---: | ---: | ---: |
| Empat ramp jerk | 0,447 s | 2,000 s | 2,000 s |
| Plateau percepatan | 4,899 s | 6,000 s | 6,000 s |
| Cruise | 7,000 s | 8,000 s | 8,000 s |

Nilai pembanding dicek langsung terhadap `moveSeconds` dari kode aplikasi. Ruckig cocok dengan tiga referensi dan memenuhi cek endpoint serta puncak kecepatan dan percepatan pada 1.200 interval sampel per kasus. Jerk diperiksa sebagai perubahan percepatan rata-rata per interval. Hasil menunjukkan selisih waktu yang timbul saat memasukkan jerk pada fixture ini. Perbandingan controller, lintasan multi-sumbu, dan siklus mesin terukur membutuhkan bukti lanjutan. [Fixture](motion/fixtures.json) · [Hasil](motion/reference-results.json) · [Runner](motion/run.py) · [Dokumentasi Ruckig](https://github.com/pantor/ruckig#offline-calculation)

## Reproduksi di Windows

Uji lokal memakai CPython 3.11.9 x64, OR-Tools 9.15.6755, Shapely 2.2.0 dengan GEOS 3.14.1, dan Ruckig 0.19.4. File lock mengunci dependensi wheel beserta hash. OR-Tools dan Shapely diuji dalam satu lingkungan, Ruckig dalam lingkungan terpisah. Pustaka CPU ini diuji langsung pada workstation. Notice Shapely mencantumkan lisensi Shapely, GEOS, dan komponen Windows. [OR-Tools](https://pypi.org/project/ortools/9.15.6755/) · [Shapely](https://pypi.org/project/shapely/2.2.0/) · [Ruckig](https://pypi.org/project/ruckig/0.19.4/)

Jalankan dari root checkout untuk membuat ulang lingkungan dan menghasilkan JSON.

```powershell
uv venv --python 3.11 ../evidence/planning-env
uv pip sync benchmarks/alpha/planning/requirements-win-x64-py311.txt --python ../evidence/planning-env/Scripts/python.exe --only-binary :all: --require-hashes
& ../evidence/planning-env/Scripts/python.exe -B benchmarks/alpha/planning/run.py

uv venv --python 3.11 ../evidence/motion-env
uv pip sync benchmarks/alpha/motion/requirements-win-x64-py311.txt --python ../evidence/motion-env/Scripts/python.exe --only-binary :all: --require-hashes
& ../evidence/motion-env/Scripts/python.exe -B benchmarks/alpha/motion/run.py
```

Bukti ini menambah **14 fixture dan sembilan kontrol penolakan** pada jalur riset Alpha. Laporan sebelumnya tetap cocok dengan hash baseline yang telah dibekukan dan **104 uji aplikasi** lulus. Penetapan cakupan Alpha memakai hasil fixture yang relevan dan review manusia. Target tetap 15 Januari 2027. [Audit adopsi](../../docs/research/ALPHA_UPSTREAM_AUDIT.md)

## Review nesting di GreenOS

Buka **Circular Materials → Nesting benchmark**. Enam fixture menampilkan first-fit dan CP-SAT dengan skala lembar yang sama. Pilih ID part untuk melihat posisi dan rotasi di kedua layout. **Export nesting evidence** menyimpan fixture, hasil benchmark, versi pustaka, dan hash sumber.

Panel memutar ulang hasil riset yang telah direkam pada grid sintetis. Jalankan `npm run test:nesting` setelah build untuk memeriksa geometri gambar, unduhan, dan tampilan mobile. [Fixture dan hasil solver](planning/reference-results.json)
