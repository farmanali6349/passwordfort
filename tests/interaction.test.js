/**
 * Interaction tests: click real buttons and assert on the resulting state.
 *
 * These catch the failures a render-only test cannot: wrong event wiring,
 * handlers that throw, state that never updates, and flows that dead-end.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnvironment, FakeEvent } from './support/fake-dom.js';

const env = installEnvironment();

const { VaultStore, normalizePayload } = await import('../JS/core/store.js');
const { renderGenerator } = await import('../JS/views/generator.js');
const { renderVault } = await import('../JS/views/vault.js');
const { renderSettings } = await import('../JS/views/settings.js');
const { openEntryEditor } = await import('../JS/views/entry-editor.js');
const { closeAllOverlays } = await import('../JS/ui/overlay.js');
const { h } = await import('../JS/ui/dom.js');
const { makeApp } = await import('./support/harness.js');

// Every test starts from an empty store and no leftover overlays. The fake
// localStorage and the document are shared by the whole file, so isolation has
// to be explicit rather than implied.
test.beforeEach(() => {
  closeAllOverlays();
  localStorage.clear();
  navigator.clipboard = null;
  document.getElementById('toasts')?.replaceChildren();
  document.getElementById('live-region')?.replaceChildren();
});

test.after(() => env.restore());

/* ---------------------------------------------------------------------- */
/* DOM query helpers                                                       */
/* ---------------------------------------------------------------------- */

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

function findByText(root, tagName, text) {
  return findAll(
    root,
    (node) => node.nodeName === tagName && node.textContent.trim() === text
  )[0] ?? null;
}

function findButton(root, text) {
  return findAll(
    root,
    (node) => node.nodeName === 'BUTTON' && node.textContent.includes(text)
  )[0] ?? null;
}

/* ---------------------------------------------------------------------- */
/* Generator interaction                                                   */
/* ---------------------------------------------------------------------- */

test('generator renders a value, regenerates, and switches mode', async () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  const app = makeApp(store);

  const view = renderGenerator(app);

  const output = findAll(view.node, (node) => node.classList.contains('gen-output__text'))[0];
  assert.ok(output, 'output element should exist');

  const first = output.textContent;
  assert.ok(first.length >= 4, `expected a generated value, got "${first}"`);

  const before = output.textContent;
  view.regenerate();
  assert.notEqual(output.textContent, before, 'regenerating should change the value');

  // Switch to passphrase mode through the actual tab button.
  const passphraseTab = findButton(view.node, 'Passphrase');
  assert.ok(passphraseTab, 'the passphrase tab should exist');
  passphraseTab.click();

  const after = output.textContent;
  assert.match(after, /[\s\-_.]/, 'a passphrase should contain a separator');

  view.destroy();
});

test('generator history keeps recent values', async () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  const app = makeApp(store);
  const view = renderGenerator(app);

  view.regenerate();
  view.regenerate();

  const items = findAll(view.node, (node) => node.classList.contains('gen-history__item'));
  assert.ok(items.length >= 2, `expected at least two history rows, saw ${items.length}`);

  view.destroy();
});

test('a generator with no character sets reports instead of throwing', async () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  store.payload.settings.generatorDefaults.random = {
    ...store.payload.settings.generatorDefaults.random,
    lower: false,
    upper: false,
    digits: false,
    symbols: false
  };
  const app = makeApp(store);

  // Construction must not throw even when the saved preset is unusable.
  const view = renderGenerator(app);
  assert.ok(view.node);
  view.destroy();
});

/* ---------------------------------------------------------------------- */
/* Vault interaction                                                       */
/* ---------------------------------------------------------------------- */

test('search filters the list down to matching entries', async () => {
  const store = new VaultStore();
  await store.register('search-interaction-master');

  await store.addEntry({ title: 'GitHub', username: 'octocat', password: 'a' });
  await store.addEntry({ title: 'Proton Mail', username: 'me@proton.me', password: 'b' });
  await store.addEntry({ title: 'Bank', username: 'savings', password: 'c' });

  const app = makeApp(store);
  const view = renderVault(app, null);

  const rows = () => findAll(view.node, (node) => node.classList.contains('entry-row'));
  assert.equal(rows().length, 3);

  const searchInput = findAll(view.node, (node) => node.getAttribute('type') === 'search')[0];
  assert.ok(searchInput, 'search input should exist');

  searchInput.value = 'proton';
  searchInput.dispatchEvent(new FakeEvent('input', { bubbles: true }));

  // Debounced at 110ms.
  await new Promise((resolve) => setTimeout(resolve, 180));

  const filtered = rows();
  assert.equal(filtered.length, 1, `expected one match, saw ${filtered.length}`);
  assert.ok(filtered[0].textContent.includes('Proton Mail'));

  view.destroy();
  store.destroy();
});

test('clicking a row selects it and renders detail', async () => {
  const store = new VaultStore();
  await store.register('row-click-master-password');
  const entry = await store.addEntry({ title: 'Router', username: 'admin', password: 'topsecret' });

  const app = makeApp(store);
  const view = renderVault(app, null);

  const row = findAll(view.node, (node) => node.classList.contains('entry-row'))[0];
  row.click();

  assert.equal(row.getAttribute('aria-current'), 'true');
  const text = view.node.textContent;
  assert.ok(text.includes('Router'));
  assert.ok(text.includes('admin'));
  assert.equal(text.includes('topsecret'), false, 'secret stays masked');

  view.destroy();
  store.destroy();
});

test('revealing a password shows it, and hiding puts the mask back', async () => {
  const store = new VaultStore();
  await store.register('reveal-master-password');
  const entry = await store.addEntry({ title: 'Vault', username: 'me', password: 'plain-text-value' });

  const app = makeApp(store);
  const view = renderVault(app, entry.id);

  const revealButton = findAll(
    view.node,
    (node) => node.nodeName === 'BUTTON' && node.getAttribute('aria-label') === 'Show password'
  )[0];
  assert.ok(revealButton, 'a reveal button should exist');

  revealButton.click();
  assert.ok(view.node.textContent.includes('plain-text-value'), 'value should be visible after reveal');

  const hideButton = findAll(
    view.node,
    (node) => node.nodeName === 'BUTTON' && node.getAttribute('aria-label') === 'Hide password'
  )[0];
  assert.ok(hideButton, 'the control should now offer hide');
  hideButton.click();

  assert.equal(view.node.textContent.includes('plain-text-value'), false, 'value should be masked again');

  view.destroy();
  store.destroy();
});

test('favorite filter shows only pinned entries', async () => {
  const store = new VaultStore();
  await store.register('favorite-filter-master');

  const starred = await store.addEntry({ title: 'Starred', password: 'a', favorite: true });
  await store.addEntry({ title: 'Plain', password: 'b' });

  const app = makeApp(store);
  const view = renderVault(app, null);

  const favoritePill = findButton(view.node, 'Favorites');
  assert.ok(favoritePill);
  favoritePill.click();

  const rows = findAll(view.node, (node) => node.classList.contains('entry-row'));
  assert.equal(rows.length, 1);
  assert.ok(rows[0].textContent.includes('Starred'));

  view.destroy();
  store.destroy();
});

test('empty vault offers both create and import', async () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  store.record = { wraps: { master: {} } };
  const app = makeApp(store);

  const view = renderVault(app, null);
  const text = view.node.textContent;

  assert.ok(text.includes('Your vault is empty'));
  assert.ok(findButton(view.node, 'New entry'), 'should offer creating an entry');
  assert.ok(findButton(view.node, 'Import'), 'should offer importing');

  view.destroy();
});

/* ---------------------------------------------------------------------- */
/* Entry editor                                                            */
/* ---------------------------------------------------------------------- */

test('entry editor rejects an empty title without closing', async () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  store.record = { wraps: { master: {} } };

  let saved = null;
  const handle = openEntryEditor({ store, onSaved: (entry) => { saved = entry; } });

  const form = handle.element.querySelector('form');
  form.dispatchEvent(new FakeEvent('submit', { bubbles: true, cancelable: true }));

  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(saved, null, 'nothing should be saved');
  assert.ok(document.body.textContent.includes('Give the entry a title'), 'an inline error should appear');

  handle.close();
});

test('entry editor saves a valid entry and reports it', async () => {
  const store = new VaultStore();
  await store.register('editor-save-master-password');
  const app = makeApp(store);

  let saved = null;
  const handle = openEntryEditor({ store, onSaved: (entry) => { saved = entry; } });

  const form = handle.element.querySelector('form');
  const titleInput = form.querySelector('#entry-title') ?? findAll(form, (n) => n.getAttribute('id') === 'entry-title')[0];
  const passwordInput = findAll(form, (n) => n.getAttribute('id') === 'entry-password')[0];

  titleInput.value = 'New Site';
  passwordInput.value = 'generated-pw';

  form.dispatchEvent(new FakeEvent('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 120));

  assert.ok(saved, 'onSaved should fire');
  assert.equal(saved.title, 'New Site');
  assert.equal(store.entries.length, 1);

  store.destroy();
});

/* ---------------------------------------------------------------------- */
/* Settings interaction                                                    */
/* ---------------------------------------------------------------------- */

test('settings theme buttons switch the document attribute', () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  store.record = { wraps: { master: {} } };

  const themes = [];
  const app = makeApp(store);
  app.setTheme = (theme) => {
    themes.push(theme);
    store.prefs.theme = theme;
  };

  const view = renderSettings(app);
  const lightButton = findButton(view.node, 'Light');
  assert.ok(lightButton, 'the light option should exist');
  lightButton.click();

  assert.deepEqual(themes, ['light']);
  view.destroy();
});

test('settings shows the vault-health numbers it computed', async () => {
  const store = new VaultStore();
  await store.register('health-master-password');

  await store.addEntry({ title: 'A', username: 'u', password: 'same', url: 'https://a.com' });
  await store.addEntry({ title: 'B', username: 'u', password: 'same', url: 'https://b.com' });
  await store.addEntry({ title: 'C', username: '', password: 'unique', url: '' });

  const app = makeApp(store);
  const view = renderSettings(app);

  const text = view.node.textContent;
  assert.ok(text.includes('Reused passwords'));
  assert.ok(text.includes('Missing details'));

  // Two of three entries share a password.
  const reusedCard = findAll(
    view.node,
    (node) => node.classList.contains('health-card') && node.textContent.includes('Reused passwords')
  )[0];
  assert.ok(reusedCard.textContent.includes('2'), `expected 2 reused, saw "${reusedCard.textContent}"`);

  view.destroy();
  store.destroy();
});

/* ---------------------------------------------------------------------- */
/* Paste import                                                            */
/* ---------------------------------------------------------------------- */

const { renderTransfer } = await import('../JS/views/transfer.js');
const { PASTE_EXAMPLE } = await import('../JS/core/transfer.js');

async function openPasteDialogFrom(view) {
  const button = findButton(view.node, 'Paste JSON or CSV');
  assert.ok(button, 'the paste button should be offered in the import section');
  button.click();
  await new Promise((resolve) => setTimeout(resolve, 20));

  const textarea = findAll(document.body, (node) => node.getAttribute('id') === 'paste-import')[0];
  assert.ok(textarea, 'the paste dialog should contain a textarea');
  return textarea;
}

test('pasting a title and password list stages an import preview', async () => {
  const store = new VaultStore();
  await store.register('paste-import-master-password');

  const app = makeApp(store);
  const view = renderTransfer(app);

  const textarea = await openPasteDialogFrom(view);

  textarea.value = '[{"title":"Facebook","password":"hunter2"},{"title":"Instagram","password":"letmein"}]';
  textarea.dispatchEvent(new FakeEvent('input', { bubbles: true }));

  // The dialog validates on a 150ms debounce.
  await new Promise((resolve) => setTimeout(resolve, 260));

  const submit = findButton(document.body, 'Preview import');
  assert.ok(submit, 'a preview button should exist');
  assert.equal(submit.disabled, false, 'valid pasted JSON should enable the preview');

  submit.click();
  await new Promise((resolve) => setTimeout(resolve, 120));

  const text = view.node.textContent;
  assert.ok(text.includes('Preview'), 'the preview section should appear');
  assert.ok(text.includes('Facebook'), 'pasted entries should be listed');
  assert.ok(text.includes('Instagram'));
  assert.ok(findButton(view.node, 'Import 2 entries'), 'the commit button should be ready');

  view.destroy();
  store.destroy();
});

test('pasted rows actually land in the vault', async () => {
  const store = new VaultStore();
  await store.register('paste-commit-master-password');

  const app = makeApp(store);
  const view = renderTransfer(app);

  const textarea = await openPasteDialogFrom(view);
  textarea.value = PASTE_EXAMPLE;
  textarea.dispatchEvent(new FakeEvent('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 260));

  findButton(document.body, 'Preview import').click();
  await new Promise((resolve) => setTimeout(resolve, 120));

  const commit = findButton(view.node, 'Import');
  assert.ok(commit, 'the import commit button should exist');
  commit.click();
  await new Promise((resolve) => setTimeout(resolve, 400));

  assert.equal(store.entries.length, 2, 'both pasted entries should be saved');
  assert.ok(store.entries.some((entry) => entry.title === 'Facebook'));
  assert.equal(store.entries.find((entry) => entry.title === 'Facebook').password, 'hunter2');

  view.destroy();
  store.destroy();
});

test('invalid pasted JSON explains itself and blocks the button', async () => {
  const store = new VaultStore();
  await store.register('paste-invalid-master-password');

  const app = makeApp(store);
  const view = renderTransfer(app);

  const textarea = await openPasteDialogFrom(view);
  textarea.value = '[{"title":]';
  textarea.dispatchEvent(new FakeEvent('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 260));

  const submit = findButton(document.body, 'Preview import');
  assert.equal(submit.disabled, true, 'invalid JSON should not be submittable');
  assert.ok(
    document.body.textContent.includes('valid JSON'),
    'the dialog should explain what is wrong'
  );

  view.destroy();
  store.destroy();
});

test('the example button fills the box with importable text', async () => {
  const store = new VaultStore();
  await store.register('paste-example-master-password');

  const app = makeApp(store);
  const view = renderTransfer(app);
  const textarea = await openPasteDialogFrom(view);

  findButton(document.body, 'Load example').click();
  await new Promise((resolve) => setTimeout(resolve, 260));

  assert.equal(textarea.value, PASTE_EXAMPLE);
  assert.equal(findButton(document.body, 'Preview import').disabled, false);

  view.destroy();
  store.destroy();
});

test('pasted text can be copied and exported as JSON', async () => {
  const store = new VaultStore();
  await store.register('paste-copy-master-password');

  const app = makeApp(store);
  const view = renderTransfer(app);
  const textarea = await openPasteDialogFrom(view);

  const copyButton = findButton(document.body, 'Copy JSON');
  const exportButton = findButton(document.body, 'Export .json');
  assert.ok(copyButton && exportButton, 'both actions should be offered');
  assert.equal(copyButton.disabled, true, 'nothing to copy before a valid paste');

  let copied = null;
  navigator.clipboard = {
    writeText: async (text) => {
      copied = text;
    }
  };

  textarea.value = '[{"title":"Facebook","password":"hunter2"}]';
  textarea.dispatchEvent(new FakeEvent('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 260));

  assert.equal(copyButton.disabled, false, 'a valid paste enables copy');
  assert.equal(exportButton.disabled, false, 'a valid paste enables export');

  await copyButton.click();
  await new Promise((resolve) => setTimeout(resolve, 60));

  assert.ok(copied, 'the clipboard should have received text');
  const parsed = JSON.parse(copied);
  assert.ok(Array.isArray(parsed.entries), 'copied JSON should be a backup object');
  assert.equal(parsed.entries[0].title, 'Facebook');
  assert.equal(parsed.entries[0].password, 'hunter2');

  view.destroy();
  store.destroy();
});

test('invalid pasted text disables the copy and export actions', async () => {
  const store = new VaultStore();
  await store.register('paste-copy-invalid-master-password');

  const app = makeApp(store);
  const view = renderTransfer(app);
  const textarea = await openPasteDialogFrom(view);

  textarea.value = 'not json at all';
  textarea.dispatchEvent(new FakeEvent('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 260));

  assert.equal(findButton(document.body, 'Copy JSON').disabled, true);
  assert.equal(findButton(document.body, 'Export .json').disabled, true);

  view.destroy();
  store.destroy();
});

test('the export section offers a clipboard export', async () => {
  const store = new VaultStore();
  await store.register('export-copy-master-password');
  await store.addEntry({ title: 'Mail', password: 'pw' });

  const app = makeApp(store);
  const view = renderTransfer(app);

  const card = findButton(view.node, 'Copy JSON to clipboard');
  assert.ok(card, 'the export list should include a clipboard option');
  assert.equal(card.disabled, false, 'it is usable when entries exist');

  view.destroy();
  store.destroy();
});

/* ---------------------------------------------------------------------- */
/* PIN pad structure                                                       */
/* ---------------------------------------------------------------------- */

test('the PIN dialog renders a full, aligned keypad', async () => {
  const store = new VaultStore();
  await store.register('pin-layout-master-password');

  const app = makeApp(store);
  const view = renderSettings(app);

  const setPin = findButton(view.node, 'Set PIN');
  assert.ok(setPin, 'a set-PIN control should exist');
  setPin.click();
  await new Promise((resolve) => setTimeout(resolve, 30));

  const pad = findAll(document.body, (node) => node.classList.contains('pin-pad'))[0];
  assert.ok(pad, 'the keypad should be mounted');

  const keys = findAll(pad, (node) => node.classList.contains('pin-key'));
  assert.equal(keys.length, 12, 'nine digits, zero, delete and one spacer');
  assert.equal(pad.childNodes.filter((node) => node.nodeType === 1).length, 12);

  const spacer = keys.filter((key) => key.classList.contains('pin-key--spacer'));
  assert.equal(spacer.length, 1, 'exactly one spacer keeps the grid square');

  const digitKeys = keys.filter(
    (key) => !key.classList.contains('pin-key--action') && !key.classList.contains('pin-key--spacer')
  );
  assert.equal(digitKeys.length, 10, 'digits 0 through 9');
  assert.deepEqual(
    digitKeys.map((key) => key.textContent),
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']
  );

  // The save action belongs in the footer, sized like a normal button.
  const save = findButton(document.body, 'Save PIN');
  assert.ok(save);
  assert.equal(save.classList.contains('btn--block'), false, 'the footer button must not stretch full width');

  const dots = findAll(document.body, (node) => node.classList.contains('pin-display'))[0];
  assert.ok(dots, 'the dot row should exist');
  assert.equal(
    findAll(dots, (node) => node.classList.contains('pin-dot')).length,
    4,
    'a new PIN starts with the minimum of four slots, not ten'
  );

  view.destroy();
  store.destroy();
});
