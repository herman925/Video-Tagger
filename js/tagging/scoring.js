// Scores are keyed by the exact stored label within an interval, never by a library entry.
const intervalScoring = (() => {
  const starter = Object.freeze({ min: 1, max: 7, step: 1 });
  const current = () => window.sessionScoreScale ?? starter;
  const validScale = scale => Boolean(scale && [scale.min, scale.max, scale.step].every(Number.isFinite) &&
    scale.min <= scale.max && scale.step > 0);

  // Align base-10 coefficients rather than rounding a binary floating-point remainder.
  function decimal(text) {
    const [mantissa, exponent = '0'] = text.toLowerCase().split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    return { coefficient: BigInt(whole + fraction), power: Number(exponent) - fraction.length };
  }
  function aligned(...numbers) {
    const power = Math.min(...numbers.map(n => n.power));
    return numbers.map(n => n.coefficient * 10n ** BigInt(n.power - power));
  }
  function readNumber(raw) {
    const text = raw.trim();
    if (!text) return undefined;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return NaN;
    const value = Number(text);
    // Reject inputs that would change value when stored as a JSON number.
    if (!Number.isFinite(value)) return NaN;
    const typed = decimal(text);
    if (!Number.isSafeInteger(typed.power)) return NaN;
    if (typed.coefficient === 0n) return 0;
    if (value === 0) return NaN;
    const stored = decimal(String(value));
    // Compare normalized pairs; this also avoids exponentiating a user-supplied exponent.
    const normalize = ({ coefficient, power }) => {
      const digits = String(coefficient);
      const trimmed = digits.replace(/0+$/, '');
      return `${trimmed}e${power + digits.length - trimmed.length}`;
    };
    const a = normalize(typed), b = normalize(stored);
    return a === b ? value : NaN;
  }
  function fits(value, scale) {
    if (!Number.isFinite(value) || value < scale.min || value > scale.max) return false;
    const [score, min, step] = aligned(...[value, scale.min, scale.step].map(n => decimal(String(n))));
    return (score - min) % step === 0n;
  }

  function labels(value) {
    const parts = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(';') : []);
    return parts.filter(label => typeof label === 'string' && label.trim() && label.trim() !== '9999');
  }
  function get(scores, label) {
    return scores && Object.hasOwn(scores, label) ? scores[label] : undefined;
  }

  function rangeText(scale) {
    return ui.message('Optional. {min} to {max}, in steps of {step} from the minimum.', scale);
  }

  function editor(container) {
    const entries = new Map();
    const fields = new Map();
    let initial = {};

    function validate(label) {
      const { input, hint } = fields.get(label);
      const value = readNumber(input.value);
      const scale = current();
      const historical = get(initial, label);
      const outOfScale = value !== undefined && !fits(value, scale);
      const unchanged = outOfScale && historical !== undefined && value === historical;
      const invalid = outOfScale && !unchanged;
      if (invalid) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      hint.toggleAttribute('data-notice', outOfScale);
      ui.setText(hint, invalid ? 'Enter a score on the current scale or leave it blank. {range}' :
        unchanged ? 'Saved score is outside the current scale. It will be kept unless you change it. {range}' : '{range}',
        () => ({ range: rangeText(current()) }));
      return { value, invalid, input };
    }

    function render(selected) {
      const wanted = new Set(selected);
      for (const [label, field] of fields) {
        if (!wanted.has(label)) {
          field.row.remove();
          fields.delete(label);
        }
      }
      for (const label of wanted) {
        if (fields.has(label)) continue;
        const row = document.createElement('div');
        row.className = 'label-score';
        const name = document.createElement('span');
        name.dir = 'auto';
        name.textContent = label;
        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'decimal';
        input.autocomplete = 'off';
        input.value = entries.get(label) ?? '';
        ui.setAttr(input, 'aria-label', 'Score for {label}', { label });
        ui.setAttr(input, 'placeholder', 'Score');
        const hint = document.createElement('span');
        hint.className = 'label-score-hint';
        hint.id = `label-score-hint-${++nextHint}`;
        hint.setAttribute('role', 'status');
        input.setAttribute('aria-describedby', hint.id);
        input.addEventListener('input', () => {
          entries.set(label, input.value);
          if (input.hasAttribute('aria-invalid')) validate(label);
        });
        row.append(name, input, hint);
        container.append(row);
        fields.set(label, { row, input, hint });
        validate(label);
      }
      container.hidden = !fields.size;
    }

    return {
      render,
      refresh() { for (const label of fields.keys()) validate(label); },
      reset(scores = {}) {
        render([]);
        initial = scores;
        entries.clear();
        for (const [label, value] of Object.entries(scores)) entries.set(label, String(value));
      },
      commit(selected) {
        const scores = Object.create(null);
        let firstInvalid;
        for (const label of selected) {
          const { value, invalid, input } = validate(label);
          if (invalid) firstInvalid ??= input;
          else if (value !== undefined) scores[label] = value;
        }
        if (firstInvalid) {
          firstInvalid.focus();
          return null;
        }
        return scores;
      },
    };
  }
  let nextHint = 0;

  function scaleControls(onApply) {
    const details = document.getElementById('score-scale');
    const form = document.getElementById('score-scale-form');
    const status = document.getElementById('score-scale-status');
    const names = ['min', 'max', 'step'];
    const inputs = names.map(name => form.elements.namedItem(name));
    const sync = () => inputs.forEach((input, index) => { input.value = current()[names[index]]; });
    sync();
    form.addEventListener('submit', event => {
      event.preventDefault();
      const scale = Object.fromEntries(inputs.map((input, index) => [names[index], readNumber(input.value)]));
      if (!validScale(scale)) {
        ui.setText(status, 'Enter finite numbers, with a minimum no greater than the maximum and a positive increment.');
        (inputs.find(input => !Number.isFinite(readNumber(input.value))) ?? (scale.step <= 0 ? inputs[2] : inputs[1])).focus();
        return;
      }
      if (names.some(name => scale[name] !== current()[name])) {
        window.sessionScoreScale = scale;
        window.markDirty();
        onApply();
      }
      sync();
      ui.setText(status, 'Scale applied. Saved scores are unchanged.');
    });
    return () => {
      details.open = false;
      sync();
      ui.setText(status, '');
    };
  }

  return { current, validScale, readNumber, fits, labels, get, editor, scaleControls };
})();
