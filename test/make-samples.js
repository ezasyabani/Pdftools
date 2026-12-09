// Creates sample PDFs in test/samples/ for the end-to-end tests.
const { PDFDocument, StandardFonts, degrees, rgb } = require("@cantoo/pdf-lib");
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "samples");
fs.mkdirSync(OUT, { recursive: true });
const save = async (name, d) => fs.writeFileSync(path.join(OUT, name), await d.save());

(async () => {
  // simple multi-page documents (r.pdf has rotated pages)
  for (const [name, n, rot] of [["a.pdf", 3, 0], ["b.pdf", 5, 0], ["r.pdf", 2, 90]]) {
    const d = await PDFDocument.create();
    const f = await d.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= n; i++) {
      const p = d.addPage([595, 842]);
      p.drawText(`${name} page ${i}`, { x: 60, y: 760, size: 28, font: f });
      p.drawRectangle({ x: 60, y: 300, width: 300, height: 300, borderWidth: 3 });
      if (rot) p.setRotation(degrees(rot));
    }
    await save(name, d);
  }
  const l = await PDFDocument.load(fs.readFileSync(path.join(OUT, "a.pdf")));
  l.encrypt({ userPassword: "rahasia", ownerPassword: "rahasia" });
  await save("locked.pdf", l);

  // text document: heading, paragraphs, list, a secret number to redact
  const doc = await PDFDocument.create();
  const hf = await doc.embedFont(StandardFonts.HelveticaBold);
  const bf = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([595, 842]);
  let y = 770;
  p.drawText("Laporan Rapat Anggota", { x: 60, y, size: 24, font: hf }); y -= 44;
  const para = [
    "Rapat anggota tahunan koperasi diadakan pada hari Sabtu",
    "dan dihadiri oleh seluruh pengurus serta pengawas.",
  ];
  for (const t of para) { p.drawText(t, { x: 60, y, size: 11, font: bf }); y -= 15; }
  y -= 18;
  p.drawText("Keputusan rapat", { x: 60, y, size: 16, font: hf }); y -= 28;
  for (const t of ["- Menyetujui laporan keuangan", "- Memilih pengurus baru"]) { p.drawText(t, { x: 60, y, size: 11, font: bf }); y -= 15; }
  y -= 18;
  p.drawText("NIK ketua: 3171234567890001 (rahasia)", { x: 60, y, size: 11, font: bf });
  await save("doc.pdf", doc);

  // version 2 of the document for Bandingkan
  const v2 = await PDFDocument.create();
  const hf2 = await v2.embedFont(StandardFonts.HelveticaBold);
  const bf2 = await v2.embedFont(StandardFonts.Helvetica);
  const q = v2.addPage([595, 842]);
  y = 770;
  q.drawText("Laporan Rapat Anggota", { x: 60, y, size: 24, font: hf2 }); y -= 44;
  for (const t of ["Rapat anggota tahunan koperasi diadakan pada hari Minggu", "dan dihadiri oleh seluruh pengurus serta pengawas."]) { q.drawText(t, { x: 60, y, size: 11, font: bf2 }); y -= 15; }
  y -= 18;
  q.drawText("Keputusan rapat", { x: 60, y, size: 16, font: hf2 }); y -= 28;
  for (const t of ["- Menyetujui laporan keuangan", "- Memilih pengurus dan pengawas baru"]) { q.drawText(t, { x: 60, y, size: 11, font: bf2 }); y -= 15; }
  y -= 18;
  q.drawText("NIK ketua: 3171234567890001 (rahasia)", { x: 60, y, size: 11, font: bf2 });
  q.drawRectangle({ x: 380, y: 80, width: 150, height: 60, color: rgb(0.85, 0.2, 0.15) });
  await save("doc_v2.pdf", v2);

  // form with fields
  const fd = await PDFDocument.create();
  const fp = fd.addPage([595, 842]);
  const ff = await fd.embedFont(StandardFonts.Helvetica);
  const form = fd.getForm();
  fp.drawText("Formulir Pendaftaran Anggota", { x: 60, y: 770, size: 18, font: ff });
  fp.drawText("Nama:", { x: 60, y: 715, size: 12, font: ff });
  const nama = form.createTextField("nama_lengkap"); nama.addToPage(fp, { x: 140, y: 705, width: 300, height: 24 });
  fp.drawText("Kota:", { x: 60, y: 665, size: 12, font: ff });
  const kota = form.createDropdown("kota"); kota.addOptions(["Jakarta", "Bandung", "Surabaya"]); kota.addToPage(fp, { x: 140, y: 655, width: 200, height: 24 });
  fp.drawText("Setuju:", { x: 60, y: 615, size: 12, font: ff });
  const setuju = form.createCheckBox("setuju"); setuju.addToPage(fp, { x: 140, y: 610, width: 18, height: 18 });
  await save("form.pdf", fd);
})();
