/**
 * Password Fort — clipboard with auto-clear
 *
 * Copies a secret, then overwrites the clipboard after a delay so it does not
 * sit in the OS buffer indefinitely. The clipboard is also cleared on lock and
 * on page hide, because a locked vault should not leave a secret behind.
 *
 * Clearing is best-effort: a background tab may not be allowed to write. When
 * that happens the user has already been told how long the value would live.
 */

import { copyText } from './dom.js';
import { toast } from './toast.js';

let pendingTimer = 0;
let pendingValue = null;

export function cancelPendingClear() {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = 0;
  }
  pendingValue = null;
}

async function clearClipboard() {
  cancelPendingClear();
  try {
    await navigator.clipboard.writeText('');
  } catch {
    /* the tab may be in the background; nothing else to do */
  }
}

/**
 * Copies text and schedules a clipboard wipe.
 *
 * @param {string} value
 * @param {object} options
 * @param {string} [options.label] used in the toast copy
 * @param {number} [options.clearAfterSeconds] 0 disables the wipe
 * @param {string} [options.icon]
 */
export async function copyWithClear(value, { label = 'Value', clearAfterSeconds = 30, iconName = 'copy' } = {}) {
  const ok = await copyText(value);

  if (!ok) {
    toast('Could not reach the clipboard. Select the value and copy it manually.', {
      tone: 'danger',
      iconName: 'alert-circle'
    });
    return false;
  }

  cancelPendingClear();

  if (!clearAfterSeconds) {
    toast(`${label} copied`, { tone: 'success', iconName });
    return true;
  }

  const handle = toast(`${label} copied. Clearing in ${clearAfterSeconds}s.`, {
    tone: 'success',
    iconName,
    duration: clearAfterSeconds * 1000,
    timer: clearAfterSeconds * 1000,
    action: {
      label: 'Keep',
      onClick: () => {
        cancelPendingClear();
        toast(`${label} stays on the clipboard`, { tone: 'info', duration: 2600 });
      }
    }
  });

  const startedAt = Date.now();
  pendingValue = value;

  const tick = () => {
    if (!pendingValue) return;
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const remaining = clearAfterSeconds - elapsed;
    if (remaining > 0) {
      handle.update(`${label} copied. Clearing in ${remaining}s.`);
      pendingTimer = setTimeout(tick, 1000);
      return;
    }
    clearClipboard();
  };

  pendingTimer = setTimeout(tick, 1000);

  return true;
}

export function clearOnLock() {
  if (!pendingValue) return;
  clearClipboard();
}

export function initClipboardGuard() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && pendingValue) {
      // Best effort while the page is still allowed to write.
      clearClipboard();
    }
  });

  window.addEventListener('pagehide', () => {
    if (pendingValue) clearClipboard();
  });
}
