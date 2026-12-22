const CACHE_NAME = 'indkob-v16';
// Appens egne tekstfiler: tjekkes i baggrunden, hver gang appen åbnes
const CODE_FILES = ['./index.html', './passkey.js', './bronimo-settings.js', './manifest.json'];
const SHELL_FILES = [
  ...CODE_FILES,
  './vendor/supabase-2.120.0.js',
  './fonts/inter-latin.woff2',
  './fonts/source-serif-4-latin.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/stores/rema1000.dk.png',
  './icons/stores/netto.dk.png',
  './icons/stores/superbrugsen.dk.png',
  './icons/stores/lidl.dk.png',
  './icons/stores/foetex.dk.png',
  './icons/stores/bilka.dk.png',
  './icons/stores/jysk.dk.png',
  './icons/stores/harald-nyborg.dk.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL_FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Gemt kopi først, så appen åbner med det samme, også når nettet i butikken er svagt eller hænger.
// Bagefter hentes koden i baggrunden. Er den ændret, gemmes alle filer samlet, og siden får besked ("Ny udgave er klar").
// Supabase-kald røres ikke.
let updating = null;
function updateInBackground() {
  if (!updating) updating = doUpdate().catch(() => {}).finally(() => { updating = null; });
  return updating;
}
async function doUpdate() {
  const cache = await caches.open(CACHE_NAME);
  const fresh = await Promise.all(CODE_FILES.map(async f => {
    const res = await fetch(f, { cache: 'no-cache' });
    if (!res.ok) throw new Error(f);
    const old = await cache.match(f);
    return { f, res, changed: !old || await old.text() !== await res.clone().text() };
  }));
  if (!fresh.some(x => x.changed)) return;
  await Promise.all(fresh.map(x => cache.put(x.f, x.res)));
  for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage('indkob-ny-udgave');
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const navigate = event.request.mode === 'navigate';
  if (navigate) event.waitUntil(updateInBackground());
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(navigate ? './index.html' : event.request);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok && !navigate) cache.put(event.request, response.clone());
    return response;
  })());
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
