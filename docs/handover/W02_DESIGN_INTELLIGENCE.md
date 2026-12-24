# Week 02 · Design Intelligence · Slot 28–30 Desember

Kandidat Alpha diuji pada worktree audit/w01-session-a. Target final acceptance tetap **15 Januari 2027**. Sesi ini memakai tiga jenis bukti, yaitu kasus konformansi publik NIST, contoh GD&T sintetis REFORGE, dan data pelatihan sintetis CADSynth. Perubahan tersedia di build lokal. [Roadmap](../ROADMAP.md) · [Baseline Session B](W01_SESSION_B.md)

## Uji upload PDF dan STEP di Design Studio

| Kasus | Hasil uji |
| --- | --- |
| **NIST FTC-08** · PDF asli dan raster | OCR menemukan sel A/B/C. Sorotan cocok dengan muka AP242 M1-F4, M1-F18, dan M1-F17. Uji memeriksa warna pada hasil render setiap muka dan mode semua datum. |
| **NIST FTC-08** · frame miring halaman 2 | Setelah tiga sudut frame ditandai, terbaca dua tingkat 0,04 dan 0,02 inci, dengan simbol diameter, modifier MMC, serta urutan D → B → C pada kedua tingkat. Hasil cocok dengan kontrol AP242 #61 dan 10 muka. Status review tetap pending. |
| **NIST CTC-03** · PDF asli dan raster | OCR menemukan A/B/C pada sumber gambar. Setiap datum cocok dengan dua muka STEP. A → M1-F89 dan M1-F96. B → M1-F12 dan M1-F13. C → M1-F10 dan M1-F11. |
| **DI-51 sintetis** · PDF vektor dan raster | Tiga tingkat position terbaca sebagai ⌀0,24 A→C→B, ⌀0,12 A→C, dan ⌀0,04 tanpa datum. Keempat muka bore berdiameter 58 mm cocok di kedua PDF. Uji membedakan bore dari counterbore konsentris melalui diameter, posisi dan batas Z. |
| **Kontrol mismatch** | Mengganti STEP FTC-08 dengan model lain bernama sama mengosongkan tautan GD&T dan datum pada viewer dan ekspor. |
| **Kontrol tanpa PMI** | CTC-03 AP203 tetap menampilkan simbol OCR A/B/C. Viewer mempertahankan status belum terhubung saat relasi muka tidak tersedia. |
| **STEP Alpha 2 planar** | Build dist dan HTML offline cocok dengan 13 keluaran label dan skor referensi Python pada pose asli dan pose yang diputar. |

Nomor muka viewer dipetakan ke entitas STEP dan hash sumber di manifest fixture. Cakupan uji frame miring memakai pemilihan tiga sudut. [FTC-08](../../design-fixtures/nist-datums/expected.json) · [CTC-03](../../design-fixtures/nist-ctc03/expected.json) · [DI-51](../../design-fixtures/independent-verification/expected.json) · [Sumber NIST](https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-validation)

### Koreksi selama replay

- DI-51 menggunakan hash PDF dasar di slot hash PDF suplemen. Browser mengenali berkas raster, tetapi tidak mengenali pasangan vektor untuk sorotan otomatis. Manifest sekarang mencantumkan kedua hash dan langkah reproduksi memverifikasi bytes suplemen serta hash yang dilaporkan aplikasi.
- Tombol **Tampilkan semua muka datum** sebelumnya bisa tetap mengikuti penyaringan frame aktif. Mode tersebut sekarang mencakup semua datum yang sudah terhubung, termasuk saat frame GD&T masih dipilih. Uji browser memeriksa daftar ID A/B/C serta piksel sorotan.

## Pelatihan lokal untuk fitur melengkung

Arsip graf CADSynth CC BY 4.0 berhasil diverifikasi sesuai SHA-256 publik. **6.062 part dan 169.563 muka** masuk evaluasi terkelompok. Pada **944 part holdout**, model terpilih mencapai **91,89% macro-F1** untuk through hole, circular end pocket, blind hole, dan other. Baseline yang memakai deskriptor muka tanpa tetangga mencapai **67,10%** pada partisi yang sama. Untuk blind hole, ambang yang dipilih pada validasi mencapai **92,31% precision** dan **52,00% recall** di holdout. Data mentah awal MFCAD++ dan Durham tetap tercatat sebagai kandidat sumber terpisah. [Kartu model](../../ml/curved-cadsynth/README.md) · [Arsip berlabel](https://zenodo.org/records/23602506)

Model baru menerima graf B-rep CADSynth dan berjalan offline. Integrasi ke upload STEP perlu pemeriksaan kesetaraan ekstraktor browser, ID muka, dan set uji CAD lain. Design Studio menggunakan alur STEP Alpha 2 planar dan pengaitan PMI yang sudah diuji.

## Bukti dan reproduksi

- Jalankan `npm run build`, lalu `npm run benchmark:design-slot` untuk mengulang 10 skenario pada build statis dan offline. Laporan mencatat keluaran uji dan hash build. [Hasil browser](../../benchmarks/alpha/design-slot-results.json)
- Jalankan `npm test` untuk suite numerik dan regresi. Panduan pelatihan, bobot, pembagian part, dan skor tiap kelas ada bersama [model offline](../../ml/curved-cadsynth/README.md).
- Slot berikutnya, **31 Desember–3 Januari**, berfokus pada rencana CAPP dari snapshot yang disetujui. Korpus master plan menggunakan DI-01, DI-12, dan kontrol dependensi yang tidak feasible.
