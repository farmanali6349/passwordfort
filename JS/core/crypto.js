/**
 * Password Fort — cryptography
 *
 * Model:
 *   vaultKey  : 32 random bytes, never derived from anything the user types.
 *   master KEK: PBKDF2-SHA256(masterPassword, salt) -> AES-GCM key that wraps vaultKey.
 *   vault     : AES-256-GCM(vaultKey, JSON payload), fresh IV on every write.
 *
 * Changing the master password, setting a PIN, or rotating the recovery key
 * only re-wraps the same vaultKey. The vault ciphertext is never re-encrypted,
 * so a re-wrap cannot corrupt entries or leak plaintext across generations.
 *
 * A wrong password fails the GCM authentication tag during unwrap. No separate
 * verifier blob is stored, so there is nothing extra to attack.
 */

export const KDF_ALGO = 'PBKDF2-SHA256';
export const DEFAULT_ITERATIONS = 600000;
export const MIN_ITERATIONS = 100000;
export const VAULT_FORMAT = 2;

const enc = new TextEncoder();
const dec = new TextDecoder();

const subtle = globalThis.crypto?.subtle ?? null;

export function isCryptoAvailable() {
  return Boolean(subtle && globalThis.crypto?.getRandomValues);
}

/* -------------------------------------------------------------------------
   Randomness
   ------------------------------------------------------------------------- */

export function randomBytes(length) {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function zeroize(buffer) {
  if (buffer instanceof Uint8Array || buffer instanceof Uint16Array || buffer instanceof Uint32Array) {
    buffer.fill(0);
  }
}

/** Uniform integer in [0, max) — rejects samples that would bias the result. */
export function randomInt(max) {
  if (!Number.isInteger(max) || max <= 0 || max > 4294967296) {
    throw new RangeError('randomInt max must be an integer between 1 and 2^32');
  }
  if (max === 1) return 0;

  const limit = Math.floor(4294967296 / max) * max;
  const view = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(view);
  } while (view[0] >= limit);

  return view[0] % max;
}

/** Fisher–Yates driven by the CSPRNG. */
export function shuffle(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* -------------------------------------------------------------------------
   Encoding
   ------------------------------------------------------------------------- */

export function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(value) {
  const binary = atob(String(value ?? ''));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  const clean = String(text ?? '').toUpperCase().replace(/[^A-Z2-9]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];

  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/* -------------------------------------------------------------------------
   Key derivation + wrapping
   ------------------------------------------------------------------------- */

async function deriveKek(password, salt, iterations) {
  if (!isCryptoAvailable()) throw new Error('Web Crypto is unavailable in this context.');
  const material = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt']
  );
}

async function importVaultKey(rawBytes) {
  return subtle.importKey('raw', rawBytes, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt'
  ]);
}

export function generateVaultKey() {
  return randomBytes(32);
}

/**
 * Wraps the raw vault key with a password-derived key.
 * Returns a serialisable descriptor safe to store next to the ciphertext.
 */
export async function wrapVaultKey(password, vaultKeyBytes, iterations = DEFAULT_ITERATIONS) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = await deriveKek(password, salt, iterations);
  const wrapped = await subtle.encrypt({ name: 'AES-GCM', iv }, kek, vaultKeyBytes);

  return {
    algo: KDF_ALGO,
    iters: iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ct: toBase64(new Uint8Array(wrapped))
  };
}

/**
 * Attempts to unwrap the vault key. Throws `WRONG_PASSWORD` when the GCM tag
 * fails, so callers can distinguish a bad secret from a corrupted record.
 */
export async function unwrapVaultKey(password, descriptor) {
  if (!descriptor || !descriptor.ct || !descriptor.salt || !descriptor.iv) {
    throw new Error('WRONG_PASSWORD');
  }

  const iterations = Number(descriptor.iters) || DEFAULT_ITERATIONS;
  if (iterations < MIN_ITERATIONS) throw new Error('UNSUPPORTED_KDF');

  const salt = fromBase64(descriptor.salt);
  const iv = fromBase64(descriptor.iv);
  const ciphertext = fromBase64(descriptor.ct);

  const kek = await deriveKek(password, salt, iterations);
  try {
    const raw = await subtle.decrypt({ name: 'AES-GCM', iv }, kek, ciphertext);
    return new Uint8Array(raw);
  } catch {
    throw new Error('WRONG_PASSWORD');
  }
}

/* -------------------------------------------------------------------------
   Vault payload encryption
   ------------------------------------------------------------------------- */

export async function encryptPayload(vaultKeyBytes, payload) {
  const key = await importVaultKey(vaultKeyBytes);
  const iv = randomBytes(12);
  const plaintext = enc.encode(JSON.stringify(payload));
  const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  zeroize(plaintext);
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ciphertext)) };
}

export async function decryptPayload(vaultKeyBytes, envelope) {
  if (!envelope || !envelope.iv || !envelope.ct) throw new Error('CORRUPT_VAULT');
  const key = await importVaultKey(vaultKeyBytes);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ct);

  let plaintext;
  try {
    plaintext = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('CORRUPT_VAULT');
  }

  try {
    return JSON.parse(dec.decode(plaintext));
  } catch {
    throw new Error('CORRUPT_VAULT');
  } finally {
    zeroize(new Uint8Array(plaintext));
  }
}

/* -------------------------------------------------------------------------
   Recovery key — 20 random bytes, base32, grouped for transcription
   ------------------------------------------------------------------------- */

export function generateRecoveryKey() {
  const raw = randomBytes(20);
  return { raw, formatted: formatRecoveryKey(raw) };
}

export function formatRecoveryKey(rawBytes) {
  const encoded = base32Encode(rawBytes);
  return encoded.match(/.{1,4}/g)?.join('-') ?? encoded;
}

export function parseRecoveryKey(text) {
  const bytes = base32Decode(text);
  if (bytes.length !== 20) throw new Error('INVALID_RECOVERY_KEY');
  return bytes;
}

/* -------------------------------------------------------------------------
   Misc helpers
   ------------------------------------------------------------------------- */

export async function sha256Hex(text) {
  const digest = await subtle.digest('SHA-256', enc.encode(String(text)));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Cheap, non-constant-time fingerprint used only for display. */
export function fingerprint(vaultId) {
  return String(vaultId ?? '').slice(0, 8).toUpperCase();
}
