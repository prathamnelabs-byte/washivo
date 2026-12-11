/* Washivo service worker — makes the app open instantly and survive weak networks.
   v5: shell cached; API never cached; SSE bypassed. */
const V = 'washivo-v8';
const SHELL = [
  '/',
  '/app/customer/styles.css',
  '/assets/theme.css',
  '/assets/common.js',
  '/app/customer/app.js',
  '/app/customer/flow.js',
  '/assets/washivo-mark.png',
  '/assets/icon-192.png',
  '/assets/favicon-48.png',
  '/offline.html',
  '/manifest.webmanifest',
  '/assets/fonts/plus-jakarta-latin.woff2',
  '/assets/fonts/plus-jakarta-latin-ext.woff2'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    await Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' }))));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== V).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isApi = (url) => url.pathname.startsWith('/api/');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never touch live API / SSE streams.
  if (isApi(url)) return;

  // Navigations: network first with a short deadline, cached shell as fallback.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(V);
      try {
        const net = await Promise.race([
          fetch(req),
          new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 2500))
        ]);
        if (net && net.ok) cache.put('/', net.clone());
        return net;
      } catch {
        const cached = await cache.match('/');
        return cached || (await cache.match('/offline.html')) ||
          new Response('<meta http-equiv="refresh" content="3">Washivo is starting…', { headers: { 'Content-Type': 'text/html' } });
      }
    })());
    return;
  }

  // Fonts (cross-origin): cache-first, refresh in background.
  if (url.origin !== self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(V + '-ext');
      const hit = await cache.match(req);
      const net = fetch(req).then((r) => { if (r && (r.ok || r.type === 'opaque')) cache.put(req, r.clone()); return r; }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
    return;
  }

  // Static assets: stale-while-revalidate.
  if (/\.(css|js|png|jpg|jpeg|svg|webp|woff2?|webmanifest)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(V);
      const hit = await cache.match(req);
      const net = fetch(req).then((r) => { if (r && r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
  }
});

/* ---------------- push notifications ---------------- */
self.addEventListener('push', (event) => {
  let payload = { title: 'Washivo', body: 'You have an update.' };
  try { payload = event.data ? event.data.json() : payload; } catch { try { payload.body = event.data.text(); } catch {} }
  const opts = {
    body: payload.body || '',
    icon: '/assets/icon-192.png',
    badge: '/assets/icon-192.png',
    tag: payload.tag || 'washivo',
    renotify: true,
    requireInteraction: false,
    vibrate: [90, 40, 90],
    data: { url: (payload.data && payload.data.url) || '/', ...(payload.data || {}) },
    actions: payload.actions || []
  };
  event.waitUntil(self.registration.showNotification(payload.title || 'Washivo', opts));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.includes(self.location.origin)) { try { await c.focus(); c.navigate(target); return; } catch {} }
    }
    await self.clients.openWindow(target);
  })());
});
