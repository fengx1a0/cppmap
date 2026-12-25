'use strict';

const version = '__RELEASE__';
const cacheName = 'cpmap-' + version;
const root = new URL('./', self.location.href);
const home = new URL('index.html', root);
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // A failed fetch or a release switching mid-download must leave the
    // previous working map intact. API requests never enter this cache.
    const page = await fetch(root.href, {cache: 'no-store', credentials: 'omit', redirect: 'error'});
    if (!page.ok || !/^text\/html/i.test(page.headers.get('content-type') || '')) throw Error('Missing map');
    const digest = hex(await crypto.subtle.digest('SHA-256', await page.clone().arrayBuffer()));
    if (digest !== '__DOCUMENT_SHA256__') throw Error('Incomplete map');
    const cache = await caches.open(cacheName);
    await cache.put(root.href, page);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== cacheName && /^cpmap-[a-f0-9]{16}$/.test(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function navigate(request) {
  const cached = await caches.match(root.href, {cacheName});
  if (!cached) return fetch(request);
  if (self.navigator.onLine === false) return cached;
  // Take a current page on healthy connections. A captive portal, interrupted
  // download or slow venue Wi-Fi must never replace a complete cached map.
  const live = async () => {
    const response = await fetch(request);
    if (!response.ok || response.redirected) return cached;
    const html = await response.clone().text();
    return html.includes('name="cpmap-release"') && html.trimEnd().endsWith('</html>') ? response : cached;
  };
  return Promise.race([live().catch(() => cached), new Promise(resolve => setTimeout(() => resolve(cached), 1200))]);
}

self.addEventListener('fetch', event => {
  const r = event.request;
  if (r.method !== 'GET' || r.mode !== 'navigate') return;
  const u = new URL(r.url);
  if (u.origin === root.origin && (u.pathname === root.pathname || u.pathname === home.pathname)) {
    event.respondWith(navigate(r));
  }
});
