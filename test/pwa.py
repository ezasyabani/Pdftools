# Checks the installable/offline app: serve dist/ over HTTP, visit once, then go offline.
import os, subprocess, time, sys
from playwright.sync_api import sync_playwright

DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist")
srv = subprocess.Popen([sys.executable, "-m", "http.server", "8765", "-d", DIST], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context()
        page = ctx.new_page()
        page.goto("http://localhost:8765/index.html")
        page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null || new Promise(r=>navigator.serviceWorker.ready.then(()=>setTimeout(()=>r(true),1500)))", timeout=30000)
        page.wait_for_timeout(2500)
        n = page.evaluate("caches.keys().then(async ks=>{let n=0;for(const k of ks){n+=(await (await caches.open(k)).keys()).length}return n})")
        print("cached files:", n)
        assert n > 40, n
        manifest = page.evaluate("fetch('manifest.webmanifest').then(r=>r.json())")
        assert manifest["name"] == "PDF Lokal"
        ctx.set_offline(True)
        page.goto("http://localhost:8765/alat/gabung.html")
        page.wait_for_selector("#loading", state="detached", timeout=15000)
        assert page.inner_text("#tTitle") == "Gabung PDF"
        print("offline tool page OK")
        page.goto("http://localhost:8765/index.html")
        assert len(page.query_selector_all(".toolcard")) == 20
        print("offline index OK")
        # an uncached OCR file while offline must fail cleanly, not come back as HTML
        st = page.evaluate("fetch('ocr/lang-xyz.js').then(r=>r.status+' '+r.headers.get('content-type')).catch(e=>'error')")
        assert not st.endswith("text/html"), st
        print("offline missing file ->", st)
        # update flow: change sw.js -> new worker waits -> toast -> user reloads
        ctx.set_offline(False)
        swp = os.path.join(DIST, "sw.js")
        orig = open(swp).read()
        open(swp, "w").write(orig + "\n// update test\n")
        try:
            page.goto("http://localhost:8765/index.html")
            page.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())")
            page.wait_for_selector(".toast >> text=Versi baru", timeout=20000)
            print("update toast shown")
            with page.expect_navigation(timeout=20000):
                page.click(".toast >> text=Muat ulang")
            print("reloaded after user click")
        finally:
            open(swp, "w").write(orig)
        b.close()
finally:
    srv.terminate()
