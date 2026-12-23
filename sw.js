/**
 * Password Fort — service worker
 *
 * Pre-caches the app shell so the vault opens offline. Strategy:
 *   - navigations: network first, fall back to the cached shell
 *   - same-origin static assets: stale-while-revalidate
 *
 * Bump CACHE_VERSION whenever the shell changes; the old cache is dropped on
 * activate and clients are told an update is ready.
 */

const CACHE_VERSION = 'pwfort-v2.0.0';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './RESOURCES/logo.svg',
  './RESOURCES/logo-maskable.svg',
  './CSS/tokens.css',
  './CSS/base.css',
  './CSS/components.css',
  './CSS/app.css',
  './CSS/screens.css',
  './JS/ui/theme-init.js',
  './JS/ui/watchdog.js',
  './JS/boot.js',
  './JS/main.js',
  './JS/core/crypto.js',
  './JS/core/store.js',
  './JS/core/generator.js',
  './JS/core/wordlist.js',
  './JS/core/transfer.js',
  './JS/core/format.js',
  './JS/core/legacy.js',
  './JS/ui/dom.js',
  './JS/ui/icons.js',
  './JS/ui/toast.js',
  './JS/ui/overlay.js',
  './JS/ui/clipboard.js',
  './JS/ui/palette.js',
  './JS/ui/shortcuts.js',
  './JS/views/onboarding.js',
  './JS/views/lock.js',
  './JS/views/vault.js',
  './JS/views/entry-editor.js',
  './JS/views/generator.js',
  './JS/views/transfer.js',
  './JS/views/settings.js',
  './JS/views/dialogs.js',
  './JS/views/partials.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_VERSION);
          return (await cache.match(request)) ?? (await cache.match('./index.html'));
        })
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(request);

      const network = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone()).catch(() => {});
          return response;
        })
        .catch(() => cached);

      return cached ?? network;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});
