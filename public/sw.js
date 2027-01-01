// Service worker: app shell works offline; other tabs are cached in the background.
// After every deployment with changed files, increase VERSION so phones refresh their cache.
const VERSION = 'v14';
const SHELL = ['/', '/fonts.css', '/fonts/iranyekan-400.woff2', '/fonts/iranyekan-500.woff2', '/fonts/iranyekan-700.woff2', '/app.css', '/core.js', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// The app asks us to download the other tabs right after login.
self.addEventListener('message', e => {
  const urls = e.data && e.data.prefetch;
  if (Array.isArray(urls)) e.waitUntil(caches.open(VERSION).then(c => Promise.all(urls.map(u => c.add(u).catch(() => 0)))));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;   // data is never cached here
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(r, { ignoreSearch: true }) || (r.mode === 'navigate' ? await c.match('/') : null);
    const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit);
    return hit || net;                      // cache first, refresh in the background
  })());
});

// Web Push: اعلان حتی وقتی برنامه بسته است
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch (_) { }
  e.waitUntil(self.registration.showNotification(d.title || 'داروخانه من', { body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', dir: 'rtl', lang: 'fa', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow((e.notification.data && e.notification.data.url) || '/')));
});
