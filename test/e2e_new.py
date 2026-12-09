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
font = os.path.join(os.path.dirname(HERE), "node_modules", "dejavu-fonts-ttf", "ttf", "DejaVuSans.ttf")
im = Image.new("RGB", (1654, 2339), "white")
d = ImageDraw.Draw(im)
f = ImageFont.truetype(font, 46)
for i, line in enumerate(["Koperasi Sejahtera Bersama", "Laporan keuangan tahun buku 2026", "Simpanan pokok anggota naik delapan persen"]):
    d.text((150, 200 + i * 90), line, fill="black", font=f)
im.save(T + "scan.pdf", resolution=200)
im.crop((0, 120, 1654, 520)).save(T + "scan.png")

# PDF with bookmarks and a heavy image on page 2 (to check structure is kept and size drops)
from pypdf import PdfWriter
import random
photo = Image.new("RGB", (1600, 1200))
px = photo.load()
random.seed(1)
for y in range(0, 1200, 4):
    for x in range(0, 1600, 4):
        c = (random.randrange(256), random.randrange(256), random.randrange(256))
        for dy in range(4):
            for dx in range(4):
                px[x + dx, y + dy] = c
photo.save(T + "photo.jpg", quality=92)
pages_img = [Image.new("RGB", (1240, 1754), "white") for _ in range(3)]
pages_img[1].paste(photo.resize((1100, 825)), (70, 300))
for i, pg in enumerate(pages_img):
    ImageDraw.Draw(pg).text((100, 100), f"Bab {i+1}", fill="black", font=ImageFont.truetype(font, 60))
pages_img[0].save(T + "bm_raw.pdf", save_all=True, append_images=pages_img[1:], resolution=150)
w = PdfWriter(clone_from=T + "bm_raw.pdf")
for i in range(3):
    w.add_outline_item(f"Bab {i+1}", i)
w.add_metadata({"/Title": "Buku Contoh"})
w.write(T + "bm.pdf")

photo.resize((1400, 1050)).save(T + "photo.png")
subprocess.run(["node", os.path.join(HERE, "make-mixed.js")], check=True)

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

    # ---------- Stage 1 checks ----------
    # Hapus Halaman keeps bookmarks + metadata, and the file gets smaller
    open_tool(page, "hapus-halaman", ["bm.pdf"])
    page.wait_for_selector(".fcard.pick")
    page.fill("#o_del", "2")
    process(page)
    hp = download(page, "bm_removed.pdf")
    r = PdfReader(hp)
    check(len(r.pages) == 2, "remove: 2 pages left")
    check(len(r.outline) >= 2 and r.metadata.title == "Buku Contoh", "remove: bookmarks and title kept")
    check(os.path.getsize(hp) < os.path.getsize(T + "bm.pdf") * 0.5, f"remove: file smaller ({os.path.getsize(T + 'bm.pdf')//1024} KB -> {os.path.getsize(hp)//1024} KB)")
    # Atur Halaman: reorder with arrow buttons, rotate, delete; bookmarks kept
    open_tool(page, "atur-halaman", ["bm.pdf"])
    page.wait_for_selector(".fcard .mvr")
    page.query_selector_all(".fcard .mvr")[0].click()         # page1 <-> page2
    page.query_selector_all(".fcard")[2].query_selector("button[title=Putar]").click()
    process(page)
    ap = download(page, "bm_organized.pdf")
    r = PdfReader(ap)
    order = [p.extract_text() for p in r.pages]
    check(len(r.outline) >= 2 and r.metadata.title == "Buku Contoh", "organize: bookmarks and title kept")
    check(r.pages[2].get("/Rotate") == 90 and len(r.pages) == 3, "organize: rotation applied")
    # mouse drag reorder in Gabung
    open_tool(page, "gabung", ["a.pdf", "b.pdf", "r.pdf"])
    page.wait_for_selector(".sortable")
    names = lambda: [n.inner_text() for n in page.query_selector_all(".fcard .name")]
    c0 = page.query_selector_all(".sortable")[0].bounding_box()
    c2 = page.query_selector_all(".sortable")[2].bounding_box()
    page.mouse.move(c0["x"] + c0["width"] / 2, c0["y"] + 40); page.mouse.down()
    page.mouse.move(c2["x"] + c2["width"] * 0.8, c2["y"] + 40, steps=12); page.mouse.up()
    check(names() == ["b.pdf", "r.pdf", "a.pdf"], f"sortable: mouse drag reorder {names()}")
    # touch long-press drag (synthetic pointer events with pointerType=touch)
    page.evaluate("""async()=>{
      const cards=[...document.querySelectorAll('.sortable')];const a=cards[2].getBoundingClientRect(),b=cards[0].getBoundingClientRect();
      const ev=(t,el,x,y)=>el.dispatchEvent(new PointerEvent(t,{bubbles:true,cancelable:true,pointerId:7,pointerType:'touch',clientX:x,clientY:y,isPrimary:true}));
      ev('pointerdown',cards[2],a.x+a.width/2,a.y+40);await new Promise(r=>setTimeout(r,420));
      ev('pointermove',window,b.x+10,b.y+40);ev('pointermove',window,b.x+12,b.y+42);ev('pointerup',window,b.x+12,b.y+42);}""")
    page.wait_for_timeout(200)
    check(names() == ["a.pdf", "b.pdf", "r.pdf"], f"sortable: touch long-press reorder {names()}")
    # Buka Kunci keeps the document (no copy) and removes encryption
    open_tool(page, "buka-kunci", ["locked.pdf"])
    page.fill("#o_up", "rahasia")
    process(page)
    up = download(page, "unlocked.pdf")
    r = PdfReader(up)
    check(not r.is_encrypted and len(r.pages) == 3 and "a.pdf page 1" in text_of(up), "unlock: decrypted, pages and text intact")
    # editor: page list scrolls on touch except while drawing
    open_tool(page, "edit", ["b.pdf"])
    page.wait_for_selector(".edlayer")
    ta = page.eval_on_selector(".edlayer", "e=>getComputedStyle(e).touchAction")
    page.click("[data-t=draw]")
    tb = page.eval_on_selector(".edlayer", "e=>getComputedStyle(e).touchAction")
    check(ta == "pan-x pan-y" and tb == "none", f"editor touch-action select={ta} draw={tb}")

    # ---------- Stage 2 checks ----------
    # lazy page grid: a 60-page document only draws what is near the screen
    from pypdf import PdfWriter as _W
    w60 = _W()
    for _ in range(12):
        w60.append(T + "b.pdf")
    w60.write(T + "p60.pdf")
    open_tool(page, "atur-halaman", ["p60.pdf"])
    page.wait_for_selector(".fcard")
    page.wait_for_timeout(1500)
    done = page.evaluate("[...document.querySelectorAll('#files canvas')].filter(c=>c.dataset.state==='done').length")
    check(0 < done < 40, f"lazy grid: {done} of 60 thumbnails drawn at first")
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    page.wait_for_timeout(2500)
    done2 = page.evaluate("[...document.querySelectorAll('#files canvas')].filter(c=>c.dataset.state==='done').length")
    check(done2 > done, f"lazy grid: more drawn after scrolling ({done2})")
    # cancel a long job
    open_tool(page, "kompres", ["p60.pdf"])
    page.check("input[value=low]")
    page.check("#o_raster")
    page.click("#go")
    page.wait_for_function("document.querySelector('#status').textContent.includes('halaman 3')", timeout=30000)
    check(page.is_visible("#cancel"), "cancel button visible while processing")
    page.click("#cancel")
    page.wait_for_function("document.querySelector('#status').textContent.includes('Dibatalkan')", timeout=30000)
    check(page.is_hidden("#resultArea") and page.is_hidden("#cancel"), "cancel stops the job")

    # ---------- Stage 3 checks ----------
    def img_list(p):
        rows = subprocess.run(["pdfimages", "-list", p], capture_output=True, text=True).stdout.splitlines()[2:]
        return [(int(r.split()[3]), int(r.split()[4]), r.split()[8]) for r in rows]
    # Kompres: images shrink, text stays real text
    open_tool(page, "kompres", ["mixed.pdf"])
    process(page)
    cp = download(page, "mixed_kompres.pdf")
    before, after = os.path.getsize(T + "mixed.pdf"), os.path.getsize(cp)
    il = img_list(cp)
    check(after < before * 0.6, f"compress: {before//1024} KB -> {after//1024} KB")
    check("Laporan kegiatan dengan foto" in text_of(cp) and "Lampiran foto kedua" in text_of(cp), "compress: text still selectable")
    check(len(il) == 2 and all(w <= 1600 and e == "jpeg" for w, h, e in il), f"compress: both images (JPEG + Flate) re-encoded {il}")
    check("2 dari 2 gambar" in page.inner_text("#resultInfo"), "compress: info reports images")
    # Gambar ke PDF: shrink option
    open_tool(page, "gambar-ke-pdf", ["photo.jpg"])
    page.select_option("#o_shrink", "1400")
    process(page)
    gp = download(page, "photo_small.pdf")
    check(img_list(gp)[0][0] == 1400 and os.path.getsize(gp) < os.path.getsize(T + "photo.jpg"), f"img2pdf: photo shrunk to {img_list(gp)[0][:2]}")
    # Unicode in watermark, editor and forms
    open_tool(page, "watermark", ["a.pdf"])
    page.wait_for_selector("#pv canvas", timeout=15000)
    page.fill("#o_wt", "Ω DRAFT Ж")
    page.wait_for_timeout(2500)
    process(page)
    wp = download(page, "a_wm_unicode.pdf")
    fonts = subprocess.run(["pdffonts", wp], capture_output=True, text=True).stdout
    wt = text_of(wp)
    check("DejaVu" in fonts and "Ω" in wt and "Ж" in wt, "unicode: watermark with Ω/Ж uses DejaVu (diagonal text)")
    open_tool(page, "edit", ["a.pdf"])
    page.wait_for_selector(".edpage canvas", timeout=15000)
    page.click("[data-t=text]")
    bb = page.query_selector_all(".edlayer")[0].bounding_box()
    page.mouse.click(bb["x"] + 80, bb["y"] + 120)
    page.fill("#ep_text", "Şükran — Ωmega")
    page.wait_for_function("document.querySelector('#ep_font') && document.querySelector('#ep_font').value==='Unicode'", timeout=15000)
    process(page)
    ep = download(page, "a_edit_unicode.pdf")
    check("Şükran — Ωmega" in text_of(ep), "unicode: editor writes Ş/Ω exactly")
    open_tool(page, "isi-formulir", ["form.pdf"])
    page.wait_for_selector(".frow")
    page.fill("#ff0", "Ωlga Şahin")
    process(page)
    fp2 = download(page, "form_unicode.pdf")
    check(PdfReader(fp2).get_fields()["nama_lengkap"].get("/V") == "Ωlga Şahin", "unicode: form value saved")
    # ---------- Stage 5 checks ----------
    # viewer: zoom in/out, keyboard
    open_tool(page, "gabung", ["doc.pdf", "a.pdf"])
    page.wait_for_selector(".fcard .thumb canvas")
    page.query_selector_all(".fcard .thumb")[0].click()
    page.wait_for_selector("#vCanvas canvas")
    w1 = page.eval_on_selector("#vCanvas canvas", "c=>c.getBoundingClientRect().width")
    focused_close = page.evaluate("document.activeElement.id")
    page.click("#vZoomIn"); page.click("#vZoomIn")
    page.wait_for_function("document.querySelector('#vZoom').textContent==='200%'")
    page.wait_for_timeout(400)
    w2 = page.eval_on_selector("#vCanvas canvas", "c=>c.getBoundingClientRect().width")
    sc = page.eval_on_selector("#vCanvas", "b=>b.scrollWidth>b.clientWidth||b.scrollHeight>b.clientHeight")
    check(abs(w2 / w1 - 2) < 0.05 and sc, f"viewer: zoom 200% ({w1:.0f}px -> {w2:.0f}px, scrollable)")
    page.keyboard.press("0"); page.wait_for_function("document.querySelector('#vZoom').textContent==='100%'")
    page.keyboard.press("Escape")
    check(page.is_hidden("#viewer") and focused_close == "vClose", "viewer: focus on open, Esc closes")
    # Atur Halaman: blank page + pages from another PDF, bookmarks kept
    open_tool(page, "atur-halaman", ["bm.pdf"])
    page.wait_for_selector(".fcard .mvr")
    page.click("#addBlank")
    with page.expect_file_chooser() as fc:
        page.click("#addPdf")
    fc.value.set_files([T + "a.pdf"])
    page.wait_for_function("document.querySelectorAll('#files .fcard').length===7")
    page.query_selector_all(".fcard")[3].query_selector(".mvl").click()   # move the blank page before page 3
    page.screenshot(path=OUT + "n_organize_add.png", full_page=True)
    process(page)
    op2 = download(page, "bm_added.pdf")
    r = PdfReader(op2); t = [p.extract_text() or "" for p in r.pages]
    check(len(r.pages) == 7 and "a.pdf page 1" in t[4] and "a.pdf page 3" in t[6] and t[2].strip() == "", f"organize: blank + 3 pages from a.pdf in order")
    check(len(r.outline) >= 2, "organize: bookmarks kept after inserting pages")
    # editor: inline typing, undo/redo, snapping
    open_tool(page, "edit", ["doc.pdf"])
    page.wait_for_selector(".edpage canvas", timeout=15000)
    bb = page.query_selector_all(".edlayer")[0].bounding_box()
    page.click("[data-t=text]")
    page.mouse.click(bb["x"] + 60, bb["y"] + 300)
    page.wait_for_selector(".edinline")
    page.keyboard.type("Diketik langsung")
    page.mouse.click(bb["x"] + bb["width"] - 20, bb["y"] + bb["height"] - 20)  # click elsewhere to finish
    check(page.inner_text(".edobj.t-text") == "Diketik langsung", "editor: inline typing")
    page.click("[data-t=rect]")
    page.mouse.move(bb["x"] + 100, bb["y"] + 400); page.mouse.down(); page.mouse.move(bb["x"] + 200, bb["y"] + 460, steps=4); page.mouse.up()
    check(len(page.query_selector_all(".edobj")) == 2, "editor: rect added")
    page.mouse.click(bb["x"] + bb["width"] - 20, bb["y"] + bb["height"] - 20)
    page.keyboard.press("Control+z")
    check(len(page.query_selector_all(".edobj")) == 1, "editor: Ctrl+Z removes the rect")
    page.keyboard.press("Control+y")
    check(len(page.query_selector_all(".edobj")) == 2, "editor: Ctrl+Y brings it back")
    # drag the rect so its centre lands ~3px from the page centre -> snaps exactly
    page.click("[data-t=select]")
    r0 = page.query_selector(".edobj.t-rect").bounding_box()
    target_cx = bb["x"] + bb["width"] / 2 + 3
    page.mouse.move(r0["x"] + r0["width"] / 2, r0["y"] + r0["height"] / 2); page.mouse.down()
    page.mouse.move(target_cx, r0["y"] + r0["height"] / 2 + 40, steps=8)
    guide = page.eval_on_selector(".guide.v", "g=>getComputedStyle(g).display")
    page.mouse.up()
    r1 = page.query_selector(".edobj.t-rect").bounding_box()
    check(abs((r1["x"] + r1["width"] / 2) - (bb["x"] + bb["width"] / 2)) < 1.5 and guide == "block", "editor: snaps to page centre with guide")
    # signature dialog: keyboard focus inside, Esc closes and returns focus
    open_tool(page, "tanda-tangan", ["doc.pdf"])
    page.wait_for_selector(".edpage canvas", timeout=15000)
    page.click("[data-t=sign]")
    page.wait_for_selector(".modal")
    inside = page.evaluate("document.querySelector('.modal').contains(document.activeElement)")
    for _ in range(12): page.keyboard.press("Tab")
    still = page.evaluate("document.querySelector('.modal').contains(document.activeElement)")
    page.keyboard.press("Escape")
    back = page.evaluate("document.activeElement.dataset.t")
    check(inside and still and page.query_selector(".modal") is None and back == "sign", "signature dialog: focus trapped, Esc closes, focus returns")

    b.close()

print(f"\n{len(ok)} checks passed")
print("ERRORS:", errs)
if errs: raise SystemExit("browser errors: " + str(errs))
