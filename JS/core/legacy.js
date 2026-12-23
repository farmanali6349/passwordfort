/**
 * Password Fort — legacy migration
 *
 * Version 1 stored plaintext entries as `localStorage[title] = password`, with
 * no envelope and no marker key, so detection has to be a heuristic: any key
 * that is not one of our namespaced keys and whose value looks like a single
 * short string is treated as a v1 entry.
 *
 * The migration never deletes anything on its own. It reads the legacy keys,
 * reports what it found, and removes them only after the encrypted vault has
 * been written successfully — so a failed import cannot lose data.
 */

const OWN_KEYS = new Set([
  'pwfort.vault.v2',
  'pwfort.vault.v1',
  'pwfort.prefs.v1',
  'pwfort.pinGuard.v1',
  'pwfort.session.v1'
]);

const LEGACY_BACKUP_KEY = 'pwfort.legacyBackup.v1';

/**
 * Scans localStorage for v1 entries.
 * @returns {{entries: Array<{title: string, password: string, key: string}>, keys: string[]}}
 */
export function detectLegacyEntries() {
  const entries = [];
  const keys = [];

  let storage;
  try {
    storage = window.localStorage;
  } catch {
    return { entries, keys };
  }

  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key || OWN_KEYS.has(key) || key.startsWith('pwfort.')) continue;

    const value = storage.getItem(key);
    if (typeof value !== 'string') continue;
    if (!value || value.length > 512) continue;
    if (/^\s*[[{]/.test(value)) continue;

    const trimmedKey = key.trim();
    if (!trimmedKey) continue;

    entries.push({ title: trimmedKey, password: value, key });
    keys.push(key);
  }

  return { entries, keys };
}

export function hasLegacyEntries() {
  return detectLegacyEntries().entries.length > 0;
}

/**
 * Copies the raw legacy pairs into a single backup blob so the user keeps a
 * safety net for one release, then removes the original keys.
 */
export function archiveLegacyEntries(keys) {
  const backup = [];
  for (const key of keys) {
    try {
      backup.push([key, localStorage.getItem(key)]);
    } catch {
      /* ignore */
    }
  }

  try {
    localStorage.setItem(LEGACY_BACKUP_KEY, JSON.stringify({ archivedAt: new Date().toISOString(), pairs: backup }));
  } catch {
    return false;
  }

  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }

  return true;
}

export function restoreLegacyArchive() {
  try {
    const raw = localStorage.getItem(LEGACY_BACKUP_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const pairs = Array.isArray(parsed?.pairs) ? parsed.pairs : [];
    let restored = 0;
    for (const [key, value] of pairs) {
      if (typeof key === 'string' && typeof value === 'string' && !OWN_KEYS.has(key)) {
        try {
          localStorage.setItem(key, value);
          restored += 1;
        } catch {
          /* ignore */
        }
      }
    }
    return restored;
  } catch {
    return 0;
  }
}

export function legacyArchiveExists() {
  try {
    return Boolean(localStorage.getItem(LEGACY_BACKUP_KEY));
  } catch {
    return false;
  }
}

export function discardLegacyArchive() {
  try {
    localStorage.removeItem(LEGACY_BACKUP_KEY);
    return true;
  } catch {
    return false;
  }
}
