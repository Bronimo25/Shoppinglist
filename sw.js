const CACHE_NAME = 'indkob-v15';
const SHELL_FILES = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/stores/rema1000.dk.png',
  './icons/stores/netto.dk.png',
  './icons/stores/superbrugsen.dk.png',
  './icons/stores/lidl.dk.png',
  './icons/stores/foetex.dk.png',
  './icons/stores/bilka.dk.png',
  './icons/stores/jysk.dk.png',
  './icons/stores/harald-nyborg.dk.png',
  './passkey.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Netværk først (så man altid får nyeste udgave), cache som fallback — så listen kan åbnes
// i butikken selv med dårlig dækning. Supabase-kald røres ikke; kun appens egne filer og supabase-js fra CDN.
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const isShell = url.origin === self.location.origin || url.hostname === 'cdn.jsdelivr.net';
  if (!isShell) return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then(cached => cached || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});

// ---------- Push-notifikationer ----------
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Indkøb', {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    tag: d.tag || 'indkob',
    renotify: true,
    data: { url: d.url || './' }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) { if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus(); }
      return self.clients.openWindow(target);
    })
  );
});
