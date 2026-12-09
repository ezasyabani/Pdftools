// PDF Lokal service worker: makes the site work offline after the first visit.
// PDF files are never sent anywhere; only the app's own files are cached.
const CACHE = "pdf-lokal-{{VERSION}}";
const OCR_CACHE = "pdf-lokal-extra-{{OCRVERSION}}"; // OCR pack and Unicode font: cached on first use, renamed when they change
const PRECACHE = {{PRECACHE}};

self.addEventListener("install", (e) => {
  // No skipWaiting here: the page shows "new version available" and the user picks the moment.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("pdf-lokal") && k !== CACHE && k !== OCR_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const isOcr = url.pathname.includes("/ocr/") || url.pathname.includes("/extra/");
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && isOcr) (await caches.open(OCR_CACHE)).put(req, res.clone());
      return res;
    } catch (err) {
      // Offline and not cached: only page navigations fall back to the home page.
      if (req.mode === "navigate") {
        const home = await caches.match("./index.html");
        if (home) return home;
      }
      return new Response("", { status: 504, statusText: "Offline" });
    }
  })());
});
