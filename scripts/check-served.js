/**
 * Fetch every asset the app needs over real HTTP.
 *
 * A 200 with an empty body is as broken as a 404 for a module, so both are
 * treated as failures. This exercises the actual static server rather than the
 * filesystem, which is what the browser sees.
 */
import { get } from 'node:http';

const BASE = process.env.BASE_URL || 'http://localhost:4173';

const ASSETS = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'RESOURCES/logo.svg',
  'RESOURCES/logo-maskable.svg',
  'CSS/tokens.css',
  'CSS/base.css',
  'CSS/components.css',
  'CSS/app.css',
  'CSS/screens.css',
  'JS/boot.js',
  'JS/main.js',
  'JS/ui/theme-init.js',
  'JS/ui/watchdog.js',
  'JS/core/crypto.js',
  'JS/core/store.js',
  'JS/core/generator.js',
  'JS/core/wordlist.js',
  'JS/core/transfer.js',
  'JS/core/format.js',
  'JS/core/legacy.js',
  'JS/ui/dom.js',
  'JS/ui/icons.js',
  'JS/ui/toast.js',
  'JS/ui/overlay.js',
  'JS/ui/clipboard.js',
  'JS/ui/palette.js',
  'JS/ui/shortcuts.js',
  'JS/views/onboarding.js',
  'JS/views/lock.js',
  'JS/views/vault.js',
  'JS/views/entry-editor.js',
  'JS/views/generator.js',
  'JS/views/transfer.js',
  'JS/views/settings.js',
  'JS/views/dialogs.js',
  'JS/views/partials.js'
];

function fetchAsset(path) {
  return new Promise((resolve) => {
    const request = get(`${BASE}/${path}`, (response) => {
      let bytes = 0;
      response.on('data', (chunk) => {
        bytes += chunk.length;
      });
      response.on('end', () => {
        resolve({ path, status: response.statusCode, bytes, type: response.headers['content-type'] });
      });
    });

    request.on('error', (error) => resolve({ path, status: 0, bytes: 0, error: error.message }));
    request.setTimeout(5000, () => {
      request.destroy();
      resolve({ path, status: 0, bytes: 0, error: 'timeout' });
    });
  });
}

const results = await Promise.all(ASSETS.map(fetchAsset));

let failures = 0;
for (const result of results) {
  const ok = result.status === 200 && result.bytes > 0;
  if (!ok) {
    failures += 1;
    console.log(`FAIL  ${result.path}  status=${result.status} bytes=${result.bytes} ${result.error ?? ''}`);
  }
}

// Content types matter: a module served as text/plain is refused by browsers.
for (const result of results.filter((item) => item.path.endsWith('.js'))) {
  if (result.status !== 200) continue;
  if (!/javascript/.test(result.type ?? '')) {
    failures += 1;
    console.log(`WRONG TYPE  ${result.path}  ${result.type}`);
  }
}

console.log(
  failures === 0
    ? `All ${results.length} assets served correctly from ${BASE}.`
    : `${failures} asset problem(s) from ${BASE}.`
);

process.exit(failures === 0 ? 0 : 1);
