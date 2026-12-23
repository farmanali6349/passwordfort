/**
 * Password Fort — vault store
 *
 * Holds the single source of truth for the unlocked session. The vault key
 * lives in memory only, is zeroed on lock, and every mutation is persisted by
 * re-encrypting the whole payload with a fresh IV.
 *
 * Nothing in this module touches the DOM.
 */

import {
  VAULT_FORMAT,
  DEFAULT_ITERATIONS,
  generateRecoveryKey,
  wrapVaultKey,
  unwrapVaultKey,
  encryptPayload,
  decryptPayload,
  generateVaultKey,
  zeroize,
  parseRecoveryKey,
  formatRecoveryKey,
  randomBytes,
  toBase64
} from './crypto.js';
import { uid, nowIso, clamp } from './format.js';
import {
  DEFAULT_RANDOM_OPTIONS,
  DEFAULT_PASSPHRASE_OPTIONS,
  DEFAULT_PIN_OPTIONS
} from './generator.js';

export const VAULT_KEY = 'pwfort.vault.v2';
export const PREFS_KEY = 'pwfort.prefs.v1';
export const PIN_GUARD_KEY = 'pwfort.pinGuard.v1';
export const SESSION_KEY = 'pwfort.session.v1';

export const APP_VERSION = '2.0.0';
export const HISTORY_LIMIT = 5;

export const DEFAULT_SETTINGS = Object.freeze({
  autoLockMinutes: 5,
  clipboardClearSeconds: 30,
  lockOnHide: false,
  confirmCopy: true,
  generatorDefaults: {
    mode: 'random',
    random: { ...DEFAULT_RANDOM_OPTIONS },
    passphrase: { ...DEFAULT_PASSPHRASE_OPTIONS },
    pin: { ...DEFAULT_PIN_OPTIONS }
  }
});

const DEFAULT_PREFS = Object.freeze({
  theme: 'system',
  density: 'comfortable',
  motion: 'standard',
  sort: 'updated',
  view: 'all',
  railCollapsed: false
});

export const FOLDER_COLORS = ['#E2703A', '#C9564B', '#B08A3E', '#5C9A6B', '#4B8FA8', '#7A6BAE', '#9B6A8F', '#8A8578'];

/* -------------------------------------------------------------------------
   Storage helpers — every access is wrapped so private-mode failures surface
   as a readable state instead of a thrown exception mid-render.
   ------------------------------------------------------------------------- */

export function readJson(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    return false;
  }
}

export function removeKey(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function storageAvailable() {
  try {
    const probe = '__pwfort_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------
   Preferences — stored in the clear so the shell can paint before unlock.
   ------------------------------------------------------------------------- */

export function loadPrefs() {
  const stored = readJson(PREFS_KEY, {});
  const merged = { ...DEFAULT_PREFS, ...(stored && typeof stored === 'object' ? stored : {}) };
  if (!['system', 'light', 'dark'].includes(merged.theme)) merged.theme = 'system';
  if (!['comfortable', 'compact'].includes(merged.density)) merged.density = 'comfortable';
  if (!['standard', 'reduced', 'full'].includes(merged.motion)) merged.motion = 'standard';
  if (!['updated', 'created', 'title', 'age'].includes(merged.sort)) merged.sort = 'updated';
  return merged;
}

export function savePrefs(prefs) {
  return writeJson(PREFS_KEY, prefs);
}

/* -------------------------------------------------------------------------
   Payload validation — a corrupt or older blob must degrade, never crash.
   ------------------------------------------------------------------------- */

function coerceString(value) {
  return typeof value === 'string' ? value : '';
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((item) => item && typeof item.password === 'string')
    .slice(0, HISTORY_LIMIT)
    .map((item) => ({
      password: item.password,
      changedAt: coerceString(item.changedAt) || nowIso()
    }));
}

export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = coerceString(raw.title).trim();
  const password = coerceString(raw.password);
  if (!title && !password) return null;

  return {
    id: coerceString(raw.id) || uid('e'),
    title: title || 'Untitled',
    username: coerceString(raw.username),
    password,
    url: coerceString(raw.url),
    notes: coerceString(raw.notes),
    folderId: coerceString(raw.folderId) || null,
    tags: Array.isArray(raw.tags)
      ? Array.from(new Set(raw.tags.filter((tag) => typeof tag === 'string' && tag.trim()).map((tag) => tag.trim())))
      : [],
    favorite: raw.favorite === true,
    createdAt: coerceString(raw.createdAt) || nowIso(),
    updatedAt: coerceString(raw.updatedAt) || nowIso(),
    passwordUpdatedAt: coerceString(raw.passwordUpdatedAt) || coerceString(raw.updatedAt) || nowIso(),
    history: normalizeHistory(raw.history)
  };
}

export function normalizeFolder(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = coerceString(raw.name).trim();
  if (!name) return null;
  return {
    id: coerceString(raw.id) || uid('f'),
    name: name.slice(0, 48),
    color: coerceString(raw.color) || FOLDER_COLORS[0],
    createdAt: coerceString(raw.createdAt) || nowIso()
  };
}

export function emptyPayload() {
  return {
    entries: [],
    folders: [],
    settings: structuredCloneSafe(DEFAULT_SETTINGS),
    createdAt: nowIso()
  };
}

function structuredCloneSafe(value) {
  return JSON.parse(JSON.stringify(value));
}

export function normalizePayload(raw) {
  const base = emptyPayload();
  if (!raw || typeof raw !== 'object') return base;

  const folders = Array.isArray(raw.folders)
    ? raw.folders.map(normalizeFolder).filter(Boolean).slice(0, 60)
    : [];

  const folderIds = new Set(folders.map((folder) => folder.id));
  const seenIds = new Set();

  const entries = Array.isArray(raw.entries)
    ? raw.entries
      .map(normalizeEntry)
      .filter((entry) => {
        if (!entry) return false;
        if (seenIds.has(entry.id)) return false;
        seenIds.add(entry.id);
        return true;
      })
      .map((entry) => {
        if (entry.folderId && !folderIds.has(entry.folderId)) entry.folderId = null;
        return entry;
      })
    : [];

  const settings = normalizeSettings(raw.settings);

  return {
    entries,
    folders,
    settings,
    createdAt: coerceString(raw.createdAt) || nowIso(),
    updatedAt: coerceString(raw.updatedAt) || undefined
  };
}

export function normalizeSettings(raw) {
  const base = structuredCloneSafe(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return base;

  const autoLock = Number(raw.autoLockMinutes);
  if ([0, 1, 5, 15, 30, 60].includes(autoLock)) base.autoLockMinutes = autoLock;

  const clipboard = Number(raw.clipboardClearSeconds);
  if ([0, 10, 30, 60, 120].includes(clipboard)) base.clipboardClearSeconds = clipboard;

  base.lockOnHide = raw.lockOnHide === true;
  base.confirmCopy = raw.confirmCopy !== false;

  const generator = raw.generatorDefaults;
  if (generator && typeof generator === 'object') {
    if (['random', 'passphrase', 'pin'].includes(generator.mode)) base.generatorDefaults.mode = generator.mode;
    if (generator.random && typeof generator.random === 'object') {
      base.generatorDefaults.random = { ...DEFAULT_RANDOM_OPTIONS, ...generator.random };
      base.generatorDefaults.random.length = clamp(
        Number(base.generatorDefaults.random.length) || 20,
        4,
        128
      );
    }
    if (generator.passphrase && typeof generator.passphrase === 'object') {
      base.generatorDefaults.passphrase = { ...DEFAULT_PASSPHRASE_OPTIONS, ...generator.passphrase };
      base.generatorDefaults.passphrase.words = clamp(
        Number(base.generatorDefaults.passphrase.words) || 5,
        3,
        12
      );
    }
    if (generator.pin && typeof generator.pin === 'object') {
      base.generatorDefaults.pin = { ...DEFAULT_PIN_OPTIONS, ...generator.pin };
      base.generatorDefaults.pin.length = clamp(Number(base.generatorDefaults.pin.length) || 6, 3, 12);
    }
  }

  return base;
}

/* -------------------------------------------------------------------------
   Vault record
   ------------------------------------------------------------------------- */

export function readVaultRecord() {
  const record = readJson(VAULT_KEY, null);
  if (!record || typeof record !== 'object') return null;
  if (!record.vault || !record.wraps?.master) return null;
  return record;
}

export function vaultExists() {
  return Boolean(readVaultRecord());
}

export function writeVaultRecord(record) {
  record.updatedAt = nowIso();
  return writeJson(VAULT_KEY, record);
}

export function deleteVault() {
  removeKey(VAULT_KEY);
  removeKey(PIN_GUARD_KEY);
  removeKey(SESSION_KEY);
}

/* -------------------------------------------------------------------------
   PIN attempt guard
   ------------------------------------------------------------------------- */

export function readPinGuard() {
  const guard = readJson(PIN_GUARD_KEY, { attempts: 0, lockedUntil: 0 });
  return {
    attempts: Number(guard?.attempts) || 0,
    lockedUntil: Number(guard?.lockedUntil) || 0
  };
}

export function writePinGuard(guard) {
  writeJson(PIN_GUARD_KEY, guard);
}

export function pinBackoffMs(attempts) {
  if (attempts <= 2) return 0;
  const steps = attempts - 2;
  return Math.min(15 * 60000, 30 * 1000 * 2 ** Math.min(steps - 1, 6));
}

/* -------------------------------------------------------------------------
   Session marker — remembers that the master password was verified in this
   browser session so the PIN can be offered. Cleared by sessionStorage, which
   is the correct lifetime, and holds no secret material.
   ------------------------------------------------------------------------- */

export function markSessionVerified() {
  try {
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    /* ignore */
  }
}

export function isSessionVerified() {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearSessionVerified() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

/* -------------------------------------------------------------------------
   Store
   ------------------------------------------------------------------------- */

export class VaultStore {
  constructor() {
    // Hydrate the encrypted record straight away. The lock screen needs to know
    // whether a PIN or recovery wrap exists before anything is decrypted, and
    // this record holds only ciphertext.
    this.record = readVaultRecord();
    this.payload = null;
    this.vaultKey = null;
    this.unlocked = false;
    this.prefs = loadPrefs();
    this._listeners = new Set();
    this._saveChain = Promise.resolve();
    this._lastSavedAt = 0;
    this._idleTimer = 0;
  }

  /* --- observation ----------------------------------------------------- */

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  emit(event = 'change') {
    for (const listener of this._listeners) {
      try {
        listener(event, this);
      } catch (error) {
        console.error('Store listener failed', error);
      }
    }
  }

  /* --- lifecycle ------------------------------------------------------- */

  hasVault() {
    return Boolean(this.record || vaultExists());
  }

  async register(masterPassword, { withRecoveryKey = true } = {}) {
    if (this.hasVault()) throw new Error('VAULT_EXISTS');

    const iterations = DEFAULT_ITERATIONS;
    const vaultKey = generateVaultKey();
    const payload = emptyPayload();
    const vault = await encryptPayload(vaultKey, payload);
    const master = await wrapVaultKey(masterPassword, vaultKey, iterations);

    const record = {
      v: VAULT_FORMAT,
      createdAt: nowIso(),
      vaultId: toBase64(randomBytes(16)),
      vault,
      wraps: { master }
    };

    let recovery = null;
    if (withRecoveryKey) {
      recovery = generateRecoveryKey();
      record.wraps.recovery = await wrapVaultKey(recovery.formatted, vaultKey, iterations);
    }

    if (!writeVaultRecord(record)) throw new Error('STORAGE_FAILED');

    this.record = record;
    this.payload = payload;
    this.vaultKey = vaultKey;
    this.unlocked = true;
    markSessionVerified();
    this.emit('unlocked');

    return { recoveryKey: recovery?.formatted ?? null };
  }

  async unlockWithPassword(password) {
    const record = this.record || readVaultRecord();
    if (!record) throw new Error('NO_VAULT');

    const vaultKey = await unwrapVaultKey(password, record.wraps.master);
    const payload = await decryptPayload(vaultKey, record.vault);
    const normalized = normalizePayload(payload);

    this.record = record;
    this.vaultKey = vaultKey;
    this.payload = normalized;
    this.unlocked = true;
    markSessionVerified();
    this.emit('unlocked');
    return normalized;
  }

  async unlockWithPin(pin) {
    const record = this.record || readVaultRecord();
    if (!record?.wraps?.pin) throw new Error('NO_PIN');

    const guard = readPinGuard();
    const now = Date.now();
    if (guard.lockedUntil > now) {
      throw new Error('PIN_LOCKED');
    }

    try {
      const vaultKey = await unwrapVaultKey(pin, record.wraps.pin);
      const payload = await decryptPayload(vaultKey, record.vault);
      const normalized = normalizePayload(payload);

      writePinGuard({ attempts: 0, lockedUntil: 0 });
      this.record = record;
      this.vaultKey = vaultKey;
      this.payload = normalized;
      this.unlocked = true;
      this.emit('unlocked');
      return normalized;
    } catch (error) {
      const attempts = guard.attempts + 1;
      const backoff = pinBackoffMs(attempts);
      writePinGuard({ attempts, lockedUntil: backoff ? now + backoff : 0 });
      throw new Error(backoff ? 'PIN_LOCKED' : 'WRONG_PIN');
    }
  }

  async unlockWithRecoveryKey(formattedKey) {
    const record = this.record || readVaultRecord();
    if (!record?.wraps?.recovery) throw new Error('NO_RECOVERY');

    let canonical;
    try {
      canonical = formatRecoveryKey(parseRecoveryKey(formattedKey));
    } catch {
      throw new Error('INVALID_RECOVERY_KEY');
    }

    let vaultKey;
    try {
      vaultKey = await unwrapVaultKey(canonical, record.wraps.recovery);
    } catch {
      throw new Error('INVALID_RECOVERY_KEY');
    }

    const payload = await decryptPayload(vaultKey, record.vault);

    this.record = record;
    this.vaultKey = vaultKey;
    this.payload = normalizePayload(payload);
    this.unlocked = true;
    markSessionVerified();
    this.emit('unlocked');
    return this.payload;
  }

  lock() {
    if (this.vaultKey) zeroize(this.vaultKey);
    this.vaultKey = null;
    this.payload = null;
    this.unlocked = false;
    this.emit('locked');
  }

  /** Wipes the vault entirely. Irreversible. */
  destroy() {
    if (this.vaultKey) zeroize(this.vaultKey);
    this.vaultKey = null;
    this.payload = null;
    this.unlocked = false;
    this.record = null;
    deleteVault();
    clearSessionVerified();
    this.emit('destroyed');
  }

  /* --- persistence ----------------------------------------------------- */

  async persist() {
    if (!this.unlocked || !this.payload || !this.vaultKey) return false;

    const snapshot = structuredCloneSafe(this.payload);
    const vaultKeyCopy = this.vaultKey.slice();

    this._saveChain = this._saveChain.then(async () => {
      const vault = await encryptPayload(vaultKeyCopy, snapshot);
      const record = {
        ...this.record,
        v: VAULT_FORMAT,
        vault
      };
      const ok = writeVaultRecord(record);
      if (ok) {
        this.record = record;
        this._lastSavedAt = Date.now();
      }
      return ok;
    });

    try {
      return await this._saveChain;
    } catch (error) {
      console.error('Vault save failed', error);
      this.emit('save-error');
      return false;
    }
  }

  async saveSettings(partial) {
    if (!this.payload) return false;
    this.payload.settings = normalizeSettings({ ...this.payload.settings, ...partial });
    await this.persist();
    this.emit('settings');
    return true;
  }

  /* --- reads ----------------------------------------------------------- */

  get entries() {
    return this.payload?.entries ?? [];
  }

  get folders() {
    return this.payload?.folders ?? [];
  }

  get settings() {
    return this.payload?.settings ?? structuredCloneSafe(DEFAULT_SETTINGS);
  }

  findEntry(id) {
    return this.entries.find((entry) => entry.id === id) ?? null;
  }

  findFolder(id) {
    return this.folders.find((folder) => folder.id === id) ?? null;
  }

  folderName(id) {
    return this.findFolder(id)?.name ?? '';
  }

  allTags() {
    const counts = new Map();
    for (const entry of this.entries) {
      for (const tag of entry.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  counts() {
    const total = this.entries.length;
    const favorites = this.entries.filter((entry) => entry.favorite).length;
    const byFolder = new Map();
    for (const entry of this.entries) {
      if (entry.folderId) byFolder.set(entry.folderId, (byFolder.get(entry.folderId) ?? 0) + 1);
    }
    return { total, favorites, byFolder };
  }

  /* --- mutations ------------------------------------------------------- */

  _touch(entry, { passwordChanged = false, previousPassword = null } = {}) {
    const stamp = nowIso();
    entry.updatedAt = stamp;
    if (passwordChanged) {
      if (previousPassword) {
        entry.history = [
          { password: previousPassword, changedAt: entry.passwordUpdatedAt || stamp },
          ...(entry.history ?? [])
        ].slice(0, HISTORY_LIMIT);
      }
      entry.passwordUpdatedAt = stamp;
    }
    return entry;
  }

  async addEntry(input) {
    const entry = normalizeEntry({
      ...input,
      id: uid('e'),
      createdAt: nowIso(),
      updatedAt: nowIso(),
      passwordUpdatedAt: nowIso(),
      history: []
    });
    if (!entry) throw new Error('INVALID_ENTRY');

    this.payload.entries.unshift(entry);
    await this.persist();
    this.emit('entries');
    return entry;
  }

  async updateEntry(id, patch) {
    const index = this.entries.findIndex((entry) => entry.id === id);
    if (index === -1) throw new Error('NOT_FOUND');

    const current = this.entries[index];
    const passwordChanged = typeof patch.password === 'string' && patch.password !== current.password;
    const previousPassword = passwordChanged ? current.password : null;

    const merged = normalizeEntry({
      ...current,
      ...patch,
      id: current.id,
      createdAt: current.createdAt,
      history: current.history
    });

    if (!merged) throw new Error('INVALID_ENTRY');

    this._touch(merged, { passwordChanged, previousPassword });
    this.payload.entries[index] = merged;
    await this.persist();
    this.emit('entries');
    return merged;
  }

  async deleteEntry(id) {
    const index = this.entries.findIndex((entry) => entry.id === id);
    if (index === -1) throw new Error('NOT_FOUND');
    const [removed] = this.payload.entries.splice(index, 1);
    await this.persist();
    this.emit('entries');
    return removed;
  }

  /** Restores a deleted entry at its original position — used by undo. */
  async restoreEntry(entry, index = 0) {
    if (!entry) return null;
    const exists = this.entries.some((item) => item.id === entry.id);
    if (exists) return entry;
    const position = clamp(index, 0, this.entries.length);
    this.payload.entries.splice(position, 0, entry);
    await this.persist();
    this.emit('entries');
    return entry;
  }

  async duplicateEntry(id) {
    const source = this.findEntry(id);
    if (!source) throw new Error('NOT_FOUND');

    const copy = normalizeEntry({
      ...source,
      id: uid('e'),
      title: `${source.title} (copy)`,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      passwordUpdatedAt: nowIso(),
      history: []
    });

    const index = this.entries.findIndex((entry) => entry.id === id);
    this.payload.entries.splice(index + 1, 0, copy);
    await this.persist();
    this.emit('entries');
    return copy;
  }

  async toggleFavorite(id) {
    const entry = this.findEntry(id);
    if (!entry) throw new Error('NOT_FOUND');
    entry.favorite = !entry.favorite;
    entry.updatedAt = nowIso();
    await this.persist();
    this.emit('entries');
    return entry;
  }

  async moveEntry(id, folderId) {
    const entry = this.findEntry(id);
    if (!entry) throw new Error('NOT_FOUND');
    const folder = folderId ? this.findFolder(folderId) : null;
    entry.folderId = folder ? folder.id : null;
    entry.updatedAt = nowIso();
    await this.persist();
    this.emit('entries');
    return entry;
  }

  /* --- folders --------------------------------------------------------- */

  async addFolder(name, color) {
    const clean = String(name ?? '').trim().slice(0, 48);
    if (!clean) throw new Error('INVALID_FOLDER');
    const duplicate = this.folders.some(
      (folder) => folder.name.toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) throw new Error('DUPLICATE_FOLDER');

    const folder = {
      id: uid('f'),
      name: clean,
      color: color || FOLDER_COLORS[this.folders.length % FOLDER_COLORS.length],
      createdAt: nowIso()
    };
    this.payload.folders.push(folder);
    await this.persist();
    this.emit('folders');
    return folder;
  }

  async renameFolder(id, name) {
    const folder = this.findFolder(id);
    if (!folder) throw new Error('NOT_FOUND');
    const clean = String(name ?? '').trim().slice(0, 48);
    if (!clean) throw new Error('INVALID_FOLDER');
    folder.name = clean;
    await this.persist();
    this.emit('folders');
    return folder;
  }

  async recolorFolder(id, color) {
    const folder = this.findFolder(id);
    if (!folder) throw new Error('NOT_FOUND');
    folder.color = color;
    await this.persist();
    this.emit('folders');
    return folder;
  }

  async deleteFolder(id, { deleteEntries = false } = {}) {
    const index = this.folders.findIndex((folder) => folder.id === id);
    if (index === -1) throw new Error('NOT_FOUND');

    const [removed] = this.payload.folders.splice(index, 1);
    const affected = this.entries.filter((entry) => entry.folderId === id);

    if (deleteEntries) {
      this.payload.entries = this.entries.filter((entry) => entry.folderId !== id);
    } else {
      for (const entry of affected) {
        entry.folderId = null;
        entry.updatedAt = nowIso();
      }
    }

    await this.persist();
    this.emit('folders');
    this.emit('entries');
    return { folder: removed, affected: affected.length };
  }

  /* --- bulk ------------------------------------------------------------ */

  async addEntries(list) {
    const added = [];
    for (const raw of list) {
      const entry = normalizeEntry({ ...raw, id: uid('e'), createdAt: nowIso(), updatedAt: nowIso() });
      if (entry) {
        const exists = this.entries.some(
          (existing) => existing.title.toLowerCase() === entry.title.toLowerCase() &&
            existing.username === entry.username &&
            existing.password === entry.password
        );
        if (!exists) {
          this.payload.entries.push(entry);
          added.push(entry);
        }
      }
    }
    if (added.length) {
      await this.persist();
      this.emit('entries');
    }
    return added;
  }

  async replaceAll(entries, folders = []) {
    this.payload.entries = entries.map(normalizeEntry).filter(Boolean);
    this.payload.folders = folders.map(normalizeFolder).filter(Boolean);
    await this.persist();
    this.emit('entries');
    this.emit('folders');
    return this.payload;
  }

  /* --- key management -------------------------------------------------- */

  async changeMasterPassword(currentPassword, nextPassword) {
    if (!this.record) throw new Error('NO_VAULT');
    const vaultKey = await unwrapVaultKey(currentPassword, this.record.wraps.master);

    const wrapped = await wrapVaultKey(nextPassword, vaultKey, DEFAULT_ITERATIONS);
    this.record = { ...this.record, wraps: { ...this.record.wraps, master: wrapped } };
    if (!writeVaultRecord(this.record)) throw new Error('STORAGE_FAILED');
    zeroize(vaultKey);
    this.emit('security');
    return true;
  }

  async setPin(pin) {
    if (!this.record || !this.unlocked || !this.vaultKey) throw new Error('LOCKED');
    const wrapped = await wrapVaultKey(pin, this.vaultKey, DEFAULT_ITERATIONS);
    this.record = {
      ...this.record,
      wraps: { ...this.record.wraps, pin: { ...wrapped, digits: pin.length, createdAt: nowIso() } }
    };
    if (!writeVaultRecord(this.record)) throw new Error('STORAGE_FAILED');
    writePinGuard({ attempts: 0, lockedUntil: 0 });
    this.emit('security');
    return true;
  }

  async removePin() {
    if (!this.record) throw new Error('NO_VAULT');
    const wraps = { ...this.record.wraps };
    delete wraps.pin;
    this.record = { ...this.record, wraps };
    if (!writeVaultRecord(this.record)) throw new Error('STORAGE_FAILED');
    writePinGuard({ attempts: 0, lockedUntil: 0 });
    this.emit('security');
    return true;
  }

  hasPin() {
    return Boolean(this.record?.wraps?.pin);
  }

  hasRecovery() {
    return Boolean(this.record?.wraps?.recovery);
  }

  async rotateRecoveryKey() {
    if (!this.record || !this.unlocked || !this.vaultKey) throw new Error('LOCKED');
    const recovery = generateRecoveryKey();
    const wrapped = await wrapVaultKey(recovery.formatted, this.vaultKey, DEFAULT_ITERATIONS);
    this.record = { ...this.record, wraps: { ...this.record.wraps, recovery: wrapped } };
    if (!writeVaultRecord(this.record)) throw new Error('STORAGE_FAILED');
    this.emit('security');
    return recovery.formatted;
  }

  /* --- import ---------------------------------------------------------- */

  async mergeImport(entries, folders, { strategy = 'skip' } = {}) {
    const result = { added: 0, updated: 0, skipped: 0 };

    for (const folder of folders) {
      const existing = this.findFolder(folder.id);
      if (!existing) this.payload.folders.push(folder);
    }

    for (const entry of entries) {
      const match = this.entries.find(
        (item) =>
          item.id === entry.id ||
          (item.title.toLowerCase() === entry.title.toLowerCase() &&
            (item.username || '') === (entry.username || ''))
      );

      if (!match) {
        this.payload.entries.push(entry);
        result.added += 1;
      } else if (strategy === 'overwrite') {
        Object.assign(match, entry, { id: match.id });
        match.updatedAt = nowIso();
        result.updated += 1;
      } else if (strategy === 'duplicate') {
        this.payload.entries.push({ ...entry, id: uid('e'), title: `${entry.title} (imported)` });
        result.added += 1;
      } else {
        result.skipped += 1;
      }
    }

    await this.persist();
    this.emit('entries');
    this.emit('folders');
    return result;
  }

  /* --- idle lock ------------------------------------------------------- */

  startIdleWatch(onExpire) {
    this.stopIdleWatch();
    const minutes = this.settings.autoLockMinutes;
    if (!minutes) return;

    let timer = 0;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(onExpire, minutes * 60000);
    };

    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    for (const name of events) document.addEventListener(name, reset, { passive: true });
    reset();

    this._idleTimer = () => {
      clearTimeout(timer);
      for (const name of events) document.removeEventListener(name, reset);
    };
  }

  stopIdleWatch() {
    if (typeof this._idleTimer === 'function') {
      this._idleTimer();
      this._idleTimer = 0;
    }
  }
}
