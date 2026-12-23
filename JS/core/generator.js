import { randomInt, shuffle, randomBytes } from './crypto.js';

export const CHARACTER_SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()_+-=[]{};:,.<>/?~'
};

export const AMBIGUOUS = 'O0oIl1|`\'"{}[]()/\\';

export const DEFAULT_RANDOM_OPTIONS = Object.freeze({
  length: 20,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  customSymbols: '',
  excludeAmbiguous: true,
  excludeChars: '',
  requireEach: true,
  noRepeat: false,
  noSequential: false
});

export const DEFAULT_PASSPHRASE_OPTIONS = Object.freeze({
  words: 5,
  separator: '-',
  capitalize: true,
  appendNumber: true,
  appendSymbol: false,
  maxWordLength: 0
});

export const DEFAULT_PIN_OPTIONS = Object.freeze({
  length: 6,
  avoidRepeats: true,
  avoidSequences: true
});

export const SEPARATORS = [
  { value: '-', label: 'Hyphen' },
  { value: '_', label: 'Underscore' },
  { value: '.', label: 'Period' },
  { value: ' ', label: 'Space' },
  { value: '+', label: 'Plus' }
];

function uniq(text) {
  return Array.from(new Set(text.split(''))).join('');
}

export function buildPools(options) {
  const excluded = new Set(options.excludeChars ? options.excludeChars.split('') : []);
  if (options.excludeAmbiguous) {
    for (const char of AMBIGUOUS) excluded.add(char);
  }

  const strip = (set) =>
    Array.from(set)
      .filter((char) => !excluded.has(char))
      .join('');

  const pools = [];
  if (options.lower) pools.push({ key: 'lower', chars: strip(CHARACTER_SETS.lower) });
  if (options.upper) pools.push({ key: 'upper', chars: strip(CHARACTER_SETS.upper) });
  if (options.digits) pools.push({ key: 'digits', chars: strip(CHARACTER_SETS.digits) });
  if (options.symbols) {
    const base = options.customSymbols ? uniq(options.customSymbols) : CHARACTER_SETS.symbols;
    pools.push({ key: 'symbols', chars: strip(base) });
  }

  return pools.filter((pool) => pool.chars.length > 0);
}

export function validateRandomOptions(options) {
  const errors = [];
  const pools = buildPools(options);

  if (pools.length === 0) errors.push('Turn on at least one character set.');

  const alphabetSize = pools.reduce((sum, pool) => sum + pool.chars.length, 0);
  const length = Number(options.length) || 0;

  if (length < 4) errors.push('Use at least 4 characters.');
  if (length > 128) errors.push('Keep the length at 128 or below.');

  if (options.requireEach && pools.length > 0 && length < pools.length) {
    errors.push(`Length must be at least ${pools.length} to include every selected set.`);
  }

  if (options.noRepeat && length > alphabetSize) {
    errors.push(`Without repeats you can go up to ${alphabetSize} characters for this alphabet.`);
  }

  return { errors, pools, alphabetSize };
}

export function entropyBits(options, pools = buildPools(options)) {
  const alphabetSize = pools.reduce((sum, pool) => sum + pool.chars.length, 0);
  if (alphabetSize < 2) return 0;
  return Math.round((Number(options.length) || 0) * Math.log2(alphabetSize));
}

function hasRun(text) {
  for (let i = 2; i < text.length; i += 1) {
    const a = text.charCodeAt(i - 2);
    const b = text.charCodeAt(i - 1);
    const c = text.charCodeAt(i);
    if (b - a === 1 && c - b === 1) return true;
    if (a - b === 1 && b - c === 1) return true;
  }
  return false;
}

export function generateRandom(options = DEFAULT_RANDOM_OPTIONS) {
  const config = { ...DEFAULT_RANDOM_OPTIONS, ...options };
  const { errors, pools } = validateRandomOptions(config);
  if (errors.length) throw new Error(errors[0]);

  const length = Number(config.length);
  const alphabet = pools.map((pool) => pool.chars).join('');
  const chars = [];

  if (config.requireEach) {
    for (const pool of pools) chars.push(pool.chars[randomInt(pool.chars.length)]);
  }

  if (config.noRepeat) {
    let pool = alphabet;
    for (const char of chars) pool = pool.replace(char, '');
    while (chars.length < length) {
      const index = randomInt(pool.length);
      chars.push(pool[index]);
      pool = pool.slice(0, index) + pool.slice(index + 1);
    }
    return shuffle(chars).join('');
  }

  while (chars.length < length) {
    chars.push(alphabet[randomInt(alphabet.length)]);
  }

  let result = shuffle(chars).join('');

  if (config.noSequential && hasRun(result)) {
    for (let attempt = 0; attempt < 12 && hasRun(result); attempt += 1) {
      result = generateRandom({ ...config, noSequential: false });
      if (!hasRun(result)) break;
    }
  }

  return result;
}

export function passphraseEntropy(words, listSize = 7776) {
  if (!Number.isFinite(words) || words <= 0) return 0;
  return Math.round(words * Math.log2(listSize));
}

export function generatePassphrase(wordlist, options = DEFAULT_PASSPHRASE_OPTIONS) {
  const config = { ...DEFAULT_PASSPHRASE_OPTIONS, ...options };
  const words = Number(config.words);

  if (!Array.isArray(wordlist) || wordlist.length < 64) {
    throw new Error('Wordlist is unavailable.');
  }
  if (!Number.isInteger(words) || words < 3 || words > 12) {
    throw new Error('Choose between 3 and 12 words.');
  }

  const pool = config.maxWordLength > 0
    ? wordlist.filter((word) => word.length <= config.maxWordLength)
    : wordlist;

  if (pool.length < 16) throw new Error('Too few words match that maximum length.');

  const picked = [];
  let guard = 0;
  while (picked.length < words && guard < words * 40) {
    const candidate = pool[randomInt(pool.length)];
    guard += 1;
    if (picked.includes(candidate)) continue;
    picked.push(candidate);
  }
  while (picked.length < words) picked.push(pool[randomInt(pool.length)]);

  const shaped = picked.map((word) =>
    config.capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word
  );

  if (config.appendNumber) shaped.push(String(randomInt(90) + 10));

  if (config.appendSymbol) {
    // Never append the separator itself, or the phrase becomes ambiguous to parse.
    const symbolPool = CHARACTER_SETS.symbols.replace(config.separator ?? '', '') || '!';
    shaped.push(symbolPool[randomInt(symbolPool.length)]);
  }

  const spaceSeparated = config.separator === ' ';
  const joiner = spaceSeparated ? ' ' : config.separator ?? '-';
  return shaped.join(joiner);
}

export function generatePin(options = DEFAULT_PIN_OPTIONS) {
  const config = { ...DEFAULT_PIN_OPTIONS, ...options };
  const length = Number(config.length);

  if (!Number.isInteger(length) || length < 3 || length > 12) {
    throw new Error('PIN length must be between 3 and 12 digits.');
  }

  const digits = [];
  let previous = -1;
  let guard = 0;

  while (digits.length < length && guard < length * 60) {
    guard += 1;
    const next = randomInt(10);

    if (config.avoidRepeats && next === previous) continue;

    if (config.avoidSequences && digits.length >= 2) {
      const a = digits[digits.length - 2];
      const b = digits[digits.length - 1];
      if (b - a === 1 && next - b === 1) continue;
      if (a - b === 1 && b - next === 1) continue;
    }

    if (config.avoidRepeats && digits.includes(next) && length <= 10) continue;

    digits.push(next);
    previous = next;
  }

  while (digits.length < length) digits.push(randomInt(10));
  return digits.join('');
}

export function strengthLabel(bits) {
  if (bits < 40) return { level: 'weak', label: 'Weak' };
  if (bits < 64) return { level: 'fair', label: 'Fair' };
  if (bits < 96) return { level: 'good', label: 'Good' };
  return { level: 'strong', label: 'Strong' };
}

export function meterSegments(bits, total = 4) {
  const filled = Math.min(total, Math.max(1, Math.ceil((bits / 128) * total)));
  return Array.from({ length: total }, (_, index) => index < filled);
}

/** Self-test used by the test suite and by a debug assertion at boot. */
export function randomBytesHex(length = 8) {
  return Array.from(randomBytes(length))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
