import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateRandom,
  generatePassphrase,
  generatePin,
  buildPools,
  entropyBits,
  validateRandomOptions,
  strengthLabel,
  meterSegments,
  passphraseEntropy,
  DEFAULT_RANDOM_OPTIONS
} from '../JS/core/generator.js';
import { WORDS, WORDLIST_SIZE } from '../JS/core/wordlist.js';

test('wordlist ships 1296 unique EFF words', () => {
  assert.equal(WORDLIST_SIZE, 1296);
  assert.equal(new Set(WORDS).size, 1296);
  assert.ok(WORDS.every((word) => /^[a-z-]+$/.test(word)));
});

test('generated passwords respect the requested length', () => {
  for (const length of [4, 8, 16, 32, 64, 128]) {
    const password = generateRandom({ ...DEFAULT_RANDOM_OPTIONS, length });
    assert.equal(password.length, length);
  }
});

test('every enabled character class appears when requireEach is on', () => {
  for (let run = 0; run < 40; run += 1) {
    const password = generateRandom({ ...DEFAULT_RANDOM_OPTIONS, length: 12, requireEach: true });
    assert.match(password, /[a-z]/, 'missing lowercase');
    assert.match(password, /[A-Z]/, 'missing uppercase');
    assert.match(password, /[0-9]/, 'missing digit');
    assert.match(password, /[^a-zA-Z0-9]/, 'missing symbol');
  }
});

test('disabled classes never appear', () => {
  const options = { ...DEFAULT_RANDOM_OPTIONS, length: 40, upper: false, symbols: false };
  for (let run = 0; run < 20; run += 1) {
    const password = generateRandom(options);
    assert.doesNotMatch(password, /[A-Z]/);
    assert.doesNotMatch(password, /[^a-z0-9]/);
  }
});

test('excludeAmbiguous removes the lookalike characters', () => {
  const ambiguous = new Set('O0oIl1|'.split(''));
  for (let run = 0; run < 30; run += 1) {
    const password = generateRandom({ ...DEFAULT_RANDOM_OPTIONS, length: 60, excludeAmbiguous: true });
    for (const char of password) {
      assert.equal(ambiguous.has(char), false, `leaked ambiguous character ${char}`);
    }
  }
});

test('excludeChars is honoured', () => {
  const password = generateRandom({
    ...DEFAULT_RANDOM_OPTIONS,
    length: 60,
    excludeAmbiguous: false,
    excludeChars: 'aeiou'
  });
  assert.doesNotMatch(password, /[aeiou]/);
});

test('custom symbol set replaces the default symbols', () => {
  const password = generateRandom({
    ...DEFAULT_RANDOM_OPTIONS,
    length: 24,
    lower: false,
    upper: false,
    digits: false,
    symbols: true,
    customSymbols: '*.',
    excludeAmbiguous: false
  });
  assert.match(password, /^[*.]+$/);
});

test('noRepeat produces distinct characters', () => {
  for (let run = 0; run < 20; run += 1) {
    const password = generateRandom({
      ...DEFAULT_RANDOM_OPTIONS,
      length: 20,
      noRepeat: true
    });
    assert.equal(new Set(password).size, password.length);
  }
});

test('noSequential avoids three-step runs', () => {
  for (let run = 0; run < 30; run += 1) {
    const password = generateRandom({
      ...DEFAULT_RANDOM_OPTIONS,
      length: 20,
      noSequential: true
    });
    for (let i = 2; i < password.length; i += 1) {
      const a = password.charCodeAt(i - 2);
      const b = password.charCodeAt(i - 1);
      const c = password.charCodeAt(i);
      assert.equal(b - a === 1 && c - b === 1, false, `ascending run in ${password}`);
      assert.equal(a - b === 1 && b - c === 1, false, `descending run in ${password}`);
    }
  }
});

test('invalid configurations are rejected with a readable message', () => {
  assert.throws(
    () => generateRandom({ ...DEFAULT_RANDOM_OPTIONS, lower: false, upper: false, digits: false, symbols: false }),
    /at least one character set/
  );

  assert.throws(() => generateRandom({ ...DEFAULT_RANDOM_OPTIONS, length: 3 }), /4 characters/);
  assert.throws(() => generateRandom({ ...DEFAULT_RANDOM_OPTIONS, length: 200 }), /128/);
});

test('requireEach refuses a length shorter than the pool count', () => {
  const result = validateRandomOptions({ ...DEFAULT_RANDOM_OPTIONS, length: 3 });
  assert.ok(result.errors.length > 0);
});

test('entropy grows with length and with alphabet size', () => {
  const short = entropyBits({ ...DEFAULT_RANDOM_OPTIONS, length: 10 });
  const long = entropyBits({ ...DEFAULT_RANDOM_OPTIONS, length: 20 });
  assert.ok(long > short);

  const narrow = entropyBits({ ...DEFAULT_RANDOM_OPTIONS, length: 20, upper: false, symbols: false, digits: false });
  assert.ok(entropyBits({ ...DEFAULT_RANDOM_OPTIONS, length: 20 }) > narrow);
});

test('passphrases use the requested word count and separator', () => {
  const phrase = generatePassphrase(WORDS, {
    words: 5,
    separator: '-',
    capitalize: false,
    appendNumber: false,
    appendSymbol: false
  });

  const parts = phrase.split('-');
  assert.equal(parts.length, 5);
  for (const word of parts) assert.ok(WORDS.includes(word), `${word} is not in the wordlist`);
});

test('passphrase capitalization and suffixes are applied', () => {
  const phrase = generatePassphrase(WORDS, {
    words: 4,
    separator: '_',
    capitalize: true,
    appendNumber: true,
    appendSymbol: true
  });

  const parts = phrase.split('_');
  assert.equal(parts.length, 6);
  assert.match(parts[0], /^[A-Z]/);
  assert.match(parts[4], /^\d{2}$/);
  assert.match(parts[5], /^[^a-zA-Z0-9]$/);
});

test('passphrase rejects impossible settings', () => {
  assert.throws(() => generatePassphrase(WORDS, { words: 2 }), /3 and 12/);
  assert.throws(() => generatePassphrase(WORDS, { words: 20 }), /3 and 12/);
  assert.throws(() => generatePassphrase([], { words: 5 }), /unavailable/i);
  assert.throws(
    () => generatePassphrase(WORDS, { words: 5, maxWordLength: 2 }),
    /few words/i
  );
});

test('passphrase entropy matches the word count', () => {
  assert.equal(passphraseEntropy(5, 1296), Math.round(5 * Math.log2(1296)));
});

test('PIN length is exact and stays numeric', () => {
  for (const length of [3, 4, 6, 8, 12]) {
    const pin = generatePin({ length, avoidRepeats: false, avoidSequences: false });
    assert.equal(pin.length, length);
    assert.match(pin, /^\d+$/);
  }
});

test('PIN constraints are respected', () => {
  for (let run = 0; run < 40; run += 1) {
    const pin = generatePin({ length: 6, avoidRepeats: true, avoidSequences: true });
    for (let i = 1; i < pin.length; i += 1) {
      assert.notEqual(pin[i], pin[i - 1], `repeated digit in ${pin}`);
    }
    for (let i = 2; i < pin.length; i += 1) {
      const a = Number(pin[i - 2]);
      const b = Number(pin[i - 1]);
      const c = Number(pin[i]);
      assert.equal(b - a === 1 && c - b === 1, false, `ascending run in ${pin}`);
    }
  }
});

test('PIN rejects out-of-range lengths', () => {
  assert.throws(() => generatePin({ length: 2 }), /3 and 12/);
  assert.throws(() => generatePin({ length: 13 }), /3 and 12/);
});

test('strength labels map to sensible bands', () => {
  assert.equal(strengthLabel(20).level, 'weak');
  assert.equal(strengthLabel(50).level, 'fair');
  assert.equal(strengthLabel(80).level, 'good');
  assert.equal(strengthLabel(120).level, 'strong');
});

test('meter fills monotonically with entropy', () => {
  const countOn = (bits) => meterSegments(bits).filter(Boolean).length;
  assert.ok(countOn(30) <= countOn(70));
  assert.ok(countOn(70) <= countOn(110));
  assert.ok(countOn(110) <= countOn(140));
});

test('buildPools drops sets that are entirely excluded', () => {
  const pools = buildPools({
    ...DEFAULT_RANDOM_OPTIONS,
    digits: true,
    lower: false,
    upper: false,
    symbols: false,
    excludeChars: '0123456789'
  });
  assert.equal(pools.length, 0);
});
