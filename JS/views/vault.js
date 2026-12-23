/**
 * Password Fort — vault view
 *
 * Two panes on desktop: a dense filterable list and a detail pane. On mobile
 * the detail becomes a route, so the same component drives both.
 */

import { h, clear, highlighted, copyText } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, toastSuccess, toastError } from '../ui/toast.js';
import { openMenu, confirmDialog } from '../ui/overlay.js';
import { copyWithClear } from '../ui/clipboard.js';
import { savePrefs } from '../core/store.js';
import { generateRandom } from '../core/generator.js';
import {
  relativeTime,
  shortDate,
  ageInDays,
  hostnameOf,
  normalizeUrl,
  initialsOf,
  tintFor,
  maskSecret,
  highlightRanges,
  debounce,
  pluralize
} from '../core/format.js';
import { openEntryEditor } from './entry-editor.js';
import { folderPickerDialog, tagsDialog, manageFoldersDialog } from './dialogs.js';
import { emptyState } from './partials.js';

export function renderVault(app, initialId = null) {
  const store = app.store;

  const state = {
    query: '',
    filter: { type: 'all', id: null },
    sort: store.prefs.sort ?? 'updated',
    selectedId: initialId,
    revealed: new Set(),
    pendingDelete: null
  };

  const node = h('div', { class: 'workspace', dataset: { mobileView: initialId ? 'detail' : 'list' } });

  const listPane = h('section', { class: 'list-pane', 'aria-label': 'Entries' });
  const detailPane = h('section', { class: 'detail-pane', id: 'detail-pane', 'aria-label': 'Entry detail' });
  node.append(listPane, detailPane);

  /* --- data ----------------------------------------------------------- */

  function computeEntries() {
    const query = state.query.trim().toLowerCase();
    let rows = store.entries.slice();

    if (state.filter.type === 'favorites') rows = rows.filter((entry) => entry.favorite);
    else if (state.filter.type === 'folder') rows = rows.filter((entry) => entry.folderId === state.filter.id);
    else if (state.filter.type === 'tag') rows = rows.filter((entry) => entry.tags.includes(state.filter.id));

    if (query) {
      rows = rows.filter((entry) =>
        [entry.title, entry.username, entry.url, entry.notes, ...entry.tags]
          .join(' ')
          .toLowerCase()
          .includes(query)
      );
    }

    const sorters = {
      updated: (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt),
      created: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
      title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
      age: (a, b) => new Date(a.passwordUpdatedAt) - new Date(b.passwordUpdatedAt)
    };

    rows.sort(sorters[state.sort] ?? sorters.updated);

    // Favourites float to the top of the default view, without breaking sort.
    if (state.sort === 'updated' || state.sort === 'created') {
      rows.sort((a, b) => Number(b.favorite) - Number(a.favorite));
    }

    return rows;
  }

  /* --- list ----------------------------------------------------------- */

  // Filter and sort changes only rebuild the rows; rebuilding the toolbar would
  // throw away the user's focus and the search text they were still typing.
  let renderListBody = () => {};
  let renderFiltersBar = () => {};

  function renderList() {
    const active = document.activeElement;
    const hadSearchFocus = active && active.getAttribute?.('type') === 'search';
    const selectionStart = hadSearchFocus ? active.selectionStart : null;

    clear(listPane);

    const toolbar = h('div', { class: 'list-toolbar' });

    const searchInput = h('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Search entries',
      value: state.query,
      'aria-label': 'Search entries',
      autocomplete: 'off',
      spellcheck: 'false'
    });

    const applySearch = debounce(() => {
      state.query = searchInput.value;
      renderListBody();
      updateClearButton();
    }, 110);

    searchInput.addEventListener('input', applySearch);

    const clearButton = h(
      'button',
      {
        class: 'icon-btn icon-btn--sm search__clear',
        type: 'button',
        'aria-label': 'Clear search',
        onClick: () => {
          searchInput.value = '';
          state.query = '';
          renderListBody();
          updateClearButton();
          searchInput.focus();
        }
      },
      icon('x', 13)
    );

    function updateClearButton() {
      clearButton.style.display = state.query ? 'inline-flex' : 'none';
    }

    const search = h('div', { class: 'search' }, icon('search', 15), searchInput, clearButton);

    const sortButton = h(
      'button',
      {
        class: 'icon-btn icon-btn--sm',
        type: 'button',
        'aria-label': 'Sort entries',
        onClick: (event) =>
          openMenu(
            event.currentTarget,
            [
              { label: 'Sort by', heading: true },
              { label: 'Recently updated', icon: 'clock', checked: state.sort === 'updated', onSelect: () => setSort('updated') },
              { label: 'Recently created', icon: 'sparkles', checked: state.sort === 'created', onSelect: () => setSort('created') },
              { label: 'Title A to Z', icon: 'sort', checked: state.sort === 'title', onSelect: () => setSort('title') },
              { label: 'Password age', icon: 'history', checked: state.sort === 'age', onSelect: () => setSort('age') }
            ],
            { align: 'end' }
          )
      },
      icon('sort', 15)
    );

    toolbar.append(h('div', { class: 'row', style: { gap: '6px' } }, search, sortButton));
    listPane.append(toolbar);

    const body = h('div', { class: 'list-scroll' });
    listPane.append(body);

    // The filter row is rebuilt on its own so selecting a filter never destroys
    // the search field the user may still be typing in.
    const filterHost = h('div');
    toolbar.append(filterHost);
    renderFiltersBar = () => {
      filterHost.replaceChildren(renderFilters());
    };
    renderFiltersBar();

    renderListBody = () => {
      clear(body);
      updateClearButton();

      const rows = computeEntries();

      if (store.entries.length === 0) {
        body.append(
          emptyState({
            iconName: 'vault',
            title: 'Your vault is empty',
            text: 'Add your first login, or import a backup from another password manager.',
            actions: [
              h('button', { class: 'btn btn--primary btn--sm', type: 'button', onClick: () => createEntry() }, icon('plus', 14), 'New entry'),
              h('button', { class: 'btn btn--secondary btn--sm', type: 'button', onClick: () => app.navigate('transfer') }, icon('upload', 14), 'Import')
            ]
          })
        );
        return;
      }

      if (rows.length === 0) {
        body.append(
          emptyState({
            iconName: 'search',
            title: 'No matches',
            text: state.query
              ? `Nothing matches “${state.query}”. Try a different word or clear the filters.`
              : 'No entries in this filter yet.',
            actions: [
              h(
                'button',
                {
                  class: 'btn btn--secondary btn--sm',
                  type: 'button',
                  onClick: () => {
                    state.query = '';
                    state.filter = { type: 'all', id: null };
                    searchInput.value = '';
                    renderListBody();
                    renderFiltersBar();
                  }
                },
                'Reset filters'
              )
            ]
          })
        );
        return;
      }

      const fragment = document.createDocumentFragment();
      if (!state.selectedId && rows.length) state.selectedId = rows[0].id;

      for (const entry of rows) {
        fragment.append(renderRow(entry, rows));
      }
      body.append(fragment);
    };

    function setSort(next) {
      state.sort = next;
      store.prefs.sort = next;
      savePrefs(store.prefs);
      renderListBody();
    }

    renderListBody();

    if (hadSearchFocus) {
      searchInput.focus();
      if (selectionStart !== null) {
        try {
          searchInput.setSelectionRange?.(selectionStart, selectionStart);
        } catch {
          /* not supported on every input type */
        }
      }
    }
  }

  function renderFilters() {
    const bar = h('div', { class: 'list-filters', role: 'toolbar', 'aria-label': 'Filters' });
    const counts = store.counts();

    const pill = (label, isActive, onClick, count, iconName) =>
      h(
        'button',
        {
          class: 'filter-pill',
          type: 'button',
          'aria-pressed': String(isActive),
          onClick
        },
        iconName ? icon(iconName, 12) : null,
        label,
        count !== undefined ? h('span', { class: 'filter-pill__count' }, count) : null
      );

    bar.append(pill('All', state.filter.type === 'all', () => setFilter({ type: 'all', id: null }), counts.total));
    bar.append(
      pill('Favorites', state.filter.type === 'favorites', () => setFilter({ type: 'favorites', id: null }), counts.favorites || undefined, 'star')
    );

    for (const folder of store.folders) {
      bar.append(
        pill(
          folder.name,
          state.filter.type === 'folder' && state.filter.id === folder.id,
          () => setFilter({ type: 'folder', id: folder.id }),
          counts.byFolder.get(folder.id) || undefined
        )
      );
    }

    bar.append(
      h(
        'button',
        {
          class: 'filter-pill',
          type: 'button',
          'aria-label': 'Manage folders',
          onClick: () =>
            manageFoldersDialog({
              store,
              onChanged: () => {
                app.refreshChrome();
                renderList();
                renderDetail();
              }
            })
        },
        icon('folder', 12)
      )
    );

    return bar;

    function setFilter(next) {
      state.filter = next;
      renderFiltersBar();
      renderListBody();
    }
  }

  function renderRow(entry, rows) {
    const selected = entry.id === state.selectedId;
    const age = ageInDays(entry.passwordUpdatedAt);

    const row = h('div', {
      class: 'entry-row',
      role: 'button',
      tabindex: '0',
      'aria-current': selected ? 'true' : null,
      dataset: { id: entry.id },
      onClick: () => select(entry.id),
      onKeydown: (event) => {
        if (event.target !== row) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          select(entry.id);
        }
      }
    });

    row.append(
      h(
        'span',
        {
          class: 'avatar',
          style: { '--tint': tintFor(entry.title) },
          'aria-hidden': 'true'
        },
        initialsOf(entry.title)
      )
    );

    const titleText = state.query
      ? highlighted(entry.title, highlightRanges(entry.title, state.query), 'search-match')
      : entry.title;

    const metaBits = [];
    if (entry.username) metaBits.push(entry.username);
    const host = hostnameOf(entry.url);
    if (host && host !== entry.username) metaBits.push(host);

    row.append(
      h(
        'span',
        { class: 'entry-row__body' },
        h(
          'span',
          { class: 'entry-row__title' },
          entry.favorite ? icon('star-filled', 11, 'entry-row__star') : null,
          h('span', { class: 'entry-row__title-text' }, titleText)
        ),
        metaBits.length
          ? h(
            'span',
            { class: 'entry-row__meta' },
            ...metaBits.flatMap((bit, index) => [
              index > 0 ? h('span', { class: 'entry-row__sep', 'aria-hidden': 'true' }) : null,
              h('span', null, bit)
            ])
          )
          : h('span', { class: 'entry-row__meta' }, h('span', null, 'No username'))
      )
    );

    const aside = h('span', { class: 'entry-row__aside' });

    if (age > 365) {
      aside.append(h('span', { class: 'entry-row__age', title: `Password last changed ${age} days ago` }, 'old'));
    }

    const actions = h('span', { class: 'entry-row__actions' });

    actions.append(
      h(
        'button',
        {
          class: 'icon-btn icon-btn--sm',
          type: 'button',
          'aria-label': `Copy password for ${entry.title}`,
          'data-tip': 'Copy password',
          onClick: (event) => {
            event.stopPropagation();
            event.preventDefault();
            copyPassword(entry);
          }
        },
        icon('key', 14)
      )
    );

    actions.append(
      h(
        'button',
        {
          class: 'icon-btn icon-btn--sm',
          type: 'button',
          'aria-label': `More actions for ${entry.title}`,
          onClick: (event) => {
            event.stopPropagation();
            event.preventDefault();
            openRowMenu(event.currentTarget, entry);
          }
        },
        icon('dots-horizontal', 14)
      )
    );

    aside.append(actions);
    row.append(aside);

    return row;
  }

  function openRowMenu(anchor, entry) {
    openMenu(
      anchor,
      [
        { label: entry.title, heading: true },
        { label: 'Copy password', icon: 'key', onSelect: () => copyPassword(entry) },
        { label: 'Copy username', icon: 'user', onSelect: () => copyText(entry.username).then((ok) => ok && toastSuccess('Username copied')) },
        { label: 'Show in detail', icon: 'eye', onSelect: () => select(entry.id) },
        { separator: true },
        { label: 'Edit', icon: 'edit', onSelect: () => editEntry(entry) },
        { label: entry.favorite ? 'Remove favorite' : 'Add favorite', icon: 'star', onSelect: () => toggleFavorite(entry) },
        { label: 'Move to folder', icon: 'folder', onSelect: () => moveEntry(entry) },
        { label: 'Edit tags', icon: 'tag', onSelect: () => editTags(entry) },
        { label: 'Duplicate', icon: 'copy', onSelect: () => duplicateEntry(entry) },
        { separator: true },
        { label: 'Delete', icon: 'trash', danger: true, onSelect: () => removeEntry(entry) }
      ],
      { align: 'end' }
    );
  }

  /* --- detail --------------------------------------------------------- */

  function renderDetail() {
    clear(detailPane);

    const entry = state.selectedId ? store.findEntry(state.selectedId) : null;

    if (!entry) {
      detailPane.append(
        emptyState({
          iconName: 'keyhole',
          title: 'Nothing selected',
          text: 'Choose an entry from the list to see its details, or create a new one.',
          actions: [
            h('button', { class: 'btn btn--primary btn--sm', type: 'button', onClick: () => createEntry() }, icon('plus', 14), 'New entry')
          ]
        })
      );
      return;
    }

    const scroll = h('div', { class: 'detail-scroll' });
    detailPane.append(scroll);

    const header = h('div', { class: 'detail-header' });

    const backButton = h(
      'button',
      {
        class: 'icon-btn',
        type: 'button',
        'aria-label': 'Back to list',
        style: { display: 'none' },
        dataset: { mobileBack: 'true' },
        onClick: () => {
          node.dataset.mobileView = 'list';
          app.selectEntry(null);
        }
      },
      icon('arrow-left', 17)
    );
    if (window.matchMedia('(max-width: 860px)').matches) backButton.style.display = '';

    header.append(
      h(
        'div',
        { class: 'avatar avatar--lg', style: { '--tint': tintFor(entry.title) }, 'aria-hidden': 'true' },
        initialsOf(entry.title)
      ),
      backButton,
      h(
        'div',
        { class: 'detail-heading' },
        h(
          'h2',
          { class: 'detail-title' },
          entry.title,
          entry.favorite ? icon('star-filled', 17, 'entry-row__star') : null
        ),
        h(
          'div',
          { class: 'detail-subtitle' },
          entry.folderId ? h('span', { class: 'chip chip--outline' }, icon('folder', 11), store.folderName(entry.folderId)) : null,
          ...entry.tags.map((tag) => h('span', { class: 'chip' }, icon('tag', 11), tag)),
          entry.tags.length === 0 && !entry.folderId ? h('span', null, 'No folder or tags') : null
        )
      )
    );

    const actions = h('div', { class: 'detail-actions' });

    actions.append(
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': entry.favorite ? 'Remove from favorites' : 'Add to favorites',
          'data-tip': entry.favorite ? 'Unfavorite' : 'Favorite',
          onClick: () => toggleFavorite(entry)
        },
        icon(entry.favorite ? 'star-filled' : 'star', 17)
      ),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': 'More actions',
          onClick: (event) => openRowMenu(event.currentTarget, entry)
        },
        icon('dots-horizontal', 17)
      ),
      h(
        'button',
        {
          class: 'btn btn--secondary btn--sm',
          type: 'button',
          onClick: () => editEntry(entry)
        },
        icon('edit', 14),
        'Edit'
      )
    );

    header.append(actions);
    scroll.append(header);

    const body = h('div', { class: 'detail-body' });
    scroll.append(body);

    /* username */
    if (entry.username) {
      body.append(
        h(
          'div',
          { class: 'detail-section' },
          h('div', { class: 'detail-section__label' }, 'Username'),
          h(
            'div',
            { class: 'plate' },
            h('span', { class: 'plate__value' }, entry.username),
            h(
              'div',
              { class: 'plate__actions' },
              h(
                'button',
                {
                  class: 'icon-btn icon-btn--sm',
                  type: 'button',
                  'aria-label': 'Copy username',
                  'data-tip': 'Copy',
                  onClick: () => copyUsername(entry)
                },
                icon('copy', 14)
              )
            )
          )
        )
      );
    }

    /* password */
    const revealed = state.revealed.has(entry.id);
    const passwordValue = h('span', {
      class: `plate__value${revealed ? '' : ' plate__value--masked'}`,
      dataset: { secret: 'true' }
    });
    passwordValue.textContent = revealed ? entry.password || '(none)' : maskSecret(entry.password);

    const revealButton = h(
      'button',
      {
        class: 'icon-btn icon-btn--sm',
        type: 'button',
        'aria-label': revealed ? 'Hide password' : 'Show password',
        'aria-pressed': String(revealed),
        'data-tip': revealed ? 'Hide' : 'Reveal',
        onClick: () => toggleReveal(entry.id)
      },
      icon(revealed ? 'eye-off' : 'eye', 14)
    );

    body.append(
      h(
        'div',
        { class: 'detail-section' },
        h(
          'div',
          { class: 'detail-section__label' },
          h('span', null, 'Password'),
          h('span', { style: { textTransform: 'none', letterSpacing: '0' } }, `Changed ${relativeTime(entry.passwordUpdatedAt)}`)
        ),
        h(
          'div',
          { class: 'plate' },
          passwordValue,
          h(
            'div',
            { class: 'plate__actions' },
            revealButton,
            h(
              'button',
              {
                class: 'icon-btn icon-btn--sm',
                type: 'button',
                'aria-label': 'Copy password',
                'data-tip': 'Copy',
                onClick: () => copyPassword(entry)
              },
              icon('copy', 14)
            ),
            h(
              'button',
              {
                class: 'icon-btn icon-btn--sm',
                type: 'button',
                'aria-label': 'Generate a new password',
                'data-tip': 'Regenerate',
                onClick: () => regenerateFor(entry)
              },
              icon('wand', 14)
            )
          )
        )
      )
    );

    /* website */
    if (entry.url) {
      body.append(
        h(
          'div',
          { class: 'detail-section' },
          h('div', { class: 'detail-section__label' }, 'Website'),
          h(
            'div',
            { class: 'plate' },
            h('span', { class: 'plate__value', style: { fontFamily: 'var(--font-sans)', letterSpacing: '0' } }, entry.url),
            h(
              'div',
              { class: 'plate__actions' },
              h(
                'a',
                {
                  class: 'icon-btn icon-btn--sm',
                  href: normalizeUrl(entry.url),
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  'aria-label': `Open ${entry.title} in a new tab`,
                  'data-tip': 'Open'
                },
                icon('external-link', 14)
              ),
              h(
                'button',
                {
                  class: 'icon-btn icon-btn--sm',
                  type: 'button',
                  'aria-label': 'Copy website address',
                  'data-tip': 'Copy',
                  onClick: () => copyWithClear(entry.url, { label: 'Website', clearAfterSeconds: 0 })
                },
                icon('copy', 14)
              )
            )
          )
        )
      );
    }

    /* notes */
    if (entry.notes) {
      body.append(
        h(
          'div',
          { class: 'detail-section' },
          h('div', { class: 'detail-section__label' }, 'Notes'),
          h('div', { class: 'detail-notes' }, entry.notes)
        )
      );
    }

    /* history */
    if (entry.history?.length) {
      const history = h('div', { class: 'history-list' });
      for (const item of entry.history.slice(0, 3)) {
        history.append(
          h(
            'div',
            { class: 'history-item' },
            h('span', { class: 'history-item__value' }, maskSecret(item.password, 24)),
            h('span', { class: 'history-item__when' }, relativeTime(item.changedAt)),
            h(
              'button',
              {
                class: 'icon-btn icon-btn--sm',
                type: 'button',
                'aria-label': 'Copy previous password',
                onClick: () => copyWithClear(item.password, {
                  label: 'Previous password',
                  clearAfterSeconds: store.settings.clipboardClearSeconds
                })
              },
              icon('copy', 13)
            )
          )
        );
      }

      body.append(
        h(
          'div',
          { class: 'detail-section' },
          h('div', { class: 'detail-section__label' }, 'Previous passwords'),
          history
        )
      );
    }

    /* meta footer */
    body.append(
      h(
        'div',
        { class: 'detail-meta' },
        h(
          'div',
          { class: 'detail-meta__item' },
          h('span', { class: 'detail-meta__key' }, 'Created'),
          h('span', { class: 'detail-meta__value' }, shortDate(entry.createdAt))
        ),
        h(
          'div',
          { class: 'detail-meta__item' },
          h('span', { class: 'detail-meta__key' }, 'Updated'),
          h('span', { class: 'detail-meta__value' }, relativeTime(entry.updatedAt))
        ),
        h(
          'div',
          { class: 'detail-meta__item' },
          h('span', { class: 'detail-meta__key' }, 'Password age'),
          h('span', { class: 'detail-meta__value' }, `${ageInDays(entry.passwordUpdatedAt)} ${pluralize(ageInDays(entry.passwordUpdatedAt), 'day')}`)
        )
      )
    );
  }

  /* --- actions -------------------------------------------------------- */

  function select(id) {
    state.selectedId = id;
    app.selectEntry(id);

    if (window.matchMedia('(max-width: 860px)').matches) {
      node.dataset.mobileView = 'detail';
    }

    for (const row of listPane.querySelectorAll('.entry-row')) {
      if (row.dataset.id === id) row.setAttribute('aria-current', 'true');
      else row.removeAttribute('aria-current');
    }

    renderDetail();
  }

  function toggleReveal(id) {
    if (state.revealed.has(id)) state.revealed.delete(id);
    else state.revealed.add(id);
    renderDetail();

    // Re-mask automatically so a value never sits on screen unattended.
    if (state.revealed.has(id)) {
      setTimeout(() => {
        if (state.revealed.has(id)) {
          state.revealed.delete(id);
          renderDetail();
        }
      }, 30000);
    }
  }

  async function copyPassword(entry) {
    if (!entry.password) {
      toast('This entry has no password saved.', { iconName: 'info' });
      return;
    }
    await copyWithClear(entry.password, {
      label: `Password for ${entry.title}`,
      clearAfterSeconds: store.settings.clipboardClearSeconds,
      iconName: 'key'
    });
  }

  async function copyUsername(entry) {
    const ok = await copyText(entry.username);
    if (ok) toastSuccess('Username copied');
    else toastError('Could not reach the clipboard.');
  }

  async function toggleFavorite(entry) {
    await store.toggleFavorite(entry.id);
    renderList();
    renderDetail();
  }

  async function moveEntry(entry) {
    const target = await folderPickerDialog({ folders: store.folders, currentId: entry.folderId });
    if (target === undefined) return;
    await store.moveEntry(entry.id, target);
    toast(target ? `Moved to ${store.folderName(target)}` : 'Removed from folder', { tone: 'success', iconName: 'folder' });
    app.refreshChrome();
    renderList();
    renderDetail();
  }

  async function editTags(entry) {
    const tags = await tagsDialog({ tags: entry.tags, suggestions: store.allTags() });
    if (!tags) return;
    await store.updateEntry(entry.id, { tags });
    renderList();
    renderDetail();
  }

  async function duplicateEntry(entry) {
    const copy = await store.duplicateEntry(entry.id);
    toast(`Duplicated as “${copy.title}”`, { tone: 'success', iconName: 'copy' });
    app.refreshChrome();
    renderList();
    select(copy.id);
  }

  async function removeEntry(entry) {
    const confirmed = await confirmDialog({
      title: `Delete “${entry.title}”?`,
      description: 'The entry is removed from this vault. You can undo for a few seconds after deleting.',
      confirmLabel: 'Delete entry',
      tone: 'danger'
    });
    if (!confirmed) return;

    state.pendingDelete = { entry: structuredClone(entry), index: store.entries.findIndex((item) => item.id === entry.id) };
    await store.deleteEntry(entry.id);

    if (state.selectedId === entry.id) {
      state.selectedId = null;
      node.dataset.mobileView = 'list';
      app.selectEntry(null);
    }

    app.refreshChrome();
    renderList();
    renderDetail();

    toast(`“${entry.title}” deleted`, {
      tone: 'info',
      iconName: 'trash',
      duration: 6500,
      action: {
        label: 'Undo',
        onClick: async () => {
          if (!state.pendingDelete) return;
          await store.restoreEntry(state.pendingDelete.entry, state.pendingDelete.index);
          state.pendingDelete = null;
          app.refreshChrome();
          renderList();
          select(entry.id);
          toastSuccess('Entry restored');
        }
      }
    });
  }

  async function regenerateFor(entry) {
    const defaults = store.settings.generatorDefaults.random;

    let next;
    try {
      next = generateRandom(defaults);
    } catch {
      toastError('The generator settings are not valid. Check the Generator tab.');
      return;
    }

    const confirmed = await confirmDialog({
      title: 'Replace this password?',
      description: `A new ${next.length}-character password will be generated and saved. The current one moves to history.`,
      confirmLabel: 'Replace password',
      tone: 'danger'
    });
    if (!confirmed) return;

    await store.updateEntry(entry.id, { password: next });
    state.revealed.add(entry.id);
    renderDetail();
    await copyWithClear(next, {
      label: 'New password',
      clearAfterSeconds: store.settings.clipboardClearSeconds,
      iconName: 'key'
    });
    toastSuccess('Password replaced and copied');
  }

  function createEntry() {
    openEntryEditor({
      store,
      onSaved: (entry) => {
        app.refreshChrome();
        renderList();
        select(entry.id);
      }
    });
  }

  function editEntry(entry) {
    openEntryEditor({
      store,
      entry,
      onSaved: (updated) => {
        app.refreshChrome();
        renderList();
        renderDetail();
      }
    });
  }

  /* --- assembly ------------------------------------------------------- */

  renderList();
  renderDetail();

  const unsubscribe = store.subscribe((event) => {
    if (event === 'entries' || event === 'folders') {
      if (state.selectedId && !store.findEntry(state.selectedId)) {
        state.selectedId = null;
        app.selectEntry(null);
      }
    }
  });

  return {
    node,
    destroy() {
      unsubscribe();
    },
    refresh() {
      app.refreshChrome();
      renderList();
      renderDetail();
    },
    createEntry,
    copySelected() {
      const entry = state.selectedId ? store.findEntry(state.selectedId) : null;
      if (entry) copyPassword(entry);
    },
    setFilter(filter) {
      state.filter = filter;
      renderList();
    }
  };
}
