// Change VERSION here and in js/app.js whenever any app file other than
// data/content.json changes. Content changes are picked up without it.
const VERSION = '1.1.2';
const PREFIX = 'unruffle-';
const CACHE = `${PREFIX}v${VERSION}`;
const CONTENT = 'data/content.json';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/content.js',
  'js/mycards.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  CONTENT,
];
const urlOf = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  // No skipWaiting: a new version waits until the app is closed and reopened.
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(FILES.map((path) => new Request(urlOf(path), { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  // Other apps can share this origin, so only touch caches with our prefix.
  event.waitUntil(caches.keys().then((names) => Promise.all(names
    .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
    .map((name) => caches.delete(name)))));
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const key = url.origin + url.pathname;
  if (!FILES.some((path) => urlOf(path) === key)) return;
  event.respondWith(respond(key, event.request));
  if (key === urlOf(CONTENT)) event.waitUntil(refreshContent(key));
});

async function respond(key, request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(key)) || fetch(request);
}

// Stores newer advice for the next launch. The running app keeps what it loaded.
async function refreshContent(key) {
  try {
    const response = await fetch(key, { cache: 'no-cache' });
    if (!response.ok) return;
    const content = await response.clone().json();
    if (content.schemaVersion !== 1 || !Array.isArray(content.cards)) return;
    await (await caches.open(CACHE)).put(key, response);
  } catch {
    // Offline or a broken download: keep the stored copy.
  }
}
