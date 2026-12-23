/**
 * Password Fort — DOM helpers
 *
 * `h()` builds elements and always assigns text through `textContent` unless a
 * child is explicitly a Node. User data can never become markup.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export function isNode(value) {
  return value instanceof Node;
}

export function clear(node) {
  if (node) node.replaceChildren();
  return node;
}

export function h(tag, props, ...children) {
  const element = document.createElement(tag);
  applyProps(element, props);
  appendChildren(element, children);
  return element;
}

export function svgElement(tag, props) {
  const element = document.createElementNS(SVG_NS, tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      element.setAttribute(key, value);
    }
  }
  return element;
}

function applyProps(element, props) {
  if (!props) return;

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;

    if (key === 'class' || key === 'className') {
      element.className = value;
    } else if (key === 'style' && typeof value === 'object') {
      for (const [prop, styleValue] of Object.entries(value)) {
        if (styleValue === null || styleValue === undefined) continue;
        if (prop.startsWith('--')) element.style.setProperty(prop, String(styleValue));
        else element.style[prop] = styleValue;
      }
    } else if (key === 'dataset' && typeof value === 'object') {
      for (const [dataKey, dataValue] of Object.entries(value)) {
        if (dataValue !== null && dataValue !== undefined) element.dataset[dataKey] = String(dataValue);
      }
    } else if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'ref' && typeof value === 'function') {
      value(element);
    } else if (key === 'value') {
      element.value = value;
    } else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'readOnly') {
      element[key] = Boolean(value);
    } else if (key === 'text') {
      element.textContent = String(value);
    } else if (typeof value === 'boolean') {
      if (value) element.setAttribute(key, '');
    } else {
      element.setAttribute(key, String(value));
    }
  }
}

function appendChildren(element, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    if (isNode(child)) element.append(child);
    else element.append(document.createTextNode(String(child)));
  }
}

/* -------------------------------------------------------------------------
   Common compositions
   ------------------------------------------------------------------------- */

export function icon(name, size = 16, extra = '') {
  const holder = document.createElement('span');
  holder.className = `icon ${extra}`.trim();
  holder.style.display = 'contents';
  holder.dataset.icon = name;
  holder.dataset.size = String(size);
  return holder;
}

export function field({ label, hint, id, control, optional = false, error = null }) {
  const wrapper = h('div', { class: 'field' });
  if (label) {
    wrapper.append(
      h(
        'label',
        { class: 'field__label', for: id },
        label,
        optional ? h('span', { class: 'field__optional' }, 'optional') : null
      )
    );
  }
  wrapper.append(control);
  if (hint) wrapper.append(h('p', { class: 'field__hint', id: `${id}-hint` }, hint));
  if (error) wrapper.append(h('p', { class: 'field__error', id: `${id}-error`, role: 'alert' }, error));
  return wrapper;
}

export function switchControl({ id, label, description, checked = false, onChange, disabled = false }) {
  const input = h('input', {
    type: 'checkbox',
    class: 'switch__input',
    id,
    checked,
    disabled,
    onChange: (event) => onChange?.(event.target.checked, event)
  });

  const wrapper = h(
    'label',
    { class: 'switch', for: id },
    input,
    h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
    h(
      'span',
      { class: 'switch__text' },
      h('span', { class: 'switch__label' }, label),
      description ? h('span', { class: 'switch__desc' }, description) : null
    )
  );

  wrapper.input = input;
  return wrapper;
}

export function setText(node, value) {
  node.textContent = String(value ?? '');
  return node;
}

/** Renders text with matched ranges wrapped in <mark>. Safe by construction. */
export function highlighted(source, ranges, markClass = 'match') {
  const fragment = document.createDocumentFragment();
  for (const range of ranges) {
    if (!range.text) continue;
    if (range.match) {
      const mark = document.createElement('mark');
      mark.className = markClass;
      mark.textContent = range.text;
      fragment.append(mark);
    } else {
      fragment.append(document.createTextNode(range.text));
    }
  }
  return fragment;
}

/* -------------------------------------------------------------------------
   Focus management
   ------------------------------------------------------------------------- */

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

export function focusableWithin(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (node) => !node.hasAttribute('inert') && node.getClientRects().length > 0
  );
}

export function trapFocus(root) {
  const onKeydown = (event) => {
    if (event.key !== 'Tab') return;
    const items = focusableWithin(root);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && (active === first || !root.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  root.addEventListener('keydown', onKeydown);
  return () => root.removeEventListener('keydown', onKeydown);
}

export function focusFirst(root) {
  const items = focusableWithin(root);
  const target = items.find((node) => !node.dataset.skipAutofocus) ?? items[0];
  target?.focus();
}

/* -------------------------------------------------------------------------
   Misc
   ------------------------------------------------------------------------- */

export function isEditableTarget(target) {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function on(node, type, handler, options) {
  node.addEventListener(type, handler, options);
  return () => node.removeEventListener(type, handler, options);
}

export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fall through to the legacy path */
    }
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.pointerEvents = 'none';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function nextTick() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
