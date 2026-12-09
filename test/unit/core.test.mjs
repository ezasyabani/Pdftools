// Unit tests for src/lib/core.mjs (pure helpers). Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync, deflateSync } from "node:zlib";
import {
  parseRanges, rangesToIdx, fmtSize, baseName, crc32, makeZip, uniqueNames, jpegOrientation,
  diffWords, wordsToText, winAnsiText, linesToText, unpredictPng, numberText, mapVisual, fitsStandardFont,
} from "../../src/lib/core.mjs";

test("parseRanges: lists, ranges, open ends, order", () => {
  assert.deepEqual(parseRanges("1-3, 5, 8-", 10), [[1, 3], [5, 5], [8, 10]]);
  assert.deepEqual(parseRanges("-2", 5), [[1, 2]]);
  assert.deepEqual(parseRanges("4-2", 5), [[2, 4]]);
  assert.deepEqual(parseRanges(" 2 ; 3 ", 5), [[2, 2], [3, 3]]);
  assert.deepEqual(rangesToIdx([[1, 3], [5, 5]]), [0, 1, 2, 4]);
});
test("parseRanges: errors are in Indonesian and explain the problem", () => {
  assert.throws(() => parseRanges("", 5), /Isi nomor halaman/);
  assert.throws(() => parseRanges("9", 5), /di luar jangkauan.*5 halaman/);
  assert.throws(() => parseRanges("a-b", 5), /tidak dikenali/);
});
test("fmtSize / baseName", () => {
  assert.equal(fmtSize(500), "500 B");
  assert.equal(fmtSize(2048), "2 KB");
  assert.equal(fmtSize(3 * 1048576), "3.0 MB");
  assert.equal(baseName("laporan.akhir.pdf"), "laporan.akhir");
});
test("mapVisual: every rotation maps the visual corners onto the right user-space corners", () => {
  const box = { W: 600, H: 800, x0: 10, y0: 20 };
  // visual bottom-left of the displayed page
  assert.deepEqual(mapVisual({ ...box, r: 0 }, 0, 0), { x: 10, y: 20 });
  assert.deepEqual(mapVisual({ ...box, r: 90 }, 0, 0), { x: 610, y: 20 });
  assert.deepEqual(mapVisual({ ...box, r: 180 }, 0, 0), { x: 610, y: 820 });
  assert.deepEqual(mapVisual({ ...box, r: 270 }, 0, 0), { x: 10, y: 820 });
  // the visual top-right corner (displayed width/height swap for 90/270)
  assert.deepEqual(mapVisual({ ...box, r: 90 }, 800, 600), { x: 10, y: 820 });
  assert.deepEqual(mapVisual({ ...box, r: 270 }, 800, 600), { x: 610, y: 20 });
});
test("crc32 known value", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});
test("makeZip: valid archive, text deflated, pdf stored, unique names", async () => {
  const text = "baris yang berulang\n".repeat(3000);
  const entries = uniqueNames([
    { name: "a.txt", blob: new Blob([text]) },
    { name: "a.txt", blob: new Blob(["dua"]) },
    { name: "x.pdf", blob: new Blob(["%PDF-1.4"]) },
  ]);
  assert.deepEqual(entries.map((e) => e.name), ["a.txt", "a (2).txt", "x.pdf"]);
  const zip = new Uint8Array(await (await makeZip(entries)).arrayBuffer());
  const dv = new DataView(zip.buffer);
  // walk the local headers
  let off = 0; const got = [];
  while (dv.getUint32(off, true) === 0x04034b50) {
    const method = dv.getUint16(off + 8, true), csize = dv.getUint32(off + 18, true), usize = dv.getUint32(off + 22, true);
    const nlen = dv.getUint16(off + 26, true), xlen = dv.getUint16(off + 28, true);
    const name = new TextDecoder().decode(zip.subarray(off + 30, off + 30 + nlen));
    const body = zip.subarray(off + 30 + nlen + xlen, off + 30 + nlen + xlen + csize);
    const data = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    assert.equal(data.length, usize);
    assert.equal(crc32(data), dv.getUint32(off + 14, true));
    got.push({ name, method, text: data.toString() });
    off += 30 + nlen + xlen + csize;
  }
  assert.equal(got.length, 3);
  assert.equal(got[0].method, 8);
  assert.equal(got[0].text, text);
  assert.equal(got[2].method, 0);
  assert.equal(dv.getUint32(zip.length - 22, true), 0x06054b50); // end of central directory
});
test("jpegOrientation reads EXIF (big and little endian) and defaults to 1", () => {
  const exif = (le, orient) => {
    const r16 = (v) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
    const r32 = (v) => (le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
    const tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...r16(42), ...r32(8), ...r16(1), ...r16(0x0112), ...r16(3), ...r32(1), ...r16(orient), 0, 0, ...r32(0)];
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255, ...app1, 0xff, 0xda]);
  };
  assert.equal(jpegOrientation(exif(true, 6)), 6);
  assert.equal(jpegOrientation(exif(false, 8)), 8);
  assert.equal(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda])), 1);
  assert.equal(jpegOrientation(new Uint8Array([0x89, 0x50])), 1);
});
test("diffWords: reproduces both sides and is minimal (matches LCS) on random input", () => {
  const lcs = (a, b) => { const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    return L[0][0]; };
  for (let t = 0; t < 1500; t++) {
    const r = () => Array.from({ length: (Math.random() * 25) | 0 }, () => "abcd"[(Math.random() * 4) | 0]);
    const a = r(), b = r(); const ops = diffWords(a, b);
    assert.deepEqual(ops.filter((o) => o[0] !== "+").map((o) => o[1]), a);
    assert.deepEqual(ops.filter((o) => o[0] !== "-").map((o) => o[1]), b);
    assert.equal(ops.filter((o) => o[0] === " ").length, lcs(a, b));
  }
});
test("diffWords: large similar documents are fast", () => {
  const a = Array.from({ length: 20000 }, (_, i) => "w" + (i % 1009)); const b = a.slice(); b.splice(9000, 3, "x");
  const t0 = Date.now(); const ops = diffWords(a, b);
  assert.ok(Date.now() - t0 < 500);
  assert.equal(ops.filter((o) => o[0] !== " ").length, 4);
});
test("wordsToText: lines and paragraph gaps from OCR boxes", () => {
  const w = (text, top, flags = 0) => ({ text, flags, rect: { left: 0, top, right: 10, bottom: top + 20 } });
  const out = wordsToText([w("Halo", 0, 1), w("dunia", 0), w("baris", 25, 1), w("dua", 25), w("Paragraf", 100, 1), w("baru", 100)]);
  assert.equal(out, "Halo dunia\nbaris dua\n\nParagraf baru");
});
test("winAnsiText / fitsStandardFont", () => {
  assert.equal(winAnsiText("“Kutipan” – café ✓"), "\"Kutipan\" - café ");
  assert.ok(fitsStandardFont(null, "Rapat anggota – café €"));
  assert.ok(!fitsStandardFont(null, "Ωmega"));
  assert.ok(!fitsStandardFont(null, "Şükran"));
});
test("linesToText: markdown headings, joined paragraphs, tight lists", () => {
  const L = (text, y, size = 11) => ({ text, y, size });
  const lines = [L("Judul Besar", 800, 24), L("Kalimat pertama yang", 760), L("bersambung di sini.", 745),
    L("Subjudul", 700, 14), L("- satu", 680), L("- dua", 665), L("Paragraf akhir", 600)];
  const md = linesToText(lines, true, 11);
  assert.equal(md, "# Judul Besar\n\nKalimat pertama yang bersambung di sini.\n\n## Subjudul\n\n- satu\n- dua\n\nParagraf akhir");
  const txt = linesToText(lines, false, 11);
  assert.ok(txt.includes("Kalimat pertama yang\nbersambung di sini."));
});
test("unpredictPng: all five PNG filters", () => {
  // 3 pixels x 5 rows, 1 channel; each row uses a different filter
  const raw = [[10, 20, 30], [11, 22, 33], [5, 5, 5], [100, 150, 200], [7, 9, 250]];
  const filt = []; let prev = [0, 0, 0];
  raw.forEach((row, f) => {
    filt.push(f);
    row.forEach((v, x) => {
      const a = x ? row[x - 1] : 0, b = prev[x], c = x ? prev[x - 1] : 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      filt.push((v - p) & 255);
    });
    prev = row;
  });
  assert.deepEqual(Array.from(unpredictPng(new Uint8Array(filt), 3, 1)), raw.flat());
});
test("numberText: start number, skip cover, total", () => {
  const o = { fmt: "Halaman {n} dari {t}", start: 1, skip: false };
  assert.equal(numberText(0, 10, o), "Halaman 1 dari 10");
  assert.equal(numberText(0, 10, { ...o, skip: true }), null);
  assert.equal(numberText(1, 10, { ...o, skip: true }), "Halaman 1 dari 9");
  assert.equal(numberText(2, 10, { ...o, start: 5 }), "Halaman 7 dari 14");
});
