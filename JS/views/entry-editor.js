/**
 * Password Fort — entry editor
 *
 * One dialog covers create and edit. Validation is inline and non-blocking:
 * the save button stays enabled, and errors appear on the field that caused
 * them, because a disabled submit hides what needs fixing.
 */

import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { openDialog } from '../ui/overlay.js';
import { toastSuccess, toastError } from '../ui/toast.js';
import { copyWithClear } from '../ui/clipboard.js';
import { promptDialog } from './dialogs.js';
import { generateRandom } from '../core/generator.js';
import { passStrengthMeter } from './partials.js';

const URL_PATTERN = /^(https?:\/\/|mailto:)/i;

export function openEntryEditor({ store, entry = null, onSaved, prefill = null }) {
  const isEdit = Boolean(entry);
  const folders = store.folders;

  const values = {
    title: entry?.title ?? prefill?.title ?? '',
    username: entry?.username ?? prefill?.username ?? '',
    password: entry?.password ?? prefill?.password ?? '',
    url: entry?.url ?? prefill?.url ?? '',
    notes: entry?.notes ?? prefill?.notes ?? '',
    folderId: entry?.folderId ?? prefill?.folderId ?? null,
    tags: entry?.tags ? [...entry.tags] : [...(prefill?.tags ?? [])],
    favorite: entry?.favorite ?? false
  };

  let revealed = isEdit === false;
  let tagInputValue = '';

  /* --- fields ---------------------------------------------------------- */

  const titleInput = h('input', {
    class: 'input',
    type: 'text',
    id: 'entry-title',
    value: values.title,
    autocomplete: 'off',
    placeholder: 'GitHub, Home router, Bank...',
    maxlength: '80'
  });

  const titleError = h('p', { class: 'field__error', role: 'alert', hidden: true }, 'Give the entry a title.');

  const usernameInput = h('input', {
    class: 'input',
    type: 'text',
    id: 'entry-username',
    value: values.username,
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'you@example.com or your-handle'
  });

  const passwordInput = h('input', {
    class: 'input input--mono',
    type: 'password',
    id: 'entry-password',
    value: values.password,
    autocomplete: 'new-password',
    spellcheck: 'false',
    placeholder: 'Paste or generate'
  });

  const revealButton = h(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      type: 'button',
      'aria-label': 'Show password',
      onClick: () => {
        revealed = !revealed;
        passwordInput.type = revealed ? 'text' : 'password';
        revealButton.replaceChildren(icon(revealed ? 'eye-off' : 'eye', 14));
        revealButton.setAttribute('aria-label', revealed ? 'Hide password' : 'Show password');
      }
    },
    icon('eye', 14)
  );

  const generateButton = h(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      type: 'button',
      'aria-label': 'Generate a password',
      'data-tip': 'Generate',
      onClick: () => {
        try {
          const next = generateRandom(store.settings.generatorDefaults.random);
          passwordInput.value = next;
          values.password = next;
          updateStrength();
          if (!revealed) {
            revealed = true;
            passwordInput.type = 'text';
            revealButton.replaceChildren(icon('eye-off', 14));
          }
          passwordInput.focus();
        } catch {
          toastError('Generator settings are invalid. Check the Generator tab.');
        }
      }
    },
    icon('wand', 14)
  );

  const strengthRow = h('div', { style: { marginTop: '6px' } });

  const urlInput = h('input', {
    class: 'input',
    type: 'text',
    id: 'entry-url',
    value: values.url,
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'https://example.com'
  });

  const urlHint = h('p', { class: 'field__error', role: 'alert', hidden: true }, 'Use a full address starting with https://');

  const notesInput = h('textarea', {
    class: 'textarea',
    id: 'entry-notes',
    rows: '3',
    maxlength: '4000',
    placeholder: 'Recovery codes, security questions, anything that helps future you.'
  });
  notesInput.value = values.notes;

  const folderSelect = h('select', { class: 'select', id: 'entry-folder' });
  folderSelect.append(h('option', { value: '' }, 'No folder'));
  for (const folder of folders) {
    folderSelect.append(
      h('option', { value: folder.id, selected: folder.id === values.folderId }, folder.name)
    );
  }
  folderSelect.addEventListener('change', () => {
    values.folderId = folderSelect.value || null;
  });

  const tagsChips = h('div', { class: 'chip-row', style: { minHeight: '22px' } });
  const tagInput = h('input', {
    class: 'input',
    type: 'text',
    id: 'entry-tags',
    placeholder: 'Type a tag, press Enter',
    autocomplete: 'off'
  });

  const favoriteInput = h('input', {
    type: 'checkbox',
    class: 'switch__input',
    id: 'entry-favorite',
    checked: values.favorite
  });
  favoriteInput.addEventListener('change', () => {
    values.favorite = favoriteInput.checked;
  });

  /* --- behaviour ------------------------------------------------------- */

  function renderTags() {
    tagsChips.replaceChildren();
    if (values.tags.length === 0) {
      tagsChips.append(h('span', { class: 'field__hint' }, 'No tags yet.'));
      return;
    }
    for (const tag of values.tags) {
      tagsChips.append(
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
                values.tags = values.tags.filter((item) => item !== tag);
                renderTags();
              }
            },
            icon('x', 9)
          )
        )
      );
    }
  }

  function addTag(raw) {
    const parts = String(raw)
      .split(',')
      .map((part) => part.trim().slice(0, 24))
      .filter(Boolean);
    for (const part of parts) {
      if (!values.tags.includes(part) && values.tags.length < 8) values.tags.push(part);
    }
    renderTags();
  }

  tagInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTag(tagInput.value);
      tagInput.value = '';
    } else if (event.key === 'Backspace' && !tagInput.value && values.tags.length) {
      values.tags.pop();
      renderTags();
    }
  });

  tagInput.addEventListener('blur', () => {
    if (tagInput.value.trim()) {
      addTag(tagInput.value);
      tagInput.value = '';
    }
  });

  function updateStrength() {
    strengthRow.replaceChildren();
    const value = passwordInput.value;
    if (!value) return;

    // Estimate only what this field contains. It is generation feedback for the
    // value in the box, not a verdict about the user's habits.
    const unique = new Set(value).size;
    const bits = Math.round(value.length * Math.log2(Math.max(2, unique)));
    const { level, label } = strengthBits(bits);

    strengthRow.append(
      h(
        'div',
        { class: 'row', style: { gap: '10px' } },
        h('div', { style: { flex: '1' } }, passStrengthMeter(bits)),
        h(
          'span',
          { style: { fontSize: 'var(--text-3xs)', color: 'var(--text-faint)', whiteSpace: 'nowrap' } },
          `${label} · ~${bits} bits`
        )
      )
    );
  }

  passwordInput.addEventListener('input', () => {
    values.password = passwordInput.value;
    updateStrength();
  });

  titleInput.addEventListener('input', () => {
    titleError.hidden = true;
    titleInput.removeAttribute('aria-invalid');
  });

  urlInput.addEventListener('input', () => {
    urlHint.hidden = true;
    urlInput.removeAttribute('aria-invalid');
  });

  /* --- layout ---------------------------------------------------------- */

  const form = h(
    'form',
    {
      id: 'entry-form',
      novalidate: true,
      onSubmit: (event) => {
        event.preventDefault();
        submit();
      }
    },
    h(
      'div',
      { class: 'form-grid' },
      h('div', { class: 'field field--full' }, h('label', { class: 'field__label', for: 'entry-title' }, 'Title'), titleInput, titleError),
      h(
        'div',
        { class: 'field field--full' },
        h('label', { class: 'field__label', for: 'entry-username' }, 'Username or email'),
        usernameInput
      ),
      h(
        'div',
        { class: 'field field--full' },
        h('label', { class: 'field__label', for: 'entry-password' }, 'Password'),
        h(
          'div',
          { class: 'input-group' },
          passwordInput,
          h('div', { class: 'input-group__actions' }, revealButton, generateButton)
        ),
        strengthRow
      ),
      h('div', { class: 'field field--full' }, h('label', { class: 'field__label', for: 'entry-url' }, 'Website', h('span', { class: 'field__optional' }, 'optional')), urlInput, urlHint),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'entry-folder' }, 'Folder', h('span', { class: 'field__optional' }, 'optional')),
        folderSelect
      ),
      h(
        'div',
        { class: 'field' },
        h(
          'label',
          { class: 'field__label', for: 'entry-tags' },
          'Tags',
          h(
            'button',
            {
              class: 'link-btn',
              type: 'button',
              style: { fontSize: 'var(--text-3xs)' },
              onClick: async () => {
                const name = await promptDialog({
                  title: 'New folder',
                  label: 'Folder name',
                  confirmLabel: 'Create folder'
                });
                if (!name) return;
                try {
                  const folder = await store.addFolder(name);
                  folderSelect.append(h('option', { value: folder.id, selected: true }, folder.name));
                  values.folderId = folder.id;
                } catch (error) {
                  toastError(String(error.message) === 'DUPLICATE_FOLDER' ? 'That folder already exists.' : 'Could not create folder.');
                }
              }
            },
            '+ folder'
          )
        ),
        tagsChips,
        tagInput
      ),
      h(
        'div',
        { class: 'field field--full' },
        h('label', { class: 'field__label', for: 'entry-notes' }, 'Notes', h('span', { class: 'field__optional' }, 'optional')),
        notesInput
      ),
      h(
        'div',
        { class: 'field field--full' },
        h(
          'label',
          { class: 'switch', for: 'entry-favorite' },
          favoriteInput,
          h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
          h(
            'span',
            { class: 'switch__text' },
            h('span', { class: 'switch__label' }, 'Pin to favorites'),
            h('span', { class: 'switch__desc' }, 'Favorites stay at the top of the vault list.')
          )
        )
      )
    )
  );

  /* --- submit ---------------------------------------------------------- */

  const saveButton = h(
    'button',
    { class: 'btn btn--primary', type: 'submit', form: 'entry-form' },
    isEdit ? 'Save changes' : 'Add entry'
  );

  let submitting = false;

  async function submit() {
    if (submitting) return;

    const title = titleInput.value.trim();
    const url = urlInput.value.trim();

    if (!title) {
      titleError.hidden = false;
      titleInput.setAttribute('aria-invalid', 'true');
      titleInput.focus();
      return;
    }

    if (url && !URL_PATTERN.test(url) && !/^[\w-]+(\.[\w-]+)+/.test(url)) {
      urlHint.hidden = false;
      urlInput.setAttribute('aria-invalid', 'true');
      urlInput.focus();
      return;
    }

    if (tagInput.value.trim()) addTag(tagInput.value);

    const payload = {
      title,
      username: usernameInput.value.trim(),
      password: passwordInput.value,
      url,
      notes: notesInput.value,
      folderId: values.folderId,
      tags: values.tags,
      favorite: values.favorite
    };

    submitting = true;
    saveButton.disabled = true;
    saveButton.replaceChildren(h('span', { class: 'btn__spinner' }), isEdit ? 'Saving...' : 'Adding...');

    try {
      const saved = isEdit
        ? await store.updateEntry(entry.id, payload)
        : await store.addEntry(payload);

      handle.close();
      toastSuccess(isEdit ? 'Entry updated' : `“${saved.title}” added`);

      if (!isEdit && saved.password && store.settings.confirmCopy) {
        copyWithClear(saved.password, {
          label: 'New entry password',
          clearAfterSeconds: store.settings.clipboardClearSeconds,
          iconName: 'key'
        });
      }

      onSaved?.(saved);
    } catch (error) {
      console.error(error);
      submitting = false;
      saveButton.disabled = false;
      saveButton.textContent = isEdit ? 'Save changes' : 'Add entry';
      toastError('The entry could not be saved. Check that storage is available.');
    }
  }

  const handle = openDialog({
    title: isEdit ? 'Edit entry' : 'New entry',
    description: isEdit
      ? 'Changes are encrypted and saved the moment you confirm.'
      : 'Everything is encrypted before it is written to this device.',
    body: form,
    size: 'wide',
    footer: [
      h('button', { class: 'btn btn--quiet', type: 'button', onClick: () => handle.close() }, 'Cancel'),
      saveButton
    ]
  });

  renderTags();
  updateStrength();

  requestAnimationFrame(() => {
    if (values.title) usernameInput.focus();
    else titleInput.focus();
  });

  return handle;
}

function strengthBits(bits) {
  if (bits < 40) return { level: 'weak', label: 'Weak' };
  if (bits < 64) return { level: 'fair', label: 'Fair' };
  if (bits < 96) return { level: 'good', label: 'Good' };
  return { level: 'strong', label: 'Strong' };
}
