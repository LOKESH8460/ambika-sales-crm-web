// Ambika Sales CRM service worker: lets the app open without internet.
// - The app page: network first, cached copy when offline (so updates arrive at once).
// - Libraries (Tailwind, Chart.js, Lucide) and icons: cache first.
// - Map tiles: cached as they are viewed (max ~400).
// - Google Apps Script calls are never cached (they are POST requests).
const VERSION = 'ambika-v11.52.0';
const APP_CACHE = VERSION + '-app';
const LIB_CACHE = 'ambika-libs-v1';
const TILE_CACHE = 'ambika-tiles-v1';
const APP_FILES = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './vendor/tailwind.css', './vendor/chart.umd.js', './vendor/lucide.min.js'];
const LIBS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
  'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const app = await caches.open(APP_CACHE);
    await app.addAll(APP_FILES).catch(() => {});
    const libs = await caches.open(LIB_CACHE);
    await Promise.all(LIBS.map(u => fetch(u, { mode: 'no-cors' }).then(r => libs.put(u, r)).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keep = [APP_CACHE, LIB_CACHE, TILE_CACHE];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trimTiles() {
  const c = await caches.open(TILE_CACHE);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - 400; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('script.google.com') || url.hostname.endsWith('googleusercontent.com')) return;
  if (url.pathname === '/__alive' || url.pathname.endsWith('/version.json')) return;

  if (req.mode === 'navigate' || (url.origin === location.origin && /\/(index\.html)?$/.test(url.pathname))) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(APP_CACHE)).put('./index.html', res.clone());
        return res;
      } catch (err) {
        return (await caches.match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  if (/arcgisonline\.com|tile\.openstreetmap\.org/.test(url.hostname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        const c = await caches.open(TILE_CACHE);
        c.put(req, res.clone()).then(trimTiles);
        return res;
      } catch (err) { return Response.error(); }
    })());
    return;
  }

  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreVary: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque') && (url.origin === location.origin || LIBS.some(l => req.url.startsWith(l.split('?')[0])) || /unpkg\.com|jsdelivr\.net|cdn\.tailwindcss\.com/.test(url.hostname))) {
        (await caches.open(url.origin === location.origin ? APP_CACHE : LIB_CACHE)).put(req, res.clone());
      }
      return res;
    } catch (err) {
      return Response.error();
    }
  })());
});

// v11.31: tapping a notification opens the app (iPhone installed web app, Android Chrome, desktop).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const mod = (e.notification.data && e.notification.data.moduleId) || 'home';
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      try { await c.focus(); c.postMessage({ ambikaOpen: mod }); return; } catch (_) { /* try the next */ }
    }
    if (self.clients.openWindow) await self.clients.openWindow('./index.html');
  })());
});
