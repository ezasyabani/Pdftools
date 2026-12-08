# PDF Lokal

Alat PDF yang mirip iLovePDF, tetapi **berjalan sepenuhnya di komputer Anda tanpa internet**. Semuanya ada dalam satu file HTML. File PDF Anda tidak pernah diunggah ke server mana pun.

## Cara memakai

1. Unduh file [`dist/pdf-lokal.html`](dist/pdf-lokal.html). Di halaman file tersebut, klik tombol **Download raw file**.
2. Klik dua kali file itu. File akan terbuka di browser (Chrome, Edge, Firefox, atau Safari).
3. Pilih alat, masukkan file, lalu klik tombol proses. Hasilnya langsung terunduh.

Setelah file itu tersimpan di komputer, Anda tidak butuh koneksi internet sama sekali.

## Alat yang tersedia

| Alat | Fungsi |
|---|---|
| Gabung PDF | Menyatukan beberapa PDF. Urutannya bisa diatur dengan seret dan lepas. |
| Pisah PDF | Memecah setiap halaman jadi file sendiri, memecah per rentang (mis. `1-3, 4-6`), atau mengambil halaman tertentu saja. |
| Atur Halaman | Menampilkan pratinjau semua halaman untuk diurutkan ulang, diputar, atau dihapus. |
| Hapus Halaman | Membuang halaman berdasarkan nomornya. |
| Putar PDF | Memutar semua halaman 90°, 180°, atau 270°. Bisa untuk banyak file sekaligus. |
| Kompres PDF | Memperkecil ukuran PDF dengan tiga pilihan tingkat (ringan, sedang, kuat). |
| Gambar ke PDF | Mengubah JPG, PNG, WEBP, dan format lain menjadi PDF. Ukuran halaman bisa A4, Letter, F4, atau mengikuti gambar. |
| PDF ke Gambar | Menyimpan halaman PDF sebagai JPG atau PNG pada 72, 150, atau 300 dpi. |
| Watermark | Menambahkan teks watermark. Warna, transparansi, kemiringan, dan posisinya bisa diatur. |
| Nomor Halaman | Menambahkan nomor halaman dengan 6 pilihan posisi dan beberapa format. |
| Kunci PDF | Memberi password pada PDF dengan enkripsi AES-256. |
| Buka Kunci PDF | Menghapus password dari PDF. Anda harus tahu password-nya. |

Kalau hasilnya lebih dari satu file, semuanya dikemas otomatis dalam satu file ZIP.

### Pratinjau

- **Pratinjau hasil:** setelah diproses, hasilnya tampil dulu di layar sebelum diunduh. Kalau belum pas, klik **Ubah pengaturan** untuk kembali tanpa mengulang dari awal.
- **Penampil layar penuh:** klik thumbnail mana pun untuk memperbesar halaman. Gunakan tombol ‹ › atau panah kiri/kanan di keyboard untuk berpindah halaman, dan Esc untuk menutup.
- **Pratinjau langsung:** di alat Watermark dan Nomor Halaman, contoh halaman ikut berubah setiap kali pengaturan diubah.
- **Pilih halaman dengan klik:** di alat Pisah PDF dan Hapus Halaman, cukup klik halamannya. Nomor halaman akan terisi otomatis.

### Catatan

- **Kompres PDF** mengubah halaman menjadi gambar. Akibatnya, teks di hasilnya tidak bisa dipilih atau dicari lagi. Cara ini paling efektif untuk PDF hasil scan. Kalau hasil kompresi justru lebih besar, alat ini memakai file asli.
- Belum ada konversi Word, Excel, atau PowerPoint ke PDF dan sebaliknya. Konversi seperti itu butuh mesin pengolah dokumen yang tidak bisa berjalan di dalam satu file HTML.

## Untuk pengembang

Kode aplikasi ada di `src/app.html`. Skrip `build.js` menyematkan pustaka ke dalam HTML (dalam bentuk base64), lalu menghasilkan `dist/pdf-lokal.html`.

```bash
npm install
npm run build     # menghasilkan dist/pdf-lokal.html
npm test          # membuat contoh PDF lalu menguji semua alat (butuh Python + Playwright + Pillow)
```

## Pustaka pihak ketiga

- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib): lisensi MIT. Ini fork pdf-lib yang mendukung enkripsi.
- [PDF.js](https://github.com/mozilla/pdf.js) (pdfjs-dist 3.11.174): lisensi Apache-2.0.

Kedua pustaka disertakan di dalam `dist/pdf-lokal.html` sesuai lisensinya masing-masing.
