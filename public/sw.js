/* Harbourview service worker — network-first for navigations; cache static shell assets. */
const CACHE = 'harbourview-shell-v3'
const PRECACHE = ['/', '/manifest.webmanifest', '/icons/icon-192.svg', '/icons/icon-512.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Only public document navigations may fall back to the offline shell.
  // Assets and Next RSC responses must never receive HTML in place of data.
  const protectedPath = /^\/(?:api|dashboard|admin|auth|login|logout|forgot-password|reset-password)(?:\/|$)/.test(url.pathname)
  const publicNavigation = req.mode === 'navigate' &&
    req.destination === 'document' &&
    !protectedPath &&
    !req.headers.has('RSC') &&
    !req.headers.has('Next-Router-State-Tree') &&
    !url.searchParams.has('_rsc')
  if (!publicNavigation && !url.pathname.startsWith('/icons/') && url.pathname !== '/manifest.webmanifest') {
    return
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone()
        if (res.ok && (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest')) {
          caches.open(CACHE).then((cache) => cache.put(req, copy))
        }
        return res
      })
      .catch(async (error) => {
        const hit = await caches.match(req)
        if (hit) return hit
        if (publicNavigation) {
          const shell = await caches.match('/')
          if (shell) return shell
        }
        throw error
      }),
  )
})
