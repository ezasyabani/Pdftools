// List of tools. Used by build.js to make index.html and one page per tool.
// id = file name in src/tools/<id>.js, slug = page name in dist/alat/<slug>.html
const GROUPS = [
  ["atur", "Atur halaman"],
  ["optimalkan", "Optimalkan"],
  ["konversi", "Konversi"],
  ["edit", "Edit PDF"],
  ["keamanan", "Keamanan"],
];

const C = {
  red: ["#fbe9e7", "#d9342b"],
  blue: ["#e8f0fe", "#1a63d6"],
  green: ["#e6f4ea", "#1f8a4c"],
  orange: ["#fff4e0", "#c27400"],
  purple: ["#f3e8fd", "#8031c9"],
  slate: ["#eceff1", "#455a64"],
  teal: ["#e0f5f3", "#0f7c72"],
};

const TOOLS = [
  // atur
  { id: "merge", slug: "gabung", group: "atur", color: C.red, name: "Gabung PDF",
    desc: "Satukan beberapa PDF menjadi satu file, dengan urutan yang Anda tentukan.",
    icon: '<path d="M8 4v6a4 4 0 0 0 4 4h0a4 4 0 0 1 4 4v2M16 4v6a4 4 0 0 1-4 4"/>' },
  { id: "split", slug: "pisah", group: "atur", color: C.red, name: "Pisah PDF",
    desc: "Pisahkan halaman menjadi beberapa file, atau ambil halaman tertentu saja.",
    icon: '<path d="M12 4v6M12 10l-5 6v4M12 10l5 6v4"/>' },
  { id: "organize", slug: "atur-halaman", group: "atur", color: C.red, name: "Atur Halaman",
    desc: "Lihat semua halaman, lalu urutkan ulang, putar, atau hapus halaman tertentu.",
    icon: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>' },
  { id: "remove", slug: "hapus-halaman", group: "atur", color: C.red, name: "Hapus Halaman",
    desc: "Buang halaman yang tidak diperlukan dari PDF.",
    icon: '<path d="M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3"/>' },
  // optimalkan
  { id: "compress", slug: "kompres", group: "optimalkan", color: C.green, name: "Kompres PDF",
    desc: "Perkecil ukuran file PDF, cocok untuk hasil scan dan dokumen penuh gambar.",
    icon: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>' },
  { id: "ocr", slug: "ocr", group: "optimalkan", color: C.green, name: "OCR (Kenali Teks)",
    desc: "Jadikan teks di PDF hasil scan bisa dicari, dipilih, dan disalin.",
    icon: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 9h8M8 12h8M8 15h5"/>' },
  // konversi
  { id: "img2pdf", slug: "gambar-ke-pdf", group: "konversi", color: C.orange, name: "Gambar ke PDF",
    desc: "Ubah foto JPG, PNG, dan lainnya menjadi satu file PDF.",
    icon: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20 16l-5-5-8 8"/>' },
  { id: "pdf2img", slug: "pdf-ke-gambar", group: "konversi", color: C.orange, name: "PDF ke Gambar",
    desc: "Simpan setiap halaman PDF sebagai gambar JPG atau PNG.",
    icon: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 17l2-3 2 2 1-1 2 2"/>' },
  { id: "totext", slug: "pdf-ke-teks", group: "konversi", color: C.orange, name: "PDF ke Teks",
    desc: "Ambil teks dari PDF sebagai file teks biasa atau Markdown.",
    icon: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 12h6M10 15h6M10 18h4"/>' },
  // edit
  { id: "edit", slug: "edit", group: "edit", color: C.purple, name: "Edit PDF",
    desc: "Tambahkan teks, gambar, kotak, coretan, atau tutup bagian dengan warna putih.",
    icon: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>' },
  { id: "sign", slug: "tanda-tangan", group: "edit", color: C.purple, name: "Tanda Tangan",
    desc: "Bubuhkan tanda tangan (digambar, diketik, atau dari foto) dan tanggal ke PDF.",
    icon: '<path d="M3 17c3 0 4-9 6-9s1 8 3 8 2-4 4-4 2 3 5 3M3 21h18"/>' },
  { id: "forms", slug: "isi-formulir", group: "edit", color: C.purple, name: "Isi Formulir",
    desc: "Isi kolom-kolom formulir PDF, lalu kunci isiannya bila perlu.",
    icon: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h3M13 12h3M8 16h8"/>' },
  { id: "crop", slug: "potong", group: "edit", color: C.purple, name: "Potong (Crop) PDF",
    desc: "Buang tepi halaman yang tidak perlu dengan kotak potong yang bisa digeser.",
    icon: '<path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/>' },
  { id: "rotate", slug: "putar", group: "edit", color: C.blue, name: "Putar PDF",
    desc: "Putar semua halaman sekaligus. Bisa untuk banyak file.",
    icon: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>' },
  { id: "numbers", slug: "nomor-halaman", group: "edit", color: C.blue, name: "Nomor Halaman",
    desc: "Tambahkan nomor halaman dengan posisi dan format pilihan Anda.",
    icon: '<path d="M5 7h2v10M5 17h4M13 9a2 2 0 1 1 4 0c0 2-4 3-4 8h4"/>' },
  { id: "watermark", slug: "watermark", group: "edit", color: C.blue, name: "Watermark",
    desc: "Tambahkan teks watermark seperti RAHASIA atau DRAFT ke setiap halaman.",
    icon: '<path d="M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z"/>' },
  // keamanan
  { id: "protect", slug: "kunci", group: "keamanan", color: C.slate, name: "Kunci PDF",
    desc: "Lindungi PDF dengan password (enkripsi AES-256).",
    icon: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>' },
  { id: "unlock", slug: "buka-kunci", group: "keamanan", color: C.slate, name: "Buka Kunci PDF",
    desc: "Hapus password dari PDF milik Anda (Anda perlu tahu password-nya).",
    icon: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>' },
  { id: "redact", slug: "sensor", group: "keamanan", color: C.slate, name: "Sensor (Redact)",
    desc: "Hitamkan informasi rahasia secara permanen, termasuk teks di baliknya.",
    icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h6M7 14h10" stroke-width="3"/>' },
  { id: "compare", slug: "bandingkan", group: "keamanan", color: C.teal, name: "Bandingkan PDF",
    desc: "Temukan perbedaan teks dan tampilan antara dua versi PDF.",
    icon: '<rect x="3" y="4" width="8" height="16" rx="1"/><rect x="13" y="4" width="8" height="16" rx="1"/><path d="M6 9h2M16 9h2M6 13h2M16 13h2"/>' },
];

module.exports = { GROUPS, TOOLS };
