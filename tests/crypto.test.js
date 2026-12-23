import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateVaultKey,
  wrapVaultKey,
  unwrapVaultKey,
  encryptPayload,
  decryptPayload,
  generateRecoveryKey,
  parseRecoveryKey,
  formatRecoveryKey,
  base32Encode,
  base32Decode,
  randomInt,
  shuffle,
  zeroize,
  toBase64,
  fromBase64
} from '../JS/core/crypto.js';

const ITERATIONS = 100000; // keep tests fast; production default is 600_000

test('base64 round-trips arbitrary bytes', () => {
  const bytes = new Uint8Array(256);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = i;

  const restored = fromBase64(toBase64(bytes));
  assert.deepEqual(Array.from(restored), Array.from(bytes));
});

test('base32 round-trips and ignores formatting', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  const encoded = base32Encode(bytes);
  assert.deepEqual(Array.from(base32Decode(encoded)), Array.from(bytes));
  assert.deepEqual(Array.from(base32Decode(encoded.toLowerCase())), Array.from(bytes));
});

test('vault key wraps and unwraps with the right password', async () => {
  const vaultKey = generateVaultKey();
  const wrapped = await wrapVaultKey('correct horse battery staple', vaultKey, ITERATIONS);

  assert.equal(wrapped.algo, 'PBKDF2-SHA256');
  assert.equal(wrapped.iters, ITERATIONS);
  assert.ok(wrapped.salt && wrapped.iv && wrapped.ct);

  const recovered = await unwrapVaultKey('correct horse battery staple', wrapped);
  assert.deepEqual(Array.from(recovered), Array.from(vaultKey));
});

test('wrong password fails the GCM tag instead of returning garbage', async () => {
  const vaultKey = generateVaultKey();
  const wrapped = await wrapVaultKey('right-password', vaultKey, ITERATIONS);

  await assert.rejects(
    () => unwrapVaultKey('wrong-password', wrapped),
    /WRONG_PASSWORD/
  );
});

test('re-wrapping keeps the same vault ciphertext readable', async () => {
  const vaultKey = generateVaultKey();
  const payload = { entries: [{ id: 'a', title: 'Mail', password: 'p@ss' }], folders: [] };

  const envelope = await encryptPayload(vaultKey, payload);
  const first = await wrapVaultKey('old-password', vaultKey, ITERATIONS);
  const second = await wrapVaultKey('new-password', vaultKey, ITERATIONS);

  await assert.rejects(() => unwrapVaultKey('old-password', second), /WRONG_PASSWORD/);

  const keyFromSecond = await unwrapVaultKey('new-password', second);
  const restored = await decryptPayload(keyFromSecond, envelope);

  assert.deepEqual(restored, payload);
  assert.equal(first.ct === second.ct, false);
});

test('payload encryption uses a fresh IV every time', async () => {
  const vaultKey = generateVaultKey();
  const payload = { hello: 'world' };

  const a = await encryptPayload(vaultKey, payload);
  const b = await encryptPayload(vaultKey, payload);

  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ct, b.ct);
  assert.deepEqual(await decryptPayload(vaultKey, a), payload);
  assert.deepEqual(await decryptPayload(vaultKey, b), payload);
});

test('tampered ciphertext cannot be decrypted', async () => {
  const vaultKey = generateVaultKey();
  const envelope = await encryptPayload(vaultKey, { secret: 'value' });

  const bytes = fromBase64(envelope.ct);
  bytes[bytes.length - 2] ^= 0xff;

  await assert.rejects(
    () => decryptPayload(vaultKey, { iv: envelope.iv, ct: toBase64(bytes) }),
    /CORRUPT_VAULT/
  );
});

test('decrypting with a different key fails cleanly', async () => {
  const envelope = await encryptPayload(generateVaultKey(), { a: 1 });
  await assert.rejects(() => decryptPayload(generateVaultKey(), envelope), /CORRUPT_VAULT/);
});

test('recovery keys format, parse and re-format to the same value', () => {
  const { raw, formatted } = generateRecoveryKey();

  assert.match(formatted, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){7}$/);

  const parsed = parseRecoveryKey(formatted);
  assert.deepEqual(Array.from(parsed), Array.from(raw));
  assert.equal(formatRecoveryKey(parsed), formatted);

  const sloppy = formatted.toLowerCase().replace(/-/g, ' ');
  assert.equal(formatRecoveryKey(parseRecoveryKey(sloppy)), formatted);
});

test('a truncated recovery key is rejected', () => {
  assert.throws(() => parseRecoveryKey('ABCD-EFGH'), /INVALID_RECOVERY_KEY/);
});

test('randomInt stays inside range and covers it', () => {
  const seen = new Set();
  for (let i = 0; i < 4000; i += 1) {
    const value = randomInt(6);
    assert.ok(value >= 0 && value < 6);
    seen.add(value);
  }
  assert.equal(seen.size, 6);
});

test('randomInt rejects nonsense ranges', () => {
  assert.throws(() => randomInt(0), RangeError);
  assert.throws(() => randomInt(-3), RangeError);
  assert.throws(() => randomInt(2 ** 33), RangeError);
  assert.equal(randomInt(1), 0);
});

test('shuffle preserves contents and does not mutate the source', () => {
  const source = Array.from({ length: 40 }, (_, index) => index);
  const copy = source.slice();
  const shuffled = shuffle(source);

  assert.deepEqual(source, copy, 'source array must not be mutated');
  assert.notDeepEqual(shuffled, source, 'a 40-item shuffle should not keep order');
  assert.deepEqual(shuffled.slice().sort((a, b) => a - b), source);
});

test('zeroize clears the buffer', () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  zeroize(bytes);
  assert.deepEqual(Array.from(bytes), [0, 0, 0, 0]);
});
