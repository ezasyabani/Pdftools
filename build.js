// Builds dist/pdf-lokal.html: one self-contained file that works offline.
// Usage: npm install && npm run build
const fs = require("fs");
const path = require("path");

const libs = [
  ["lib-pdflib", "node_modules/@cantoo/pdf-lib/dist/pdf-lib.min.js"],
  ["lib-pdfjs", "node_modules/pdfjs-dist/build/pdf.min.js"],
  ["lib-pdfworker", "node_modules/pdfjs-dist/build/pdf.worker.min.js"],
];

const tags = libs
  .map(([id, file]) => {
    const b64 = fs.readFileSync(path.join(__dirname, file)).toString("base64");
    return `<script type="application/octet-stream" id="${id}">${b64}</script>`;
  })
  .join("\n");

const src = fs.readFileSync(path.join(__dirname, "src/app.html"), "utf8");
if (!src.includes("<!--LIBS-->")) throw new Error("placeholder <!--LIBS--> not found");
const out = src.replace("<!--LIBS-->", () => tags);

fs.mkdirSync(path.join(__dirname, "dist"), { recursive: true });
const dest = path.join(__dirname, "dist/pdf-lokal.html");
fs.writeFileSync(dest, out);
console.log(`Wrote ${dest} (${(out.length / 1048576).toFixed(2)} MB)`);
