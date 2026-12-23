/**
 * Password Fort — command palette
 *
 * One input, two result kinds: vault entries and actions. Arrow keys move,
 * Enter runs, Escape closes. Focus returns to whatever was focused before.
 */

import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { openEntryEditor } from '../views/entry-editor.js';
import { scoreFuzzy, initialsOf, tintFor, hostnameOf } from '../core/format.js';

let openInstance = null;

export function openPalette(app) {
  if (openInstance) {
    openInstance.focus();
    return openInstance;
  }

  const previousFocus = document.activeElement;
  const store = app.store;

  let activeIndex = 0;
  let results = [];

  const input = h('input', {
    class: 'palette__input',
    type: 'text',
    placeholder: 'Search entries or run a command',
    'aria-label': 'Search entries or run a command',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-controls': 'palette-results',
    'aria-activedescendant': ''
  });

  const list = h('div', { class: 'palette__list', id: 'palette-results', role: 'listbox' });

  const scrim = h(
    'div',
    { class: 'palette-scrim' },
    h(
      'div',
      { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Command palette' },
      h(
        'div',
        { class: 'palette__input-row' },
        icon('search', 17),
        input,
        h('kbd', { class: 'kbd palette__esc' }, 'Esc')
      ),
      list,
      h(
        'div',
        { class: 'palette__footer' },
        h('span', null, h('kbd', { class: 'kbd' }, '↑'), h('kbd', { class: 'kbd' }, '↓'), 'navigate'),
        h('span', null, h('kbd', { class: 'kbd' }, '↵'), 'open'),
        h('span', null, h('kbd', { class: 'kbd' }, 'Esc'), 'close')
      )
    )
  );

  function actions() {
    const list = [
      {
        kind: 'action',
        title: 'New entry',
        sub: 'Create a login',
        iconName: 'plus',
        run: () => {
          close();
          if (app.route !== 'vault') app.navigate('vault');
          setTimeout(() => app.currentView?.createEntry?.() ?? openEntryEditor({ store, onSaved: () => app.navigate('vault') }), 60);
        }
      },
      {
        kind: 'action',
        title: 'Open generator',
        sub: 'Create a password',
        iconName: 'wand',
        run: () => {
          close();
          app.navigate('generator');
        }
      },
      {
        kind: 'action',
        title: 'Import or export',
        sub: 'Move data in or out',
        iconName: 'database',
        run: () => {
          close();
          app.navigate('transfer');
        }
      },
      {
        kind: 'action',
        title: 'Settings',
        sub: 'Security and appearance',
        iconName: 'settings',
        run: () => {
          close();
          app.navigate('settings');
        }
      },
      {
        kind: 'action',
        title: 'Lock vault',
        sub: 'Clear secrets from memory',
        iconName: 'lock',
        run: () => {
          close();
          app.lock();
        }
      },
      {
        kind: 'action',
        title: 'Keyboard shortcuts',
        sub: 'See every binding',
        iconName: 'keyboard',
        run: () => {
          close();
          app.openShortcuts();
        }
      },
      {
        kind: 'action',
        title: app.store.prefs.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        sub: 'Appearance',
        iconName: app.store.prefs.theme === 'dark' ? 'sun' : 'moon',
        run: () => {
          close();
          app.setTheme(app.store.prefs.theme === 'dark' ? 'light' : 'dark');
        }
      }
    ];

    return list;
  }

  function search(query) {
    const trimmed = query.trim();
    const actionResults = actions()
      .map((action) => {
        const score = trimmed ? Math.max(scoreFuzzy(action.title, trimmed), scoreFuzzy(action.sub, trimmed) * 0.7) : 0.55;
        return { ...action, score };
      })
      .filter((item) => item.score > 0);

    const entryResults = store.entries
      .map((entry) => {
        if (!trimmed) return { kind: 'entry', entry, score: entry.favorite ? 0.5 : 0.4 };
        const score = Math.max(
          scoreFuzzy(entry.title, trimmed),
          scoreFuzzy(entry.username, trimmed) * 0.85,
          scoreFuzzy(entry.url, trimmed) * 0.8,
          scoreFuzzy(entry.tags.join(' '), trimmed) * 0.7
        );
        return { kind: 'entry', entry, score };
      })
      .filter((item) => item.score > 0);

    const combined = [...entryResults, ...actionResults].sort((a, b) => b.score - a.score);
    return combined.slice(0, 30);
  }

  function render() {
    const query = input.value;
    results = search(query);
    activeIndex = Math.min(activeIndex, Math.max(0, results.length - 1));

    clear(list);

    if (results.length === 0) {
      list.append(
        h(
          'div',
          { class: 'palette__empty' },
          `Nothing matches “${query}”. Try a title, username, tag or command.`
        )
      );
      return;
    }

    let lastGroup = null;

    results.forEach((item, index) => {
      const group = item.kind === 'entry' ? 'Entries' : 'Commands';
      if (group !== lastGroup) {
        list.append(h('div', { class: 'palette__group-label' }, group));
        lastGroup = group;
      }

      const isActive = index === activeIndex;
      const button = h(
        'button',
        {
          class: 'palette__item',
          type: 'button',
          role: 'option',
          id: `palette-item-${index}`,
          'aria-selected': String(isActive),
          dataset: { active: String(isActive), index: String(index) },
          onMouseenter: () => {
            activeIndex = index;
            updateActive();
          },
          onClick: () => run(item)
        }
      );

      if (item.kind === 'entry') {
        const entry = item.entry;
        button.append(
          h(
            'span',
            { class: 'avatar avatar--sm', style: { '--tint': tintFor(entry.title) }, 'aria-hidden': 'true' },
            initialsOf(entry.title)
          ),
          h(
            'span',
            { class: 'palette__item-body' },
            h('span', { class: 'palette__item-title' }, entry.title),
            h(
              'span',
              { class: 'palette__item-sub' },
              [entry.username, hostnameOf(entry.url)].filter(Boolean).join(' · ') || 'No username'
            )
          ),
          entry.favorite ? icon('star-filled', 12, 'entry-row__star') : null
        );
      } else {
        button.append(
          icon(item.iconName, 15),
          h(
            'span',
            { class: 'palette__item-body' },
            h('span', { class: 'palette__item-title' }, item.title),
            h('span', { class: 'palette__item-sub' }, item.sub)
          )
        );
      }

      list.append(button);
    });

    updateActive();
  }

  function updateActive() {
    for (const node of list.querySelectorAll('.palette__item')) {
      const index = Number(node.dataset.index);
      const isActive = index === activeIndex;
      node.dataset.active = String(isActive);
      node.setAttribute('aria-selected', String(isActive));
      if (isActive) {
        input.setAttribute('aria-activedescendant', node.id);
        node.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function run(item) {
    if (!item) return;
    if (item.kind === 'entry') {
      close();
      app.navigate('vault', item.entry.id);
      return;
    }
    item.run();
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = (activeIndex + 1) % Math.max(1, results.length);
      updateActive();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = (activeIndex - 1 + results.length) % Math.max(1, results.length);
      updateActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(results[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      event.preventDefault();
    }
  }

  function close() {
    document.removeEventListener('keydown', onKeyDown, true);
    scrim.remove();
    openInstance = null;
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  }

  input.addEventListener('input', () => {
    activeIndex = 0;
    render();
  });

  scrim.addEventListener('pointerdown', (event) => {
    if (event.target === scrim) close();
  });

  document.body.append(scrim);
  document.addEventListener('keydown', onKeyDown, true);

  render();

  const instance = {
    close,
    focus: () => input.focus()
  };
  openInstance = instance;

  requestAnimationFrame(() => input.focus());

  return instance;
}

export function isPaletteOpen() {
  return Boolean(openInstance);
}
