import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { meterSegments, strengthLabel } from '../core/generator.js';

/**
 * Shared empty state. Takes an icon name, headline, one line of guidance and
 * an optional action list. Never uses placeholder copy.
 */
export function emptyState({ iconName = 'info', title, text, actions = [], compact = false }) {
  return h(
    'div',
    { class: 'empty', style: compact ? { padding: '32px 16px' } : null },
    h('div', { class: 'empty__art' }, icon(iconName, 24)),
    h('p', { class: 'empty__title' }, title),
    text ? h('p', { class: 'empty__text' }, text) : null,
    actions.length ? h('div', { class: 'empty__actions' }, ...actions) : null
  );
}

export function skeletonRows(count = 6) {
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < count; index += 1) {
    fragment.append(
      h(
        'div',
        { class: 'skeleton-row' },
        h('div', { class: 'skeleton skeleton-row__avatar' }),
        h(
          'div',
          { class: 'skeleton-row__lines' },
          h('div', { class: 'skeleton skeleton-row__line', style: { width: `${44 + ((index * 13) % 30)}%` } }),
          h('div', { class: 'skeleton skeleton-row__line skeleton-row__line--short' })
        )
      )
    );
  }
  return fragment;
}

export function screenState({ iconName = 'info', title, text, actions = [] }) {
  return h(
    'div',
    { class: 'screen-state' },
    h('div', { class: 'screen-state__art' }, icon(iconName, 26)),
    h('h2', { class: 'screen-state__title' }, title),
    text ? h('p', { class: 'screen-state__text' }, text) : null,
    actions.length ? h('div', { class: 'empty__actions' }, ...actions) : null
  );
}

export function callout({ tone = 'info', iconName = 'info', title, children }) {
  return h(
    'div',
    { class: `callout callout--${tone}` },
    icon(iconName, 15),
    h('div', null, title ? h('span', { class: 'callout__title' }, title) : null, children)
  );
}

export function fieldLabel(text, htmlFor, optional = false) {
  return h('label', { class: 'field__label', for: htmlFor }, text, optional ? h('span', { class: 'field__optional' }, 'optional') : null);
}

export function passStrengthMeter(bits, segmentCount = 4) {
  const segments = meterSegments(bits, segmentCount);
  const { level } = strengthLabel(bits);

  return h(
    'div',
    { class: 'meter', dataset: { level }, role: 'presentation' },
    ...segments.map((on) => h('span', { class: 'meter__seg', dataset: { on: String(on) } }))
  );
}
