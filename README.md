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

**Atur halaman:** Gabung PDF, Pisah PDF, Atur Halaman (urutkan, putar, hapus lewat pratinjau), Hapus Halaman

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
- Penampil layar penuh: klik thumbnail mana pun.
- Pratinjau langsung untuk watermark dan nomor halaman.
- Kalau hasilnya banyak file, semuanya dikemas otomatis menjadi satu ZIP.

### Catatan penting

- **Tanda Tangan** menghasilkan tanda tangan *visual* (gambar), bukan tanda tangan elektronik bersertifikat (TTE).
- **Sensor** mengubah halaman yang disensor menjadi gambar, supaya teks di balik kotak hitam benar-benar hilang. Akibatnya, teks di halaman itu tidak bisa dipilih lagi.
- **Kompres** juga mengubah halaman menjadi gambar. Cara ini paling efektif untuk PDF hasil scan.
- **Edit PDF** tidak bisa mengubah teks asli secara langsung. Cara menggantinya: tutup tulisan lama dengan *Tutup putih*, lalu tulis teks baru di atasnya.
- **Belum didukung:** konversi Word, Excel, atau PowerPoint ke PDF dan sebaliknya; ringkasan dan terjemahan dengan AI; serta PDF/A. Semua ini butuh mesin pengolah dokumen atau model AI yang terlalu besar untuk berjalan di browser.

## Struktur proyek

```
src/
  pages/index.html, tool.html, sw.js   template halaman utama, halaman alat, dan service worker
  lib/common.js                        kode bersama (penampil, pratinjau, ZIP, alur proses)
  lib/editor.js                        editor untuk Edit PDF, Tanda Tangan, dan Sensor
  lib/style.css
  tools/registry.js                    daftar alat (nama, ikon, kelompok, nama halaman)
  tools/<alat>.js                      kode tiap alat
  ocr/worker-entry.js                  mesin OCR (Tesseract WebAssembly)
  icons/
build.js                               merakit semuanya ke dist/
```

Hasil build (`dist/`):

```
index.html
alat/<nama-alat>.html + .js
lib/        pdf-lib, PDF.js, dan kode bersama (dipakai semua alat, tidak digandakan)
ocr/        paket OCR (opsional), dimuat hanya saat alat OCR dipakai
manifest.webmanifest, sw.js, icons/    untuk aplikasi yang bisa di-install
```

Semua pustaka dimuat dengan `<script src>` biasa, dan *worker* dijalankan dari blob. Dengan cara ini, versi folder tetap berjalan saat dibuka langsung dari `file://`.

## Untuk pengembang

```bash
npm install
npm run build    # menghasilkan dist/
npm run serve    # membuka dist/ di http://localhost:8000
npm test         # tes otomatis semua alat (butuh Python, Playwright, Pillow, pypdf, poppler-utils)
```

Rilis ZIP dibuat otomatis oleh GitHub Actions setiap kali ada tag baru, misalnya `git tag v2.0.1 && git push --tags`. Situs GitHub Pages diperbarui otomatis setiap ada push ke `main`.

## Pustaka pihak ketiga

- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib): lisensi MIT
- [PDF.js](https://github.com/mozilla/pdf.js): lisensi Apache-2.0
- [tesseract-wasm](https://github.com/robertknight/tesseract-wasm) dan [Tesseract](https://github.com/tesseract-ocr/tesseract): lisensi BSD-2 dan Apache-2.0
- Data bahasa Tesseract ([tessdata](https://github.com/tesseract-ocr/tessdata_best)): lisensi Apache-2.0
