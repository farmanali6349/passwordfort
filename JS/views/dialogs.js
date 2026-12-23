import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openDialog, confirmDialog } from '../ui/overlay.js';
import { toastError } from '../ui/toast.js';
import { FOLDER_COLORS } from '../core/store.js';

/**
 * Single-field prompt. Resolves the trimmed value, or null if cancelled.
 */
export function promptDialog({
  title,
  description = '',
  label,
  placeholder = '',
  value = '',
  confirmLabel = 'Save',
  type = 'text',
  maxLength = 64
}) {
  return new Promise((resolve) => {
    let settled = false;

    const input = h('input', {
      class: 'input',
      type,
      value,
      placeholder,
      maxlength: maxLength,
      autocomplete: 'off',
      spellcheck: 'false',
      id: 'prompt-input'
    });

    const submit = h(
      'button',
      { class: 'btn btn--primary', type: 'button', onClick: () => finish() },
      confirmLabel
    );

    const form = h(
      'form',
      {
        class: 'field',
        onSubmit: (event) => {
          event.preventDefault();
          finish();
        }
      },
      h('label', { class: 'field__label', for: 'prompt-input' }, label),
      input
    );

    if (description) {
      form.prepend(h('p', { class: 'field__hint', style: { marginBottom: '12px' } }, description));
    }

    const handle = openDialog({
      title,
      body: form,
      footer: [
        h('button', { class: 'btn btn--quiet', type: 'button', onClick: () => finish(true) }, 'Cancel'),
        submit
      ],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }
    });

    function finish(cancelled = false) {
      if (settled) return;
      settled = true;
      const next = cancelled ? null : input.value.trim();
      handle.close();
      resolve(next);
    }

    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  });
}

/**
 * Password prompt for a secret that exits the vault (export encryption,
 * encrypted import). Includes a reveal toggle because typing blind is worse.
 */
export function secretPromptDialog({
  title,
  description,
  label = 'Password',
  confirmLabel = 'Continue',
  minLength = 8,
  confirmLabel2 = null
}) {
  return new Promise((resolve) => {
    let settled = false;
    let revealed = false;

    const input = h('input', {
      class: 'input',
      type: 'password',
      autocomplete: 'new-password',
      minlength: minLength,
      id: 'secret-input'
    });

    const revealButton = h(
      'button',
      {
        class: 'icon-btn',
        type: 'button',
        'aria-label': 'Show password',
        onClick: () => {
          revealed = !revealed;
          input.type = revealed ? 'text' : 'password';
          revealButton.setAttribute('aria-label', revealed ? 'Hide password' : 'Show password');
          revealButton.replaceChildren(icon(revealed ? 'eye-off' : 'eye', 16));
        }
      },
      icon('eye', 16)
    );

    const error = h('p', { class: 'field__error', role: 'alert', hidden: true });

    const form = h(
      'form',
      {
        class: 'field',
        onSubmit: (event) => {
          event.preventDefault();
          finish();
        }
      },
      h('label', { class: 'field__label', for: 'secret-input' }, label),
      h('div', { class: 'input-group' }, input, h('div', { class: 'input-group__actions' }, revealButton)),
      h('p', { class: 'field__hint' }, `At least ${minLength} characters. Longer is stronger; this is separate from your master password.`),
      error
    );

    const submit = h('button', { class: 'btn btn--primary', type: 'button', onClick: () => finish() }, confirmLabel);

    const handle = openDialog({
      title,
      description,
      body: form,
      footer: [h('button', { class: 'btn btn--quiet', type: 'button', onClick: () => finish(true) }, 'Cancel'), submit],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }
    });

    function finish(cancelled = false) {
      if (settled) return;
      if (cancelled) {
        settled = true;
        handle.close();
        resolve(null);
        return;
      }

      const value = input.value;
      if (value.length < minLength) {
        error.hidden = false;
        error.textContent = `Use at least ${minLength} characters.`;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }

      settled = true;
      handle.close();
      resolve(value);
    }

    requestAnimationFrame(() => input.focus());
  });
}

/** Folder picker used by the entry editor and row menu. */
export function folderPickerDialog({ folders, currentId, allowNone = true }) {
  return new Promise((resolve) => {
    let settled = false;

    const list = h('div', { class: 'option-list', role: 'radiogroup', 'aria-label': 'Folder' });

    const options = allowNone ? [{ id: null, name: 'No folder', color: null }, ...folders] : folders;
    let selected = currentId ?? null;

    for (const folder of options) {
      const radio = h('input', {
        type: 'radio',
        name: 'folder-choice',
        value: folder.id ?? '',
        checked: selected === folder.id,
        class: 'sr-only'
      });

      radio.addEventListener('change', () => {
        selected = folder.id;
      });

      list.append(
        h(
          'label',
          { class: 'option-row', style: { cursor: 'pointer' } },
          h(
            'span',
            { class: 'option-row__text' },
            h(
              'span',
              { class: 'option-row__label', style: { display: 'flex', alignItems: 'center', gap: '8px' } },
              folder.color ? h('span', { class: 'rail__dot', style: { background: folder.color } }) : null,
              folder.name
            )
          ),
          radio
        )
      );
    }

    const handle = openDialog({
      title: 'Move to folder',
      body: list,
      footer: [
        h('button', { class: 'btn btn--quiet', type: 'button', onClick: () => finish(true) }, 'Cancel'),
        h('button', { class: 'btn btn--primary', type: 'button', onClick: () => finish() }, 'Move')
      ],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(undefined);
        }
      }
    });

    function finish(cancelled = false) {
      if (settled) return;
      settled = true;
      handle.close();
      resolve(cancelled ? undefined : selected);
    }
  });
}

/** Tag editor — add and remove chips without a full form. */
export function tagsDialog({ tags, suggestions = [] }) {
  return new Promise((resolve) => {
    let settled = false;
    const selected = new Set(tags);

    const input = h('input', { class: 'input', type: 'text', placeholder: 'Add a tag and press Enter', id: 'tag-input' });
    const chips = h('div', { class: 'chip-row', style: { minHeight: '24px' } });

    function renderChips() {
      chips.replaceChildren();
      if (selected.size === 0) {
        chips.append(h('span', { class: 'field__hint' }, 'No tags yet.'));
        return;
      }
      for (const tag of selected) {
        chips.append(
          h(
            'span',
            { class: 'chip chip--removable' },
            tag,
            h(
              'button',
              {
                class: 'chip__remove',
                type: 'button',
                'aria-label': `Remove ${tag}`,
                onClick: () => {
                  selected.delete(tag);
                  renderChips();
                }
              },
              icon('x', 9)
            )
          )
        );
      }
    }

    function commitInput() {
      const parts = input.value.split(',').map((part) => part.trim()).filter(Boolean);
      for (const part of parts) selected.add(part.slice(0, 24));
      input.value = '';
      renderChips();
    }

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ',') {
        event.preventDefault();
        commitInput();
      } else if (event.key === 'Backspace' && input.value === '' && selected.size) {
        const last = Array.from(selected).pop();
        selected.delete(last);
        renderChips();
      }
    });

    renderChips();

    const body = h(
      'div',
      { class: 'field' },
      h('label', { class: 'field__label', for: 'tag-input' }, 'Tags'),
      chips,
      input,
      suggestions.length
        ? h(
          'div',
          { style: { marginTop: '8px' } },
          h('p', { class: 'field__hint', style: { marginBottom: '6px' } }, 'Existing tags'),
          h(
            'div',
            { class: 'chip-row' },
            ...suggestions
              .filter((item) => !selected.has(item.name))
              .slice(0, 10)
              .map((item) =>
                h(
                  'button',
                  {
                    class: 'chip chip--outline',
                    type: 'button',
                    onClick: () => {
                      selected.add(item.name);
                      renderChips();
                    }
                  },
                  item.name,
                  h('span', { class: 'chip__count', style: { opacity: 0.6 } }, item.count)
                )
              )
          )
        )
        : null
    );

    const handle = openDialog({
      title: 'Edit tags',
      body,
      footer: [
        h('button', { class: 'btn btn--quiet', type: 'button', onClick: () => finish(true) }, 'Cancel'),
        h(
          'button',
          {
            class: 'btn btn--primary',
            type: 'button',
            onClick: () => {
              commitInput();
              finish();
            }
          },
          'Save tags'
        )
      ],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }
    });

    function finish(cancelled = false) {
      if (settled) return;
      settled = true;
      const value = cancelled ? null : Array.from(selected);
      handle.close();
      resolve(value);
    }

    requestAnimationFrame(() => input.focus());
  });
}

/** Folder management list with rename, recolor, delete. */
export function manageFoldersDialog({ store, onChanged }) {
  const body = h('div', { class: 'stack', style: { gap: '12px' } });

  function render() {
    body.replaceChildren();

    const folders = store.folders;
    if (!folders.length) {
      body.append(
        h(
          'p',
          { class: 'field__hint', style: { padding: '16px 0', textAlign: 'center' } },
          'No folders yet. Create one to group related entries.'
        )
      );
    }

    for (const folder of folders) {
      const count = store.entries.filter((entry) => entry.folderId === folder.id).length;

      body.append(
        h(
          'div',
          { class: 'settings-row', style: { padding: '8px 0', minHeight: '48px' } },
          h(
            'button',
            {
              class: 'rail__dot',
              type: 'button',
              style: { background: folder.color, width: '16px', height: '16px' },
              'aria-label': `Change colour for ${folder.name}`,
              onClick: () => cycleColor(folder)
            }
          ),
          h(
            'div',
            { class: 'settings-row__text' },
            h('span', { class: 'settings-row__label' }, folder.name),
            h('span', { class: 'settings-row__desc' }, `${count} ${count === 1 ? 'entry' : 'entries'}`)
          ),
          h(
            'div',
            { class: 'settings-row__control' },
            h(
              'button',
              {
                class: 'icon-btn icon-btn--sm',
                type: 'button',
                'aria-label': `Rename ${folder.name}`,
                onClick: async () => {
                  const name = await promptDialog({
                    title: 'Rename folder',
                    label: 'Folder name',
                    value: folder.name,
                    confirmLabel: 'Rename'
                  });
                  if (name) {
                    await store.renameFolder(folder.id, name);
                    render();
                    onChanged?.();
                  }
                }
              },
              icon('edit', 14)
            ),
            h(
              'button',
              {
                class: 'icon-btn icon-btn--sm icon-btn--danger',
                type: 'button',
                'aria-label': `Delete ${folder.name}`,
                onClick: async () => {
                  const confirmed = await confirmDialog({
                    title: `Delete "${folder.name}"?`,
                    description:
                      'Entries in this folder are kept and moved to no folder. Deleting a folder never deletes passwords.',
                    confirmLabel: 'Delete folder',
                    tone: 'danger'
                  });
                  if (confirmed) {
                    await store.deleteFolder(folder.id);
                    render();
                    onChanged?.();
                  }
                }
              },
              icon('trash', 14)
            )
          )
        )
      );
    }
  }

  async function cycleColor(folder) {
    const index = FOLDER_COLORS.indexOf(folder.color);
    const next = FOLDER_COLORS[(index + 1) % FOLDER_COLORS.length];
    await store.recolorFolder(folder.id, next);
    render();
    onChanged?.();
  }

  render();

  const handle = openDialog({
    title: 'Folders',
    description: 'Colour, rename, or remove a folder. Removing never touches the entries inside.',
    body,
    size: 'tall',
    footer: [
      h(
        'button',
        {
          class: 'btn btn--secondary',
          type: 'button',
          onClick: async () => {
            const name = await promptDialog({
              title: 'New folder',
              label: 'Folder name',
              placeholder: 'Work, Finance, Personal...',
              confirmLabel: 'Create folder'
            });
            if (name) {
              try {
                await store.addFolder(name);
                render();
                onChanged?.();
              } catch (error) {
                if (String(error.message) === 'DUPLICATE_FOLDER') {
                  toastError('A folder with that name already exists.');
                }
              }
            }
          }
        },
        icon('plus', 14),
        'New folder'
      ),
      h('button', { class: 'btn btn--primary', type: 'button', onClick: () => handle.close() }, 'Done')
    ]
  });

  return handle;
}
