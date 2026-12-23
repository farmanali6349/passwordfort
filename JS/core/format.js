const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ENTITIES[ch]);
}

export function uid(prefix = '') {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) out += byte.toString(36).padStart(2, '0');
  return prefix ? `${prefix}_${out}` : out;
}

export function nowIso() {
  return new Date().toISOString();
}

const RELATIVE_UNITS = [
  ['year', 31536000000],
  ['month', 2592000000],
  ['week', 604800000],
  ['day', 86400000],
  ['hour', 3600000],
  ['minute', 60000],
  ['second', 1000]
];

const rtf = typeof Intl !== 'undefined' && Intl.RelativeTimeFormat
  ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  : null;

export function relativeTime(iso, reference = Date.now()) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 'unknown';
  const diff = then - reference;
  const abs = Math.abs(diff);

  if (abs < 45000) return 'just now';

  for (const [unit, ms] of RELATIVE_UNITS) {
    if (abs >= ms || unit === 'second') {
      const value = Math.round(diff / ms);
      if (rtf) return rtf.format(value, unit);
      return value < 0 ? `${Math.abs(value)} ${unit}s ago` : `in ${value} ${unit}s`;
    }
  }
  return 'just now';
}

export function shortDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function ageInDays(iso, reference = Date.now()) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, Math.floor((reference - then) / 86400000));
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

export function hostnameOf(url) {
  if (!url) return '';
  const raw = String(url).trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw.includes('://') ? raw : `https://${raw}`);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return raw.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  }
}

export function normalizeUrl(url) {
  const raw = String(url ?? '').trim();
  if (!raw) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return raw;
  if (/^mailto:/i.test(raw)) return raw;
  return `https://${raw}`;
}

export function initialsOf(title) {
  const clean = String(title ?? '').trim();
  if (!clean) return '?';
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function tintFor(seed) {
  let hash = 0;
  const text = String(seed ?? '');
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  return hash;
}

export function maskSecret(secret, max = 32) {
  const length = Math.min(String(secret ?? '').length || 8, max);
  return '•'.repeat(length);
}

export function pluralize(count, singular, plural) {
  return count === 1 ? singular : plural ?? `${singular}s`;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function debounce(fn, wait = 120) {
  let timer = 0;
  const debounced = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  debounced.cancel = () => clearTimeout(timer);
  return debounced;
}

export function highlightRanges(text, query) {
  const source = String(text ?? '');
  const needle = String(query ?? '').trim();
  if (!needle) return [{ text: source, match: false }];

  const lower = source.toLowerCase();
  const target = needle.toLowerCase();
  const ranges = [];
  let cursor = 0;

  while (cursor < lower.length) {
    const found = lower.indexOf(target, cursor);
    if (found === -1) break;
    if (found > cursor) ranges.push({ text: source.slice(cursor, found), match: false });
    ranges.push({ text: source.slice(found, found + target.length), match: true });
    cursor = found + target.length;
  }

  if (cursor < source.length) ranges.push({ text: source.slice(cursor), match: false });
  return ranges.length ? ranges : [{ text: source, match: false }];
}

export function scoreFuzzy(haystack, needle) {
  const text = String(haystack ?? '').toLowerCase();
  const query = String(needle ?? '').trim().toLowerCase();
  if (!query) return 1;

  const direct = text.indexOf(query);
  if (direct === 0) return 1;
  if (direct > 0) return 0.9 - direct / (text.length * 10);

  let index = 0;
  let gaps = 0;
  for (const char of query) {
    const found = text.indexOf(char, index);
    if (found === -1) return 0;
    gaps += found - index;
    index = found + 1;
  }
  return Math.max(0.1, 0.6 - gaps / (text.length * 4));
}

export function downloadBlob(filename, content, type = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function timestampSlug() {
  const date = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}
