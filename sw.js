'use strict';

/*
 * GPS Florestal v19
 * Corrige a entrega de bibliotecas antigas pelo cache do Service Worker.
 * PDFs, pontos, inventários e medições ficam no armazenamento local do app
 * (localStorage/IndexedDB) e não são apagados por este arquivo.
 */
const CACHE_NAME = 'gps-florestal-v19';
const TILE_CACHE = 'gps-florestal-tiles-v1';
const BASE = self.registration.scope;

const CORE_FILES = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './navegacao-florestal.js'
];

const TILE_HOSTS = [
  'tile.openstreetmap.org',
  'basemaps.cartocdn.com',
  'server.arcgisonline.com'
];

const LIB_HOSTS = [
  'unpkg.com',
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(CORE_FILES.map(async file => {
      try {
        const response = await fetch(new Request(file, {cache:'reload'}));
        if (response && response.ok) await cache.put(file, response);
      } catch (_) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Remove caches antigos da aplicação para impedir que bibliotecas obsoletas
    // sejam reutilizadas. O cache de mapas e os dados locais não são tocados.
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith('gps-florestal-') &&
                      name !== CACHE_NAME &&
                      name !== TILE_CACHE)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheName, cacheKey = request) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) {
      try { await cache.put(cacheKey, response.clone()); } catch (_) {}
    }
    return response;
  } catch (_) {
    const cached = await cache.match(cacheKey);
    return cached || Response.error();
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isTile = TILE_HOSTS.some(host =>
    url.hostname === host || url.hostname.endsWith('.' + host)
  );
  const isLibrary = LIB_HOSTS.includes(url.hostname);

  // Mapas: tenta a rede primeiro; usa os blocos já guardados se estiver offline.
  if (isTile) {
    event.respondWith(networkFirst(request, TILE_CACHE));
    return;
  }

  // Bibliotecas: rede primeiro para não servir JavaScript/CSS antigo.
  if (isLibrary) {
    event.respondWith(networkFirst(request, CACHE_NAME));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Aplicação: sempre tenta obter o arquivo publicado mais recente.
  if (request.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request, {cache:'no-store'});
        if (response && response.ok) {
          try { await cache.put(request, response.clone()); } catch (_) {}
          return response;
        }
      } catch (_) {}
      return await cache.match(request) ||
             await cache.match(new URL('./', BASE).href) ||
             await cache.match(new URL('./index.html', BASE).href) ||
             Response.error();
    })());
    return;
  }

  event.respondWith(networkFirst(request, CACHE_NAME));
});
