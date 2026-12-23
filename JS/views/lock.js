import { h } from '../ui/dom.js';
import { icon, brandMark } from '../ui/icons.js';
import { toastError, toastSuccess } from '../ui/toast.js';
import { APP_VERSION, isSessionVerified, readPinGuard } from '../core/store.js';

export function renderLock(app, onDone) {
  const store = app.store;
  const hasPin = store.hasPin();
  const pinAvailable = hasPin && isSessionVerified();
  const hasRecovery = store.hasRecovery();

  let mode = pinAvailable ? 'pin' : 'password';
  let busy = false;

  // The physical keyboard handler is installed once for the life of this screen
  // and delegates to whichever pad is currently painted.
  let padController = null;

  const root = h('div', { class: 'gate' });
  const panel = h('div', { class: 'gate__panel' });
  root.append(panel);

  root.addEventListener('keydown', (event) => {
    if (mode !== 'pin' || !padController) return;

    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      padController.press(event.key);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      padController.backspace();
    } else if (event.key === 'Enter' && padController.ready()) {
      event.preventDefault();
      padController.submit();
    }
  });

  function paint() {
    panel.replaceChildren();
    padController = null;

    panel.append(
      h(
        'div',
        { class: 'gate__brand' },
        brandMark(28),
        h(
          'span',
          { class: 'gate__brand-text' },
          h('span', { class: 'gate__brand-name' }, 'Password Fort'),
          h('span', { class: 'gate__brand-tag' }, 'Vault locked')
        )
      )
    );

    if (mode === 'password') paintPassword();
    else if (mode === 'pin') paintPin();
    else if (mode === 'recovery') paintRecovery();

    panel.append(
      h(
        'p',
        { class: 'gate__foot' },
        `Version ${APP_VERSION}. Encrypted locally with AES-256-GCM.`
      )
    );
  }

  /* ---------------------------------------------------------------------
     Password unlock
     --------------------------------------------------------------------- */

  function paintPassword() {
    const input = h('input', {
      class: 'input input--lg',
      type: 'password',
      id: 'unlock-password',
      autocomplete: 'current-password',
      spellcheck: 'false'
    });

    const error = h('p', { class: 'field__error', role: 'alert', hidden: true });
    const submit = h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'submit' }, 'Unlock');

    const reveal = h(
      'button',
      {
        class: 'icon-btn',
        type: 'button',
        'aria-label': 'Show password',
        onClick: () => {
          const showing = input.type === 'text';
          input.type = showing ? 'password' : 'text';
          reveal.replaceChildren(icon(showing ? 'eye' : 'eye-off', 16));
          reveal.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
        }
      },
      icon('eye', 16)
    );

    const form = h(
      'form',
      {
        class: 'gate__card',
        onSubmit: async (event) => {
          event.preventDefault();
          if (busy) return;

          const value = input.value;
          if (!value) {
            error.hidden = false;
            error.textContent = 'Enter your master password.';
            return;
          }

          busy = true;
          error.hidden = true;
          submit.disabled = true;
          submit.replaceChildren(h('span', { class: 'btn__spinner' }), 'Unlocking...');

          try {
            await store.unlockWithPassword(value);
            input.value = '';
            onDone();
          } catch (unlockError) {
            busy = false;
            submit.disabled = false;
            submit.textContent = 'Unlock';
            error.hidden = false;
            error.textContent =
              String(unlockError.message) === 'CORRUPT_VAULT'
                ? 'The vault file is damaged. Restore a backup, or try the recovery key.'
                : 'That password did not unlock the vault.';
            form.classList.add('shake');
            setTimeout(() => form.classList.remove('shake'), 420);
            input.select();
          }
        }
      },
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'unlock-password' }, 'Master password'),
        h('div', { class: 'input-group' }, input, h('div', { class: 'input-group__actions' }, reveal)),
        error
      ),
      submit
    );

    panel.append(
      h(
        'div',
        { class: 'gate__heading' },
        h('h1', { class: 'gate__title' }, 'Welcome back'),
        h('p', { class: 'gate__subtitle' }, 'Enter your master password to decrypt the vault. Nothing is readable until you do.')
      ),
      form,
      h(
        'div',
        { class: 'gate__foot' },
        h(
          'div',
          { class: 'gate__links' },
          pinAvailable
            ? h('button', { class: 'link-btn', type: 'button', onClick: () => { mode = 'pin'; paint(); } }, 'Use PIN instead')
            : null,
          hasRecovery
            ? h('button', { class: 'link-btn', type: 'button', onClick: () => { mode = 'recovery'; paint(); } }, 'Use a recovery key')
            : null
        )
      )
    );

    requestAnimationFrame(() => input.focus());
  }

  /* ---------------------------------------------------------------------
     PIN unlock
     --------------------------------------------------------------------- */

  function paintPin() {
    const digits = store.record?.wraps?.pin?.digits ?? 6;
    let entered = '';
    const guard = readPinGuard();

    const dots = h('div', { class: 'pin-display', 'aria-hidden': 'true' });
    const status = h('p', {
      class: 'field__hint',
      style: { textAlign: 'center', minHeight: '1.2em' },
      role: 'status',
      'aria-live': 'polite'
    });

    const remaining = guard.lockedUntil - Date.now();
    if (remaining > 0) {
      const minutes = Math.ceil(remaining / 60000);
      status.textContent = `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or use your master password.`;
    }

    function renderDots() {
      dots.replaceChildren();
      for (let index = 0; index < digits; index += 1) {
        dots.append(
          h('span', {
            class: 'pin-dot',
            dataset: { filled: String(index < entered.length) }
          })
        );
      }
    }

    async function submitPin() {
      if (busy || entered.length !== digits) return;
      busy = true;
      status.textContent = 'Unlocking...';

      try {
        await store.unlockWithPin(entered);
        onDone();
      } catch (error) {
        const message = String(error.message);
        entered = '';
        renderDots();
        busy = false;

        if (message === 'PIN_LOCKED') {
          const nextGuard = readPinGuard();
          const minutes = Math.max(1, Math.ceil((nextGuard.lockedUntil - Date.now()) / 60000));
          status.textContent = `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or use your master password.`;
        } else if (message === 'NO_PIN') {
          mode = 'password';
          paint();
        } else {
          status.textContent = 'That PIN did not work.';
          dots.classList.add('shake');
          setTimeout(() => dots.classList.remove('shake'), 420);
        }
      }
    }

    function press(digit) {
      if (busy || entered.length >= digits) return;
      entered += digit;
      renderDots();
      status.textContent = '';
      if (entered.length === digits) setTimeout(submitPin, 90);
    }

    function backspace() {
      if (busy) return;
      entered = entered.slice(0, -1);
      renderDots();
    }

    const pad = h('div', { class: 'pin-pad', role: 'group', 'aria-label': 'PIN keypad' });

    for (let digit = 1; digit <= 9; digit += 1) {
      pad.append(
        h(
          'button',
          { class: 'pin-key', type: 'button', 'aria-label': String(digit), onClick: () => press(String(digit)) },
          String(digit)
        )
      );
    }

    // Fourth row: empty column, zero, delete. The "use master password" path is
    // already offered as a link below, so it does not need a key.
    pad.append(h('span', { class: 'pin-key pin-key--spacer', 'aria-hidden': 'true' }));

    pad.append(
      h(
        'button',
        { class: 'pin-key', type: 'button', 'aria-label': '0', onClick: () => press('0') },
        '0'
      )
    );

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

    renderDots();

    // Rebind the shared handler instead of adding another one. Repainting the
    // pad on every lock cycle used to stack listeners with stale closures.
    padController = {
      press,
      backspace,
      submit: submitPin,
      ready: () => !busy && entered.length === digits
    };

    panel.append(
      h(
        'div',
        { class: 'gate__heading' },
        h('h1', { class: 'gate__title' }, 'Enter your PIN'),
        h('p', { class: 'gate__subtitle' }, `Unlock with the ${digits}-digit PIN set on this device.`)
      ),
      h('div', { class: 'gate__card', style: { gap: '12px' } }, dots, status, pad),
      h(
        'div',
        { class: 'gate__foot' },
        h(
          'div',
          { class: 'gate__links' },
          h('button', { class: 'link-btn', type: 'button', onClick: () => { mode = 'password'; paint(); } }, 'Use master password'),
          hasRecovery
            ? h('button', { class: 'link-btn', type: 'button', onClick: () => { mode = 'recovery'; paint(); } }, 'Use a recovery key')
            : null
        )
      )
    );
  }

  /* ---------------------------------------------------------------------
     Recovery key unlock
     --------------------------------------------------------------------- */

  function paintRecovery() {
    const input = h('input', {
      class: 'input input--mono input--lg',
      type: 'text',
      id: 'recovery-input',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX'
    });

    const error = h('p', { class: 'field__error', role: 'alert', hidden: true });
    const submit = h('button', { class: 'btn btn--primary btn--lg btn--block', type: 'submit' }, 'Unlock with key');

    const form = h(
      'form',
      {
        class: 'gate__card',
        onSubmit: async (event) => {
          event.preventDefault();
          if (busy) return;

          busy = true;
          error.hidden = true;
          submit.disabled = true;
          submit.replaceChildren(h('span', { class: 'btn__spinner' }), 'Checking...');

          try {
            await store.unlockWithRecoveryKey(input.value);
            toastSuccess('Vault unlocked with recovery key');
            toastError('Set a new master password in Settings now.', { duration: 9000, iconName: 'alert-circle' });
            onDone();
          } catch (recoveryError) {
            busy = false;
            submit.disabled = false;
            submit.textContent = 'Unlock with key';
            error.hidden = false;
            error.textContent =
              String(recoveryError.message) === 'NO_RECOVERY'
                ? 'This vault has no recovery key registered.'
                : 'That recovery key did not match. Check for typos; dashes are optional.';
            form.classList.add('shake');
            setTimeout(() => form.classList.remove('shake'), 420);
          }
        }
      },
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'recovery-input' }, 'Recovery key'),
        input,
        h('p', { class: 'field__hint' }, 'Dashes and case do not matter. You can paste the whole key.'),
        error
      ),
      submit
    );

    panel.append(
      h(
        'div',
        { class: 'gate__heading' },
        h('h1', { class: 'gate__title' }, 'Use your recovery key'),
        h('p', { class: 'gate__subtitle' }, 'This opens the vault without the master password. Set a new password afterwards.')
      ),
      form,
      h(
        'div',
        { class: 'gate__foot' },
        h(
          'div',
          { class: 'gate__links' },
          h('button', { class: 'link-btn', type: 'button', onClick: () => { mode = 'password'; paint(); } }, 'Back to master password'),
          pinAvailable
            ? h('button', { class: 'link-btn', type: 'button', onClick: () => { mode = 'pin'; paint(); } }, 'Use PIN instead')
            : null
        )
      )
    );

    requestAnimationFrame(() => input.focus());
  }

  paint();
  return root;
}
