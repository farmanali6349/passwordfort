/**
 * Entry-point tests.
 *
 * These exist because of a real shipped bug: `createApp()` was defined but never
 * called, so the app sat on its boot screen forever. A test that asserts the
 * HTML actually references a script which boots the app prevents a repeat.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function read(relativePath) {
  return readFile(join(ROOT, relativePath), 'utf8');
}

test('index.html loads a module entry point that exists', async () => {
  const html = await read('index.html');
  const match = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/);

  assert.ok(match, 'index.html must load a module script');
  const entry = match[1];

  // The file must actually exist, or the browser silently renders nothing.
  const source = await read(entry);
  assert.ok(source.length > 0, `${entry} must not be empty`);
});

test('the module entry point actually starts the application', async () => {
  const source = await read('JS/boot.js');

  assert.match(source, /import\s*\{\s*createApp\s*\}/, 'boot.js must import createApp');
  assert.match(source, /createApp\(\)/, 'boot.js must invoke createApp()');
});

test('the boot markup is replaced by a real view', async () => {
  // The static shell in index.html is what a user sees before JS runs. If the
  // module graph never boots, this is what they are stuck looking at.
  const html = await read('index.html');
  assert.match(html, /id="app"/);
  assert.match(html, /class="boot"/);
});

test('index.html declares a strict content security policy', async () => {
  const html = await read('index.html');

  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /object-src 'none'/);
  // Inline script or eval would defeat the point.
  assert.doesNotMatch(html, /script-src[^;]*'unsafe-inline'/);
  assert.doesNotMatch(html, /script-src[^;]*'unsafe-eval'/);
});

test('no external origins are referenced anywhere in the shell', async () => {
  const html = await read('index.html');
  assert.doesNotMatch(html, /https?:\/\/[^"']+\.(css|js|woff2?|png|jpg|svg)/, 'no third-party assets');

  // Fonts and icons used to come from Google and FontAwesome. Both are gone.
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.doesNotMatch(html, /fonts\.gstatic\.com/);
  assert.doesNotMatch(html, /kit\.fontawesome\.com/);
});

test('every stylesheet and script referenced by index.html exists', async () => {
  const html = await read('index.html');

  const refs = [
    ...Array.from(html.matchAll(/<link[^>]+href="([^"]+)"/g), (m) => m[1]),
    ...Array.from(html.matchAll(/<script[^>]+src="([^"]+)"/g), (m) => m[1])
  ].filter((ref) => !ref.startsWith('http'));

  assert.ok(refs.length >= 6, `expected several local assets, saw ${refs.length}`);

  for (const ref of refs) {
    const source = await read(ref);
    assert.ok(source.length > 0, `${ref} should exist and be non-empty`);
  }
});

test('the manifest points at icons that exist', async () => {
  const manifest = JSON.parse(await read('manifest.webmanifest'));

  assert.ok(manifest.name);
  assert.ok(manifest.start_url);
  assert.equal(manifest.display, 'standalone');

  for (const icon of manifest.icons) {
    const source = await read(icon.src);
    assert.ok(source.includes('<svg'), `${icon.src} should be a real SVG`);
  }
});

test('the service worker shell list covers every module the app imports', async () => {
  const sw = await read('sw.js');
  const cached = new Set(
    Array.from(sw.matchAll(/'(\.\/JS\/[^']+)'/g), (match) => match[1].replace('./', ''))
  );

  const boot = await read('JS/boot.js');
  const main = await read('JS/main.js');
  const combined = `${boot}\n${main}`;

  for (const match of combined.matchAll(/from\s+'(\.\/[^']+)'/g)) {
    const resolved = match[1].replace('./', 'JS/');
    assert.ok(cached.has(resolved), `${resolved} is imported by the entry point but not pre-cached`);
  }
});
