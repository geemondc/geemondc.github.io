/* Living Weather Window service worker v24 (Dec 24 2026).
   Cache the shell + paintings so the home-screen icon opens instantly.
   Weather itself is always fetched live — never cached. */
var CACHE = 'weather-window-v24';
var SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './dawn.webp', './morning.webp', './noon.webp', './golden.webp',
  './dusk.webp', './night.webp', './rain.webp',
  './mountain-dawn.webp', './mountain-morning.webp', './mountain-noon.webp',
  './mountain-golden.webp', './mountain-dusk.webp', './mountain-night.webp',
  './mountain-rain.webp',
  './city-day.webp','./city-golden.webp','./city-night.webp','./city-rain.webp',
  './beach-day.webp','./beach-golden.webp','./beach-night.webp','./beach-rain.webp'
];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); })
    .then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) {
      return k === CACHE ? null : caches.delete(k);
    }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  /* Page navigations: network first (fresh HTML/weather logic),
     cache fallback so the home-screen widget opens offline. */
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put('./index.html', copy); });
      return r;
    }).catch(function () {
      return caches.match('./index.html', { ignoreSearch: true });
    }));
    return;
  }
  /* Paintings/icons/manifest: cache first, fill cache on miss.
     Ignore ?v= so versioned painting URLs hit the cached file. */
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
    return hit || fetch(e.request).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return r;
    });
  }));
});
