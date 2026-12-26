const STATIC_CACHE = 'vv-static-v2';
const RUNTIME_CACHE = 'vv-runtime-v2';

const CORE_ASSETS = [
  '/',
  '/assets/aistudio/IMG-20250505-WA0045.jpg_a4f38bdf.jpeg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== RUNTIME_CACHE && k !== 'vv-api-cache-v1')
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never cache authenticated API calls, signed media streams, or Firestore traffic
  if (
    url.origin !== self.location.origin ||
    req.headers.has('authorization') ||
    url.pathname.startsWith('/api/media/') ||
    url.pathname.startsWith('/api/admin/') ||
    url.pathname.startsWith('/api/uploads/') ||
    url.pathname.includes('firestore') ||
    url.pathname.includes('identitytoolkit')
  ) {
    return;
  }

  // Public catalog APIs: network-first with instant cached fallback
  if (
    url.pathname === '/api/marketplace/products' ||
    url.pathname === '/api/work/services' ||
    url.pathname === '/api/marketplace/provider-status'
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(RUNTIME_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || Response.error()))
    );
    return;
  }

  // Static images, fonts, CSS, and hashed JS bundles: stale-while-revalidate
  if (/\.(js|css|woff2?|jpg|jpeg|png|webp|avif|svg|ico)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const networkFetch = fetch(req)
            .then((res) => {
              if (res.ok) {
                void cache.put(req, res.clone());
              }
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || networkFetch;
        })
      )
    );
  }
});
