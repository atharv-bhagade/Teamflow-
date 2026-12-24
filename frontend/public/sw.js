// TeamFlow Service Worker — caches ONLY static assets and offline fallback.
// NEVER caches /api/*, /uploads/*, cross-origin requests, auth tokens, or non-GET requests.

const CACHE_VERSION = '__TEAMFLOW_BUILD_VERSION__'
const STATIC_CACHE = `teamflow-static-${CACHE_VERSION}`

const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/favicon.png',
  '/icons/icon-192.png',
]

const STATIC_EXTENSIONS = /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?)$/i

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('teamflow-static-') && key !== STATIC_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

function isStaticAssetRequest(request, url) {
  if (request.method !== 'GET') return false
  if (url.origin !== self.location.origin) return false
  if (request.headers.has('Authorization')) return false
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return false
  if (url.pathname === '/sw.js') return false
  return url.pathname.startsWith('/assets/') || STATIC_EXTENSIONS.test(url.pathname)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // Strictly bypass API, uploads, cross-origin, and authenticated requests
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/') ||
    request.headers.has('Authorization')
  ) {
    return
  }

  // HTML navigations: network-first so deployments always serve fresh HTML; offline fallback if unreachable
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/offline.html'))
    )
    return
  }

  // Static files only: cache-first for immutable hashed /assets/*, stale-while-revalidate for other static assets
  if (isStaticAssetRequest(request, url)) {
    const isHashedAsset = url.pathname.startsWith('/assets/')
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request)
        if (cached && isHashedAsset) {
          return cached
        }
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone())
            }
            return response
          })
          .catch(() => cached)

        return cached || networkPromise
      })
    )
  }
})
