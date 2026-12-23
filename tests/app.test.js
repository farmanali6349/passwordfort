/**
 * Smoke tests: drive the real store and UI modules against a fake DOM.
 *
 * These do not test pixels. They test that the wiring runs: no missing export,
 * no null dereference, no invalid DOM API call on the paths a user takes.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnvironment } from './support/fake-dom.js';

const env = installEnvironment();

const { VaultStore, normalizePayload, normalizeEntry, loadPrefs } = await import('../JS/core/store.js');
const { renderOnboarding } = await import('../JS/views/onboarding.js');
const { renderLock } = await import('../JS/views/lock.js');
const { renderVault } = await import('../JS/views/vault.js');
const { renderGenerator } = await import('../JS/views/generator.js');
const { renderSettings } = await import('../JS/views/settings.js');
const { renderTransfer } = await import('../JS/views/transfer.js');
const { openEntryEditor } = await import('../JS/views/entry-editor.js');
const { toast, toastSuccess, dismissAll } = await import('../JS/ui/toast.js');
const { openDialog, confirmDialog, closeTopOverlay, hasOpenOverlay } = await import('../JS/ui/overlay.js');
const { h } = await import('../JS/ui/dom.js');
const { installDocumentId, makeApp } = await import('./support/harness.js');

test.after(() => {
  env.restore();
});

/* ---------------------------------------------------------------------- */

test('store registers, locks and unlocks with the same password', async () => {
  const store = new VaultStore();
  const { recoveryKey } = await store.register('correct horse battery staple', { withRecoveryKey: true });

  assert.ok(recoveryKey, 'a recovery key should be issued');
  assert.equal(store.unlocked, true);
  assert.equal(store.entries.length, 0);
  assert.equal(store.hasPin(), false);
  assert.equal(store.hasRecovery(), true);

  const entry = await store.addEntry({ title: 'Mail', username: 'me', password: 'pw-1' });
  assert.equal(store.entries.length, 1);
  assert.equal(store.findEntry(entry.id).password, 'pw-1');

  store.lock();
  assert.equal(store.unlocked, false);
  assert.equal(store.entries.length, 0, 'entries are unreachable while locked');
  assert.ok(store.hasPin() === false);

  await store.unlockWithPassword('correct horse battery staple');
  assert.equal(store.entries.length, 1);
  assert.equal(store.entries[0].password, 'pw-1');

  store.destroy();
});

test('the stored vault never contains plaintext', async () => {
  const store = new VaultStore();
  await store.register('a-very-long-master-password');
  await store.addEntry({ title: 'Bank', username: 'acct', password: 'SuperSecret123' });

  const raw = localStorage.getItem('pwfort.vault.v2');
  assert.ok(raw, 'vault record should exist');
  assert.equal(raw.includes('SuperSecret123'), false, 'password must not appear in storage');
  assert.equal(raw.includes('Bank'), false, 'title must not appear in storage');
  assert.equal(raw.includes('a-very-long-master-password'), false, 'master password must not be stored');

  store.destroy();
});

test('PIN unlock works after a master unlock in the same session', async () => {
  const store = new VaultStore();
  await store.register('master-password-for-pin-test');
  await store.addEntry({ title: 'Router', password: 'pw' });
  await store.setPin('482913');
  assert.equal(store.hasPin(), true);

  store.lock();

  const reopened = new VaultStore();
  assert.equal(reopened.hasPin(), true, 'the lock screen must see the PIN wrap');

  await reopened.unlockWithPin('482913');
  assert.equal(reopened.entries.length, 1);
  reopened.destroy();
});

test('a wrong PIN is rejected and counted', async () => {
  const store = new VaultStore();
  await store.register('master-password-for-pin-fail');
  await store.setPin('111222');
  store.lock();

  const reopened = new VaultStore();
  await assert.rejects(() => reopened.unlockWithPin('999999'), /WRONG_PIN|PIN_LOCKED/);

  const guard = JSON.parse(localStorage.getItem('pwfort.pinGuard.v1'));
  assert.ok(guard.attempts >= 1);
  reopened.destroy();
});

test('recovery key opens the vault', async () => {
  const store = new VaultStore();
  const { recoveryKey } = await store.register('forget-me-not-please');
  await store.addEntry({ title: 'Backup', password: 'recoverable' });
  store.lock();

  const reopened = new VaultStore();
  await reopened.unlockWithRecoveryKey(recoveryKey.toLowerCase().replace(/-/g, ''));
  assert.equal(reopened.entries.length, 1);
  reopened.destroy();
});

test('a wrong recovery key is rejected', async () => {
  const store = new VaultStore();
  await store.register('another-master-password');
  store.lock();

  const reopened = new VaultStore();
  await assert.rejects(() => reopened.unlockWithRecoveryKey('AAAA-BBBB-CCCC'), /INVALID_RECOVERY_KEY/);
  reopened.destroy();
});

test('changing the master password keeps entries readable', async () => {
  const store = new VaultStore();
  await store.register('old-master-password');
  await store.addEntry({ title: 'Thing', password: 'valuable' });

  await store.changeMasterPassword('old-master-password', 'new-master-password');
  store.lock();

  const reopened = new VaultStore();
  await assert.rejects(() => reopened.unlockWithPassword('old-master-password'), /WRONG_PASSWORD/);
  await reopened.unlockWithPassword('new-master-password');
  assert.equal(reopened.entries[0].password, 'valuable');
  reopened.destroy();
});

test('entry updates record password history and touch timestamps', async () => {
  const store = new VaultStore();
  await store.register('history-test-master-pw');

  const entry = await store.addEntry({ title: 'Site', password: 'first' });
  const updated = await store.updateEntry(entry.id, { password: 'second' });

  assert.equal(updated.password, 'second');
  assert.equal(updated.history.length, 1);
  assert.equal(updated.history[0].password, 'first');

  await store.updateEntry(entry.id, { title: 'Renamed' });
  const afterRename = store.findEntry(entry.id);
  assert.equal(afterRename.history.length, 1, 'renaming must not add history');

  store.destroy();
});

test('deleting and restoring an entry round-trips', async () => {
  const store = new VaultStore();
  await store.register('delete-restore-master');

  const entry = await store.addEntry({ title: 'Temp', password: 'x' });
  const index = store.entries.findIndex((item) => item.id === entry.id);
  const removed = await store.deleteEntry(entry.id);

  assert.equal(store.entries.length, 0);
  await store.restoreEntry(removed, index);
  assert.equal(store.entries.length, 1);
  assert.equal(store.entries[0].id, entry.id);

  store.destroy();
});

test('duplicating an entry creates a distinct copy', async () => {
  const store = new VaultStore();
  await store.register('duplicate-master-password');

  const entry = await store.addEntry({ title: 'Original', password: 'shared' });
  const copy = await store.duplicateEntry(entry.id);

  assert.notEqual(copy.id, entry.id);
  assert.equal(copy.password, 'shared');
  assert.match(copy.title, /copy/);
  assert.equal(store.entries.length, 2);

  store.destroy();
});

test('folders can be created, renamed and removed without losing entries', async () => {
  const store = new VaultStore();
  await store.register('folder-master-password');

  const folder = await store.addFolder('Work');
  assert.equal(store.folders.length, 1);

  await assert.rejects(() => store.addFolder('work'), /DUPLICATE_FOLDER/);

  const entry = await store.addEntry({ title: 'Jira', password: 'pw', folderId: folder.id });
  assert.equal(store.entries[0].folderId, folder.id);

  await store.renameFolder(folder.id, 'Office');
  assert.equal(store.folderName(folder.id), 'Office');

  await store.deleteFolder(folder.id);
  assert.equal(store.folders.length, 0);
  assert.equal(store.findEntry(entry.id).folderId, null, 'entry survives, folder link is cleared');

  store.destroy();
});

test('import merges with skip, overwrite and duplicate strategies', async () => {
  const store = new VaultStore();
  await store.register('import-master-password');
  await store.addEntry({ title: 'GitHub', username: 'me', password: 'old' });

  const incoming = [normalizeEntry({ title: 'GitHub', username: 'me', password: 'new' })];
  const skipped = await store.mergeImport(incoming, [], { strategy: 'skip' });
  assert.equal(skipped.skipped, 1);
  assert.equal(store.entries[0].password, 'old');

  const overwritten = await store.mergeImport(incoming, [], { strategy: 'overwrite' });
  assert.equal(overwritten.updated, 1);
  assert.equal(store.entries[0].password, 'new');

  const duplicated = await store.mergeImport(incoming, [], { strategy: 'duplicate' });
  assert.equal(duplicated.added, 1);
  assert.equal(store.entries.length, 2);

  store.destroy();
});

/* ---------------------------------------------------------------------- */
/* View rendering                                                          */
/* ---------------------------------------------------------------------- */

test('onboarding renders without throwing', () => {
  const store = new VaultStore();
  const app = makeApp(store);
  const node = renderOnboarding(app, () => {});

  assert.ok(node);
  assert.ok(node.textContent.includes('Create your vault'), 'the first step should be visible');
});

test('lock screen renders and offers a recovery key', () => {
  const store = new VaultStore();
  store.record = {
    wraps: { master: {}, recovery: {} },
    vault: {}
  };
  const app = makeApp(store);
  const node = renderLock(app, () => {});

  assert.ok(node);
  assert.ok(node.textContent.includes('Welcome back'));
  assert.ok(node.textContent.includes('recovery key'), 'recovery entry point should be offered');
});

test('vault view renders the empty state', () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  store.unlocked = true;
  store.record = { wraps: { master: {} } };

  const app = makeApp(store);
  const view = renderVault(app, null);

  assert.ok(view.node);
  assert.ok(view.node.textContent.includes('Your vault is empty'));
  view.destroy();
});

test('vault view renders rows and the selected detail', async () => {
  const store = new VaultStore();
  await store.register('view-render-master-password');
  const entry = await store.addEntry({
    title: 'Proton Mail',
    username: 'you@proton.me',
    password: 'secret-value',
    url: 'https://mail.proton.me',
    notes: 'Two factor on'
  });

  const app = makeApp(store);
  const view = renderVault(app, entry.id);

  const text = view.node.textContent;
  assert.ok(text.includes('Proton Mail'));
  assert.ok(text.includes('you@proton.me'));
  assert.ok(text.includes('Two factor on'));
  assert.equal(text.includes('secret-value'), false, 'the password must stay masked until revealed');

  view.destroy();
  store.destroy();
});

test('generator view renders and produces a first value', () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  const app = makeApp(store);

  const view = renderGenerator(app);
  assert.ok(view.node);
  assert.ok(view.node.textContent.includes('Password generator'));
  assert.ok(view.node.textContent.includes('bits'), 'entropy readout should be present');

  view.destroy();
});

test('settings view renders every group', () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  store.record = { wraps: { master: {} } };
  const app = makeApp(store);

  const view = renderSettings(app);
  const text = view.node.textContent;

  assert.ok(text.includes('Appearance'));
  assert.ok(text.includes('Security'));
  assert.ok(text.includes('Vault health'));
  assert.ok(text.includes('Import') || text.includes('Data'));

  view.destroy();
});

test('transfer view renders both export and import', () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  const app = makeApp(store);

  const view = renderTransfer(app);
  const text = view.node.textContent;

  assert.ok(text.includes('Export'));
  assert.ok(text.includes('Import'));
  assert.ok(text.includes('Encrypted backup'));

  view.destroy();
});

test('entry editor opens without throwing', () => {
  const store = new VaultStore();
  store.payload = normalizePayload({ entries: [], folders: [] });
  store.record = { wraps: { master: {} } };

  const handle = openEntryEditor({ store, onSaved: () => {} });
  assert.ok(handle);
  handle.close();
});

/* ---------------------------------------------------------------------- */
/* Overlay + toast                                                         */
/* ---------------------------------------------------------------------- */

test('a dialog mounts, traps and closes', () => {
  const handle = openDialog({ title: 'Test dialog', body: h('p', null, 'Hello') });
  assert.equal(hasOpenOverlay(), true);
  assert.ok(document.body.textContent.includes('Test dialog'));

  handle.close();
  assert.equal(hasOpenOverlay(), false);
});

test('confirmDialog resolves false when closed', async () => {
  const pending = confirmDialog({ title: 'Sure?', description: 'This is a test.' });
  closeTopOverlay();
  const result = await pending;
  assert.equal(result, false);
});

test('toasts mount and announce', () => {
  toast('Plain message');
  toastSuccess('It worked');
  assert.ok(document.getElementById('toasts').textContent.includes('It worked'));
  dismissAll();
});
