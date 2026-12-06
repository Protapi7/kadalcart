const CACHE_NAME = 'kadalcart-v2';
const ASSETS = [
  './',
  './index.html',
  './customer.html',
  './partner.html',
  './rider.html',
  './admin.html',
  './install.html',
  './styles.css',
  './shared.js',
  './customer.js',
  './partner.js',
  './rider.js',
  './admin.js',
  './logo.png',
  './manifest.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.url.includes('/api/')) return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
