# PDF Lokal

Kumpulan 20 alat PDF yang mirip iLovePDF, tetapi **berjalan sepenuhnya di perangkat Anda**. File PDF tidak pernah diunggah ke server mana pun, dan semua alat tetap bisa dipakai tanpa internet.

## Tiga cara memakai

| Cara | Cocok untuk | Langkah |
|---|---|---|
| **1. Buka di browser** | Coba cepat | Buka **https://ezasyabani.github.io/Pdftools/** |
| **2. Install sebagai aplikasi** | Pemakaian sehari-hari, pembaruan otomatis | Buka alamat di atas, lalu klik **Install sebagai aplikasi** (atau ikon install di bilah alamat Chrome/Edge). Setelah itu PDF Lokal tetap jalan walau tanpa internet. |
| **3. Versi folder (ZIP)** | Komputer yang benar-benar offline, atau dibagikan lewat flashdisk | Unduh ZIP dari halaman [Releases](https://github.com/ezasyabani/Pdftools/releases/latest), **ekstrak dulu**, lalu klik dua kali `index.html`. |

Versi ZIP tersedia dalam dua pilihan: **lengkap** (termasuk OCR, sekitar 9 MB) dan **tanpa OCR** (lebih kecil). Kalau `index.html` dibuka langsung dari dalam ZIP tanpa diekstrak, alat-alatnya tidak akan berjalan.

## Alat yang tersedia

**Atur halaman:** Gabung PDF, Pisah PDF, Atur Halaman (urutkan, putar, hapus, sisipkan halaman kosong atau halaman dari PDF lain), Hapus Halaman

**Optimalkan:** Kompres PDF, OCR (jadikan PDF hasil scan bisa dicari dan disalin; bahasa Indonesia dan Inggris)

**Konversi:** Gambar ke PDF, PDF ke Gambar, PDF ke Teks (`.txt` atau Markdown)

**Edit PDF:**
- Edit PDF: tambah teks, gambar, kotak, coretan, atau tutup bagian dengan warna putih.
- Tanda Tangan: digambar, diketik, atau dari foto, lengkap dengan tanggal.
- Isi Formulir
- Potong (Crop), termasuk pemangkasan tepi kosong otomatis
- Putar PDF
- Nomor Halaman
- Watermark

**Keamanan:**
- Kunci PDF (AES-256)
- Buka Kunci PDF
- Sensor (Redact): permanen, bisa mencari kata secara otomatis.
- Bandingkan PDF: perbedaan teks dan tampilan.

Fitur yang ada di semua alat:
- Pratinjau hasil sebelum diunduh.
- Penampil layar penuh dengan zoom: tombol − / +, Ctrl + roda mouse, klik dua kali, atau cubit (*pinch*) di HP.
- Urutan file dan halaman bisa diubah dengan diseret (di HP: tekan lama lalu geser) atau dengan tombol ◀ ▶.
- Tombol **Batal** dan perkiraan sisa waktu untuk proses yang lama.
- Kalau hasilnya banyak file, semuanya dikemas otomatis menjadi satu ZIP.

Editor (Edit PDF, Tanda Tangan, Sensor):
- Undo/redo (Ctrl+Z / Ctrl+Y).
- Ketik langsung di kotak teks (klik dua kali untuk mengubahnya).
- Garis bantu otomatis agar objek rata dengan tepi atau tengah halaman dan objek lain. Tahan Alt untuk mematikannya.
- Huruf di luar Latin Barat (misalnya Ş, Ω, Ж) otomatis memakai font Unicode.

### Catatan penting

- **Tanda Tangan** menghasilkan tanda tangan *visual* (gambar), bukan tanda tangan elektronik bersertifikat (TTE).
- **Sensor** mengubah halaman yang disensor menjadi gambar, supaya teks di balik kotak hitam benar-benar hilang. Akibatnya, teks di halaman itu tidak bisa dipilih lagi.
- **Kompres** biasanya hanya mengecilkan gambar di dalam PDF, sehingga teks tetap bisa dipilih. Untuk hasil scan yang tetap besar, tersedia *mode ekstrem* yang mengubah setiap halaman menjadi gambar.
- **Hapus Halaman, Atur Halaman, dan Buka Kunci** mempertahankan bookmark, formulir, dan metadata dokumen.
- **Edit PDF** tidak bisa mengubah teks asli secara langsung. Cara menggantinya: tutup tulisan lama dengan *Tutup putih*, lalu tulis teks baru di atasnya.
- **Belum didukung:** konversi Word, Excel, atau PowerPoint ke PDF dan sebaliknya; ringkasan dan terjemahan dengan AI; serta PDF/A. Semua ini butuh mesin pengolah dokumen atau model AI yang terlalu besar untuk berjalan di browser.

## Struktur proyek

```
src/
  lib/core.mjs        fungsi murni tanpa DOM: rentang halaman, ZIP, diff, pemetaan rotasi, dll. (diuji unit test)
  lib/common.js       kerangka halaman alat: berkas, penampil, pratinjau, proses, hasil
  lib/editor.js       editor untuk Edit PDF, Tanda Tangan, dan Sensor
  lib/pwa.js          notifikasi dan service worker (skrip biasa, dipakai semua halaman)
  lib/style.css
  tools/registry.js   daftar alat (nama, ikon, kelompok, nama halaman)
  tools/<alat>.js     kode tiap alat (modul ES)
  pages/              template index.html, tool.html, sw.js
  ocr/worker-entry.js mesin OCR (Tesseract WebAssembly)
build.js              merakit semuanya ke dist/ dengan esbuild
test/unit/            unit test (node --test)
test/*.py             tes end-to-end di Chromium (offline, file:// dan http)
```

Kode ditulis sebagai modul ES. `build.js` membundel tiap alat menjadi satu skrip biasa (`dist/alat/<alat>.js`), karena browser tidak mengizinkan modul ES di halaman yang dibuka dari `file://`. Pustaka besar dimuat dengan `<script src>`, sedangkan *worker* dijalankan dari blob. Berkas yang hanya dipakai sesekali, yaitu paket OCR (`dist/ocr/`) dan font Unicode (`dist/extra/`), baru dimuat saat dibutuhkan.

## Untuk pengembang

```bash
npm install
npm run test:unit   # unit test, cepat (tanpa browser)
npm run build       # menghasilkan dist/
npm run serve       # membuka dist/ di http://localhost:8000
npm test            # unit test + build + semua tes end-to-end
```

Tes end-to-end membutuhkan Python, Playwright (Chromium), Pillow, pypdf, dan poppler-utils. GitHub Actions menjalankan semua tes setiap ada push. Situs Pages hanya diperbarui kalau semua tes lolos. Rilis ZIP dibuat otomatis saat rilis diterbitkan dari halaman Releases.

## Pustaka pihak ketiga

- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib): lisensi MIT
- [PDF.js](https://github.com/mozilla/pdf.js): lisensi Apache-2.0
- [@cantoo/fontkit](https://github.com/cantoo-scribe/fontkit) dan [DejaVu Sans](https://dejavu-fonts.github.io/): lisensi MIT dan lisensi bebas DejaVu (untuk huruf di luar Latin Barat)
- [tesseract-wasm](https://github.com/robertknight/tesseract-wasm) dan [Tesseract](https://github.com/tesseract-ocr/tesseract): lisensi BSD-2 dan Apache-2.0
- Data bahasa Tesseract ([tessdata](https://github.com/tesseract-ocr/tessdata_best)): lisensi Apache-2.0
