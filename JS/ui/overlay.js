/**
 * Password Fort — overlays
 *
 * Dialog and drawer share one implementation: scrim, focus trap, inert
 * background, Esc to close, focus restored to the trigger. A menu popover is
 * separate because it anchors to a trigger rather than centering.
 */

import { h, focusFirst, trapFocus } from './dom.js';
import { icon } from './icons.js';

const openOverlays = [];
let appRoot = null;

function getAppRoot() {
  if (!appRoot) appRoot = document.getElementById('app');
  return appRoot;
}

function lockBackground() {
  const root = getAppRoot();
  if (root) root.setAttribute('inert', '');
  document.body.style.overflow = 'hidden';
}

function unlockBackground() {
  if (openOverlays.length > 0) return;
  const root = getAppRoot();
  if (root) root.removeAttribute('inert');
  document.body.style.overflow = '';
}

/* -------------------------------------------------------------------------
   Dialog
   ------------------------------------------------------------------------- */

/**
 * Opens a modal dialog.
 *
 * @param {object} config
 * @param {string} config.title
 * @param {string} [config.description]
 * @param {Node|Node[]} config.body
 * @param {Node[]} [config.footer]
 * @param {'default'|'wide'|'tall'} [config.size]
 * @param {boolean} [config.dismissable]
 * @param {Function} [config.onClose]
 */
export function openDialog(config) {
  const {
    title,
    description,
    body,
    footer,
    size = 'default',
    dismissable = true,
    onClose,
    labelledBy = `dialog-title-${Math.random().toString(36).slice(2, 8)}`
  } = config;

  const previousFocus = document.activeElement;

  const dialog = h('div', {
    class: `dialog${size === 'wide' ? ' dialog--wide' : size === 'tall' ? ' dialog--tall' : ''}`,
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': labelledBy
  });

  const header = h(
    'div',
    { class: 'dialog__header' },
    h(
      'div',
      { class: 'dialog__heading' },
      h('h2', { class: 'dialog__title', id: labelledBy }, title),
      description ? h('p', { class: 'dialog__desc' }, description) : null
    )
  );

  if (dismissable) {
    header.append(
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': 'Close',
          onClick: () => close()
        },
        icon('x', 16)
      )
    );
  }

  dialog.append(header);
  dialog.append(h('div', { class: 'dialog__body' }, body));
  if (footer && footer.length) dialog.append(h('div', { class: 'dialog__footer' }, footer));

  const scrim = h('div', { class: 'scrim' }, h('div', { class: 'dialog-wrap' }, dialog));

  let releaseTrap = () => {};
  let closed = false;

  function close(result) {
    if (closed) return;
    closed = true;
    releaseTrap();
    document.removeEventListener('keydown', onKeydown, true);

    // Drop the state immediately so a second Esc or a rapid open/close cannot
    // target an overlay that is already on its way out. Only the DOM exit
    // animation and the focus handoff wait.
    const index = openOverlays.indexOf(handle);
    if (index !== -1) openOverlays.splice(index, 1);
    unlockBackground();

    scrim.classList.add('is-leaving');
    setTimeout(() => {
      scrim.remove();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
      onClose?.(result);
    }, 200);
  }

  function onKeydown(event) {
    if (event.key === 'Escape' && dismissable) {
      event.stopPropagation();
      event.preventDefault();
      close('escape');
    }
  }

  scrim.addEventListener('pointerdown', (event) => {
    if (event.target === scrim && dismissable) close('backdrop');
  });

  document.body.append(scrim);
  lockBackground();
  releaseTrap = trapFocus(dialog);
  document.addEventListener('keydown', onKeydown, true);

  const handle = {
    close,
    element: dialog,
    body: dialog.querySelector('.dialog__body'),
    setTitle(next) {
      const node = dialog.querySelector('.dialog__title');
      if (node) node.textContent = next;
    },
    setFooter(nodes) {
      let bar = dialog.querySelector('.dialog__footer');
      if (!bar) {
        bar = h('div', { class: 'dialog__footer' });
        dialog.append(bar);
      }
      bar.replaceChildren(...nodes);
    }
  };

  openOverlays.push(handle);
  requestAnimationFrame(() => focusFirst(dialog));

  return handle;
}

/* -------------------------------------------------------------------------
   Confirm
   ------------------------------------------------------------------------- */

export function confirmDialog({
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  requireText = null
}) {
  return new Promise((resolve) => {
    let settled = false;

    const input = requireText
      ? h('input', {
        class: 'input',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': `Type ${requireText} to confirm`,
        placeholder: requireText
      })
      : null;

    const confirmButton = h(
      'button',
      {
        class: `btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}`,
        type: 'button',
        disabled: Boolean(requireText),
        onClick: () => finish(true)
      },
      confirmLabel
    );

    const body = [];
    if (description) body.push(h('p', { class: 'dialog__desc', style: { marginBottom: '16px' } }, description));
    if (input) {
      body.push(
        h(
          'label',
          { class: 'field' },
          h(
            'span',
            { class: 'field__label' },
            'Type ',
            h('strong', null, requireText),
            ' to continue'
          ),
          input
        )
      );

      input.addEventListener('input', () => {
        confirmButton.disabled = input.value.trim() !== requireText;
      });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !confirmButton.disabled) {
          event.preventDefault();
          finish(true);
        }
      });
    }

    const handle = openDialog({
      title,
      body,
      size: 'default',
      footer: [
        h(
          'button',
          {
            class: 'btn btn--quiet',
            type: 'button',
            onClick: () => finish(false)
          },
          cancelLabel
        ),
        confirmButton
      ],
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }
    });

    function finish(value) {
      settled = true;
      handle.close(value ? 'confirm' : 'cancel');
      resolve(value);
    }

    requestAnimationFrame(() => {
      if (input) input.focus();
      else confirmButton.focus();
    });
  });
}

/* -------------------------------------------------------------------------
   Drawer
   ------------------------------------------------------------------------- */

export function openDrawer({ title, body, footer, onClose, labelledBy = 'drawer-title' }) {
  const previousFocus = document.activeElement;

  const panel = h('div', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': labelledBy });

  panel.append(
    h(
      'div',
      { class: 'dialog__header' },
      h('div', { class: 'dialog__heading' }, h('h2', { class: 'dialog__title', id: labelledBy }, title)),
      h(
        'button',
        { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onClick: () => close() },
        icon('x', 16)
      )
    )
  );

  panel.append(h('div', { class: 'dialog__body scroll-y' }, body));
  if (footer && footer.length) panel.append(h('div', { class: 'dialog__footer' }, footer));

  const scrim = h('div', { class: 'scrim scrim--drawer' }, panel);
  let closed = false;
  let releaseTrap = () => {};

  function close(result) {
    if (closed) return;
    closed = true;
    releaseTrap();
    document.removeEventListener('keydown', onKeydown, true);

    // Drop the state immediately so a second Esc or a rapid open/close cannot
    // target an overlay that is already on its way out. Only the DOM exit
    // animation and the focus handoff wait.
    const index = openOverlays.indexOf(handle);
    if (index !== -1) openOverlays.splice(index, 1);
    unlockBackground();

    scrim.classList.add('is-leaving');
    setTimeout(() => {
      scrim.remove();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
      onClose?.(result);
    }, 200);
  }

  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close('escape');
    }
  }

  scrim.addEventListener('pointerdown', (event) => {
    if (event.target === scrim) close('backdrop');
  });

  document.body.append(scrim);
  lockBackground();
  releaseTrap = trapFocus(panel);
  document.addEventListener('keydown', onKeydown, true);

  const handle = {
    close,
    element: panel,
    body: panel.querySelector('.dialog__body')
  };

  openOverlays.push(handle);
  requestAnimationFrame(() => focusFirst(panel));

  return handle;
}

/* -------------------------------------------------------------------------
   Menu
   ------------------------------------------------------------------------- */

export function openMenu(anchor, items, { align = 'start' } = {}) {
  const menu = h('div', { class: 'menu', role: 'menu' });
  let activeIndex = -1;
  let closed = false;

  const entries = items.filter(Boolean);

  for (const item of entries) {
    if (item.separator) {
      menu.append(h('div', { class: 'menu__sep', role: 'separator' }));
      continue;
    }
    if (item.label && item.heading) {
      menu.append(h('div', { class: 'menu__label' }, item.label));
      continue;
    }

    const button = h(
      'button',
      {
        class: `menu__item${item.danger ? ' menu__item--danger' : ''}`,
        type: 'button',
        role: 'menuitem',
        onClick: () => {
          close();
          item.onSelect?.();
        }
      },
      item.icon ? icon(item.icon, 15) : null,
      h('span', { class: 'grow truncate' }, item.label),
      item.checked ? h('span', { class: 'menu__check' }, icon('check', 14)) : null,
      item.hint ? h('span', { class: 'kbd' }, item.hint) : null
    );

    menu.append(button);
  }

  document.body.append(menu);

  const rect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const gutter = 8;

  let top = rect.bottom + 6;
  if (top + menuRect.height > window.innerHeight - gutter) {
    top = Math.max(gutter, rect.top - menuRect.height - 6);
  }

  let left = align === 'end' ? rect.right - menuRect.width : rect.left;
  left = Math.min(Math.max(gutter, left), window.innerWidth - menuRect.width - gutter);

  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;

  const buttons = Array.from(menu.querySelectorAll('.menu__item'));

  function setActive(index) {
    buttons.forEach((button, i) => button.classList.toggle('is-active', i === index));
    activeIndex = index;
    if (index >= 0) buttons[index]?.focus();
  }

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    menu.remove();
    anchor.focus?.();
  }

  function onPointerDown(event) {
    if (!menu.contains(event.target) && event.target !== anchor) close();
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((activeIndex + 1) % buttons.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((activeIndex - 1 + buttons.length) % buttons.length);
    } else if (event.key === 'Tab') {
      close();
    }
  }

  requestAnimationFrame(() => {
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    buttons[0]?.focus();
  });

  return { close, element: menu };
}

export function closeTopOverlay() {
  const top = openOverlays[openOverlays.length - 1];
  if (top) {
    top.close();
    return true;
  }
  return false;
}

/** Closes every overlay. Used when locking and by the test harness. */
export function closeAllOverlays() {
  let closed = 0;
  while (openOverlays.length > 0) {
    openOverlays[openOverlays.length - 1].close();
    closed += 1;
  }
  document.querySelectorAll('.menu, .palette-scrim').forEach((node) => node.remove());
  return closed;
}

export function hasOpenOverlay() {
  return openOverlays.length > 0;
}
