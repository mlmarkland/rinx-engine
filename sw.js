const CACHE = 'rinx-v22-arm-mobile-jun12';
const PRECACHE = [
  '/',
  '/index.html',
  '/endorsements',
  '/css/app.css',
  '/vendor/leaflet/leaflet.css',
  '/vendor/leaflet/leaflet.js',
  '/favicon.ico'
];

const NETWORK_FIRST = /\.(html?|js|css|json)$/i;
const NEVER_CACHE = /\/js\/(lazy-bundles|targeting-engine|rinx-features|main)\.js$/i;

function isHttpRequest(request) {
  const { protocol } = new URL(request.url);
  return protocol === 'http:' || protocol === 'https:';
}

function canCacheResponse(request, response) {
  if (!isHttpRequest(request)) return false;
  if (request.method !== 'GET') return false;
  if (response.status !== 200) return false;
  if (response.type !== 'basic' && response.type !== 'cors') return false;
  if (request.headers.has('range')) return false;
  const path = new URL(request.url).pathname;
  if (NEVER_CACHE.test(path)) return false;
  return true;
}

async function cachePutSafe(request, response) {
  if (!canCacheResponse(request, response)) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  } catch {
    /* 206 partial, chrome-extension, quota — ignore */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !isHttpRequest(request)) return;

  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return;

  if (NEVER_CACHE.test(url.pathname)) {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' })).catch(() => caches.match(request))
    );
    return;
  }

  if (url.pathname === '/sw.js' || NETWORK_FIRST.test(url.pathname) || url.pathname === '/') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          cachePutSafe(request, response);
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        cachePutSafe(request, response);
        return response;
      });
    })
  );
});