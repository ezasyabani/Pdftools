// PDF Lokal service worker: makes the site work offline after the first visit.
// PDF files are never sent anywhere; only the app's own files are cached.
const CACHE = "pdf-lokal-{{VERSION}}";
const OCR_CACHE = "pdf-lokal-ocr"; // kept across updates (large, changes rarely)
const PRECACHE = {{PRECACHE}};

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OCR_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const isOcr = url.pathname.includes("/ocr/");
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && isOcr) (await caches.open(OCR_CACHE)).put(req, res.clone());
    return res;
  })().catch(() => caches.match("./index.html")));
});
