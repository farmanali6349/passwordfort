/**
 * Bootstrap tests: drive the real App through onboarding, the shell, routing
 * and locking. This is the integration path a first-time visitor takes, and it
 * is the only place where main.js wiring gets exercised.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnvironment } from './support/fake-dom.js';

const env = installEnvironment();

const { createApp } = await import('../JS/main.js');

test.beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.getElementById('app')?.replaceChildren();
  document.getElementById('toasts')?.replaceChildren();
});

test.after(() => env.restore());

function walk(node, visit) {
  visit(node);
  for (const child of node.childNodes) {
    if (child.nodeType === 1) walk(child, visit);
  }
}

function findAll(root, predicate) {
  const found = [];
  walk(root, (node) => {
    if (node.nodeType === 1 && predicate(node)) found.push(node);
  });
  return found;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Meets every onboarding requirement: 12+ chars, mixed case, a digit, a symbol.
const STRONG_MASTER = 'Long-Master-Password-42!';

// The idle watch arms a multi-minute timer, which is correct in a browser and
// wrong in Node because it keeps the event loop alive. Track every app created
// here so the hook can disarm it.
const createdApps = [];
function makeApp() {
  const app = createApp();
  createdApps.push(app);
  return app;
}

test.afterEach(() => {
  for (const app of createdApps.splice(0)) {
    try {
      app.store?.stopIdleWatch?.();
    } catch {
      /* nothing to clean */
    }
  }
});

/* ---------------------------------------------------------------------- */

test('a first visit boots into onboarding', async () => {
  const app = makeApp();
  await sleep(60);

  const root = document.getElementById('app');
  assert.ok(root.textContent.includes('Create your vault'), `saw: ${root.textContent.slice(0, 120)}`);
  assert.ok(app.store);
});

test('onboarding creates a vault and lands on the recovery key step', async () => {
  const app = makeApp();
  await sleep(60);

  const root = document.getElementById('app');
  const passwordInput = findAll(root, (node) => node.getAttribute('id') === 'master-password')[0];
  const confirmInput = findAll(root, (node) => node.getAttribute('id') === 'master-confirm')[0];
  const submit = findAll(root, (node) => node.nodeName === 'BUTTON' && node.textContent.includes('Create vault'))[0];

  assert.ok(passwordInput && confirmInput && submit, 'the create form should be present');

  passwordInput.value = STRONG_MASTER;
  passwordInput.dispatchEvent(new Event('input'));
  confirmInput.value = STRONG_MASTER;

  // Browsers implicitly submit a form when a submit button is clicked. The fake
  // DOM does not reproduce that, so the submit event is dispatched directly.
  const form = findAll(root, (node) => node.nodeName === 'FORM')[0];
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await sleep(1800);

  const text = document.getElementById('app').textContent;
  assert.ok(text.includes('Save your recovery key'), `saw: ${text.slice(0, 160)}`);
  assert.ok(app.store.hasVault());
  assert.ok(app.store.hasRecovery());
});

test('the shell builds with a rail, topbar and view root', async () => {
  const app = makeApp();
  await sleep(60);

  // Register directly, then enter the shell the way onboarding would.
  await app.store.register('shell-test-master-password', { withRecoveryKey: false });
  app.enterShell();
  await sleep(60);

  const root = document.getElementById('app');
  const rail = findAll(root, (node) => node.classList.contains('rail'))[0];
  const topbar = findAll(root, (node) => node.classList.contains('topbar'))[0];
  const viewRoot = findAll(root, (node) => node.getAttribute('id') === 'view-root')[0];

  assert.ok(rail, 'the rail should render');
  assert.ok(topbar, 'the topbar should render');
  assert.ok(viewRoot, 'the view root should exist');

  assert.equal(root.classList.contains('app-root'), true);
  assert.equal(findAll(root, (node) => node.classList.contains('app-root')).length, 1, 'no nested app-root');

  assert.ok(root.textContent.includes('Password Fort'));
  assert.ok(root.textContent.includes('Vault'));
});

test('routing swaps views through location.hash', async () => {
  const app = makeApp();
  await sleep(60);
  await app.store.register('route-test-master-password', { withRecoveryKey: false });
  app.enterShell();
  await sleep(60);

  app.navigate('generator');
  app.onHashChange();
  await sleep(60);
  assert.ok(document.getElementById('app').textContent.includes('Password generator'));

  app.navigate('settings');
  app.onHashChange();
  await sleep(60);
  assert.ok(document.getElementById('app').textContent.includes('Vault health'));

  app.navigate('transfer');
  app.onHashChange();
  await sleep(60);
  assert.ok(document.getElementById('app').textContent.includes('Import & export'));

  app.navigate('vault');
  app.onHashChange();
  await sleep(60);
  assert.ok(document.getElementById('app').textContent.includes('Vault'));
});

test('locking returns to the lock screen and clears the view', async () => {
  const app = makeApp();
  await sleep(60);
  await app.store.register('lock-test-master-password', { withRecoveryKey: false });
  app.enterShell();
  await sleep(60);

  app.lock();
  await sleep(60);

  const text = document.getElementById('app').textContent;
  assert.ok(text.includes('Welcome back'), `saw: ${text.slice(0, 120)}`);
  assert.equal(app.store.unlocked, false);
  assert.equal(document.getElementById('app').textContent.includes('Vault health'), false);
});

test('an existing vault boots straight to the lock screen', async () => {
  const first = makeApp();
  await sleep(60);
  await first.store.register('persisted-master-password', { withRecoveryKey: false });

  // A reload is a fresh App over the same storage.
  document.getElementById('app').replaceChildren();
  const second = makeApp();
  await sleep(80);

  const text = document.getElementById('app').textContent;
  assert.ok(text.includes('Welcome back'), `saw: ${text.slice(0, 120)}`);
  assert.equal(second.store.unlocked, false);
});

test('unlocking from the lock screen enters the shell', async () => {
  const first = makeApp();
  await sleep(60);
  await first.store.register('unlock-flow-master-password', { withRecoveryKey: false });
  first.store.lock();

  document.getElementById('app').replaceChildren();
  const app = makeApp();
  await sleep(80);

  const input = findAll(document.getElementById('app'), (node) => node.getAttribute('id') === 'unlock-password')[0];
  assert.ok(input, 'the unlock field should exist');

  input.value = 'unlock-flow-master-password';
  const form = findAll(document.getElementById('app'), (node) => node.nodeName === 'FORM')[0];
  form.dispatchEvent(new Event('submit'));

  await sleep(1800);
  assert.ok(document.getElementById('app').textContent.includes('New entry'), 'the shell should be showing');
});
