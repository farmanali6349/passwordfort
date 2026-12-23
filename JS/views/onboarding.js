import { h } from '../ui/dom.js';
import { icon, brandMark } from '../ui/icons.js';
import { toastSuccess, toastError } from '../ui/toast.js';
import { downloadBlob, timestampSlug } from '../core/format.js';
import { recoveryKitText } from '../core/transfer.js';
import { APP_VERSION } from '../core/store.js';
import { detectLegacyEntries, archiveLegacyEntries } from '../core/legacy.js';

const MIN_LENGTH = 10;

const REQUIREMENTS = [
  { id: 'length', label: 'At least 12 characters', test: (value) => value.length >= 12 },
  { id: 'case', label: 'Upper and lower case', test: (value) => /[a-z]/.test(value) && /[A-Z]/.test(value) },
  { id: 'digit', label: 'A number', test: (value) => /\d/.test(value) },
  { id: 'symbol', label: 'A symbol', test: (value) => /[^a-zA-Z0-9]/.test(value) }
];

export function renderOnboarding(app, onDone) {
  let step = 'create';
  let masterPassword = '';
  let recoveryKey = null;

  const root = h('div', { class: 'gate' });
  const panel = h('div', { class: 'gate__panel gate__panel--wide' });
  root.append(panel);

  function paint() {
    panel.replaceChildren();

    panel.append(
      h(
        'div',
        { class: 'gate__brand' },
        brandMark(28),
        h(
          'span',
          { class: 'gate__brand-text' },
          h('span', { class: 'gate__brand-name' }, 'Password Fort'),
          h('span', { class: 'gate__brand-tag' }, 'Local-first vault')
        )
      )
    );

    if (step === 'create') paintCreate();
    else if (step === 'recovery') paintRecovery();
    else paintDone();

    panel.append(
      h(
        'p',
        { class: 'gate__foot' },
        `Everything is encrypted with AES-256-GCM before it touches this device. Version ${APP_VERSION}.`
      )
    );
  }

  /* ---------------------------------------------------------------------
     Step 1 — create the master password
     --------------------------------------------------------------------- */

  function paintCreate() {
    const passwordInput = h('input', {
      class: 'input input--lg',
      type: 'password',
      id: 'master-password',
      autocomplete: 'new-password',
      'aria-describedby': 'master-hint',
      spellcheck: 'false'
    });

    const confirmInput = h('input', {
      class: 'input input--lg',
      type: 'password',
      id: 'master-confirm',
      autocomplete: 'new-password',
      spellcheck: 'false'
    });

    const checks = REQUIREMENTS.map((requirement) =>
      h(
        'span',
        { class: 'pass-check', dataset: { id: requirement.id, pass: 'false' } },
        icon('check', 11),
        requirement.label
      )
    );

    const mismatch = h('p', { class: 'field__error', role: 'alert', hidden: true }, 'Passwords do not match.');

    const submit = h(
      'button',
      { class: 'btn btn--primary btn--lg btn--block', type: 'submit' },
      'Create vault'
    );

    function evaluate() {
      const value = passwordInput.value;
      let allPass = true;
      REQUIREMENTS.forEach((requirement, index) => {
        const pass = requirement.test(value);
        if (!pass) allPass = false;
        checks[index].dataset.pass = String(pass);
      });
      return { allPass, lengthOk: value.length >= MIN_LENGTH };
    }

    const reveal = h(
      'button',
      {
        class: 'icon-btn',
        type: 'button',
        'aria-label': 'Show password',
        onClick: () => {
          const showing = passwordInput.type === 'text';
          passwordInput.type = showing ? 'password' : 'text';
          reveal.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
          reveal.replaceChildren(icon(showing ? 'eye' : 'eye-off', 16));
        }
      },
      icon('eye', 16)
    );

    const form = h(
      'form',
      {
        class: 'gate__card',
        novalidate: true,
        onSubmit: async (event) => {
          event.preventDefault();
          const { allPass, lengthOk } = evaluate();

          if (lengthOk && passwordInput.value !== confirmInput.value) {
            mismatch.hidden = false;
            confirmInput.setAttribute('aria-invalid', 'true');
            confirmInput.focus();
            return;
          }
          if (!allPass || !lengthOk) {
            passwordInput.focus();
            return;
          }

          submit.disabled = true;
          submit.replaceChildren(h('span', { class: 'btn__spinner' }), 'Encrypting...');

          try {
            masterPassword = passwordInput.value;
            const result = await app.store.register(masterPassword, { withRecoveryKey: true });
            recoveryKey = result.recoveryKey;
            step = 'recovery';
            paint();
          } catch (error) {
            console.error(error);
            submit.disabled = false;
            submit.textContent = 'Create vault';
            toastError('The vault could not be created. Check that site storage is available.');
          }
        }
      },
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'master-password' }, 'Master password'),
        h('div', { class: 'input-group' }, passwordInput, h('div', { class: 'input-group__actions' }, reveal)),
        h(
          'div',
          { class: 'pass-strength', style: { marginTop: '8px' } },
          h('div', { class: 'pass-strength__checks', id: 'master-hint' }, ...checks)
        )
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'master-confirm' }, 'Confirm master password'),
        confirmInput,
        mismatch
      ),
      h(
        'div',
        { class: 'callout callout--warn' },
        icon('alert', 15),
        h(
          'div',
          null,
          h('span', { class: 'callout__title' }, 'This password cannot be reset'),
          'Password Fort has no server and no account. If you lose this password and the recovery key on the next screen, your vault is gone for good.'
        )
      ),
      submit
    );

    passwordInput.addEventListener('input', () => {
      evaluate();
      mismatch.hidden = true;
      confirmInput.removeAttribute('aria-invalid');
    });
    confirmInput.addEventListener('input', () => {
      mismatch.hidden = true;
      confirmInput.removeAttribute('aria-invalid');
    });

    panel.append(
      h(
        'div',
        { class: 'gate__heading' },
        h('h1', { class: 'gate__title' }, 'Create your vault'),
        h(
          'p',
          { class: 'gate__subtitle' },
          'One password unlocks everything. It never leaves this device and it is never stored.'
        )
      ),
      form
    );

    requestAnimationFrame(() => passwordInput.focus());
  }

  /* ---------------------------------------------------------------------
     Step 2 — recovery key
     --------------------------------------------------------------------- */

  function paintRecovery() {
    const fingerprint = String(app.store.record?.vaultId ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
    const acknowledge = h('input', { type: 'checkbox', id: 'ack-key', class: 'switch__input' });

    const continueButton = h(
      'button',
      { class: 'btn btn--primary btn--lg btn--block', type: 'button', disabled: true },
      'Continue to vault'
    );

    acknowledge.addEventListener('change', () => {
      continueButton.disabled = !acknowledge.checked;
    });

    continueButton.addEventListener('click', () => {
      step = 'done';
      paint();
    });

    panel.append(
      h(
        'div',
        { class: 'gate__heading' },
        h('h1', { class: 'gate__title' }, 'Save your recovery key'),
        h(
          'p',
          { class: 'gate__subtitle' },
          'This key is the only way back in if you forget the master password. It is shown once.'
        )
      ),
      h(
        'div',
        { class: 'gate__card' },
        h('div', { class: 'key-display', id: 'recovery-key' }, recoveryKey),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
          h(
            'button',
            {
              class: 'btn btn--secondary',
              type: 'button',
              onClick: () => {
                downloadBlob(
                  `passwordfort-recovery-${timestampSlug()}.txt`,
                  recoveryKitText(recoveryKey, fingerprint),
                  'text/plain'
                );
                toastSuccess('Recovery kit downloaded');
              }
            },
            icon('download', 15),
            'Download kit'
          ),
          h(
            'button',
            {
              class: 'btn btn--secondary',
              type: 'button',
              onClick: async () => {
                try {
                  await navigator.clipboard.writeText(recoveryKey);
                  toastSuccess('Recovery key copied');
                } catch {
                  toastError('Could not copy. Select the key and copy it manually.');
                }
              }
            },
            icon('copy', 15),
            'Copy key'
          )
        ),
        h(
          'div',
          { class: 'key-steps' },
          h('p', { class: 'key-step' }, 'Store it somewhere offline: a printed page, a safe, or a password manager you already trust.'),
          h('p', { class: 'key-step' }, 'Anyone holding this key can open the vault. Treat it like a spare house key.'),
          h('p', { class: 'key-step' }, 'You can rotate it later in Settings, which invalidates this copy.')
        ),
        h(
          'label',
          { class: 'switch', for: 'ack-key' },
          acknowledge,
          h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
          h(
            'span',
            { class: 'switch__text' },
            h('span', { class: 'switch__label' }, "I've saved the recovery key"),
            h('span', { class: 'switch__desc' }, 'Required before you continue.')
          )
        ),
        continueButton
      )
    );

    requestAnimationFrame(() => acknowledge.focus());
  }

  /* ---------------------------------------------------------------------
     Step 3 — optional sample data
     --------------------------------------------------------------------- */

  function paintDone() {
    const sampleToggle = h('input', { type: 'checkbox', id: 'sample-data', class: 'switch__input' });

    const legacy = detectLegacyEntries();
    const legacyToggle = legacy.entries.length
      ? h('input', { type: 'checkbox', id: 'legacy-import', class: 'switch__input', checked: true })
      : null;

    const finish = h(
      'button',
      {
        class: 'btn btn--primary btn--lg btn--block',
        type: 'button',
        onClick: async () => {
          if (legacyToggle?.checked && legacy.entries.length) {
            try {
              const added = await app.store.addEntries(
                legacy.entries.map((item) => ({ title: item.title, password: item.password }))
              );
              archiveLegacyEntries(legacy.keys);
              if (added.length) toastSuccess(`${added.length} old ${added.length === 1 ? 'entry' : 'entries'} moved into the vault`);
            } catch (error) {
              console.error(error);
              toastError('Could not move the old entries. Their original copies were left in place.');
            }
          }

          if (sampleToggle.checked) {
            try {
              await seedSampleData(app.store);
              toastSuccess('Sample entries added');
            } catch (error) {
              console.error(error);
            }
          }
          onDone();
        }
      },
      'Open my vault'
    );

    panel.append(
      h(
        'div',
        { class: 'gate__heading' },
        h('h1', { class: 'gate__title' }, 'Your vault is ready'),
        h(
          'p',
          { class: 'gate__subtitle' },
          'Everything you save is encrypted in this browser before it is written to disk. No account, no sync, no server.'
        )
      ),
      h(
        'div',
        { class: 'gate__card' },
        legacyToggle
          ? h(
            'label',
            { class: 'switch', for: 'legacy-import' },
            legacyToggle,
            h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
            h(
              'span',
              { class: 'switch__text' },
              h(
                'span',
                { class: 'switch__label' },
                `Move in ${legacy.entries.length} saved ${legacy.entries.length === 1 ? 'password' : 'passwords'}`
              ),
              h(
                'span',
                { class: 'switch__desc' },
                'Found entries saved by the old version of Password Fort. They are currently stored unencrypted; moving them encrypts them.'
              )
            )
          )
          : null,
        h(
          'label',
          { class: 'switch', for: 'sample-data' },
          sampleToggle,
          h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
          h(
            'span',
            { class: 'switch__text' },
            h('span', { class: 'switch__label' }, 'Add a few sample entries'),
            h('span', { class: 'switch__desc' }, 'Useful to try search, folders and copy. Delete them any time.')
          )
        ),
        h(
          'div',
          { class: 'callout callout--accent' },
          icon('shieldKey', 15),
          h(
            'div',
            null,
            h('span', { class: 'callout__title' }, 'What leaves this device'),
            'Nothing. There are no analytics, no fonts, and no network requests after the page loads.'
          )
        ),
        finish
      )
    );

    requestAnimationFrame(() => finish.focus());
  }

  paint();
  return root;
}

async function seedSampleData(store) {
  const work = await store.addFolder('Work');
  const personal = await store.addFolder('Personal');

  const samples = [
    {
      title: 'GitHub',
      username: 'your-handle',
      password: 'Wren-Atlas-72-Quartz',
      url: 'https://github.com/login',
      notes: 'Two-factor authentication enabled with a hardware key.',
      folderId: work.id,
      tags: ['development', '2fa'],
      favorite: true
    },
    {
      title: 'Proton Mail',
      username: 'you@proton.me',
      password: 'Copper-Meadow-19-Velvet',
      url: 'https://mail.proton.me',
      notes: '',
      folderId: personal.id,
      tags: ['email'],
      favorite: true
    },
    {
      title: 'Home router',
      username: 'admin',
      password: 'Ladder-Quartz-44-Fjord',
      url: 'http://192.168.1.1',
      notes: 'Changed the default admin password after setup. Firmware updated quarterly.',
      folderId: null,
      tags: ['home']
    },
    {
      title: 'Bank',
      username: 'your-name',
      password: 'Ember-Lantern-63-Slate',
      url: 'https://example-bank.com',
      notes: 'Recovery codes are printed and kept in the filing cabinet.',
      folderId: personal.id,
      tags: ['finance', 'important']
    }
  ];

  for (const sample of samples) await store.addEntry(sample);
}
