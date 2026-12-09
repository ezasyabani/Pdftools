// Builds the site into dist/:
//   dist/index.html            home page (list of tools)
//   dist/alat/<slug>.html|.js  one page per tool
//   dist/lib/                  shared libraries and code
//   dist/ocr/                  optional OCR pack (engine + languages)
//   dist/manifest.webmanifest, dist/sw.js, dist/icons/   installable offline app
// Usage: npm install && npm run build
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { GROUPS, TOOLS } = require("./src/tools/registry");

const ROOT = __dirname;
const DIST = path.join(ROOT, "dist");
const pkg = require("./package.json");
const r = (...p) => path.join(ROOT, ...p);
const nm = (...p) => r("node_modules", ...p);
const write = (rel, data) => {
  const f = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, data);
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

fs.rmSync(DIST, { recursive: true, force: true });

/* ---- shared libraries ---- */
write("lib/pdf-lib.min.js", fs.readFileSync(nm("@cantoo/pdf-lib/dist/pdf-lib.min.js")));
write("lib/pdf.min.js", fs.readFileSync(nm("pdfjs-dist/build/pdf.min.js")));
// The PDF.js worker is wrapped as a JS string so it can be started from a blob URL
// (browsers refuse to start workers from file:// pages).
write("lib/pdf-worker.js",
  "window.PDFJS_WORKER_CODE=" + JSON.stringify(fs.readFileSync(nm("pdfjs-dist/build/pdf.worker.min.js"), "utf8")) + ";\n");
// plain (non-module) files shared by every page; the rest of src/lib is bundled into each tool page
for (const f of ["style.css", "pwa.js"]) write("lib/" + f, fs.readFileSync(r("src/lib", f)));
const esbuild = require("esbuild");
for (const f of fs.readdirSync(r("src/icons"))) write("icons/" + f, fs.readFileSync(r("src/icons", f)));

/* ---- extras loaded only when needed (cached on first use by the offline app) ---- */
write("extra/fontkit.min.js", fs.readFileSync(nm("@cantoo/fontkit/dist/fontkit.umd.min.js")));
write("extra/font-unicode.js", 'window.PDFLOKAL_UNICODE_FONT="' +
  fs.readFileSync(nm("dejavu-fonts-ttf/ttf/DejaVuSans.ttf")).toString("base64") + '";\n');

/* ---- tool pages ---- */
const tpl = fs.readFileSync(r("src/pages/tool.html"), "utf8");
const built = [];
for (const t of TOOLS) {
  const src = r("src/tools", t.id + ".js");
  if (!fs.existsSync(src)) { console.warn("skip (no source):", t.id); continue; }
  const meta = { id: t.id, slug: t.slug, name: t.name, desc: t.desc };
  const html = tpl
    .replace(/{{NAME}}/g, esc(t.name)).replace(/{{DESC}}/g, esc(t.desc))
    .replace("{{META}}", JSON.stringify(meta).replace(/</g, "\\u003c"))
    .replace("{{SLUG}}", t.slug);
  write(`alat/${t.slug}.html`, html);
  // ES modules -> one classic script per page (works from file://, where module scripts are blocked)
  const out = esbuild.buildSync({ entryPoints: [src], bundle: true, format: "iife", minify: true, target: "es2020",
    write: false, logLevel: "error", legalComments: "none" });
  write(`alat/${t.slug}.js`, out.outputFiles[0].text);
  built.push(t);
}

/* ---- home page ---- */
const card = (t) => `      <a class="toolcard" href="alat/${t.slug}.html">
        <div class="ic" style="background:${t.color[0]}"><svg viewBox="0 0 24 24" fill="none" stroke="${t.color[1]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${t.icon}</svg></div>
        <h3>${esc(t.name)}</h3><p>${esc(t.desc)}</p>
      </a>`;
const groups = GROUPS.map(([g, label]) => {
  const ts = built.filter((t) => t.group === g);
  if (!ts.length) return "";
  return `  <h2 class="group">${esc(label)}</h2>\n  <div class="grid">\n${ts.map(card).join("\n")}\n  </div>`;
}).join("\n");
write("index.html", fs.readFileSync(r("src/pages/index.html"), "utf8")
  .replace("{{GROUPS}}", groups).replace("{{VERSION}}", pkg.version));

/* ---- optional OCR pack ---- */
let ocr = false;
if (fs.existsSync(nm("tesseract-wasm"))) {
  const out = esbuild.buildSync({
    entryPoints: [r("src/ocr/worker-entry.js")], bundle: true, format: "iife", minify: true,
    platform: "browser", write: false, define: { "import.meta.url": '"http://localhost/"' }, logLevel: "error",
  });
  const b64 = (f) => fs.readFileSync(f).toString("base64");
  const worker = out.outputFiles[0].text;
  const wasm = { simd: nm("tesseract-wasm/dist/tesseract-core.wasm"), basic: nm("tesseract-wasm/dist/tesseract-core-fallback.wasm") };
  // For the web (http/https): plain binary files, fetched only when OCR is used.
  write("ocr/ocr-worker.js", worker);
  write("ocr/tesseract-core-simd.wasm", fs.readFileSync(wasm.simd));
  write("ocr/tesseract-core-basic.wasm", fs.readFileSync(wasm.basic));
  // For the folder version (file://): the same data wrapped in .js files, since pages opened
  // from disk may only load other files through <script> tags. One engine file per CPU type.
  for (const kind of ["simd", "basic"])
    write(`ocr/engine-${kind}.js`, "window.PDFLOKAL_OCR=window.PDFLOKAL_OCR||{langs:{}};PDFLOKAL_OCR.worker=" +
      JSON.stringify(worker) + ';PDFLOKAL_OCR.wasm="' + b64(wasm[kind]) + '";\n');
  for (const lang of ["ind", "eng"]) {
    const f = nm(`@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`);
    write(`ocr/${lang}.traineddata.gz`, fs.readFileSync(f));
    write(`ocr/lang-${lang}.js`, `window.PDFLOKAL_OCR=window.PDFLOKAL_OCR||{langs:{}};PDFLOKAL_OCR.langs.${lang}="${b64(f)}";\n`);
  }
  ocr = true;
} else console.warn("OCR pack skipped (tesseract-wasm or esbuild not installed)");

/* ---- installable offline app ---- */
write("manifest.webmanifest", JSON.stringify({
  name: "PDF Lokal", short_name: "PDF Lokal", lang: "id",
  description: "Alat PDF yang berjalan di perangkat Anda, tanpa mengunggah file.",
  start_url: "./index.html", scope: "./", display: "standalone",
  background_color: "#f6f5f2", theme_color: "#d9342b",
  icons: [
    { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
}, null, 2));

// Everything except the OCR pack is cached on install; OCR files are cached the first time they are used.
const list = [];
(function walk(dir) {
  for (const f of fs.readdirSync(path.join(DIST, dir))) {
    const rel = dir ? `${dir}/${f}` : f;
    if (fs.statSync(path.join(DIST, rel)).isDirectory()) walk(rel); else list.push(rel);
  }
})("");
const lazy = (f) => f.startsWith("ocr/") || f.startsWith("extra/");
const precache = ["./", ...list.filter((f) => !lazy(f))].sort();
const hash = crypto.createHash("sha256");
for (const f of list.sort()) hash.update(f).update(fs.readFileSync(path.join(DIST, f)));
const version = pkg.version + "-" + hash.digest("hex").slice(0, 10);
const ocrHash = crypto.createHash("sha256");
for (const f of list.filter(lazy).sort()) ocrHash.update(f).update(fs.readFileSync(path.join(DIST, f)));
write("sw.js", fs.readFileSync(r("src/pages/sw.js"), "utf8")
  .replace("{{VERSION}}", version).replace("{{OCRVERSION}}", ocrHash.digest("hex").slice(0, 10))
  .replace("{{PRECACHE}}", JSON.stringify(precache)));

const size = list.reduce((s, f) => s + fs.statSync(path.join(DIST, f)).size, 0);
console.log(`Built ${built.length} tools${ocr ? " + OCR pack" : ""} into dist/ (${(size / 1048576).toFixed(1)} MB, cache ${version})`);
