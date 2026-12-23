/**
 * Password Fort — global keyboard shortcuts
 *
 * Bindings avoid any character that would collide with typing in a field.
 * A single `?` sheet lists everything, because a shortcut nobody can find is
 * not a feature.
 */

import { h, isEditableTarget } from './dom.js';
import { icon } from './icons.js';
import { openDialog } from './overlay.js';
import { openPalette } from './palette.js';

const GROUPS = [
  {
    label: 'Navigation',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open command palette' },
      { keys: ['G'], label: 'Go to generator' },
      { keys: ['V'], label: 'Go to vault' },
      { keys: ['T'], label: 'Go to import & export' },
      { keys: [','], label: 'Go to settings' },
      { keys: ['Esc'], label: 'Close the top layer' }
    ]
  },
  {
    label: 'Entries',
    items: [
      { keys: ['N'], label: 'New entry' },
      { keys: ['/'], label: 'Focus the search field' },
      { keys: ['J'], label: 'Next entry' },
      { keys: ['K'], label: 'Previous entry' },
      { keys: ['Ctrl', 'C'], label: 'Copy the selected password' }
    ]
  },
  {
    label: 'Vault',
    items: [
      { keys: ['L'], label: 'Lock the vault' },
      { keys: ['R'], label: 'Regenerate on the generator page' },
      { keys: ['?'], label: 'Show this sheet' }
    ]
  }
];

let installed = null;

export function installShortcuts(app) {
  uninstallShortcuts();

  const handler = (event) => {
    if (!app.store?.unlocked) return;

    const isMac = navigator.platform.toLowerCase().includes('mac') || navigator.userAgent.includes('Mac');
    const mod = isMac ? event.metaKey : event.ctrlKey;

    // Command palette works even while typing.
    if (mod && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openPalette(app);
      return;
    }

    if (isEditableTarget(event.target)) {
      if (event.key === 'Escape') event.target.blur();
      return;
    }

    if (mod || event.altKey) {
      if (mod && event.key.toLowerCase() === 'c' && app.route === 'vault') {
        const id = app.routeId;
        if (id) {
          event.preventDefault();
          app.currentView?.copySelected?.();
        }
      }
      return;
    }

    switch (event.key.toLowerCase()) {
      case 'n':
        event.preventDefault();
        if (app.route !== 'vault') app.navigate('vault');
        setTimeout(() => app.currentView?.createEntry?.(), 40);
        break;

      case '/':
        event.preventDefault();
        focusSearch();
        break;

      case 'g':
        event.preventDefault();
        app.navigate('generator');
        break;

      case 'v':
        event.preventDefault();
        app.navigate('vault');
        break;

      case 't':
        event.preventDefault();
        app.navigate('transfer');
        break;

      case ',':
        event.preventDefault();
        app.navigate('settings');
        break;

      case 'l':
        event.preventDefault();
        app.lock();
        break;

      case 'r':
        if (app.route === 'generator') {
          event.preventDefault();
          app.currentView?.regenerate?.();
        }
        break;

      case 'j':
        if (app.route === 'vault') {
          event.preventDefault();
          moveSelection(app, 1);
        }
        break;

      case 'k':
        if (app.route === 'vault') {
          event.preventDefault();
          moveSelection(app, -1);
        }
        break;

      case '?':
        event.preventDefault();
        openShortcutSheet(app);
        break;

      case 'escape':
        document.activeElement?.blur?.();
        break;

      default:
        break;
    }
  };

  document.addEventListener('keydown', handler);
  installed = handler;

  return () => uninstallShortcuts();
}

function focusSearch() {
  const input = document.querySelector('.list-toolbar input[type="search"]');
  if (input) {
    input.focus();
    input.select();
  }
}

function moveSelection(app, delta) {
  const rows = Array.from(document.querySelectorAll('.entry-row'));
  if (rows.length === 0) return;

  const currentIndex = rows.findIndex((row) => row.getAttribute('aria-current') === 'true');
  const nextIndex = currentIndex === -1
    ? (delta > 0 ? 0 : rows.length - 1)
    : Math.max(0, Math.min(rows.length - 1, currentIndex + delta));

  rows[nextIndex]?.click();
  rows[nextIndex]?.scrollIntoView({ block: 'nearest' });
}

export function uninstallShortcuts() {
  if (installed) {
    document.removeEventListener('keydown', installed);
    installed = null;
  }
}

export function openShortcutSheet(app) {
  const body = h('div', { class: 'shortcut-list' });

  for (const group of GROUPS) {
    body.append(h('div', { class: 'shortcut-group-label' }, group.label));
    for (const item of group.items) {
      body.append(
        h(
          'div',
          { class: 'shortcut-row' },
          h('span', null, item.label),
          h(
            'span',
            { class: 'shortcut-row__keys' },
            ...item.keys.map((key) => h('kbd', { class: 'kbd' }, key))
          )
        )
      );
    }
  }

  const handle = openDialog({
    title: 'Keyboard shortcuts',
    description: 'Everything in Password Fort works without a mouse.',
    body,
    size: 'tall',
    footer: [
      h(
        'button',
        {
          class: 'btn btn--secondary',
          type: 'button',
          onClick: () => {
            handle.close();
            openPalette(app);
          }
        },
        icon('command', 14),
        'Open command palette'
      ),
      h('button', { class: 'btn btn--primary', type: 'button', onClick: () => handle.close() }, 'Done')
    ]
  });

  return handle;
}
