// Offline copy of the game. Other games live on the same address: only caches with this prefix are ever touched.
const PREFIX = 'engineer-it-', NAME = PREFIX + '__ID__', FILES = __FILES__;
self.addEventListener('install', e => { e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith(PREFIX) && n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  // the page itself: the newest one when there is a connection, the stored one when there is not or it is slow
  if (r.mode === 'navigate') { e.respondWith((async () => { const kept = () => caches.open(NAME).then(c => c.match('./')); const t = new AbortController(), w = setTimeout(() => t.abort(), 4000); try { const n = await fetch(r.url, { signal: t.signal, cache: 'no-cache' }); return n.ok ? n : (await kept()) ?? n; } catch { return (await kept()) ?? Response.error(); } finally { clearTimeout(w); } })()); return; }
  e.respondWith(caches.open(NAME).then(c => c.match(r, { ignoreSearch: true })).then(m => m ?? fetch(r)));
});
