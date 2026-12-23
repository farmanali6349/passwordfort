/**
 * Password Fort — application controller
 *
 * Owns the gate (onboarding/lock) vs shell (unlocked) decision, the hash
 * router, and the rail/topbar chrome. Views are pure-ish render functions that
 * receive the app and return a DOM node.
 */

import { h, clear } from './ui/dom.js';
import { icon, brandMark } from './ui/icons.js';
import { toast, toastError } from './ui/toast.js';
import { closeTopOverlay, openMenu } from './ui/overlay.js';
import { initClipboardGuard, clearOnLock } from './ui/clipboard.js';
import {
  VaultStore,
  storageAvailable,
  savePrefs,
  APP_VERSION
} from './core/store.js';
import { isCryptoAvailable } from './core/crypto.js';

import { renderOnboarding } from './views/onboarding.js';
import { renderLock } from './views/lock.js';
import { renderVault } from './views/vault.js';
import { renderGenerator } from './views/generator.js';
import { renderTransfer } from './views/transfer.js';
import { renderSettings } from './views/settings.js';
import { installShortcuts, openShortcutSheet } from './ui/shortcuts.js';
import { openPalette } from './ui/palette.js';
import { promptDialog } from './views/dialogs.js';

export class App {
  constructor(store) {
    this.store = store;
    this.root = document.getElementById('app');
    this.viewRoot = null;
    this.shell = null;
    this.route = 'vault';
    this.routeId = null;
    this.currentView = null;
    this._lockHandler = () => this.lock();
    this._hashHandler = () => this.onHashChange();
  }

  /* ---------------------------------------------------------------------
     Boot
     --------------------------------------------------------------------- */

  async boot() {
    this.applyPreferences();

    if (!storageAvailable()) {
      this.renderFatal(
        'Storage is blocked',
        'Password Fort needs localStorage to keep your vault on this device. Turn off private browsing or allow site data, then reload.'
      );
      return;
    }

    if (!isCryptoAvailable()) {
      this.renderFatal(
        'Encryption is unavailable',
        'This browser exposes no Web Crypto here. Open the app over HTTPS or localhost rather than a file:// path, then reload.'
      );
      return;
    }

    // this.store was constructed by createApp and already hydrated the record.
    if (!this.store.hasVault()) {
      this.renderGate('onboarding');
      return;
    }

    this.renderGate('lock');
  }

  applyPreferences() {
    const prefs = this.store.prefs ?? {};
    const root = document.documentElement;
    if (prefs.density) root.setAttribute('data-density', prefs.density);
    if (prefs.motion) root.setAttribute('data-motion', prefs.motion);
    if (prefs.railCollapsed) root.setAttribute('data-rail', 'collapsed');
    else root.removeAttribute('data-rail');
    window.__pwfortPaintTheme?.(prefs.theme ?? 'system');
  }

  setTheme(theme) {
    this.store.prefs.theme = theme;
    savePrefs(this.store.prefs);
    window.__pwfortPaintTheme?.(theme);
    this.store.emit('prefs');
  }

  setDensity(density) {
    this.store.prefs.density = density;
    savePrefs(this.store.prefs);
    document.documentElement.setAttribute('data-density', density);
    this.store.emit('prefs');
  }

  setMotion(motion) {
    this.store.prefs.motion = motion;
    savePrefs(this.store.prefs);
    document.documentElement.setAttribute('data-motion', motion);
    this.store.emit('prefs');
  }

  /* ---------------------------------------------------------------------
     Gate screens
     --------------------------------------------------------------------- */

  renderGate(kind) {
    this.teardownShell();
    clear(this.root);

    const onDone = () => this.enterShell();

    if (kind === 'onboarding') {
      this.root.append(renderOnboarding(this, onDone));
      return;
    }

    this.root.append(renderLock(this, onDone));
  }

  lock() {
    if (!this.store.unlocked) return;
    closeTopOverlay();
    clearOnLock();
    this.store.stopIdleWatch();
    this.store.lock();
    this.teardownShell();
    clear(this.root);
    this.root.append(renderLock(this, () => this.enterShell()));
    toast('Vault locked', { iconName: 'lock', duration: 2400 });
  }

  /* ---------------------------------------------------------------------
     Shell
     --------------------------------------------------------------------- */

  enterShell() {
    clear(this.root);
    this.shell = null;
    this.buildShell();
    this.store.startIdleWatch(() => this.lock());
    this.bindGlobalEvents();

    const initial = this.readHash();
    this.route = initial.route;
    this.routeId = initial.id;
    this.renderRoute({ keepSelection: true });
  }

  bindGlobalEvents() {
    window.removeEventListener('hashchange', this._hashHandler);
    window.addEventListener('hashchange', this._hashHandler);
    document.removeEventListener('visibilitychange', this._visibilityHandler);
    this._visibilityHandler = () => {
      if (document.visibilityState === 'hidden' && this.store.settings.lockOnHide && this.store.unlocked) {
        this.lock();
      }
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);
  }

  buildShell() {
    const rail = h('aside', { class: 'rail', id: 'rail', 'aria-label': 'Main navigation' });
    const topbar = h('header', { class: 'topbar' });
    const viewRoot = h('div', { class: 'main__body', id: 'view-root' });
    const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'Primary' });

    const main = h('main', { class: 'main', id: 'main' }, topbar, viewRoot, tabbar);

    // #app is already the .app-root flex container; the shell's children become
    // its direct flex items so there is no nested full-height wrapper.
    clear(this.root);
    this.root.append(rail, main);

    this.shell = { rail, topbar, viewRoot, tabbar, main };
    this.renderRail();

    installShortcuts(this);

    this._unsubscribeStore = this.store.subscribe((event) => {
      if (event === 'entries' || event === 'folders') this.refreshChrome();
    });
  }

  renderRail() {
    const { rail } = this.shell;
    const counts = this.store.counts();
    const folders = this.store.folders;

    clear(rail);

    rail.append(
      h(
        'button',
        {
          class: 'rail__brand',
          type: 'button',
          'aria-label': 'Password Fort, go to vault',
          onClick: () => this.navigate('vault')
        },
        brandMark(24),
        h(
          'span',
          { class: 'rail__wordmark' },
          h('span', { class: 'rail__name' }, 'Password Fort'),
          h('span', { class: 'rail__tagline' }, 'Local vault')
        )
      )
    );

    const nav = h('nav', { class: 'rail__nav', 'aria-label': 'Sections' });
    const links = [
      { route: 'vault', label: 'Vault', iconName: 'vault', count: counts.total },
      { route: 'generator', label: 'Generator', iconName: 'wand' },
      { route: 'transfer', label: 'Import & export', iconName: 'database' },
      { route: 'settings', label: 'Settings', iconName: 'settings' }
    ];

    for (const link of links) {
      nav.append(
        h(
          'a',
          {
            class: 'rail__link',
            href: `#/${link.route}`,
            dataset: { route: link.route },
            'aria-current': this.route === link.route ? 'page' : null,
            onClick: (event) => {
              event.preventDefault();
              this.navigate(link.route);
            }
          },
          icon(link.iconName, 17),
          h('span', { class: 'rail__label' }, link.label),
          link.count !== undefined && link.count > 0
            ? h('span', { class: 'rail__count' }, link.count)
            : null
        )
      );
    }
    rail.append(nav);

    if (folders.length) {
      const head = h(
        'div',
        { class: 'rail__section' },
        h('span', null, 'Folders'),
        h(
          'button',
          {
            class: 'icon-btn icon-btn--sm',
            type: 'button',
            'aria-label': 'New folder',
            onClick: () => this.promptNewFolder()
          },
          icon('plus', 14)
        )
      );
      rail.append(head);

      const folderNav = h('nav', { class: 'rail__nav', 'aria-label': 'Folders' });
      for (const folder of folders) {
        const count = counts.byFolder.get(folder.id) ?? 0;
        folderNav.append(
          h(
            'button',
            {
              class: 'rail__link',
              type: 'button',
              dataset: { folder: folder.id },
              onClick: () => {
                this.navigate('vault');
                this.currentView?.setFilter?.({ type: 'folder', id: folder.id });
              }
            },
            h('span', { class: 'rail__dot', style: { background: folder.color } }),
            h('span', { class: 'rail__label' }, folder.name),
            h('span', { class: 'rail__count' }, count)
          )
        );
      }
      rail.append(folderNav);
    }

    rail.append(h('div', { class: 'rail__spacer' }));

    const foot = h('div', { class: 'rail__foot' });

    foot.append(
      h(
        'button',
        {
          class: 'rail__lock',
          type: 'button',
          onClick: () => this.lock(),
          'data-tip': 'Lock vault (L)'
        },
        icon('lock', 16),
        h('span', null, 'Lock vault')
      )
    );

    foot.append(
      h(
        'button',
        {
          class: 'rail__link rail__link--subtle',
          type: 'button',
          onClick: () => this.openShortcuts()
        },
        icon('keyboard', 16),
        h('span', { class: 'rail__label' }, 'Shortcuts'),
        h('span', { class: 'rail__tag' }, '?')
      )
    );

    rail.append(foot);
  }

  refreshChrome() {
    if (!this.shell) return;
    this.renderRail();
    this.renderTopbar();
  }

  renderTopbar() {
    const { topbar } = this.shell;
    const route = this.route;
    const counts = this.store.counts();

    const titles = {
      vault: 'Vault',
      generator: 'Password generator',
      transfer: 'Import & export',
      settings: 'Settings'
    };

    clear(topbar);

    topbar.append(
      h(
        'button',
        {
          class: 'icon-btn topbar__menu',
          type: 'button',
          'aria-label': 'Open navigation',
          'aria-expanded': 'false',
          dataset: { mobileMenu: 'true' },
          onClick: (event) => {
            const open = this.toggleRailDrawer();
            event.currentTarget.setAttribute('aria-expanded', String(open));
          }
        },
        icon('menu', 18)
      ),
      h('h1', { class: 'topbar__title' }, titles[route] ?? 'Vault'),
      route === 'vault' && counts.total > 0 ? h('span', { class: 'topbar__count' }, counts.total) : null
    );

    const actions = h('div', { class: 'topbar__actions' });

    if (route === 'vault') {
      actions.append(
        h(
          'button',
          {
            class: 'search-trigger',
            type: 'button',
            onClick: () => openPalette(this),
            'aria-label': 'Search vault and run commands'
          },
          icon('search', 14),
          h('span', null, 'Search vault'),
          h('kbd', { class: 'kbd' }, navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K')
        )
      );

      actions.append(
        h(
          'button',
          {
            class: 'btn btn--primary btn--sm',
            type: 'button',
            onClick: () => this.currentView?.createEntry?.(),
            'data-tip': 'New entry (N)'
          },
          icon('plus', 14),
          h('span', null, 'New entry')
        )
      );
    }

    actions.append(
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': `Theme: ${this.store.prefs.theme}`,
          onClick: (event) => this.openThemeMenu(event.currentTarget)
        },
        icon(this.themeIcon(), 17)
      )
    );

    actions.append(
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': 'More actions',
          onClick: (event) => this.openGlobalMenu(event.currentTarget)
        },
        icon('dots-horizontal', 17)
      )
    );

    topbar.append(actions);
  }

  themeIcon() {
    const theme = this.store.prefs.theme;
    if (theme === 'light') return 'sun';
    if (theme === 'dark') return 'moon';
    return 'monitor';
  }

  openThemeMenu(anchor) {
    const current = this.store.prefs.theme;
    openMenu(
      anchor,
      [
        { label: 'Appearance', heading: true },
        { label: 'System', icon: 'monitor', checked: current === 'system', onSelect: () => this.setTheme('system') },
        { label: 'Light', icon: 'sun', checked: current === 'light', onSelect: () => this.setTheme('light') },
        { label: 'Dark', icon: 'moon', checked: current === 'dark', onSelect: () => this.setTheme('dark') }
      ],
      { align: 'end' }
    );
  }

  openGlobalMenu(anchor) {
    openMenu(
      anchor,
      [
        { label: 'Actions', heading: true },
        { label: 'New entry', icon: 'plus', hint: 'N', onSelect: () => this.currentView?.createEntry?.() },
        { label: 'Command palette', icon: 'command', hint: '⌘K', onSelect: () => openPalette(this) },
        { label: 'Keyboard shortcuts', icon: 'keyboard', hint: '?', onSelect: () => this.openShortcuts() },
        { separator: true },
        { label: 'Import & export', icon: 'database', onSelect: () => this.navigate('transfer') },
        { label: 'Settings', icon: 'settings', onSelect: () => this.navigate('settings') },
        { separator: true },
        { label: 'Lock vault', icon: 'lock', hint: 'L', onSelect: () => this.lock() }
      ],
      { align: 'end' }
    );
  }

  toggleRailDrawer() {
    const rail = this.shell?.rail;
    if (!rail) return false;

    const isOpen = rail.dataset.open === 'true';

    if (isOpen) {
      rail.dataset.open = 'false';
      document.querySelector('.rail-scrim')?.remove();
      return false;
    }

    rail.dataset.open = 'true';
    const scrim = h('div', {
      class: 'rail-scrim',
      onClick: () => this.toggleRailDrawer()
    });
    document.body.append(scrim);
    return true;
  }

  /* ---------------------------------------------------------------------
     Router
     --------------------------------------------------------------------- */

  readHash() {
    const raw = (location.hash || '#/vault').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean);
    const route = parts[0] || 'vault';
    const id = parts[1] ? decodeURIComponent(parts[1]) : null;
    if (!['vault', 'generator', 'transfer', 'settings'].includes(route)) {
      return { route: 'vault', id: null };
    }
    return { route, id };
  }

  onHashChange() {
    if (!this.shell) return;
    const next = this.readHash();
    if (next.route === this.route && next.id === this.routeId) return;
    this.route = next.route;
    this.routeId = next.id;
    this.renderRoute();
  }

  navigate(route, id = null) {
    const target = id ? `#/${route}/${encodeURIComponent(id)}` : `#/${route}`;
    if (location.hash === target) {
      this.route = route;
      this.routeId = id;
      this.renderRoute();
      return;
    }
    location.hash = target;
  }

  selectEntry(id) {
    const target = id ? `#/vault/${encodeURIComponent(id)}` : '#/vault';
    if (location.hash !== target) {
      history.replaceState(null, '', target);
    }
    this.routeId = id;
    this.renderTopbar();
  }

  renderRoute() {
    if (!this.shell) return;
    this.teardownView();

    const { viewRoot } = this.shell;
    clear(viewRoot);

    let view;
    if (this.route === 'vault') {
      view = renderVault(this, this.routeId);
    } else if (this.route === 'generator') {
      view = renderGenerator(this);
    } else if (this.route === 'transfer') {
      view = renderTransfer(this);
    } else {
      view = renderSettings(this);
    }

    this.currentView = view;
    if (view?.node) viewRoot.append(view.node);

    this.renderRail();
    this.renderTopbar();
    this.syncTabbar();
    this.syncRailLinks();
  }

  syncRailLinks() {
    const rail = this.shell?.rail;
    if (!rail) return;
    for (const link of rail.querySelectorAll('[data-route]')) {
      if (link.dataset.route === this.route) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  syncTabbar() {
    const { tabbar } = this.shell;
    clear(tabbar);

    const items = [
      { route: 'vault', label: 'Vault', iconName: 'vault' },
      { route: 'generator', label: 'Generate', iconName: 'wand' },
      { route: 'transfer', label: 'Transfer', iconName: 'database' },
      { route: 'settings', label: 'Settings', iconName: 'settings' }
    ];

    for (const item of items) {
      tabbar.append(
        h(
          'a',
          {
            class: 'tabbar__item',
            href: `#/${item.route}`,
            'aria-current': this.route === item.route ? 'page' : null,
            onClick: (event) => {
              event.preventDefault();
              this.navigate(item.route);
            }
          },
          icon(item.iconName, 19),
          h('span', null, item.label)
        )
      );
    }
  }

  teardownView() {
    if (this.currentView?.destroy) {
      try {
        this.currentView.destroy();
      } catch (error) {
        console.error('View teardown failed', error);
      }
    }
    this.currentView = null;
  }

  teardownShell() {
    this.teardownView();
    this.store.stopIdleWatch();
    if (this._unsubscribeStore) {
      this._unsubscribeStore();
      this._unsubscribeStore = null;
    }
    window.removeEventListener('hashchange', this._hashHandler);
    document.removeEventListener('visibilitychange', this._visibilityHandler);
    document.querySelector('.rail-scrim')?.remove();
    this.shell = null;
  }

  /* ---------------------------------------------------------------------
     Shared actions
     --------------------------------------------------------------------- */

  async promptNewFolder() {
    const name = await promptDialog({
      title: 'New folder',
      label: 'Folder name',
      placeholder: 'Work, Finance, Personal...',
      confirmLabel: 'Create folder'
    });
    if (!name) return;

    try {
      const folder = await this.store.addFolder(name);
      toast(`Folder "${folder.name}" created`, { tone: 'success', iconName: 'folder-plus' });
      this.refreshChrome();
      this.currentView?.refresh?.();
    } catch (error) {
      if (String(error.message) === 'DUPLICATE_FOLDER') toastError('A folder with that name already exists.');
      else toastError('Could not create the folder.');
    }
  }

  openShortcuts() {
    openShortcutSheet(this);
  }

  renderFatal(title, body) {
    clear(this.root);
    this.root.append(
      h(
        'div',
        { class: 'gate' },
        h(
          'div',
          { class: 'gate__panel' },
          h('div', { class: 'gate__brand' }, brandMark(30)),
          h(
            'div',
            { class: 'gate__card' },
            h('h1', { class: 'gate__title', style: { fontSize: 'var(--text-xl)' } }, title),
            h('p', { style: { fontSize: 'var(--text-sm)', color: 'var(--text-muted)' } }, body)
          ),
          h('p', { class: 'gate__foot' }, `Password Fort ${APP_VERSION}`)
        )
      )
    );
  }
}

/* -------------------------------------------------------------------------
   Bootstrap
   ------------------------------------------------------------------------- */

export function createApp() {
  const app = new App(new VaultStore());
  initClipboardGuard();
  registerServiceWorker();

  app.boot().catch((error) => {
    console.error(error);
    app.renderFatal('Something went wrong', 'Password Fort could not start. Reload the page to try again.');
  });

  return app;
}

/**
 * Registers the offline shell. Deliberately silent on failure: a vault must
 * still work when service workers are unavailable (private mode, older
 * browsers, file://).
 */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {
      /* offline support is an enhancement, not a requirement */
    });
  });
}
