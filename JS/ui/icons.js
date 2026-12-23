/**
 * Password Fort — icon set
 *
 * Inline SVG only. No icon font, no CDN request, no external asset from a
 * credential screen. Every icon is a 24x24 stroke path that inherits
 * `currentColor`.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  /* --- navigation & shell --------------------------------------------- */
  shield:
    'M12 3 5 6v5.5c0 4.3 2.9 7.9 7 9.5 4.1-1.6 7-5.2 7-9.5V6l-7-3Z',
  keyhole:
    'M12 3 5 6v5.5c0 4.3 2.9 7.9 7 9.5 4.1-1.6 7-5.2 7-9.5V6l-7-3Zm0 6.5a2.2 2.2 0 0 1 1.1 4.1l.5 2.4h-3.2l.5-2.4A2.2 2.2 0 0 1 12 9.5Z',
  vault:
    'M4 5h16v14H4z M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z M7 8v1 M7 15v1',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  menu: 'M4 6h16M4 12h16M4 18h16',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-right': 'M9 6l6 6-6 6',
  'chevron-left': 'M15 6l-6 6 6 6',
  'chevron-up': 'M6 15l6-6 6 6',
  'arrow-left': 'M19 12H5M11 18l-6-6 6-6',
  'arrow-right': 'M5 12h14M13 6l6 6-6 6',
  'arrow-up-right': 'M7 17 17 7M9 7h8v8',
  'external-link': 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  'panel-left': 'M4 4h16v16H4zM9 4v16',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M4.5 12.5 9 17l10.5-10.5',
  'check-circle': 'M21 12a9 9 0 1 1-9-9M9 12l2.5 2.5L21 5',
  dots: 'M12 6h.01M12 12h.01M12 18h.01',
  'dots-horizontal': 'M6 12h.01M12 12h.01M18 12h.01',
  grip: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',

  /* --- actions --------------------------------------------------------- */
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.5 15.5 20 20',
  filter: 'M3 5h18l-7 8v6l-4 2v-8L3 5Z',
  sort: 'M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  'copy-check': 'M9 9h10v11H9zM5 15V4h10M12 14.5l2 2 3.5-3.5',
  edit: 'M4 20h4L20 8l-4-4L4 16v4ZM14 6l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  undo: 'M4 10h9a5 5 0 0 1 0 10H8M4 10l4-4M4 10l4 4',
  redo: 'M20 10h-9a5 5 0 0 0 0 10h5M20 10l-4-4M20 10l-4 4',
  refresh: 'M20 11a8 8 0 1 0-2.5 6M20 5v6h-6',
  save: 'M5 4h11l3 3v13H5zM8 4v6h8V4M8 20v-6h8v6',
  download: 'M12 4v11M8 11l4 4 4-4M5 20h14',
  upload: 'M12 16V5M8 9l4-4 4 4M5 20h14',
  close: 'M6 6l12 12M18 6L6 18',
  'log-out': 'M10 4H5v16h5M15 8l4 4-4 4M9 12h10',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  unlock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 5.8-1',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  'eye-off': 'M4 4l16 16M9.9 5.9A9.7 9.7 0 0 1 12 5.7c6 0 9.5 6.3 9.5 6.3a17 17 0 0 1-2.6 3.4M6.3 8.2A16.6 16.6 0 0 0 2.5 12S6 18.3 12 18.3a9.6 9.6 0 0 0 4-.9M10 10a2.8 2.8 0 0 0 4 4',
  settings:
    'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 2.6 7a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V1a2 2 0 1 1 4 0v.1A1.7 1.7 0 0 0 15 2.6a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
  sliders: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5v6M9 13v6',
  wand: 'M15 4V2M15 10V8M11 6H9M21 6h-2M18.4 3.6 17 5M18.4 8.4 17 7M11.6 3.6 13 5M3 21 14 10',
  dice: 'M4 4h16v16H4zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01',
  keyboard:
    'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M17 11h.01M7 14h.01M17 14h.01M9 14h6',
  command: 'M9 3a3 3 0 1 1 3 3v12a3 3 0 1 1-3-3h6a3 3 0 1 1-3 3V6a3 3 0 1 1 3 3H9a3 3 0 1 1 3-3',
  hash: 'M6 9h13M5 15h13M10 4 8 20M16 4l-2 16',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.5 2',
  history: 'M12 8v4l3 2M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3 5v5h5',
  pin: 'M9 3h6l-1 6 4 3v2H6v-2l4-3-1-6ZM12 14v7',

  /* --- domain ---------------------------------------------------------- */
  key: 'M15.5 3a5.5 5.5 0 0 0-5.2 7.3L3 17.5V21h3.5l1-1.5h1.5l1-1.5H11l1.2-1.2A5.5 5.5 0 1 0 15.5 3Z M17 7.5h.01',
  star: 'M12 3.6l2.6 5.3 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.7l5.9-.8Z',
  'star-filled': 'M12 3.6l2.6 5.3 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.7l5.9-.8Z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
  'folder-plus': 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7ZM12 11v5M9.5 13.5h5',
  tag: 'M3 12.4V4h8.4L21 13.6 13.6 21 3 12.4ZM7.5 8h.01',
  link: 'M10.5 13.5a4 4 0 0 0 5.6 0l2.8-2.8a4 4 0 0 0-5.6-5.6L11.8 6.6M13.5 10.5a4 4 0 0 0-5.6 0L5 13.3a4 4 0 0 0 5.6 5.6l1.4-1.4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0',
  'user-circle': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM6.5 19a6 6 0 0 1 11 0',
  note: 'M6 4h8l4 4v12H6zM14 4v4h4M9 13h6M9 17h4',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3.5 9h17M3.5 15h17M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z',
  database: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3ZM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  drive: 'M3 13h18M6 6h12l3 7v5H3v-5l3-7ZM7 16h.01M11 16h.01',
  layers: 'M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5M3 17l9 5 9-5',
  shieldCheck: 'M12 3 5 6v5.5c0 4.3 2.9 7.9 7 9.5 4.1-1.6 7-5.2 7-9.5V6l-7-3Zm-2.5 8.5 2 2 4-4',
  shieldAlert: 'M12 3 5 6v5.5c0 4.3 2.9 7.9 7 9.5 4.1-1.6 7-5.2 7-9.5V6l-7-3ZM12 8v4M12 15.5h.01',
  alert: 'M12 4 2.5 20h19L12 4ZM12 10v4M12 17.5h.01',
  'alert-circle': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 8v5M12 16h.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 7.5h.01',
  zap: 'M13 3 5 14h6l-1 7 8-11h-6l1-7Z',
  sparkles: 'M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3ZM18.5 15l.9 2.2 2.1.8-2.1.9-.9 2.1-.8-2.1L15.5 18l2.2-.8.8-2.2Z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z',
  monitor: 'M3 5h18v11H3zM8 20h8M12 16v4',
  palette: 'M12 21a9 9 0 1 1 0-18c5 0 9 3.6 9 8 0 2.5-2 4-4 4h-1.5a2 2 0 0 0-1.4 3.4A1.9 1.9 0 0 1 12 21ZM8 9h.01M12 7h.01M16 9h.01M7.5 13h.01',
  fingerprint:
    'M12 3a9 9 0 0 0-9 9M12 21a9 9 0 0 0 9-9M7 12a5 5 0 0 1 10 0M12 12v4M9.5 21a6 6 0 0 0 1.2-4M14.5 21a9.5 9.5 0 0 0 .9-5',
  'file-text': 'M6 4h8l4 4v12H6zM14 4v4h4M9 12h6M9 16h6',
  'file-json': 'M6 4h8l4 4v12H6zM14 4v4h4M10 12c-1 0-1 .8-1 1.5S8.5 15 10 15M14 12c1 0 1 .8 1 1.5S15.5 15 14 15',
  'arrow-down-circle': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v10M8 13l4 4 4-4',
  'arrow-up-circle': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 17V7M8 11l4-4 4 4',
  shieldKey: 'M12 3 5 6v5.5c0 4.3 2.9 7.9 7 9.5 4.1-1.6 7-5.2 7-9.5V6l-7-3Zm-3 9h6M12 9.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4M9 12h10',
  'brand': ''
};

export function icon(name, size = 16, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', PATHS[name] ?? PATHS.info);

  if (name === 'star-filled') {
    path.setAttribute('fill', 'currentColor');
  }

  svg.append(path);
  return svg;
}

/** The Password Fort mark: the 8-point star from the original identity. */
export function brandMark(size = 22) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 512 512');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'brand-mark');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M226.956 29.044C226.956 13.004 239.96 0 256 0s29.044 13.004 29.044 29.044v156.841L395.947 74.983c11.341-11.341 29.729-11.341 41.07 0 11.341 11.341 11.341 29.729 0 41.07L326.115 226.956h156.841C498.996 226.956 512 239.96 512 256s-13.004 29.044-29.044 29.044H326.115l110.902 110.903c11.341 11.341 11.341 29.729 0 41.07-11.341 11.341-29.729 11.341-41.07 0L285.044 326.115v156.841C285.044 498.996 272.04 512 256 512s-29.044-13.004-29.044-29.044V326.115L116.053 437.017c-11.341 11.341-29.729 11.341-41.07 0-11.341-11.341-11.341-29.729 0-41.07l110.902-110.903H29.044C13.004 285.044 0 272.04 0 256s13.004-29.044 29.044-29.044h156.841L74.983 116.053c-11.341-11.341-11.341-29.729 0-41.07 11.341-11.341 29.729-11.341 41.07 0l110.903 110.902V29.044z'
  );
  path.setAttribute('fill', 'currentColor');

  svg.append(path);
  return svg;
}

export const ICON_NAMES = Object.keys(PATHS);
