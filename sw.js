// CineLog Service Worker - Network-First / Stale-While-Revalidate Caching for PWA
const CACHE_NAME = "cinelog-v10.64.0";
const STATIC_ASSETS = [
  "./",
  "manifest.json",
  "static/css/style.css?v=10.64",
  "static/dist/app.min.js?v=10.64",
  "static/dist/drive_sync.min.js?v=10.64",
  "static/js/theme_bootstrap.js?v=10.64",
  "static/js/sw_register.js?v=10.64",
  "static/icons/icon-192.png",
  "static/icons/icon-512.png",
  "static/icons/icon-maskable.png",
  "static/icons/apple-touch-icon.png",
  "static/icons/favicon.png"
];

// Install Event - Pre-cache core shell
self.addEventListener("install", (evt) => {
  self.skipWaiting();
  evt.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((e) => console.warn("SW precache failed:", e));
    })
  );
});

// Activate Event - Immediately delete ALL old caches
self.addEventListener("activate", (evt) => {
  evt.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Network-First for page, styles, JS & API, Stale-While-Revalidate for other assets
self.addEventListener("fetch", (evt) => {
  const url = new URL(evt.request.url);

  // Ignore non-GET and non-http requests
  if (evt.request.method !== "GET" || !url.protocol.startsWith("http")) {
    return;
  }

  // Konfiguracja frontendu może nieść klucz API — nigdy nie trafia do Cache Storage
  // (ani nie jest z niego serwowana), a kopia zapisana przez starsze wersje SW jest czyszczona.
  if (url.pathname.endsWith("/config.js")) {
    caches.open(CACHE_NAME)
      .then((cache) => cache.delete(evt.request, { ignoreSearch: true }))
      .catch(() => {});
    return; // bez respondWith: zwykłe żądanie sieciowe, bez zapisu w cache
  }

  // Network-First dla strony, stylów, kodu i API. Strona i style muszą być tak samo świeże jak kod:
  // brane z pamięci dawały po aktualizacji nowy ekran ze starym wyglądem. Pamięć zostaje na brak sieci.
  if (evt.request.mode === "navigate" || /\.(js|css)$/.test(url.pathname) || url.pathname.startsWith("/api/")) {
    evt.respondWith(
      fetch(evt.request)
        .then((networkResponse) => {
          if (networkResponse.ok && networkResponse.type === "basic") {
            const resClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(evt.request, resClone));
          }
          return networkResponse;
        })
        .catch(() => caches.match(evt.request))
    );
    return;
  }

  // Stale-While-Revalidate for images, fonts
  evt.respondWith(
    caches.match(evt.request).then((cachedResponse) => {
      const fetchPromise = fetch(evt.request)
        .then((networkResponse) => {
          if (networkResponse.ok && networkResponse.type === "basic") {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(evt.request, responseToCache));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});
