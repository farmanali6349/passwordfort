import { h, clear } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, toastSuccess, toastError } from '../ui/toast.js';
import { confirmDialog, openDialog } from '../ui/overlay.js';
import { downloadBlob, timestampSlug, ageInDays, relativeTime, formatBytes } from '../core/format.js';
import { recoveryKitText } from '../core/transfer.js';
import { APP_VERSION, VAULT_KEY, PREFS_KEY } from '../core/store.js';
import { manageFoldersDialog, secretPromptDialog } from './dialogs.js';

export function renderSettings(app) {
  const store = app.store;
  const node = h('div', { class: 'settings' });
  const inner = h('div', { class: 'settings__inner' });
  node.append(inner);

  function render() {
    clear(inner);

    inner.append(
      h(
        'div',
        { class: 'settings-head' },
        h('h1', null, 'Settings'),
        h('p', null, 'Appearance, security and the keys that protect this vault.')
      ),
      renderAppearance(),
      renderSecurity(),
      renderHealth(),
      renderOrganization(),
      renderData(),
      renderAbout()
    );
  }

  /* --- appearance ------------------------------------------------------ */

  function segmented(options, current, onChange, ariaLabel) {
    const wrap = h('div', { class: 'segmented', role: 'group', 'aria-label': ariaLabel });
    for (const option of options) {
      wrap.append(
        h(
          'button',
          {
            class: 'segmented__item',
            type: 'button',
            'aria-pressed': String(current === option.value),
            'aria-selected': String(current === option.value),
            onClick: () => {
              onChange(option.value);
              render();
            }
          },
          option.iconName ? icon(option.iconName, 14) : null,
          option.label
        )
      );
    }
    return wrap;
  }

  function renderAppearance() {
    return h(
      'section',
      { class: 'settings-group' },
      groupHead('palette', 'Appearance'),
      settingsRow({
        label: 'Theme',
        description: 'System follows your operating system setting.',
        control: segmented(
          [
            { value: 'system', label: 'System', iconName: 'monitor' },
            { value: 'light', label: 'Light', iconName: 'sun' },
            { value: 'dark', label: 'Dark', iconName: 'moon' }
          ],
          store.prefs.theme,
          (next) => app.setTheme(next),
          'Theme'
        )
      }),
      settingsRow({
        label: 'Density',
        description: 'Compact fits more entries on screen.',
        control: segmented(
          [
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' }
          ],
          store.prefs.density,
          (next) => app.setDensity(next),
          'Density'
        )
      }),
      settingsRow({
        label: 'Motion',
        description: 'Reduced turns off animation and transitions.',
        control: segmented(
          [
            { value: 'standard', label: 'Standard' },
            { value: 'reduced', label: 'Reduced' }
          ],
          store.prefs.motion,
          (next) => app.setMotion(next),
          'Motion'
        )
      })
    );
  }

  /* --- security -------------------------------------------------------- */

  function renderSecurity() {
    const settings = store.settings;

    const autoLock = h('select', { class: 'select', 'aria-label': 'Auto-lock timeout' });
    for (const minutes of [1, 5, 15, 30, 60, 0]) {
      autoLock.append(
        h(
          'option',
          { value: String(minutes), selected: settings.autoLockMinutes === minutes },
          minutes === 0 ? 'Never' : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
        )
      );
    }
    autoLock.addEventListener('change', async () => {
      await store.saveSettings({ autoLockMinutes: Number(autoLock.value) });
      app.store.startIdleWatch(() => app.lock());
      toastSuccess('Auto-lock updated');
    });

    const clipboard = h('select', { class: 'select', 'aria-label': 'Clipboard clear delay' });
    for (const seconds of [10, 30, 60, 120, 0]) {
      clipboard.append(
        h(
          'option',
          { value: String(seconds), selected: settings.clipboardClearSeconds === seconds },
          seconds === 0 ? 'Never clear' : `${seconds} seconds`
        )
      );
    }
    clipboard.addEventListener('change', async () => {
      await store.saveSettings({ clipboardClearSeconds: Number(clipboard.value) });
      toastSuccess('Clipboard behaviour updated');
    });

    const lockOnHide = h('input', {
      type: 'checkbox',
      class: 'switch__input',
      checked: settings.lockOnHide,
      onChange: async (event) => {
        await store.saveSettings({ lockOnHide: event.target.checked });
        toastSuccess(event.target.checked ? 'Vault locks when the tab is hidden' : 'Vault stays unlocked in the background');
      }
    });

    return h(
      'section',
      { class: 'settings-group' },
      groupHead('lock', 'Security'),
      settingsRow({
        label: 'Change master password',
        description: 'Re-wraps the vault key. Entries are not re-encrypted, so the operation is fast and safe.',
        control: h(
          'button',
          { class: 'btn btn--secondary btn--sm', type: 'button', onClick: changeMasterPassword },
          icon('key', 14),
          'Change'
        )
      }),
      settingsRow({
        label: 'Quick-unlock PIN',
        description: store.hasPin()
          ? 'A PIN unlocks this device after one master-password unlock per session. Weaker than the master password by design.'
          : 'Skip typing the master password on this device. Still requires one master unlock per browser session.',
        control: store.hasPin()
          ? h(
            'div',
            { class: 'row', style: { gap: '6px' } },
            h(
              'button',
              { class: 'btn btn--secondary btn--sm', type: 'button', onClick: () => configurePin(true) },
              'Change'
            ),
            h(
              'button',
              { class: 'btn btn--danger-quiet btn--sm', type: 'button', onClick: removePin },
              'Remove'
            )
          )
          : h(
            'button',
            { class: 'btn btn--secondary btn--sm', type: 'button', onClick: () => configurePin(false) },
            icon('pin', 14),
            'Set PIN'
          )
      }),
      settingsRow({
        label: 'Recovery key',
        description: store.hasRecovery()
          ? 'Rotating issues a new key and invalidates the old one immediately.'
          : 'No recovery key is registered. Without one, a forgotten master password means permanent loss.',
        control: h(
          'button',
          { class: 'btn btn--secondary btn--sm', type: 'button', onClick: rotateRecovery },
          icon('refresh', 14),
          store.hasRecovery() ? 'Rotate' : 'Create'
        )
      }),
      settingsRow({
        label: 'Auto-lock',
        description: 'Locks the vault after a period without input.',
        control: autoLock
      }),
      settingsRow({
        label: 'Clear clipboard',
        description: 'Overwrites the clipboard after copying a secret.',
        control: clipboard
      }),
      settingsRow({
        label: 'Lock when tab is hidden',
        description: 'Switching away from this tab locks the vault immediately.',
        control: h(
          'label',
          { class: 'switch', for: 'lock-hide' },
          lockOnHide,
          h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
          h('span', { class: 'sr-only' }, 'Lock when tab is hidden')
        )
      })
    );
  }

  async function changeMasterPassword() {
    const current = await secretPromptDialog({
      title: 'Confirm your current password',
      description: 'The vault key is re-wrapped, so no entry data is rewritten.',
      label: 'Current master password',
      confirmLabel: 'Continue',
      minLength: 1
    });
    if (!current) return;

    const next = await secretPromptDialog({
      title: 'New master password',
      description: 'Use at least 12 characters. A long passphrase beats a short complicated string.',
      label: 'New master password',
      confirmLabel: 'Continue',
      minLength: 10
    });
    if (!next) return;

    const repeat = await secretPromptDialog({
      title: 'Confirm the new password',
      label: 'New master password',
      confirmLabel: 'Change password',
      minLength: 10
    });
    if (repeat !== next) {
      toastError('The new passwords did not match. Nothing changed.');
      return;
    }

    try {
      await store.changeMasterPassword(current, next);
      toastSuccess('Master password changed');
      render();
    } catch (error) {
      toastError(
        String(error.message) === 'WRONG_PASSWORD'
          ? 'The current password was wrong.'
          : 'The password could not be changed.'
      );
    }
  }

  async function configurePin(isChange) {
    const pin = await pinDialog({ title: isChange ? 'Change PIN' : 'Set a quick-unlock PIN' });
    if (!pin) return;

    const confirm = await pinDialog({ title: 'Confirm PIN', expectLength: pin.length });
    if (confirm !== pin) {
      toastError('The PINs did not match. Nothing changed.');
      return;
    }

    try {
      await store.setPin(pin);
      toastSuccess(isChange ? 'PIN updated' : 'PIN set for this device');
      render();
    } catch (error) {
      toastError('The PIN could not be saved.');
    }
  }

  async function removePin() {
    const confirmed = await confirmDialog({
      title: 'Remove the quick-unlock PIN?',
      description: 'You will need the master password every time this vault is locked.',
      confirmLabel: 'Remove PIN',
      tone: 'danger'
    });
    if (!confirmed) return;
    await store.removePin();
    toastSuccess('PIN removed');
    render();
  }

  async function rotateRecovery() {
    const confirmed = await confirmDialog({
      title: store.hasRecovery() ? 'Rotate the recovery key?' : 'Create a recovery key?',
      description: store.hasRecovery()
        ? 'A new key is generated and downloaded. The previous key stops working immediately, so make sure you have the new copy before closing this dialog.'
        : 'A recovery key lets you open the vault if you forget the master password. It is shown once and stored nowhere else.',
      confirmLabel: store.hasRecovery() ? 'Rotate key' : 'Create key',
      tone: store.hasRecovery() ? 'danger' : 'default'
    });
    if (!confirmed) return;

    try {
      const key = await store.rotateRecoveryKey();
      showRecoveryKey(key);
      render();
    } catch (error) {
      toastError('The recovery key could not be created.');
    }
  }

  function showRecoveryKey(key) {
    const fingerprint = String(store.record?.vaultId ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();

    const handle = openDialog({
      title: 'Your new recovery key',
      description: 'This is the only copy. Store it offline before closing this dialog.',
      body: h(
        'div',
        { class: 'stack', style: { gap: '12px' } },
        h('div', { class: 'key-display' }, key),
        h(
          'div',
          { class: 'callout callout--warn' },
          icon('alert', 15),
          h(
            'div',
            null,
            h('span', { class: 'callout__title' }, 'Previous keys no longer work'),
            'If you printed or saved the old key, destroy it now. It cannot open this vault any more.'
          )
        )
      ),
      footer: [
        h(
          'button',
          {
            class: 'btn btn--secondary',
            type: 'button',
            onClick: () => {
              downloadBlob(`passwordfort-recovery-${timestampSlug()}.txt`, recoveryKitText(key, fingerprint), 'text/plain');
              toastSuccess('Recovery kit downloaded');
            }
          },
          icon('download', 14),
          'Download kit'
        ),
        h('button', { class: 'btn btn--primary', type: 'button', onClick: () => handle.close() }, 'Done')
      ]
    });
  }

  /* --- health ---------------------------------------------------------- */

  function renderHealth() {
    const entries = store.entries;

    const passwordCounts = new Map();
    for (const entry of entries) {
      if (!entry.password) continue;
      passwordCounts.set(entry.password, (passwordCounts.get(entry.password) ?? 0) + 1);
    }

    const reused = entries.filter((entry) => entry.password && passwordCounts.get(entry.password) > 1);
    const stale = entries.filter((entry) => ageInDays(entry.passwordUpdatedAt) > 365);
    const incomplete = entries.filter((entry) => !entry.username || !entry.url);

    const card = (label, value, tone, onClick) =>
      h(
        'button',
        { class: 'health-card', type: 'button', onClick },
        h('span', { class: 'health-card__value', dataset: { tone } }, value),
        h('span', { class: 'health-card__label' }, label)
      );

    return h(
      'section',
      { class: 'settings-group' },
      groupHead('shieldCheck', 'Vault health'),
      h(
        'div',
        { class: 'health-grid' },
        card('Entries', entries.length, '', () => app.navigate('vault')),
        card('Reused passwords', reused.length, reused.length ? 'danger' : 'good', () => showHealthList('Reused passwords', reused, 'These entries share a password with at least one other. If one site leaks, all of them are exposed.')),
        card('Over a year old', stale.length, stale.length ? 'warn' : 'good', () => showHealthList('Passwords older than a year', stale, 'Rotating these on the sites that matter most limits the value of an old leak.')),
        card('Missing details', incomplete.length, incomplete.length ? 'warn' : 'good', () => showHealthList('Missing a username or website', incomplete, 'These entries lack a username or URL, which makes them harder to recognise later.'))
      ),
      h(
        'p',
        { class: 'field__hint', style: { padding: '0 16px 16px' } },
        'This is a housekeeping view, not a strength score. Password Fort estimates nothing about how guessable a password is.'
      )
    );
  }

  function showHealthList(title, entries, explanation) {
    const body = h('div', { class: 'stack', style: { gap: '8px' } });
    body.append(h('p', { class: 'field__hint' }, explanation));

    if (entries.length === 0) {
      body.append(
        h(
          'div',
          { class: 'callout callout--accent' },
          icon('check-circle', 15),
          h('div', null, 'Nothing to fix here.')
        )
      );
    } else {
      const list = h('div', { class: 'stack', style: { gap: '2px' } });
      for (const entry of entries.slice(0, 40)) {
        list.append(
          h(
            'button',
            {
              class: 'menu__item',
              type: 'button',
              onClick: () => {
                handle.close();
                app.navigate('vault', entry.id);
              }
            },
            h('span', { class: 'avatar avatar--sm', style: { '--tint': entry.title.length * 37 % 360 } }, entry.title.slice(0, 2).toUpperCase()),
            h('span', { class: 'grow truncate' }, entry.title),
            h('span', { style: { fontSize: 'var(--text-3xs)', color: 'var(--text-faint)' } }, relativeTime(entry.updatedAt))
          )
        );
      }
      body.append(list);
      if (entries.length > 40) {
        body.append(h('p', { class: 'field__hint' }, `Showing the first 40 of ${entries.length}.`));
      }
    }

    const handle = openDialog({
      title,
      body,
      footer: [h('button', { class: 'btn btn--primary', type: 'button', onClick: () => handle.close() }, 'Close')]
    });
  }

  /* --- organization ---------------------------------------------------- */

  function renderOrganization() {
    const counts = store.counts();

    return h(
      'section',
      { class: 'settings-group' },
      groupHead('folder', 'Organization'),
      settingsRow({
        label: 'Folders',
        description: `${store.folders.length} ${store.folders.length === 1 ? 'folder' : 'folders'} holding ${counts.total} ${counts.total === 1 ? 'entry' : 'entries'}.`,
        control: h(
          'button',
          {
            class: 'btn btn--secondary btn--sm',
            type: 'button',
            onClick: () =>
              manageFoldersDialog({
                store,
                onChanged: () => {
                  app.refreshChrome();
                  render();
                }
              })
          },
          icon('folder', 14),
          'Manage'
        )
      }),
      settingsRow({
        label: 'Favorites',
        description: 'Pinned entries always sort to the top of the vault list.',
        control: h('span', { class: 'chip chip--accent' }, counts.favorites)
      })
    );
  }

  /* --- data ------------------------------------------------------------ */

  function renderData() {
    const raw = (() => {
      try {
        return localStorage.getItem(VAULT_KEY)?.length ?? 0;
      } catch {
        return 0;
      }
    })();

    return h(
      'section',
      { class: 'settings-group' },
      groupHead('database', 'Data'),
      settingsRow({
        label: 'Back up or restore',
        description: `Encrypted vault on this device: ${formatBytes(raw)}.`,
        control: h(
          'button',
          { class: 'btn btn--secondary btn--sm', type: 'button', onClick: () => app.navigate('transfer') },
          icon('database', 14),
          'Open transfer'
        )
      }),
      settingsRow({
        label: 'Erase this vault',
        description: 'Deletes the encrypted vault and every key on this device. There is no undo and no server copy.',
        control: h(
          'button',
          { class: 'btn btn--danger-quiet btn--sm', type: 'button', onClick: eraseVault },
          icon('trash', 14),
          'Erase'
        )
      })
    );
  }

  async function eraseVault() {
    const first = await confirmDialog({
      title: 'Erase the entire vault?',
      description: 'Every entry, folder and key is deleted from this browser. Export a backup first if you might want any of it back.',
      confirmLabel: 'Continue',
      tone: 'danger'
    });
    if (!first) return;

    const second = await confirmDialog({
      title: 'This cannot be undone',
      description: 'Type ERASE to permanently delete the vault and start over.',
      confirmLabel: 'Erase everything',
      requireText: 'ERASE',
      tone: 'danger'
    });
    if (!second) return;

    try {
      localStorage.removeItem(VAULT_KEY);
      localStorage.removeItem(PREFS_KEY);
      store.destroy();
      toast('Vault erased', { tone: 'danger', iconName: 'trash', duration: 4000 });
      setTimeout(() => location.reload(), 700);
    } catch (error) {
      toastError('The vault could not be erased. Clear site data manually.');
    }
  }

  /* --- about ----------------------------------------------------------- */

  function renderAbout() {
    return h(
      'section',
      { class: 'settings-group' },
      groupHead('info', 'About'),
      h(
        'div',
        { style: { padding: '16px', display: 'grid', gap: '12px' } },
        h(
          'div',
          { class: 'row', style: { gap: '10px' } },
          h('strong', { style: { fontSize: 'var(--text-sm)' } }, `Password Fort ${APP_VERSION}`),
          h('span', { class: 'chip chip--outline' }, 'local-first')
        ),
        h(
          'p',
          { class: 'field__hint' },
          'Entries are encrypted with AES-256-GCM. The key is derived from your master password with PBKDF2-SHA256 at 600,000 iterations. Nothing is transmitted anywhere; there is no account, no sync and no analytics.'
        ),
        h(
          'div',
          { class: 'callout' },
          icon('shieldAlert', 15),
          h(
            'div',
            null,
            h('span', { class: 'callout__title' }, 'What this does not protect against'),
            'Malware on this machine, a compromised browser extension, or someone who already knows your master password. A local vault protects data at rest, not a compromised device.'
          )
        ),
        h(
          'p',
          { class: 'field__hint' },
          'Original concept and design by ',
          h('a', { href: 'https://www.linkedin.com/in/farmanali6349/', target: '_blank', rel: 'noopener noreferrer' }, 'Farman Ali'),
          '.'
        )
      )
    );
  }

  /* --- shared bits ----------------------------------------------------- */

  function groupHead(iconName, title) {
    return h(
      'div',
      { class: 'settings-group__head' },
      h('div', { class: 'settings-group__title' }, icon(iconName, 14), title)
    );
  }

  function settingsRow({ label, description, control, stack = false }) {
    return h(
      'div',
      { class: `settings-row${stack ? ' settings-row--stack' : ''}` },
      h(
        'div',
        { class: 'settings-row__text' },
        h('span', { class: 'settings-row__label' }, label),
        description ? h('span', { class: 'settings-row__desc' }, description) : null
      ),
      h('div', { class: 'settings-row__control' }, control)
    );
  }

  render();

  return {
    node,
    destroy() {},
    refresh: render
  };
}

/* -------------------------------------------------------------------------
   PIN entry dialog with dots and a keypad
   ------------------------------------------------------------------------- */

function pinDialog({ title, expectLength = null }) {
  return new Promise((resolve) => {
    let settled = false;
    let digits = '';
    const minLength = 4;
    const maxLength = 10;

    const dots = h('div', { class: 'pin-display', 'aria-hidden': 'true' });
    const hint = h(
      'p',
      { class: 'field__hint', style: { textAlign: 'center' } },
      expectLength
        ? `Enter the ${expectLength}-digit PIN again.`
        : `Between ${minLength} and ${maxLength} digits.`
    );

    // When confirming we know the exact length. When creating, the row grows
    // from the minimum as digits arrive, instead of showing ten empty slots.
    function renderDots() {
      dots.replaceChildren();
      const total = expectLength ?? Math.max(minLength, Math.min(maxLength, digits.length || minLength));
      for (let index = 0; index < total; index += 1) {
        dots.append(h('span', { class: 'pin-dot', dataset: { filled: String(index < digits.length) } }));
      }
    }

    function press(digit) {
      if (digits.length >= (expectLength ?? maxLength)) return;
      digits += digit;
      renderDots();
      update();
    }

    function backspace() {
      digits = digits.slice(0, -1);
      renderDots();
      update();
    }

    const submit = h(
      'button',
      { class: 'btn btn--primary', type: 'button', onClick: () => finish() },
      'Save PIN'
    );

    function update() {
      submit.disabled = digits.length < (expectLength ?? minLength);
    }

    const pad = h('div', { class: 'pin-pad', role: 'group', 'aria-label': 'PIN keypad' });

    for (let digit = 1; digit <= 9; digit += 1) {
      pad.append(
        h(
          'button',
          {
            class: 'pin-key',
            type: 'button',
            'aria-label': String(digit),
            onClick: () => press(String(digit))
          },
          String(digit)
        )
      );
    }

    pad.append(
      h(
        'button',
        {
          class: 'pin-key pin-key--action',
          type: 'button',
          'aria-label': 'Delete last digit',
          onClick: backspace
        },
        icon('chevron-left', 18)
      )
    );

    pad.append(
      h(
        'button',
        { class: 'pin-key', type: 'button', 'aria-label': '0', onClick: () => press('0') },
        '0'
      )
    );

    // Holds the third column so the zero stays centred under 5.
    pad.append(h('span', { class: 'pin-key pin-key--spacer', 'aria-hidden': 'true' }));

    const handle = openDialog({
      title,
      body: h('div', { class: 'stack', style: { gap: '10px' } }, dots, hint, pad),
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
      handle.close();
      resolve(cancelled ? null : digits);
    }

    const onKey = (event) => {
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        press(event.key);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        backspace();
      } else if (event.key === 'Enter' && !submit.disabled) {
        event.preventDefault();
        finish();
      }
    };

    handle.element.addEventListener('keydown', onKey);

    renderDots();
    update();
    requestAnimationFrame(() => submit.focus());
  });
}
