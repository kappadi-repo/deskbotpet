'use strict';
// Apre l'app anche senza rete. Se la rete c'e' usa sempre i file aggiornati.
const CACHE = 'deskbot-4';
const FILES = ['./', 'style.css', 'presets.js', 'link.js', 'app.js', 'brani.js', 'vocale.js', 'lib/mqtt.min.js', 'manifest.webmanifest', 'icons/icon-192.png',
  'icons/logo.svg', 'icons/gear.svg', 'icons/close.svg', ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => `icons/preset-${n}.svg`)];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('deskbot-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request)));
});
