const CACHE_NAME = "cs2-pixels-v6";
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./static/styles.css",
  "./static/app.js",
  "./static/icon.svg",
  "./data/lineups.json",
  "./static/maps/anubis.png",
  "./static/maps/ancient.png",
  "./static/maps/mirage.png",
  "./static/maps/inferno.png",
  "./static/maps/dust2.png",
  "./static/maps/nuke.png",
  "./static/maps/nuke_lower.png",
  "./static/maps/cache.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
