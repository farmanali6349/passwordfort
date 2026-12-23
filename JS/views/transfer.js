import { h, clear } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, toastSuccess, toastError } from '../ui/toast.js';
import { confirmDialog, openDialog } from '../ui/overlay.js';
import { downloadBlob, debounce } from '../core/format.js';
import {
  toCsv,
  toNativeJson,
  toEncryptedBundle,
  fromEncryptedBundle,
  parseImportText,
  describeImportError,
  PASTE_EXAMPLE,
  analyzeImport,
  exportFilename
} from '../core/transfer.js';
import { copyWithClear } from '../ui/clipboard.js';
import { secretPromptDialog } from './dialogs.js';

const EXPORT_OPTIONS = [
  {
    id: 'pwf',
    iconName: 'shieldKey',
    title: 'Encrypted backup',
    tag: '.pwf',
    description: 'Password-protected and safe to store in cloud drives. Restores with this same app.',
    emphasis: true
  },
  {
    id: 'json',
    iconName: 'file-json',
    title: 'Plain JSON',
    tag: '.json',
    description: 'Readable backup. Every password is visible in the file, so keep it offline.',
    emphasis: false
  },
  {
    id: 'csv',
    iconName: 'file-text',
    title: 'Spreadsheet',
    tag: '.csv',
    description: 'Column format for Excel or other managers. Also unencrypted.',
    emphasis: false
  },
  {
    id: 'copy',
    iconName: 'copy',
    title: 'Copy JSON to clipboard',
    tag: 'clipboard',
    description: 'Paste the whole vault object into another tool. The clipboard clears itself afterwards.',
    emphasis: false
  }
];

export function renderTransfer(app) {
  const store = app.store;
  const node = h('div', { class: 'settings' });
  const inner = h('div', { class: 'settings__inner' });
  node.append(inner);

  let pendingImport = null;

  function render() {
    clear(inner);

    inner.append(
      h(
        'div',
        { class: 'settings-head' },
        h('h1', null, 'Import & export'),
        h('p', null, 'Move your vault in and out. Nothing here touches a network.')
      ),
      renderExportGroup(),
      renderImportGroup()
    );

    if (pendingImport) inner.append(renderPreview());
  }

  /* --- export --------------------------------------------------------- */

  function renderExportGroup() {
    const entries = store.entries;
    const folders = store.folders;

    const list = h('div', { class: 'export-list' });

    for (const option of EXPORT_OPTIONS) {
      list.append(
        h(
          'button',
          {
            class: 'export-card',
            type: 'button',
            dataset: { emphasis: String(option.emphasis) },
            disabled: entries.length === 0,
            onClick: () => runExport(option.id)
          },
          h('span', { class: 'export-card__icon' }, icon(option.iconName, 17)),
          h(
            'span',
            { class: 'export-card__text' },
            h('span', { class: 'export-card__title' }, option.title, h('span', { class: 'chip chip--outline' }, option.tag)),
            h('span', { class: 'export-card__desc' }, option.description)
          ),
          icon('download', 15)
        )
      );
    }

    return h(
      'section',
      { class: 'settings-group' },
      h(
        'div',
        { class: 'settings-group__head' },
        h(
          'div',
          { class: 'settings-group__title' },
          icon('download', 14),
          'Export',
          h(
            'span',
            { style: { marginInlineStart: 'auto', textTransform: 'none', letterSpacing: '0' } },
            `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}, ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}`
          )
        )
      ),
      h('div', { style: { padding: '12px' } }, list),
      entries.length === 0
        ? h('p', { class: 'field__hint', style: { padding: '0 16px 16px' } }, 'Add an entry before exporting; an empty backup helps nobody.')
        : null
    );
  }

  async function runExport(kind) {
    const entries = store.entries;
    if (!entries.length) {
      toast('There is nothing to export yet.', { iconName: 'info' });
      return;
    }

    if (kind === 'pwf') {
      const password = await secretPromptDialog({
        title: 'Protect the backup',
        description: 'This password encrypts the file itself. It does not change your master password, and it cannot be recovered.',
        label: 'Backup password',
        confirmLabel: 'Encrypt and download',
        minLength: 8
      });
      if (!password) return;

      const confirmed = await secretPromptDialog({
        title: 'Confirm the backup password',
        description: 'Type it again so a typo cannot lock you out of your own backup.',
        label: 'Backup password',
        confirmLabel: 'Download',
        minLength: 8
      });
      if (!confirmed) return;

      if (confirmed !== password) {
        toastError('The passwords did not match. Nothing was downloaded.');
        return;
      }

      try {
        const bundle = await toEncryptedBundle(entries, store.folders, store.settings, password);
        downloadBlob(exportFilename('pwf'), bundle, 'application/json');
        toastSuccess('Encrypted backup downloaded');
      } catch (error) {
        console.error(error);
        toastError('The backup could not be created.');
      }
      return;
    }

    if (kind === 'json') {
      const ok = await confirmDialog({
        title: 'Download a plain-text backup?',
        description: 'The JSON file contains every password in readable form. Only do this on a device you trust, and delete the file when you are done.',
        confirmLabel: 'Download JSON',
        requireText: 'EXPORT',
        tone: 'danger'
      });
      if (!ok) return;

      downloadBlob(exportFilename('json'), toNativeJson(entries, store.folders, store.settings), 'application/json');
      toastSuccess('JSON backup downloaded');
      return;
    }

    if (kind === 'copy') {
      const ok = await confirmDialog({
        title: 'Copy the vault as JSON?',
        description: 'Every password goes onto your clipboard in readable form. It is cleared automatically, but any app can read it while it is there.',
        confirmLabel: 'Copy JSON',
        requireText: 'EXPORT',
        tone: 'danger'
      });
      if (!ok) return;

      await copyWithClear(toNativeJson(entries, store.folders, store.settings), {
        label: 'Vault JSON',
        clearAfterSeconds: store.settings.clipboardClearSeconds,
        iconName: 'copy'
      });
      return;
    }

    const ok = await confirmDialog({
      title: 'Download a spreadsheet?',
      description: 'The CSV file contains every password in readable form. Only do this on a device you trust, and delete the file when you are done.',
      confirmLabel: 'Download CSV',
      requireText: 'EXPORT',
      tone: 'danger'
    });
    if (!ok) return;

    downloadBlob(exportFilename('csv'), toCsv(entries, store.folders), 'text/csv');
    toastSuccess('CSV downloaded');
  }

  /* --- import --------------------------------------------------------- */

  function renderImportGroup() {
    const fileInput = h('input', {
      type: 'file',
      accept: '.pwf,.json,.csv,text/csv,application/json',
      class: 'sr-only',
      id: 'import-file',
      onChange: (event) => {
        const file = event.target.files?.[0];
        if (file) handleFile(file);
        event.target.value = '';
      }
    });

    const dropZone = h(
      'label',
      {
        class: 'drop-zone',
        for: 'import-file',
        onDragover: (event) => {
          event.preventDefault();
          dropZone.dataset.dragging = 'true';
        },
        onDragleave: () => {
          dropZone.dataset.dragging = 'false';
        },
        onDrop: (event) => {
          event.preventDefault();
          dropZone.dataset.dragging = 'false';
          const file = event.dataTransfer?.files?.[0];
          if (file) handleFile(file);
        }
      },
      h('span', { class: 'drop-zone__icon' }, icon('upload', 20)),
      h('span', { class: 'drop-zone__title' }, 'Choose a file or drop it here'),
      h(
        'span',
        { class: 'drop-zone__hint' },
        'Password Fort backups (.pwf, .json) or a CSV from Chrome, Edge, Brave, Bitwarden, 1Password or LastPass.'
      )
    );

    return h(
      'section',
      { class: 'settings-group' },
      h(
        'div',
        { class: 'settings-group__head' },
        h('div', { class: 'settings-group__title' }, icon('upload', 14), 'Import')
      ),
      h(
        'div',
        { style: { padding: '12px', display: 'grid', gap: '12px' } },
        fileInput,
        dropZone,
        h(
          'div',
          { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              class: 'btn btn--secondary btn--sm',
              type: 'button',
              onClick: () => openPasteDialog()
            },
            icon('note', 14),
            'Paste JSON or CSV'
          ),
          h(
            'span',
            { class: 'field__hint', style: { alignSelf: 'center' } },
            'Just have a list of titles and passwords? Paste it straight in.'
          )
        )
      ),
      h(
        'div',
        { class: 'callout', style: { margin: '0 12px 12px' } },
        icon('shieldCheck', 15),
        h(
          'div',
          null,
          h('span', { class: 'callout__title' }, 'Previewed before anything is written'),
          'You will see how many entries are new or duplicated, and choose what happens to the duplicates.'
        )
      )
    );
  }

  /* --- paste import --------------------------------------------------- */

  function openPasteDialog() {
    const textarea = h('textarea', {
      class: 'textarea textarea--mono',
      id: 'paste-import',
      rows: '9',
      spellcheck: 'false',
      autocomplete: 'off',
      placeholder: PASTE_EXAMPLE
    });

    const status = h('p', { class: 'field__hint', role: 'status', 'aria-live': 'polite' },
      'Paste a JSON array, a JSON object with an "entries" list, or two-column CSV.');

    const summary = h('div', { class: 'chip-row', style: { minHeight: '22px' } });

    // The last successful parse, so the copy and download actions always export
    // exactly what the preview showed rather than whatever is in the box now.
    let parsed = null;

    const copyButton = h(
      'button',
      {
        class: 'btn btn--secondary btn--sm',
        type: 'button',
        disabled: true,
        onClick: async () => {
          if (!parsed) return;
          await copyWithClear(toNativeJson(parsed.entries, parsed.folders, null), {
            label: 'Pasted passwords as JSON',
            clearAfterSeconds: store.settings.clipboardClearSeconds,
            iconName: 'copy'
          });
        }
      },
      icon('copy', 14),
      'Copy JSON'
    );

    const downloadButton = h(
      'button',
      {
        class: 'btn btn--secondary btn--sm',
        type: 'button',
        disabled: true,
        onClick: () => {
          if (!parsed) return;
          downloadBlob(
            exportFilename('json').replace('.json', '-pasted.json'),
            toNativeJson(parsed.entries, parsed.folders, null),
            'application/json'
          );
          toastSuccess('Pasted entries exported as JSON');
        }
      },
      icon('download', 14),
      'Export .json'
    );

    const submit = h(
      'button',
      {
        class: 'btn btn--primary',
        type: 'button',
        disabled: true,
        onClick: () => {
          const text = textarea.value;
          handle.close();
          handleText(text);
        }
      },
      'Preview import'
    );

    const clipboardButton = h(
      'button',
      {
        class: 'btn btn--secondary btn--sm',
        type: 'button',
        onClick: async () => {
          try {
            const text = await navigator.clipboard.readText();
            if (!text.trim()) {
              toast('The clipboard is empty.', { iconName: 'info' });
              return;
            }
            textarea.value = text;
            evaluate();
            textarea.focus();
          } catch {
            toastError('The browser blocked clipboard access. Paste into the box with Ctrl+V instead.');
          }
        }
      },
      icon('copy', 14),
      'Paste from clipboard'
    );

    const exampleButton = h(
      'button',
      {
        class: 'btn btn--quiet btn--sm',
        type: 'button',
        onClick: () => {
          textarea.value = PASTE_EXAMPLE;
          evaluate();
          textarea.focus();
        }
      },
      'Load example'
    );

    const evaluate = debounce(() => {
      clear(summary);
      parsed = null;
      copyButton.disabled = true;
      downloadButton.disabled = true;

      const text = textarea.value.trim();

      if (!text) {
        status.textContent =
          'Paste a JSON array, a JSON object with an "entries" list, or two-column CSV.';
        status.style.color = '';
        submit.disabled = true;
        submit.textContent = 'Preview import';
        return;
      }

      try {
        const result = parseImportText(text);

        if (result.kind === 'encrypted') {
          status.textContent = 'This is an encrypted backup. You will be asked for its password next.';
          status.style.color = '';
          submit.disabled = false;
          submit.textContent = 'Unlock backup';
          return;
        }

        parsed = result;

        const count = result.entries.length;
        status.textContent =
          result.kind === 'csv'
            ? `Read as CSV${result.preset !== 'chrome' ? ` (${result.preset})` : ''}.`
            : 'Read as JSON.';
        status.style.color = '';

        summary.append(
          h('span', { class: 'chip chip--success' }, `${count} ${count === 1 ? 'entry' : 'entries'} ready`)
        );
        if (result.folders.length) {
          summary.append(
            h('span', { class: 'chip chip--outline' }, `${result.folders.length} ${result.folders.length === 1 ? 'folder' : 'folders'}`)
          );
        }
        if (result.ignored) {
          summary.append(
            h('span', { class: 'chip chip--warn' }, `${result.ignored} skipped (no password)`)
          );
        }

        copyButton.disabled = false;
        downloadButton.disabled = false;
        submit.disabled = count === 0;
        submit.textContent = 'Preview import';
      } catch (error) {
        status.textContent = describeImportError(error);
        status.style.color = 'var(--danger-text)';
        submit.disabled = true;
        submit.textContent = 'Preview import';
      }
    }, 150);

    textarea.addEventListener('input', evaluate);
    textarea.addEventListener('paste', () => setTimeout(evaluate, 0));

    const body = h(
      'div',
      { style: { display: 'grid', gap: '12px' } },
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'paste-import' }, 'Pasted passwords'),
        textarea,
        summary,
        status
      ),
      h(
        'div',
        { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
        clipboardButton,
        exampleButton
      ),
      h(
        'div',
        { class: 'preset-actions' },
        h('span', { class: 'preset-actions__label' }, 'Take it with you'),
        h(
          'div',
          { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
          copyButton,
          downloadButton
        )
      ),
      h(
        'div',
        { class: 'callout' },
        icon('key', 15),
        h(
          'div',
          null,
          h('span', { class: 'callout__title' }, 'Only a title and a password are required'),
          'Every other field is optional. Duplicates are detected on title plus username, and nothing is saved until you confirm the preview.'
        )
      )
    );

    const handle = openDialog({
      title: 'Paste passwords',
      description: 'Bring in a list you already have, without creating a file first.',
      body,
      size: 'wide',
      footer: [
        h('button', { class: 'btn btn--quiet', type: 'button', onClick: () => handle.close() }, 'Cancel'),
        submit
      ]
    });

    requestAnimationFrame(() => textarea.focus());

    return handle;
  }

  /* --- reading pasted text or a file ---------------------------------- */

  async function handleText(text) {
    try {
      const parsed = parseImportText(text);

      if (parsed.kind === 'encrypted') {
        await handleEncrypted(text);
        return;
      }

      stageImport(parsed.entries, parsed.folders, parsed.kind, {
        ignored: parsed.ignored,
        preset: parsed.preset
      });
    } catch (error) {
      console.error(error);
      toastError(describeImportError(error));
    }
  }

  async function handleFile(file) {
    const sizeLimit = 12 * 1024 * 1024;
    if (file.size > sizeLimit) {
      toastError('That file is larger than 12 MB. Import a smaller backup.');
      return;
    }

    const text = await file.text();

    // A .pwf extension wins even if the body is truncated or malformed.
    if (file.name.toLowerCase().endsWith('.pwf')) {
      await handleEncrypted(text);
      return;
    }

    await handleText(text);
  }

  async function handleEncrypted(text) {
    const password = await secretPromptDialog({
      title: 'Unlock the backup',
      description: 'Enter the password used when this backup was created.',
      label: 'Backup password',
      confirmLabel: 'Decrypt',
      minLength: 1
    });
    if (!password) return;

    try {
      const result = await fromEncryptedBundle(text, password);
      stageImport(result.entries, result.folders, 'pwf');
    } catch (error) {
      toastError(
        String(error.message) === 'WRONG_PASSWORD'
          ? 'That password did not unlock the backup.'
          : 'The backup could not be decrypted.'
      );
    }
  }

  function stageImport(entries, folders, source, meta = {}) {
    const analysis = analyzeImport(entries, store.entries);
    pendingImport = { entries, folders, source, analysis, meta, strategy: 'skip' };
    render();
    inner.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* --- preview -------------------------------------------------------- */

  function renderPreview() {
    const { entries, folders, analysis, meta, source } = pendingImport;

    const totals = h(
      'div',
      { class: 'totals' },
      totalChip('Found', entries.length, ''),
      totalChip('New', analysis.totals.fresh, 'good'),
      totalChip('Duplicates', analysis.totals.duplicate, analysis.totals.duplicate ? 'warn' : ''),
      totalChip('Repeats', analysis.totals.repeated, analysis.totals.repeated ? 'warn' : '')
    );

    const strategySelect = h('select', { class: 'select', 'aria-label': 'Duplicate handling' });
    const strategies = [
      { value: 'skip', label: 'Skip duplicates' },
      { value: 'overwrite', label: 'Overwrite existing' },
      { value: 'duplicate', label: 'Keep both' }
    ];

    for (const option of strategies) {
      strategySelect.append(
        h(
          'option',
          { value: option.value, selected: pendingImport.strategy === option.value },
          option.label
        )
      );
    }

    strategySelect.addEventListener('change', () => {
      pendingImport.strategy = strategySelect.value;
    });

    const table = h('table', { class: 'preview-table' });
    table.append(
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, 'Title'),
          h('th', null, 'Username'),
          h('th', null, 'Status')
        )
      )
    );

    const tbody = h('tbody');
    for (const row of analysis.rows.slice(0, 60)) {
      const tone =
        row.status === 'new' ? 'chip--success' : row.status === 'duplicate' ? 'chip--warn' : 'chip--outline';
      const label = row.status === 'new' ? 'New' : row.status === 'duplicate' ? 'Duplicate' : 'Repeated';

      tbody.append(
        h(
          'tr',
          null,
          h('td', { style: { fontWeight: '500' } }, row.entry.title),
          h('td', { style: { color: 'var(--text-muted)' } }, row.entry.username || '—'),
          h('td', null, h('span', { class: `chip ${tone}` }, label))
        )
      );
    }
    table.append(tbody);

    const commitButton = h(
      'button',
      {
        class: 'btn btn--primary',
        type: 'button',
        onClick: async () => {
          commitButton.disabled = true;
          commitButton.replaceChildren(h('span', { class: 'btn__spinner' }), 'Importing...');

          try {
            const result = await store.mergeImport(entries, folders, { strategy: pendingImport.strategy });
            const importedCount = result.added + result.updated;
            pendingImport = null;
            app.refreshChrome();
            render();
            toastSuccess(
              `${importedCount} ${importedCount === 1 ? 'entry' : 'entries'} imported` +
              (result.skipped ? `, ${result.skipped} skipped` : '')
            );
          } catch (error) {
            console.error(error);
            commitButton.disabled = false;
            commitButton.textContent = 'Import entries';
            toastError('The import could not be written. Check available storage.');
          }
        }
      },
      icon('download', 14),
      `Import ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`
    );

    const details = [];

    if (folders.length) {
      details.push(
        h(
          'p',
          { class: 'field__hint' },
          `${folders.length} new ${folders.length === 1 ? 'folder' : 'folders'} will be created: ${folders
            .slice(0, 5)
            .map((folder) => folder.name)
            .join(', ')}${folders.length > 5 ? '…' : ''}`
        )
      );
    }

    if (meta.ignored) {
      details.push(h('p', { class: 'field__hint' }, `${meta.ignored} rows had no password and were skipped.`));
    }

    return h(
      'section',
      { class: 'settings-group', style: { marginTop: '24px' } },
      h(
        'div',
        { class: 'settings-group__head' },
        h(
          'div',
          { class: 'settings-group__title' },
          icon('layers', 14),
          `Preview · ${source === 'csv' ? 'CSV' : source === 'pwf' ? 'encrypted backup' : 'JSON backup'}`,
          h(
            'button',
            {
              class: 'link-btn',
              type: 'button',
              style: { marginInlineStart: 'auto', textTransform: 'none', letterSpacing: '0' },
              onClick: () => {
                pendingImport = null;
                render();
              }
            },
            'Cancel'
          )
        )
      ),
      h(
        'div',
        { style: { padding: '12px', display: 'grid', gap: '12px' } },
        totals,
        h('div', { class: 'preview-table__scroll' }, table),
        ...details,
        h(
          'div',
          { class: 'row', style: { gap: '8px', flexWrap: 'wrap', justifyContent: 'space-between' } },
          h('div', { class: 'field', style: { minWidth: '12rem' } }, h('span', { class: 'field__label' }, 'If an entry already exists'), strategySelect),
          commitButton
        )
      )
    );
  }

  function totalChip(label, value, tone) {
    return h(
      'div',
      { class: 'total-chip', dataset: { tone } },
      h('span', { class: 'total-chip__value' }, value),
      h('span', { class: 'total-chip__label' }, label)
    );
  }

  render();

  return {
    node,
    destroy() {},
    refresh: render
  };
}
