// mixed.pdf: real text + a JPEG photo + a PNG (Flate) image, for the Kompres test
const { PDFDocument, StandardFonts } = require("@cantoo/pdf-lib");
const fs = require("fs"), path = require("path");
const S = path.join(__dirname, "samples");
(async () => {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const jpg = await d.embedJpg(fs.readFileSync(path.join(S, "photo.jpg")));
  const png = await d.embedPng(fs.readFileSync(path.join(S, "photo.png")));
  const p = d.addPage([595, 842]);
  p.drawText("Laporan kegiatan dengan foto", { x: 50, y: 790, size: 20, font: f });
  p.drawImage(jpg, { x: 50, y: 420, width: 495, height: 350 });
  const q = d.addPage([595, 842]);
  q.drawText("Lampiran foto kedua", { x: 50, y: 790, size: 20, font: f });
  q.drawImage(png, { x: 50, y: 420, width: 495, height: 350 });
  fs.writeFileSync(path.join(S, "mixed.pdf"), await d.save());
})();
