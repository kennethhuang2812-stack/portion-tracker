/* Portion service worker — generated at build time from src/sw-template.js */
const VERSION = '3f977d14ee6a';
const CACHE = `portion-${VERSION}`;
const PRECACHE = ["./","assets/claude-BYuH4o9x.js","assets/esm-8exMR-cV.js","assets/esm-BRAK09So.js","assets/index-BpAVMOx2.css","assets/index-Cs6-BKCF.js","assets/node.browser-B9ZHs_Sg.js","assets/node.browser-DtNrBto8.js","data/afcd.json","data/ideas.json","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","icons/icon.svg","index.html","manifest.webmanifest"];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((p) => new Request(p, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('portion-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never cache third-party requests (e.g. Open Food Facts lookups): they go straight to the network.
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // App shell: network first (so updates arrive), cached copy when offline.
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        if (res.ok) caches.open(CACHE).then((c) => c.put('./', copy));
        return res;
      }).catch(() => caches.match('./', { ignoreSearch: true })),
    );
    return;
  }

  // Static assets: cache first, then network (and cache it for next time).
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    })),
  );
});
