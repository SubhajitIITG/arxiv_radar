/* Offline support: app shell cached; data fetched fresh when online, cached copy when offline. */
const SHELL = "radar-shell-v52";
const DATA = "radar-data-v1";
const SHELL_FILES = ["./", "index.html", "assets/style.css", "assets/app.js", "assets/assistant.js", "assets/notebook-core.js", "assets/notebook.js", "assets/icon.svg", "manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => ![SHELL, DATA].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin === location.origin) {
    // network first, fall back to cache (keeps daily data fresh)
    // always revalidate with the server (cheap ETag check) so new releases appear at once
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => {
      const copy = r.clone();
      caches.open(url.pathname.includes("/data/") ? DATA : SHELL).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else if (/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com/.test(url.host)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); return r;
    })));
  }
});
