import { h, clear } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast, toastError, toastSuccess } from '../ui/toast.js';
import { openMenu } from '../ui/overlay.js';
import { copyWithClear } from '../ui/clipboard.js';
import {
  generateRandom,
  generatePassphrase,
  generatePin,
  buildPools,
  validateRandomOptions,
  entropyBits,
  passphraseEntropy,
  strengthLabel,
  SEPARATORS,
  DEFAULT_RANDOM_OPTIONS,
  DEFAULT_PASSPHRASE_OPTIONS,
  DEFAULT_PIN_OPTIONS
} from '../core/generator.js';
import { WORDS, WORDLIST_SIZE } from '../core/wordlist.js';
import { openEntryEditor } from './entry-editor.js';
import { passStrengthMeter } from './partials.js';

const MODE_LABELS = {
  random: { label: 'Random', iconName: 'dice' },
  passphrase: { label: 'Passphrase', iconName: 'note' },
  pin: { label: 'PIN', iconName: 'hash' }
};

export function renderGenerator(app) {
  const store = app.store;
  const defaults = store.settings.generatorDefaults;

  const options = {
    mode: defaults.mode ?? 'random',
    random: { ...DEFAULT_RANDOM_OPTIONS, ...defaults.random },
    passphrase: { ...DEFAULT_PASSPHRASE_OPTIONS, ...defaults.passphrase },
    pin: { ...DEFAULT_PIN_OPTIONS, ...defaults.pin }
  };

  const history = [];
  let current = null;
  let masked = false;

  const node = h('div', { class: 'gen' });
  const inner = h('div', { class: 'gen__inner' });
  node.append(inner);

  /* --- output --------------------------------------------------------- */

  const outputText = h('div', { class: 'gen-output__text', 'aria-live': 'polite' });
  const outputActions = h('div', { class: 'gen-output__actions' });
  const outputMeta = h('div', { class: 'gen-output__meta' });
  const output = h(
    'div',
    { class: 'gen-output' },
    h('div', { class: 'gen-output__value' }, outputText, outputActions),
    outputMeta
  );

  function renderOutput() {
    clear(outputText);
    clear(outputActions);
    clear(outputMeta);

    if (!current) {
      outputText.textContent = 'Press regenerate';
      outputText.dataset.masked = 'true';
    } else {
      outputText.dataset.masked = String(masked);
      outputText.textContent = masked ? maskText(current.value) : current.value;
    }

    outputActions.append(
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': masked ? 'Show value' : 'Hide value',
          'data-tip': masked ? 'Show' : 'Hide',
          onClick: () => {
            masked = !masked;
            renderOutput();
          }
        },
        icon(masked ? 'eye' : 'eye-off', 17)
      ),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': 'Copy generated value',
          'data-tip': 'Copy',
          disabled: !current,
          onClick: () => {
            if (!current) return;
            copyWithClear(current.value, {
              label: 'Generated password',
              clearAfterSeconds: store.settings.clipboardClearSeconds,
              iconName: 'wand'
            });
          }
        },
        icon('copy', 17)
      ),
      h(
        'button',
        {
          class: 'btn btn--primary btn--sm',
          type: 'button',
          disabled: !current,
          onClick: () => {
            if (!current) return;
            openEntryEditor({
              store,
              prefill: { password: current.value },
              onSaved: (entry) => {
                app.refreshChrome();
                app.navigate('vault', entry.id);
              }
            });
          }
        },
        icon('save', 14),
        'Save to vault'
      ),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': 'Regenerate',
          'data-tip': 'Regenerate (R)',
          onClick: () => regenerate()
        },
        icon('refresh', 17)
      )
    );

    if (current) {
      const { level, label } = strengthLabel(current.bits);

      outputMeta.append(
        h(
          'div',
          { class: 'gen-output__stat' },
          h('span', { class: 'gen-output__stat-label' }, 'Entropy'),
          h('span', { class: 'gen-output__stat-value', dataset: { level } }, `${current.bits} bits`)
        ),
        h(
          'div',
          { class: 'gen-output__stat' },
          h('span', { class: 'gen-output__stat-label' }, 'Estimate'),
          h('span', { class: 'gen-output__stat-value', dataset: { level } }, label)
        ),
        h(
          'div',
          { class: 'gen-output__stat' },
          h('span', { class: 'gen-output__stat-label' }, 'Characters'),
          h('span', { class: 'gen-output__stat-value' }, current.value.length)
        ),
        h('div', { class: 'gen-output__meter' }, passStrengthMeter(current.bits))
      );
    } else {
      outputMeta.append(h('span', { class: 'field__hint' }, 'Nothing generated yet.'));
    }
  }

  /* --- history -------------------------------------------------------- */

  const historyList = h('div', { class: 'gen-history__list' });

  function renderHistory() {
    clear(historyList);
    if (!history.length) {
      historyList.append(h('span', { class: 'field__hint' }, 'Values you generate appear here for this session only.'));
      return;
    }

    for (const item of history) {
      historyList.append(
        h(
          'button',
          {
            class: 'gen-history__item',
            type: 'button',
            onClick: () => {
              current = item;
              masked = false;
              renderOutput();
            }
          },
          h('span', { class: 'gen-history__value' }, item.value),
          h('span', { style: { fontSize: 'var(--text-3xs)', color: 'var(--text-faint)' } }, `${item.bits}b`),
          icon('chevron-right', 12)
        )
      );
    }
  }

  /* --- generation ----------------------------------------------------- */

  function regenerate() {
    let value;
    let bits;

    try {
      if (options.mode === 'random') {
        value = generateRandom(options.random);
        bits = entropyBits(options.random, buildPools(options.random));
      } else if (options.mode === 'passphrase') {
        value = generatePassphrase(WORDS, options.passphrase);
        const base = passphraseEntropy(options.passphrase.words, WORDLIST_SIZE);
        bits = base + (options.passphrase.appendNumber ? Math.round(Math.log2(90)) : 0);
      } else {
        value = generatePin(options.pin);
        bits = Math.round(options.pin.length * Math.log2(10));
      }
    } catch (error) {
      toastError(error.message || 'Could not generate a value.');
      return;
    }

    current = { value, bits, at: Date.now(), mode: options.mode };
    masked = false;

    history.unshift(current);
    if (history.length > 8) history.length = 8;

    renderOutput();
    renderHistory();
  }

  /* --- random options ------------------------------------------------- */

  function lengthControl({ value, min, max, onChange, unitLabel = 'characters' }) {
    const valueBadge = h('span', { class: 'length-control__value' }, String(value));

    const slider = h('input', {
      class: 'slider',
      type: 'range',
      min: String(min),
      max: String(max),
      value: String(value),
      'aria-label': `Length in ${unitLabel}`,
      style: { '--fill': `${((value - min) / (max - min)) * 100}%` }
    });

    const updateFill = () => {
      const ratio = (Number(slider.value) - min) / (max - min);
      slider.style.setProperty('--fill', `${ratio * 100}%`);
      valueBadge.textContent = slider.value;
    };

    slider.addEventListener('input', () => {
      updateFill();
      onChange(Number(slider.value));
    });

    return h(
      'div',
      { class: 'length-control' },
      h(
        'div',
        { class: 'length-control__head' },
        h('span', { class: 'field__label' }, `Length`),
        valueBadge
      ),
      slider,
      h(
        'div',
        { class: 'length-control__scale' },
        h('span', null, min),
        h('span', null, unitLabel),
        h('span', null, max)
      )
    );
  }

  function toggleRow({ label, description, checked, onChange }) {
    const input = h('input', {
      type: 'checkbox',
      class: 'switch__input',
      checked,
      onChange: (event) => onChange(event.target.checked)
    });

    return h(
      'label',
      { class: 'option-row', style: { cursor: 'pointer' } },
      h(
        'span',
        { class: 'option-row__text' },
        h('span', { class: 'option-row__label' }, label),
        description ? h('span', { class: 'option-row__desc' }, description) : null
      ),
      input,
      h('span', { class: 'switch__track', 'aria-hidden': 'true' })
    );
  }

  function renderModeOptions() {
    clear(optionsPanel);

    if (options.mode === 'random') {
      optionsPanel.append(
        lengthControl({
          value: options.random.length,
          min: 4,
          max: 128,
          unitLabel: 'characters',
          onChange: (next) => {
            options.random.length = next;
            updateValidation();
            regenerate();
          }
        })
      );

      const validation = h('div');

      function updateValidation() {
        const { errors } = validateRandomOptions(options.random);
        clear(validation);
        if (errors.length) {
          validation.append(h('p', { class: 'field__error' }, icon('alert', 13), errors[0]));
        }
      }

      optionsPanel.append(validation);
      updateValidation();

      const set = h('div', { class: 'option-list' });

      const sets = [
        { key: 'lower', label: 'Lowercase', description: 'a to z' },
        { key: 'upper', label: 'Uppercase', description: 'A to Z' },
        { key: 'digits', label: 'Numbers', description: '0 to 9' },
        { key: 'symbols', label: 'Symbols', description: '! @ # $ % and more' }
      ];

      for (const item of sets) {
        set.append(
          toggleRow({
            label: item.label,
            description: item.description,
            checked: options.random[item.key],
            onChange: (checked) => {
              options.random[item.key] = checked;
              renderModeOptions();
              regenerate();
            }
          })
        );
      }

      optionsPanel.append(h('div', { class: 'panel__title' }, 'Include'), set);

      const customSymbols = h('input', {
        class: 'input',
        type: 'text',
        value: options.random.customSymbols,
        placeholder: 'Leave empty to use the default set',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': 'Custom symbol characters'
      });
      customSymbols.addEventListener('input', () => {
        options.random.customSymbols = customSymbols.value;
        regenerate();
      });

      if (options.random.symbols) {
        optionsPanel.append(
          h(
            'div',
            { class: 'field' },
            h('label', { class: 'field__label' }, 'Custom symbol set'),
            customSymbols,
            h('p', { class: 'field__hint' }, 'Replaces the default symbols when filled in.')
          )
        );
      }

      const advanced = h('div', { class: 'option-list' });

      advanced.append(
        toggleRow({
          label: 'Exclude lookalikes',
          description: 'Drops O, 0, l, 1, I and similar',
          checked: options.random.excludeAmbiguous,
          onChange: (checked) => {
            options.random.excludeAmbiguous = checked;
            renderModeOptions();
            regenerate();
          }
        }),
        toggleRow({
          label: 'At least one of each',
          description: 'Guarantees every enabled set appears',
          checked: options.random.requireEach,
          onChange: (checked) => {
            options.random.requireEach = checked;
            renderModeOptions();
            regenerate();
          }
        }),
        toggleRow({
          label: 'No repeated characters',
          description: 'Every character appears once',
          checked: options.random.noRepeat,
          onChange: (checked) => {
            options.random.noRepeat = checked;
            renderModeOptions();
            regenerate();
          }
        }),
        toggleRow({
          label: 'Avoid sequences',
          description: 'Skips runs like abc or 321',
          checked: options.random.noSequential,
          onChange: (checked) => {
            options.random.noSequential = checked;
            renderModeOptions();
            regenerate();
          }
        })
      );

      optionsPanel.append(h('div', { class: 'panel__title' }, 'Rules'), advanced);

      const excludeChars = h('input', {
        class: 'input input--mono',
        type: 'text',
        value: options.random.excludeChars,
        placeholder: 'e.g. {}[]<>',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': 'Characters to exclude'
      });
      excludeChars.addEventListener('input', () => {
        const cleaned = excludeChars.value.replace(/[^ -~]/g, '').slice(0, 40);
        options.random.excludeChars = cleaned;
        renderModeOptions();
        regenerate();
      });

      optionsPanel.append(
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label' }, 'Never use these characters'),
          excludeChars
        )
      );
    }

    if (options.mode === 'passphrase') {
      optionsPanel.append(
        lengthControl({
          value: options.passphrase.words,
          min: 3,
          max: 12,
          unitLabel: 'words',
          onChange: (next) => {
            options.passphrase.words = next;
            regenerate();
          }
        })
      );

      const sepPicker = h('div', { class: 'sep-picker', role: 'group', 'aria-label': 'Word separator' });
      for (const separator of SEPARATORS) {
        sepPicker.append(
          h(
            'button',
            {
              class: 'sep-btn',
              type: 'button',
              'aria-pressed': String(options.passphrase.separator === separator.value),
              'aria-label': separator.label,
              onClick: () => {
                options.passphrase.separator = separator.value;
                renderModeOptions();
                regenerate();
              }
            },
            separator.value === ' ' ? '␣' : separator.value
          )
        );
      }

      optionsPanel.append(
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label' }, 'Separator'),
          sepPicker
        )
      );

      const toggles = h('div', { class: 'option-list' });
      toggles.append(
        toggleRow({
          label: 'Capitalize words',
          checked: options.passphrase.capitalize,
          onChange: (checked) => {
            options.passphrase.capitalize = checked;
            renderModeOptions();
            regenerate();
          }
        }),
        toggleRow({
          label: 'Add a number',
          description: 'Two digits at the end',
          checked: options.passphrase.appendNumber,
          onChange: (checked) => {
            options.passphrase.appendNumber = checked;
            regenerate();
          }
        }),
        toggleRow({
          label: 'Add a symbol',
          checked: options.passphrase.appendSymbol,
          onChange: (checked) => {
            options.passphrase.appendSymbol = checked;
            regenerate();
          }
        })
      );

      optionsPanel.append(toggles);

      optionsPanel.append(
        h(
          'div',
          { class: 'callout' },
          icon('note', 15),
          h(
            'div',
            null,
            h('span', { class: 'callout__title' }, `Drawn from ${WORDLIST_SIZE.toLocaleString()} EFF words`),
            'Each word carries about 10.3 bits. Six words clear most account requirements while staying readable.'
          )
        )
      );
    }

    if (options.mode === 'pin') {
      optionsPanel.append(
        lengthControl({
          value: options.pin.length,
          min: 3,
          max: 12,
          unitLabel: 'digits',
          onChange: (next) => {
            options.pin.length = next;
            regenerate();
          }
        })
      );

      const toggles = h('div', { class: 'option-list' });
      toggles.append(
        toggleRow({
          label: 'Avoid repeats',
          description: 'No digit appears twice',
          checked: options.pin.avoidRepeats,
          onChange: (checked) => {
            options.pin.avoidRepeats = checked;
            regenerate();
          }
        }),
        toggleRow({
          label: 'Avoid sequences',
          description: 'Skips 123 and 987 style runs',
          checked: options.pin.avoidSequences,
          onChange: (checked) => {
            options.pin.avoidSequences = checked;
            regenerate();
          }
        })
      );

      optionsPanel.append(toggles);

      optionsPanel.append(
        h(
          'div',
          { class: 'callout callout--warn' },
          icon('alert', 15),
          h(
            'div',
            null,
            h('span', { class: 'callout__title' }, 'PINs are for devices, not accounts'),
            'A 6-digit PIN has only about 20 bits. Use a full password for anything reachable from the internet.'
          )
        )
      );
    }
  }

  /* --- shell ---------------------------------------------------------- */

  const outputSection = h('div', { class: 'stack', style: { gap: '12px' } }, output);

  const modeTabs = h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Generator mode' });

  function renderTabs() {
    clear(modeTabs);
    for (const [key, meta] of Object.entries(MODE_LABELS)) {
      modeTabs.append(
        h(
          'button',
          {
            class: 'segmented__item',
            type: 'button',
            role: 'tab',
            'aria-selected': String(options.mode === key),
            onClick: () => {
              options.mode = key;
              renderTabs();
              renderModeOptions();
              regenerate();
            }
          },
          icon(meta.iconName, 14),
          meta.label
        )
      );
    }
  }

  const optionsPanel = h('div', { class: 'stack', style: { gap: '16px' } });

  const optionsCard = h(
    'div',
    { class: 'panel' },
    h('div', { class: 'panel__head' }, h('span', { class: 'panel__title' }, 'Options')),
    optionsPanel
  );

  const historyCard = h(
    'div',
    { class: 'panel', style: { marginTop: '20px' } },
    h(
      'div',
      { class: 'panel__head' },
      h('span', { class: 'panel__title' }, 'Session history'),
      h(
        'button',
        {
          class: 'link-btn',
          type: 'button',
          style: { fontSize: 'var(--text-3xs)' },
          onClick: () => {
            history.length = 0;
            renderHistory();
          }
        },
        'Clear'
      )
    ),
    h('div', { class: 'gen-history' }, historyList)
  );

  inner.append(
    h(
      'div',
      { class: 'gen__head' },
      h(
        'div',
        null,
        h('h1', { class: 'gen__title' }, 'Password generator'),
        h(
          'p',
          { class: 'gen__subtitle' },
          'Every character comes from your browser’s cryptographic random source.'
        )
      ),
      h(
        'button',
        {
          class: 'btn btn--secondary btn--sm',
          type: 'button',
          onClick: (event) => {
            openMenu(
              event.currentTarget,
              [
                { label: 'Save these options', icon: 'save', onSelect: saveDefaults },
                { label: 'Reset to defaults', icon: 'undo', onSelect: resetDefaults }
              ],
              { align: 'end' }
            );
          }
        },
        icon('settings', 14),
        'Presets'
      )
    ),
    modeTabs,
    outputSection,
    h('div', { class: 'gen-grid' }, optionsCard, historyCard)
  );

  async function saveDefaults() {
    await store.saveSettings({
      generatorDefaults: {
        mode: options.mode,
        random: options.random,
        passphrase: options.passphrase,
        pin: options.pin
      }
    });
    toastSuccess('Generator defaults saved to your vault');
  }

  async function resetDefaults() {
    options.random = { ...DEFAULT_RANDOM_OPTIONS };
    options.passphrase = { ...DEFAULT_PASSPHRASE_OPTIONS };
    options.pin = { ...DEFAULT_PIN_OPTIONS };
    renderModeOptions();
    regenerate();
    toast('Generator options reset', { iconName: 'undo' });
  }

  function maskText(text) {
    return '•'.repeat(Math.min(text.length, 36));
  }

  renderTabs();
  renderModeOptions();
  renderHistory();
  regenerate();

  return {
    node,
    regenerate,
    destroy() {}
  };
}
