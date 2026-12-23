/**
 * Password Fort — import / export
 *
 * Three export formats:
 *   .pwf  encrypted, reuses the vault envelope but with its own password
 *   .json plaintext native backup
 *   .csv  plaintext, for spreadsheets and other managers
 *
 * Import understands our own formats plus CSV exports from Chrome/Edge/Brave,
 * Bitwarden, and 1Password, and a generic column mapper for everything else.
 */

import {
  encryptPayload,
  decryptPayload,
  unwrapVaultKey,
  wrapVaultKey,
  generateVaultKey,
  DEFAULT_ITERATIONS,
  VAULT_FORMAT
} from './crypto.js';
import { uid, nowIso, timestampSlug } from './format.js';
import { normalizeEntry, normalizeFolder } from './store.js';

export const EXPORT_FORMAT = 'pwfort.export';
export const EXPORT_VERSION = 1;

/* -------------------------------------------------------------------------
   CSV — RFC 4180 parsing, quoted fields, embedded newlines
   ------------------------------------------------------------------------- */

export function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let index = 0;
  let quoted = false;

  while (index < source.length) {
    const char = source[index];

    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        quoted = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (char === '"' && field === '') {
      quoted = true;
      index += 1;
      continue;
    }

    if (char === ',') {
      row.push(field);
      field = '';
      index += 1;
      continue;
    }

    if (char === '\r') {
      index += 1;
      continue;
    }

    if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      index += 1;
      continue;
    }

    field += char;
    index += 1;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((entry) => entry.some((cell) => cell.trim() !== ''));
}

function csvCell(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(entries, folders = []) {
  const folderNames = new Map(folders.map((folder) => [folder.id, folder.name]));
  const header = ['name', 'url', 'username', 'password', 'notes', 'folder', 'tags', 'favorite', 'created', 'modified'];
  const lines = [header.join(',')];

  for (const entry of entries) {
    lines.push(
      [
        entry.title,
        entry.url,
        entry.username,
        entry.password,
        entry.notes,
        folderNames.get(entry.folderId) ?? '',
        entry.tags.join(';'),
        entry.favorite ? 'true' : 'false',
        entry.createdAt,
        entry.updatedAt
      ]
        .map(csvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}

/* -------------------------------------------------------------------------
   Column presets
   ------------------------------------------------------------------------- */

const PRESET_ALIASES = {
  chrome: {
    label: 'Chrome, Edge, Brave',
    title: ['name'],
    url: ['url'],
    username: ['username'],
    password: ['password'],
    notes: ['note', 'notes', 'comment'],
    // Chrome itself has no folder or tag columns, but our own CSV export does,
    // so a Password Fort CSV round-trips through this same preset.
    folder: ['folder', 'group', 'grouping'],
    tags: ['tags'],
    favorite: ['favorite']
  },
  bitwarden: {
    label: 'Bitwarden',
    title: ['name'],
    url: ['login_uri', 'url', 'uri'],
    username: ['login_username', 'username'],
    password: ['login_password', 'password'],
    notes: ['notes', 'note'],
    folder: ['folder'],
    favorite: ['favorite']
  },
  onepassword: {
    label: '1Password',
    title: ['title', 'name'],
    url: ['url', 'website'],
    username: ['username'],
    password: ['password'],
    notes: ['notes', 'note'],
    folder: ['type', 'folder']
  },
  lastpass: {
    label: 'LastPass',
    title: ['name'],
    url: ['url'],
    username: ['username'],
    password: ['password'],
    notes: ['extra', 'notes'],
    folder: ['grouping', 'folder']
  }
};

export const CSV_PRESETS = Object.entries(PRESET_ALIASES).map(([id, preset]) => ({
  id,
  label: preset.label
}));

function normalizeHeader(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, '')
    .replace(/[\s-]+/g, '_');
}

function findColumn(headers, candidates) {
  const normalized = headers.map(normalizeHeader);
  for (const candidate of candidates) {
    const exact = normalized.indexOf(candidate);
    if (exact !== -1) return exact;
  }
  for (const candidate of candidates) {
    const partial = normalized.findIndex((header) => header.includes(candidate));
    if (partial !== -1) return partial;
  }
  return -1;
}

/** Maps a header row + body rows into raw entry drafts. */
export function mapCsvRows(rows, presetId = 'chrome') {
  if (!rows.length) return { entries: [], ignored: 0, headers: [] };

  const [headerRow, ...bodyRows] = rows;
  const headers = headerRow.map((cell) => cell.trim());
  const preset = PRESET_ALIASES[presetId] ?? PRESET_ALIASES.chrome;

  const columns = {
    title: findColumn(headers, preset.title ?? []),
    url: findColumn(headers, preset.url ?? []),
    username: findColumn(headers, preset.username ?? []),
    password: findColumn(headers, preset.password ?? []),
    notes: findColumn(headers, preset.notes ?? []),
    folder: findColumn(headers, preset.folder ?? []),
    tags: findColumn(headers, preset.tags ?? ['tags']),
    favorite: findColumn(headers, preset.favorite ?? ['favorite'])
  };

  if (columns.password === -1) {
    return { entries: [], ignored: bodyRows.length, headers, error: 'NO_PASSWORD_COLUMN' };
  }

  const entries = [];
  let ignored = 0;

  for (const row of bodyRows) {
    const get = (key) => (columns[key] === -1 ? '' : (row[columns[key]] ?? '').trim());
    const password = get('password');

    if (!password) {
      ignored += 1;
      continue;
    }

    const tags = get('tags')
      ? get('tags').split(/[;,]/).map((tag) => tag.trim()).filter(Boolean)
      : [];

    entries.push({
      title: get('title') || get('url') || 'Imported entry',
      url: get('url'),
      username: get('username'),
      password,
      notes: get('notes'),
      folderName: get('folder') || '',
      tags,
      favorite: /^(true|1|yes)$/i.test(get('favorite'))
    });
  }

  return { entries, ignored, headers };
}

/* -------------------------------------------------------------------------
   Native JSON
   ------------------------------------------------------------------------- */

export function toNativeJson(entries, folders, settings, meta = {}) {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: nowIso(),
      app: 'Password Fort',
      ...meta,
      folders,
      entries,
      settings
    },
    null,
    2
  );
}

export function parseNativeJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('INVALID_JSON');
  }

  if (!parsed || typeof parsed !== 'object') throw new Error('INVALID_JSON');

  const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : Array.isArray(parsed) ? parsed : null;
  if (!rawEntries) throw new Error('NO_ENTRIES');

  const entries = rawEntries.map(normalizeEntry).filter(Boolean);
  const folders = Array.isArray(parsed.folders) ? parsed.folders.map(normalizeFolder).filter(Boolean) : [];

  return { entries, folders, settings: parsed.settings ?? null };
}

/* -------------------------------------------------------------------------
   Encrypted .pwf
   ------------------------------------------------------------------------- */

export async function toEncryptedBundle(entries, folders, settings, password) {
  const payload = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: nowIso(),
    entries,
    folders,
    settings
  };

  const keyWrapped = await createWrappedBlob(password, payload);

  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      app: 'Password Fort',
      exportedAt: nowIso(),
      encrypted: true,
      kdf: keyWrapped.wrap,
      vault: keyWrapped.vault
    },
    null,
    2
  );
}

/**
 * Generates a random bundle key, wraps it with the export password, and
 * encrypts the payload. The same envelope shape as the vault, so one code path
 * covers both.
 */
async function createWrappedBlob(password, payload) {
  const bundleKey = generateVaultKey();
  const vault = await encryptPayload(bundleKey, payload);
  const wrap = await wrapVaultKey(password, bundleKey, DEFAULT_ITERATIONS);
  return { vault, wrap };
}

export async function fromEncryptedBundle(text, password) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('INVALID_FILE');
  }

  if (!parsed?.encrypted || !parsed.vault || !parsed.kdf) throw new Error('NOT_ENCRYPTED');

  let key;
  try {
    key = await unwrapVaultKey(password, parsed.kdf);
  } catch {
    throw new Error('WRONG_PASSWORD');
  }

  const payload = await decryptPayload(key, parsed.vault);
  const entries = Array.isArray(payload.entries) ? payload.entries.map(normalizeEntry).filter(Boolean) : [];
  const folders = Array.isArray(payload.folders) ? payload.folders.map(normalizeFolder).filter(Boolean) : [];

  return { entries, folders, settings: payload.settings ?? null };
}

export async function isEncryptedFile(file) {
  try {
    const head = await file.slice(0, 400).text();
    return /"encrypted"\s*:\s*true/.test(head);
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------
   Duplicate detection for the preview table
   ------------------------------------------------------------------------- */

export function analyzeImport(incoming, existingEntries) {
  const existing = existingEntries.map((entry) => ({
    id: entry.id,
    key: `${entry.title.toLowerCase()}|${(entry.username ?? '').toLowerCase()}`,
    title: entry.title,
    username: entry.username
  }));

  const seen = new Set();
  const rows = incoming.map((entry) => {
    const key = `${entry.title.toLowerCase()}|${(entry.username ?? '').toLowerCase()}`;
    const duplicate = existing.find((item) => item.key === key);
    const selfDuplicate = seen.has(key);
    seen.add(key);

    return {
      entry,
      status: duplicate ? 'duplicate' : selfDuplicate ? 'repeated' : 'new',
      existingId: duplicate?.id ?? null
    };
  });

  return {
    rows,
    totals: {
      found: rows.length,
      fresh: rows.filter((row) => row.status === 'new').length,
      duplicate: rows.filter((row) => row.status === 'duplicate').length,
      repeated: rows.filter((row) => row.status === 'repeated').length
    }
  };
}

/** Turns drafts from any parser into store-ready entries plus any new folders. */
export function buildImportPayload(drafts) {
  const folders = [];
  const folderByName = new Map();
  const entries = [];

  for (const draft of drafts) {
    let folderId = null;
    const folderName = String(draft.folderName ?? '').trim();

    if (folderName) {
      const key = folderName.toLowerCase();
      if (folderByName.has(key)) {
        folderId = folderByName.get(key);
      } else {
        const folder = {
          id: uid('f'),
          name: folderName.slice(0, 48),
          color: '#E2703A',
          createdAt: nowIso()
        };
        folderByName.set(key, folder.id);
        folders.push(folder);
        folderId = folder.id;
      }
    }

    const entry = normalizeEntry({
      id: uid('e'),
      title: draft.title || draft.url || 'Imported entry',
      username: draft.username ?? '',
      password: draft.password ?? '',
      url: draft.url ?? '',
      notes: draft.notes ?? '',
      folderId,
      tags: Array.isArray(draft.tags) ? draft.tags : [],
      favorite: draft.favorite === true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      passwordUpdatedAt: nowIso(),
      history: []
    });

    if (entry) entries.push(entry);
  }

  return { entries, folders };
}

/* -------------------------------------------------------------------------
   Filenames
   ------------------------------------------------------------------------- */

export function exportFilename(kind) {
  const stamp = timestampSlug();
  if (kind === 'pwf') return `passwordfort-${stamp}.pwf`;
  if (kind === 'csv') return `passwordfort-${stamp}.csv`;
  return `passwordfort-${stamp}.json`;
}

/* -------------------------------------------------------------------------
   Paste support
   ------------------------------------------------------------------------- */

/** Shown in the paste dialog so the expected shape is never a guess. */
export const PASTE_EXAMPLE = `[
  { "title": "Facebook", "password": "hunter2" },
  { "title": "Instagram", "password": "letmein" }
]`;

/**
 * Works out what pasted text is and turns it into importable entries.
 *
 * Accepts the same three things a file can contain — an encrypted backup, a
 * native JSON array/object, or CSV — because a user pasting from a spreadsheet
 * and a user pasting from a JSON file are doing the same job.
 *
 * Throws a coded error the caller can turn into a readable message:
 *   EMPTY_TEXT, INVALID_JSON, NO_ENTRIES, TOO_FEW_ROWS, NO_PASSWORD_COLUMN
 *
 * @returns {{kind: 'encrypted'|'json'|'csv', entries: Array, folders: Array, ignored?: number, preset?: string}}
 */
export function parseImportText(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) throw new Error('EMPTY_TEXT');

  if (/"encrypted"\s*:\s*true/.test(trimmed.slice(0, 500))) {
    return { kind: 'encrypted', entries: [], folders: [] };
  }

  // JSON first: a leading bracket is unambiguous, unlike CSV detection.
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const result = parseNativeJson(trimmed);
    return { kind: 'json', entries: result.entries, folders: result.folders };
  }

  const rows = parseCsv(trimmed);
  if (rows.length < 2) throw new Error('TOO_FEW_ROWS');

  const header = rows[0].join(',').toLowerCase();
  let preset = 'chrome';
  if (header.includes('login_password') || header.includes('login_username')) preset = 'bitwarden';
  else if (header.includes('grouping')) preset = 'lastpass';

  const mapped = mapCsvRows(rows, preset);
  if (mapped.error === 'NO_PASSWORD_COLUMN') throw new Error('NO_PASSWORD_COLUMN');

  const { entries, folders } = buildImportPayload(mapped.entries);
  if (!entries.length) throw new Error('NO_ENTRIES');

  return { kind: 'csv', entries, folders, ignored: mapped.ignored, preset };
}

/** Turns a coded import error into a sentence a person can act on. */
export function describeImportError(error) {
  switch (String(error?.message ?? '')) {
    case 'EMPTY_TEXT':
      return 'Nothing was pasted yet.';
    case 'INVALID_JSON':
    case 'INVALID_FILE':
      return 'That does not look like valid JSON. Check for a missing comma or bracket.';
    case 'NO_ENTRIES':
      return 'No entries were found. Each object needs a title and a password.';
    case 'TOO_FEW_ROWS':
      return 'That looks like a CSV with only a header row and no entries.';
    case 'NO_PASSWORD_COLUMN':
      return 'That CSV has no password column. Include one, or paste JSON instead.';
    case 'NOT_ENCRYPTED':
      return 'That is not a Password Fort backup.';
    default:
      return 'That text could not be read as JSON or CSV.';
  }
}

export function recoveryKitText(recoveryKey, vaultFingerprint) {
  return [
    'PASSWORD FORT — RECOVERY KIT',
    '============================',
    '',
    `Created:  ${new Date().toLocaleString()}`,
    `Vault ID: ${vaultFingerprint}`,
    '',
    'RECOVERY KEY',
    recoveryKey,
    '',
    'HOW TO USE IT',
    '1. Open Password Fort and choose "Use a recovery key" on the lock screen.',
    '2. Type the key exactly as shown above; dashes and capitals are optional.',
    '3. Set a new master password immediately after unlocking.',
    '',
    'KEEP THIS SAFE',
    '- Anyone with this key can open your vault. Store it offline.',
    '- Password Fort cannot reset your vault if you lose both your master',
    '  password and this recovery key. There is no server to appeal to.',
    '- Deleting the vault in Password Fort permanently destroys every entry.',
    ''
  ].join('\n');
}

export { VAULT_FORMAT };
