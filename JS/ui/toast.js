import { h } from './dom.js';
import { icon } from './icons.js';

const DURATION = { short: 3200, normal: 5000, long: 8000 };

let region = null;
let stack = null;
let liveRegion = null;
const active = new Set();

function ensureMount() {
  if (!stack) stack = document.getElementById('toasts');
  if (!liveRegion) liveRegion = document.getElementById('live-region');
  if (!stack) {
    stack = h('div', { class: 'toast-stack', id: 'toasts' });
    document.body.append(stack);
  }
  if (!liveRegion) {
    liveRegion = h('div', { class: 'sr-only', id: 'live-region', role: 'status', 'aria-live': 'polite' });
    document.body.append(liveRegion);
  }
  region = stack;
}

function announce(message) {
  ensureMount();
  liveRegion.textContent = '';
  requestAnimationFrame(() => {
    liveRegion.textContent = message;
  });
}

/**
 * Shows a toast. Returns a handle with `dismiss()`.
 *
 * @param {string} message
 * @param {object} [options]
 * @param {'info'|'success'|'danger'} [options.tone]
 * @param {string} [options.icon]
 * @param {{label: string, onClick: Function}} [options.action]
 * @param {number} [options.duration] ms, or 0 to persist
 * @param {number} [options.timer] draws a countdown bar for this many ms
 */
export function toast(message, options = {}) {
  ensureMount();

  const {
    tone = 'info',
    iconName = tone === 'success' ? 'check-circle' : tone === 'danger' ? 'alert-circle' : 'info',
    action = null,
    duration = DURATION.normal,
    timer = 0
  } = options;

  const node = h('div', {
    class: `toast toast--${tone}`,
    role: 'status'
  });

  node.append(h('span', { class: 'toast__icon' }, icon(iconName, 15)));
  node.append(h('span', { class: 'toast__message' }, message));

  if (action) {
    node.append(
      h(
        'button',
        {
          class: 'toast__action',
          type: 'button',
          onClick: () => {
            action.onClick?.();
            handle.dismiss();
          }
        },
        action.label
      )
    );
  }

  if (timer > 0) {
    const bar = h('span', {
      class: 'toast__timer',
      style: { animationDuration: `${timer}ms` }
    });
    node.append(bar);
  }

  // Keep older toasts readable: cap the stack at three.
  while (active.size >= 3) {
    const oldest = active.values().next().value;
    oldest?.dismiss();
  }

  let timeout = 0;
  let removed = false;

  const handle = {
    node,
    dismiss() {
      if (removed) return;
      removed = true;
      active.delete(handle);
      clearTimeout(timeout);
      node.classList.add('is-leaving');
      node.addEventListener('animationend', () => node.remove(), { once: true });
      setTimeout(() => node.remove(), 400);
    },
    update(nextMessage) {
      const messageNode = node.querySelector('.toast__message');
      if (messageNode) messageNode.textContent = nextMessage;
    }
  };

  region.append(node);
  active.add(handle);
  announce(message);

  if (duration > 0) {
    timeout = setTimeout(() => handle.dismiss(), duration);
    node.addEventListener('pointerenter', () => clearTimeout(timeout));
    node.addEventListener('pointerleave', () => {
      if (!removed) timeout = setTimeout(() => handle.dismiss(), 1400);
    });
  }

  return handle;
}

export function toastSuccess(message, options = {}) {
  return toast(message, { ...options, tone: 'success' });
}

export function toastError(message, options = {}) {
  return toast(message, { ...options, tone: 'danger', duration: options.duration ?? DURATION.normal });
}

export function dismissAll() {
  for (const handle of Array.from(active)) handle.dismiss();
}
