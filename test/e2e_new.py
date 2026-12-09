# End-to-end tests for the newer tools, run from file:// with the network off.
import os, subprocess, zipfile
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
T = os.path.join(HERE, "samples") + "/"
OUT = os.path.join(HERE, "out") + "/"
os.makedirs(OUT, exist_ok=True)
DIST = os.path.join(os.path.dirname(HERE), "dist")
URL = lambda slug: "file://" + os.path.join(DIST, "alat", slug + ".html")
errs = []
ok = []

# a "scanned" page: text rendered into an image, saved as an image-only PDF and as PNG
font = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
im = Image.new("RGB", (1654, 2339), "white")
d = ImageDraw.Draw(im)
f = ImageFont.truetype(font, 46)
for i, line in enumerate(["Koperasi Sejahtera Bersama", "Laporan keuangan tahun buku 2026", "Simpanan pokok anggota naik delapan persen"]):
    d.text((150, 200 + i * 90), line, fill="black", font=f)
im.save(T + "scan.pdf", resolution=200)
im.crop((0, 120, 1654, 520)).save(T + "scan.png")

def text_of(p):
    return subprocess.run(["pdftotext", "-layout", p, "-"], capture_output=True, text=True).stdout

def open_tool(page, slug, files):
    page.goto(URL(slug))
    page.wait_for_selector("#loading", state="detached", timeout=20000)
    page.set_input_files("#picker", [T + f for f in files])
    page.wait_for_selector("#workArea:not(.hidden)")

def process(page, timeout=120000):
    page.click("#go")
    page.wait_for_selector("#resultArea:not(.hidden)", timeout=timeout)

def download(page, name):
    with page.expect_download(timeout=30000) as dl:
        page.click("#dl")
    p = OUT + name
    dl.value.save_as(p)
    return p

def check(cond, label):
    if not cond:
        raise AssertionError(label)
    ok.append(label)
    print("OK", label)

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(accept_downloads=True, offline=True, viewport={"width": 1366, "height": 900})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errs.append(m.text))

    # home page lists every tool
    page.goto("file://" + os.path.join(DIST, "index.html"))
    check(len(page.query_selector_all(".toolcard")) == 20, "index lists 20 tools")
    page.screenshot(path=OUT + "n_home.png", full_page=True)

    # --- PDF ke Teks ---
    open_tool(page, "pdf-ke-teks", ["doc.pdf"])
    page.check("input[value=md]")
    process(page)
    md = open(download(page, "doc.md"), encoding="utf-8").read()
    check("# Laporan Rapat Anggota" in md and "## Keputusan rapat" in md and "- Menyetujui laporan keuangan" in md, "totext markdown headings/list")
    check("diadakan pada hari Sabtu dan dihadiri" in md, "totext paragraph joined")
    page.screenshot(path=OUT + "n_totext.png")

    # --- Isi Formulir ---
    open_tool(page, "isi-formulir", ["form.pdf"])
    page.wait_for_selector(".frow")
    check(len(page.query_selector_all(".frow")) == 3, "forms: 3 fields listed")
    page.fill("#ff0", "Siti Aminah")
    page.select_option("#ff1", "Bandung")
    page.check("#ff2")
    page.screenshot(path=OUT + "n_forms.png")
    process(page)
    fr = PdfReader(download(page, "form_filled.pdf")).get_fields()
    check(fr["nama_lengkap"].get("/V") == "Siti Aminah" and fr["kota"].get("/V") == "Bandung" and str(fr["setuju"].get("/V")) not in ("/Off", "None"), "forms: values saved")

    # --- Potong ---
    open_tool(page, "potong", ["doc.pdf"])
    page.wait_for_selector(".cropcanvas")
    page.click("#cr_auto")
    page.wait_for_timeout(200)
    page.screenshot(path=OUT + "n_crop.png")
    process(page)
    cp = download(page, "crop.pdf")
    mb = PdfReader(cp).pages[0].mediabox
    check(float(mb.width) < 560 and float(mb.height) < 400, f"crop: page trimmed to content ({float(mb.width):.0f}x{float(mb.height):.0f})")
    check("Laporan Rapat Anggota" in text_of(cp), "crop: content kept")

    # --- Bandingkan ---
    open_tool(page, "bandingkan", ["doc.pdf", "doc_v2.pdf"])
    process(page)
    page.wait_for_selector(".cmpPage")
    rep = page.inner_text("#rgrid")
    check("Sabtu" in rep and "Minggu" in rep and "dan pengawas" in rep, "compare: text changes found")
    check(len(page.query_selector_all(".cmpStrip canvas")) == 3, "compare: visual diff shown")
    page.screenshot(path=OUT + "n_compare.png", full_page=True)

    # --- Edit PDF (rotated page to check placement) ---
    open_tool(page, "edit", ["r.pdf"])
    page.wait_for_selector(".edpage canvas", timeout=15000)
    page.click("[data-t=text]")
    layer = page.query_selector_all(".edlayer")[0]
    bb = layer.bounding_box()
    page.mouse.click(bb["x"] + bb["width"] * 0.1, bb["y"] + bb["height"] * 0.2)
    page.fill("#ep_text", "Disetujui oleh pengurus")
    page.click("[data-t=whiteout]")
    page.mouse.move(bb["x"] + bb["width"] * 0.6, bb["y"] + bb["height"] * 0.6)
    page.mouse.down(); page.mouse.move(bb["x"] + bb["width"] * 0.8, bb["y"] + bb["height"] * 0.75, steps=5); page.mouse.up()
    page.click("[data-t=draw]")
    page.mouse.move(bb["x"] + bb["width"] * 0.2, bb["y"] + bb["height"] * 0.8)
    page.mouse.down(); page.mouse.move(bb["x"] + bb["width"] * 0.4, bb["y"] + bb["height"] * 0.9, steps=8); page.mouse.up()
    check(len(page.query_selector_all(".edobj")) == 3, "edit: 3 objects placed")
    page.screenshot(path=OUT + "n_edit.png")
    process(page)
    ep = download(page, "edit.pdf")
    check("Disetujui oleh pengurus" in text_of(ep), "edit: text written to PDF")
    subprocess.run(["pdftoppm", "-r", "40", "-png", "-f", "1", "-l", "1", ep, OUT + "n_edit_out"])

    # --- Tanda Tangan ---
    open_tool(page, "tanda-tangan", ["doc.pdf"])
    page.wait_for_selector(".edpage canvas", timeout=15000)
    page.click("[data-t=sign]")
    pad = page.query_selector(".sigpad").bounding_box()
    page.mouse.move(pad["x"] + 60, pad["y"] + 120); page.mouse.down()
    for k in range(1, 30):
        page.mouse.move(pad["x"] + 60 + k * 14, pad["y"] + 120 + (30 if k % 2 else -30))
    page.mouse.up()
    page.screenshot(path=OUT + "n_sign_modal.png")
    page.click("text=Pakai tanda tangan ini")
    page.wait_for_selector(".edobj.t-image")
    page.click("[data-t=date]")
    page.screenshot(path=OUT + "n_sign.png")
    process(page)
    sp = download(page, "signed.pdf")
    imgs = subprocess.run(["pdfimages", "-list", sp], capture_output=True, text=True).stdout
    check(imgs.count("\n") >= 3, "sign: signature image embedded")
    check("2026" in text_of(sp), "sign: date written")
    subprocess.run(["pdftoppm", "-r", "40", "-png", ep and sp, OUT + "n_sign_out"])

    # --- Sensor ---
    open_tool(page, "sensor", ["doc.pdf"])
    page.wait_for_selector(".edpage canvas", timeout=15000)
    page.fill("#rd_q", "3171234567890001")
    page.click("#rd_go")
    page.wait_for_function("document.querySelector('#rd_msg').textContent.includes('ditandai')")
    page.screenshot(path=OUT + "n_redact.png")
    process(page)
    rp = download(page, "redacted.pdf")
    rt = text_of(rp)
    check("3171234567890001" not in rt, "redact: secret number removed from text")
    subprocess.run(["pdftoppm", "-r", "50", "-png", rp, OUT + "n_redact_out"])

    # --- OCR ---
    open_tool(page, "ocr", ["scan.pdf"])
    process(page, timeout=240000)
    op = download(page, "scan_ocr.pdf")
    ot = text_of(op)
    check("Koperasi" in ot and "Sejahtera" in ot and "keuangan" in ot, "ocr: searchable PDF has text")
    page.screenshot(path=OUT + "n_ocr.png")
    open_tool(page, "ocr", ["scan.png"])
    page.check("input[value=txt]")
    process(page, timeout=240000)
    tt = open(download(page, "scan.txt"), encoding="utf-8").read()
    check("Koperasi Sejahtera Bersama" in tt, "ocr: image to text")

    b.close()

print(f"\n{len(ok)} checks passed")
print("ERRORS:", errs)
