/**
 * End-to-end boot simulation.
 *
 * Reads index.html, loads the classic scripts in document order, then imports
 * the module entry point exactly as a browser would — over the same global
 * environment. This is the closest reproduction of "open the page" available
 * without a browser, and it is what would have caught the dead boot screen.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { installEnvironment } from './support/fake-dom.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('index.html boots the real app end to end', async () => {
  const html = await readFile(join(ROOT, 'index.html'), 'utf8');
  const env = installEnvironment();

  try {
    // 1. The classic scripts run first, in document order, exactly like a
    //    browser parsing <head>.
    const classicScripts = Array.from(
      html.matchAll(/<script\s+src="([^"]+)"\s*><\/script>/g),
      (match) => match[1]
    ).filter((src) => !src.includes('type="module"'));

    assert.ok(classicScripts.length >= 2, 'theme init and watchdog should both load');

    for (const src of classicScripts) {
      const source = await readFile(join(ROOT, src), 'utf8');
      runInNewContext(source, {
        window: env.window,
        document: env.document,
        localStorage: env.localStorage,
        sessionStorage: env.sessionStorage,
        location: { protocol: 'http:', href: 'http://localhost:4173/' },
        setTimeout,
        clearTimeout
      });
    }

    // 2. The module entry point is imported after the page is interactive.
    const moduleSrc = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)[1];
    assert.equal(moduleSrc, 'JS/boot.js');

    // A fresh import runs the module body, which calls createApp().
    await import(`../${moduleSrc}?boot=${Date.now()}`);
    await new Promise((resolve) => setTimeout(resolve, 150));

    // 3. The boot spinner must be gone and a real screen must be present.
    const app = env.document.getElementById('app');
    assert.ok(app, 'the mount point should exist');
    assert.equal(
      app.querySelector('.boot') !== null,
      false,
      'the boot spinner must be replaced after a successful start'
    );

    const text = app.textContent;
    assert.ok(
      text.includes('Create your vault') || text.includes('Welcome back'),
      `expected a gate screen, saw: "${text.slice(0, 120)}"`
    );
  } finally {
    env.restore();
  }
});

test('the watchdog replaces the spinner when the app never starts', async () => {
  const env = installEnvironment();

  try {
    const watchdog = await readFile(join(ROOT, 'JS/ui/watchdog.js'), 'utf8');

    // Simulate a module failure: the watchdog runs, __pwfortStarted is never
    // set, and the timer is shortened to fire immediately.
    runInNewContext(watchdog.replace('}, 6000)', '}, 0)'), {
      window: env.window,
      document: env.document,
      location: { protocol: 'file:' },
      setTimeout,
      clearTimeout
    });

    await new Promise((resolve) => setTimeout(resolve, 80));

    const app = env.document.getElementById('app');
    assert.ok(
      app.textContent.includes('could not start'),
      `watchdog should explain the failure, saw: "${app.textContent.slice(0, 120)}"`
    );
    assert.ok(
      app.textContent.includes('npm start'),
      'a file:// origin should tell the user how to serve the app'
    );
  } finally {
    env.restore();
  }
});
