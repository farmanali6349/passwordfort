import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseCsv,
  toCsv,
  mapCsvRows,
  toNativeJson,
  parseNativeJson,
  toEncryptedBundle,
  fromEncryptedBundle,
  analyzeImport,
  buildImportPayload,
  exportFilename,
  parseImportText,
  describeImportError,
  PASTE_EXAMPLE
} from '../JS/core/transfer.js';
import { normalizeEntry } from '../JS/core/store.js';

/* ---------------------------------------------------------------------- */
/* CSV                                                                    */
/* ---------------------------------------------------------------------- */

test('parseCsv handles quotes, commas and embedded newlines', () => {
  const rows = parseCsv('name,notes\n"Smith, John","Line one\nLine two"\n"Say ""hi""",plain');

  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ['name', 'notes']);
  assert.deepEqual(rows[1], ['Smith, John', 'Line one\nLine two']);
  assert.deepEqual(rows[2], ['Say "hi"', 'plain']);
});

test('parseCsv tolerates a BOM and trailing newlines', () => {
  const rows = parseCsv('\uFEFFa,b\r\n1,2\r\n');
  assert.deepEqual(rows, [['a', 'b'], ['1', '2']]);
});

test('toCsv quotes only the cells that need it', () => {
  const entries = [
    normalizeEntry({
      title: 'Plain',
      username: 'me',
      password: 'p,a"s,s',
      notes: 'multi\nline',
      url: 'https://example.com',
      tags: ['work', 'mail']
    })
  ];
  const csv = toCsv(entries);

  assert.match(csv, /^name,url,username,password,notes/);
  assert.match(csv, /"p,a""s,s"/);
  assert.match(csv, /"multi\nline"/);
  assert.match(csv, /work;mail/);
});

test('toCsv/parseCsv survive a round trip', () => {
  const entries = [
    normalizeEntry({ title: 'A, Inc', username: 'user', password: 'p@ss,word', notes: 'note "quoted"' }),
    normalizeEntry({ title: 'B', username: 'other', password: 'x' })
  ];
  const rows = parseCsv(toCsv(entries));
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'A, Inc');
  assert.equal(rows[1][3], 'p@ss,word');
  assert.equal(rows[1][4], 'note "quoted"');
});

test('Chrome preset maps columns and keeps the password', () => {
  const csv = 'name,url,username,password,note\nGitHub,https://github.com,octocat,s3cret,work account\n';
  const result = mapCsvRows(parseCsv(csv), 'chrome');

  assert.equal(result.entries.length, 1);
  assert.equal(result.ignored, 0);
  assert.deepEqual(result.entries[0], {
    title: 'GitHub',
    url: 'https://github.com',
    username: 'octocat',
    password: 's3cret',
    notes: 'work account',
    folderName: '',
    tags: [],
    favorite: false
  });
});

test('Bitwarden preset reads login_* columns and folders', () => {
  const csv =
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n' +
    'Work,1,login,Zoom,,,0,https://zoom.us,me@work.com,hunter2,\n';
  const result = mapCsvRows(parseCsv(csv), 'bitwarden');

  assert.equal(result.entries.length, 1);
  const [entry] = result.entries;
  assert.equal(entry.title, 'Zoom');
  assert.equal(entry.username, 'me@work.com');
  assert.equal(entry.password, 'hunter2');
  assert.equal(entry.folderName, 'Work');
  assert.equal(entry.favorite, true);
});

test('rows without a password are reported as ignored', () => {
  const csv = 'name,url,username,password\nNoPass,https://x.dev,u,\nGood,https://y.dev,u,pw\n';
  const result = mapCsvRows(parseCsv(csv), 'chrome');
  assert.equal(result.entries.length, 1);
  assert.equal(result.ignored, 1);
});

test('a CSV with no password column fails loudly', () => {
  const result = mapCsvRows(parseCsv('name,url\na,b\n'), 'chrome');
  assert.equal(result.error, 'NO_PASSWORD_COLUMN');
  assert.equal(result.entries.length, 0);
});

test('tags split on semicolons and on commas inside a quoted cell', () => {
  const unquoted = mapCsvRows(parseCsv('name,password,tags\nX,pw,work;mail\n'), 'chrome');
  assert.deepEqual(unquoted.entries[0].tags, ['work', 'mail']);

  const quoted = mapCsvRows(parseCsv('name,password,tags\nX,pw,"work;mail,billing"\n'), 'chrome');
  assert.deepEqual(quoted.entries[0].tags, ['work', 'mail', 'billing']);
});

/* ---------------------------------------------------------------------- */
/* Native JSON                                                            */
/* ---------------------------------------------------------------------- */

test('native JSON round-trips entries and folders', () => {
  const entries = [normalizeEntry({ title: 'Mail', username: 'me', password: 'pw' })];
  const folders = [{ id: 'f_1', name: 'Personal', color: '#E2703A', createdAt: new Date().toISOString() }];

  const json = toNativeJson(entries, folders, null);
  const parsed = parseNativeJson(json);

  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].title, 'Mail');
  assert.equal(parsed.folders.length, 1);
  assert.equal(parsed.folders[0].name, 'Personal');
});

test('invalid native JSON is rejected', () => {
  assert.throws(() => parseNativeJson('not json'), /INVALID_JSON/);
  assert.throws(() => parseNativeJson('{"nope":true}'), /NO_ENTRIES/);
});

test('a bare array of entries is accepted', () => {
  const parsed = parseNativeJson(JSON.stringify([{ title: 'A', password: 'b' }]));
  assert.equal(parsed.entries.length, 1);
});

/* ---------------------------------------------------------------------- */
/* Encrypted export                                                       */
/* ---------------------------------------------------------------------- */

test('encrypted bundles decrypt with the right password only', async () => {
  const entries = [normalizeEntry({ title: 'Bank', username: 'me', password: 'vault-me' })];
  const bundle = await toEncryptedBundle(entries, [], null, 'export-password');

  assert.match(bundle, /"encrypted":\s*true/);
  assert.doesNotMatch(bundle, /vault-me/, 'plaintext must not appear in the file');

  await assert.rejects(() => fromEncryptedBundle(bundle, 'wrong'), /WRONG_PASSWORD/);

  const restored = await fromEncryptedBundle(bundle, 'export-password');
  assert.equal(restored.entries.length, 1);
  assert.equal(restored.entries[0].password, 'vault-me');
});

test('an unencrypted file is not mistaken for a bundle', async () => {
  await assert.rejects(() => fromEncryptedBundle('{"entries":[]}', 'pw'), /NOT_ENCRYPTED/);
  await assert.rejects(() => fromEncryptedBundle('garbage', 'pw'), /INVALID_FILE/);
});

/* ---------------------------------------------------------------------- */
/* Import analysis                                                        */
/* ---------------------------------------------------------------------- */

test('analyzeImport separates new, duplicate and repeated rows', () => {
  const existing = [normalizeEntry({ title: 'GitHub', username: 'me', password: 'old' })];
  const incoming = [
    normalizeEntry({ title: 'GitHub', username: 'me', password: 'new' }),
    normalizeEntry({ title: 'Fresh', username: 'you', password: 'x' }),
    normalizeEntry({ title: 'Fresh', username: 'you', password: 'x' })
  ];

  const result = analyzeImport(incoming, existing);

  assert.equal(result.totals.found, 3);
  assert.equal(result.totals.fresh, 1);
  assert.equal(result.totals.duplicate, 1);
  assert.equal(result.totals.repeated, 1);
  assert.equal(result.rows[0].existingId, existing[0].id);
});

test('buildImportPayload creates a folder per distinct folder name', () => {
  const drafts = [
    { title: 'A', password: '1', folderName: 'Work' },
    { title: 'B', password: '2', folderName: 'work' },
    { title: 'C', password: '3', folderName: 'Home' },
    { title: 'D', password: '4' }
  ];

  const { entries, folders } = buildImportPayload(drafts);

  assert.equal(entries.length, 4);
  assert.equal(folders.length, 2, 'case-insensitive folder dedupe');
  assert.equal(entries[0].folderId, entries[1].folderId);
  assert.equal(entries[3].folderId, null);
});

test('our own CSV export round-trips through the import preset', () => {
  const folders = [{ id: 'f_1', name: 'Work', color: '#E2703A', createdAt: new Date().toISOString() }];
  const entries = [
    normalizeEntry({
      title: 'Jira',
      username: 'me',
      password: 'pw',
      url: 'https://jira.example',
      notes: 'standup notes',
      folderId: 'f_1',
      tags: ['work', 'dev'],
      favorite: true
    })
  ];

  const csv = toCsv(entries, folders);
  const mapped = mapCsvRows(parseCsv(csv), 'chrome');

  assert.equal(mapped.entries.length, 1);
  const [imported] = mapped.entries;
  assert.equal(imported.title, 'Jira');
  assert.equal(imported.password, 'pw');
  assert.equal(imported.notes, 'standup notes');
  assert.equal(imported.folderName, 'Work');
  assert.deepEqual(imported.tags, ['work', 'dev']);
  assert.equal(imported.favorite, true);
});

test('export filenames carry the right extension', () => {
  assert.match(exportFilename('pwf'), /^passwordfort-\d{8}-\d{4}\.pwf$/);
  assert.match(exportFilename('csv'), /\.csv$/);
  assert.match(exportFilename(), /\.json$/);
});

/* ---------------------------------------------------------------------- */
/* Paste parsing                                                          */
/* ---------------------------------------------------------------------- */

test('a pasted array of title and password is enough', () => {
  const result = parseImportText('[{"title":"Facebook","password":"hunter2"},{"title":"Instagram","password":"letmein"}]');

  assert.equal(result.kind, 'json');
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].title, 'Facebook');
  assert.equal(result.entries[0].password, 'hunter2');
  // Everything else falls back to a safe default.
  assert.equal(result.entries[0].username, '');
  assert.equal(result.entries[0].folderId, null);
  assert.deepEqual(result.entries[0].tags, []);
  assert.equal(result.entries[0].favorite, false);
});

test('a pasted object with an entries key is accepted', () => {
  const result = parseImportText('{"entries":[{"title":"Bank","password":"x"}]}');
  assert.equal(result.kind, 'json');
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].title, 'Bank');
});

test('the example in the dialog actually imports', () => {
  const result = parseImportText(PASTE_EXAMPLE);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[1].title, 'Instagram');
});

test('optional fields survive a paste', () => {
  const result = parseImportText(JSON.stringify([
    {
      title: 'GitHub',
      username: 'octocat',
      password: 'abc',
      url: 'https://github.com',
      notes: '2fa',
      tags: ['dev'],
      favorite: true
    }
  ]));

  const [entry] = result.entries;
  assert.equal(entry.username, 'octocat');
  assert.equal(entry.url, 'https://github.com');
  assert.equal(entry.notes, '2fa');
  assert.deepEqual(entry.tags, ['dev']);
  assert.equal(entry.favorite, true);
});

test('two-column pasted CSV is detected', () => {
  const result = parseImportText('name,password\nFacebook,hunter2\nInstagram,letmein\n');
  assert.equal(result.kind, 'csv');
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].title, 'Facebook');
  assert.equal(result.entries[0].password, 'hunter2');
});

test('pasted CSV folders become real folders', () => {
  const result = parseImportText('name,password,folder\nA,1,Work\nB,2,work\nC,3,Home\n');
  assert.equal(result.entries.length, 3);
  assert.equal(result.folders.length, 2, 'folder names dedupe case-insensitively');
});

test('pasted encrypted bundles are recognised, not parsed as JSON', () => {
  const result = parseImportText('{"format":"pwfort.export","encrypted":true,"kdf":{},"vault":{}}');
  assert.equal(result.kind, 'encrypted');
  assert.equal(result.entries.length, 0);
});

test('bad pastes fail with a coded error and a readable message', () => {
  assert.throws(() => parseImportText(''), /EMPTY_TEXT/);
  assert.throws(() => parseImportText('   '), /EMPTY_TEXT/);
  assert.throws(() => parseImportText('[{"title":]'), /INVALID_JSON/);
  assert.throws(() => parseImportText('{"nope":true}'), /NO_ENTRIES/);
  assert.throws(() => parseImportText('name,password\n'), /TOO_FEW_ROWS/);
  assert.throws(() => parseImportText('name,url\na,b\n'), /NO_PASSWORD_COLUMN/);
});

test('describeImportError never leaks a raw code', () => {
  for (const code of [
    'EMPTY_TEXT',
    'INVALID_JSON',
    'NO_ENTRIES',
    'TOO_FEW_ROWS',
    'NO_PASSWORD_COLUMN',
    'NOT_ENCRYPTED',
    'SOMETHING_ELSE'
  ]) {
    const message = describeImportError(new Error(code));
    assert.equal(typeof message, 'string');
    assert.ok(message.length > 10, `${code} should produce a real sentence`);
    assert.doesNotMatch(message, new RegExp(code), 'the raw code should not appear');
  }
});
