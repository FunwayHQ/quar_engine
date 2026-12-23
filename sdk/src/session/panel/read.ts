/**
 * What a panel in the view shows: the page's own controls and words, read
 * from the page as it stands (`readPanel`). Nothing is copied: each item
 * keeps the element it was read from, and a press on the panel is handed
 * back to that element (`activate`, `slideTo`, `slideEnd`), so the panel
 * never disagrees with the page.
 *
 * What is read, from the elements a page marks (in document order):
 * - buttons (`button`, `[role="button"]`): a row of buttons, side by side
 *   while they share a parent; `.btn-primary` drawn as the main action, a
 *   button with `aria-pressed` as one that stays down;
 * - checkboxes and switches (`input[type="checkbox"]`, `[role="switch"]`):
 *   a switch with its label;
 * - radios of one name, and `select`: a row of choices, with the caption of
 *   their `fieldset`'s `legend` or their group's `aria-label`;
 * - sliders (`input[type="range"]`): its label and the words of its
 *   `output` (else its value), over a track to slide along;
 * - a description list (`dl`): its terms and values, as readings;
 * - anything else with no control in it: its words. The page's hint (an
 *   element with `aria-live`, `role="status"`, `data-coaching` or the class
 *   `hint`) is drawn as a note, larger.
 *
 * Left out: whatever is not shown on the page (hidden, `display: none`),
 * anything inside `[data-xr-panel="skip"]`, links (which would take the
 * page away from its AR view), text fields (a headset has no keyboard for
 * a page in its AR view), labels and outputs (read with their controls).
 */

/** One button of a row. */
export interface PanelButton {
  el: HTMLElement;
  label: string;
  disabled: boolean;
  /** The page's main action (`.btn-primary`). */
  primary: boolean;
  /** Where it stays down (`aria-pressed`): whether it is down now. */
  pressed: boolean | null;
}

/** One choice of a row of choices: a radio, or an option of a `select`. */
export interface PanelOption {
  /** The radio, or the `select` the option is of. */
  el: HTMLElement;
  /** The option's value, for a `select`. */
  value: string | null;
  label: string;
  on: boolean;
  disabled: boolean;
}

export type PanelItem =
  | { kind: 'text'; el: Element; text: string; note: boolean; warning: boolean }
  | { kind: 'readings'; el: Element; pairs: Array<[string, string]> }
  | { kind: 'buttons'; caption: string | null; buttons: PanelButton[] }
  | { kind: 'toggle'; el: HTMLElement; label: string; on: boolean; disabled: boolean }
  | { kind: 'choice'; caption: string | null; options: PanelOption[] }
  | { kind: 'slider'; el: HTMLInputElement; label: string; text: string; share: number; disabled: boolean };

/** The selector of controls a panel reads. */
const CONTROLS = 'button, [role="button"], [role="switch"], input, select';

/** Words as they read: runs of white space made one space, trimmed. */
export function wordsOf(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * The words of `el` as the page lays them out: a space between children
 * set apart (blocks, and the items of a flex or a grid), which
 * `textContent` runs together ("Smoking, 40 yearsStopped, 20 years"), and
 * nothing of children not shown (`display: none`).
 */
export function textOf(el: Element): string {
  const view = el.ownerDocument.defaultView;
  const displayOf = (of: Element): string => (view ? view.getComputedStyle(of).display : 'inline');
  const laysApart = (display: string): boolean => /flex|grid/.test(display);
  const parts: string[] = [];
  const walk = (node: Node, apart: boolean): void => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) parts.push(child.textContent ?? '');
      if (child.nodeType !== 1) continue;
      const display = displayOf(child as Element);
      if (display === 'none') continue;
      const own = display !== 'contents' && (apart || !display.startsWith('inline'));
      if (own) parts.push(' ');
      walk(child, display === 'contents' ? apart : laysApart(display));
      if (own) parts.push(' ');
    }
  };
  walk(el, laysApart(displayOf(el)));
  return wordsOf(parts.join(''));
}

/**
 * Whether `el` is shown on the page: not hidden, nor inside anything hidden
 * (by the attribute, by `display: none` or by `visibility: hidden`).
 */
export function shown(el: Element): boolean {
  const view = el.ownerDocument?.defaultView;
  const check = (el as Element & { checkVisibility?: (options?: object) => boolean }).checkVisibility;
  if (typeof check === 'function') {
    if (check.call(el, { checkVisibilityCSS: true })) return true;
    // Laid out as its children (`display: contents`), it has no box of its
    // own, and the browser calls it not visible: it is as shown as its parent.
    if (view && !(el as HTMLElement).hidden && view.getComputedStyle(el).display === 'contents') return el.parentElement ? shown(el.parentElement) : true;
    return false;
  }
  for (let at: Element | null = el; at; at = at.parentElement) {
    if ((at as HTMLElement).hidden) return false;
    if (!view) continue;
    const style = view.getComputedStyle(at);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

/** What a control is called: its `aria-label`, its labels' words, or its own. */
export function nameOf(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return wordsOf(aria);
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const words = labelledBy
      .split(/\s+/)
      .map((id) => wordsOf(el.ownerDocument.getElementById(id)?.textContent))
      .filter(Boolean)
      .join(' ');
    if (words) return words;
  }
  const labels = (el as HTMLInputElement).labels;
  if (labels && labels.length > 0) {
    const words = [...labels].map((label) => wordsOf(label.textContent)).filter(Boolean).join(' ');
    if (words) return words;
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) return wordsOf(el.title || el.name);
  return wordsOf(el.textContent);
}

/** The caption of a group of choices: its `fieldset`'s `legend`, or its group's name. */
function captionOf(el: Element): string | null {
  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector(':scope > legend');
  if (legend) return wordsOf(legend.textContent) || null;
  const group = el.closest('[role="radiogroup"], [role="group"]');
  if (group) return nameOfGroup(group);
  return null;
}

function nameOfGroup(group: Element): string | null {
  const aria = group.getAttribute('aria-label');
  if (aria) return wordsOf(aria);
  const labelledBy = group.getAttribute('aria-labelledby');
  if (labelledBy) return wordsOf(group.ownerDocument.getElementById(labelledBy)?.textContent) || null;
  return null;
}

function isNote(el: Element): boolean {
  return el.hasAttribute('aria-live') || el.getAttribute('role') === 'status' || el.hasAttribute('data-coaching') || el.classList.contains('hint');
}

function skipped(el: Element): boolean {
  return Boolean(el.closest('[data-xr-panel="skip"]')) || !shown(el);
}

function isButton(el: Element): el is HTMLElement {
  if (el instanceof HTMLButtonElement) return true;
  return el.getAttribute('role') === 'button' && el.tagName !== 'A';
}

/** Whether a control is disabled, by itself or by a disabled `fieldset`. */
function disabledOf(el: Element): boolean {
  if ((el as HTMLButtonElement).disabled) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  return Boolean(el.closest('fieldset[disabled]'));
}

/** Whether a button is on: a toggle's `aria-pressed`, a switch's `aria-checked`; null for one that is neither. */
function pressedOf(el: Element): boolean | null {
  const pressed = el.getAttribute(el.getAttribute('role') === 'switch' ? 'aria-checked' : 'aria-pressed');
  return pressed === null ? null : pressed === 'true';
}

/** The words a slider shows: its `output`'s, its `aria-valuetext`, or its value. */
function sliderText(el: HTMLInputElement): string {
  const doc = el.ownerDocument;
  if (el.id) {
    for (const output of doc.querySelectorAll('output')) {
      const names = (output.getAttribute('for') ?? '').split(/\s+/);
      if (names.includes(el.id)) return wordsOf(output.textContent) || el.value;
    }
  }
  return el.getAttribute('aria-valuetext') || el.value;
}

function sliderShare(el: HTMLInputElement): number {
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const value = Number(el.value);
  if (!(max > min) || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** The pairs of a description list that are shown: each term with its value. */
function readingsOf(list: Element): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  let term: string | null = null;
  for (const el of list.querySelectorAll('dt, dd')) {
    if (el.closest('dl') !== list || skipped(el)) continue;
    if (el.tagName === 'DT') term = wordsOf(el.textContent);
    else if (term !== null) {
      pairs.push([term, wordsOf(el.textContent)]);
      term = null;
    }
  }
  return pairs;
}

/**
 * Read what a panel shows from `roots`, the page's elements it is made
 * from, in the order they stand in the page. A root inside another is read
 * once, with the outer one.
 */
export function readPanel(roots: Iterable<Element>): PanelItem[] {
  const all = [...new Set(roots)];
  const outer = all.filter((root) => !all.some((other) => other !== root && other.contains(root)));
  outer.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
  const items: PanelItem[] = [];
  const radios = new Set<string>();
  const read = (el: Element): void => {
    if (skipped(el)) return;
    const tag = el.tagName;
    // A label is read with its control: its own words are the control's name.
    if (tag === 'LABEL') {
      for (const control of el.querySelectorAll('input, select')) read(control);
      return;
    }
    if (tag === 'A' || tag === 'OUTPUT' || tag === 'TEXTAREA' || tag === 'LEGEND') return;
    if (isButton(el)) {
      const button: PanelButton = { el, label: nameOf(el), disabled: disabledOf(el), primary: el.classList.contains('btn-primary'), pressed: pressedOf(el) };
      if (!button.label) return;
      const last = items[items.length - 1];
      const parent = el.parentElement;
      if (last && last.kind === 'buttons' && last.buttons[last.buttons.length - 1].el.parentElement === parent) last.buttons.push(button);
      else items.push({ kind: 'buttons', caption: parent && parent.getAttribute('role') === 'group' ? nameOfGroup(parent) : null, buttons: [button] });
      return;
    }
    if (el.getAttribute('role') === 'switch' && !(el instanceof HTMLInputElement)) {
      items.push({ kind: 'toggle', el: el as HTMLElement, label: nameOf(el), on: el.getAttribute('aria-checked') === 'true', disabled: disabledOf(el) });
      return;
    }
    if (el instanceof HTMLInputElement) {
      const type = el.type;
      if (type === 'checkbox') items.push({ kind: 'toggle', el, label: nameOf(el), on: el.checked, disabled: disabledOf(el) });
      else if (type === 'range') items.push({ kind: 'slider', el, label: nameOf(el), text: sliderText(el), share: sliderShare(el), disabled: disabledOf(el) });
      else if (type === 'radio') {
        const group = el.name ? el.form ?? el.ownerDocument : null;
        const key = el.name || `#${items.length}`;
        if (radios.has(key)) return;
        radios.add(key);
        const mates = group && el.name ? [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter((one) => one.name === el.name && !skipped(one)) : [el];
        items.push({
          kind: 'choice',
          caption: captionOf(el),
          options: mates.map((one) => ({ el: one, value: null, label: nameOf(one), on: one.checked, disabled: disabledOf(one) })),
        });
      }
      return;
    }
    if (el instanceof HTMLSelectElement) {
      items.push({
        kind: 'choice',
        caption: nameOf(el) || null,
        options: [...el.options].filter((option) => !option.hidden).map((option) => ({ el, value: option.value, label: wordsOf(option.textContent), on: option.selected, disabled: option.disabled || el.disabled })),
      });
      return;
    }
    if (tag === 'DL') {
      const pairs = readingsOf(el);
      if (pairs.length > 0) items.push({ kind: 'readings', el, pairs });
      return;
    }
    if (!el.querySelector(`${CONTROLS}, dl`)) {
      const text = textOf(el);
      if (text) items.push({ kind: 'text', el, text, note: isNote(el), warning: el.getAttribute('data-coaching') === 'tooFast' });
      return;
    }
    for (const child of el.children) read(child);
  };
  for (const root of outer) read(root);
  return items;
}

/** A short account of `items`, which changes whenever what they show does. */
export function signatureOf(items: PanelItem[]): string {
  return JSON.stringify(
    items.map((item) => {
      switch (item.kind) {
        case 'text':
          return [item.text, item.note, item.warning];
        case 'readings':
          return item.pairs;
        case 'buttons':
          return [item.caption, item.buttons.map((b) => [b.label, b.disabled, b.primary, b.pressed])];
        case 'toggle':
          return [item.label, item.on, item.disabled];
        case 'choice':
          return [item.caption, item.options.map((o) => [o.label, o.on, o.disabled])];
        case 'slider':
          return [item.label, item.text, Math.round(item.share * 1000), item.disabled];
      }
    })
  );
}

/** Press a button, a switch, a checkbox or a radio, as a click on the page would. */
export function activate(el: HTMLElement): void {
  if (disabledOf(el)) return;
  el.click();
}

/** Choose `value` of a `select`, as the person choosing it on the page would. */
export function choose(el: HTMLSelectElement, value: string): void {
  if (el.disabled || el.value === value) return;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Move a slider to `share` of its way (0 to 1), to its step, telling the page as a drag would (`input`). */
export function slideTo(el: HTMLInputElement, share: number): boolean {
  if (disabledOf(el)) return false;
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const step = el.step === 'any' ? 0 : Number(el.step || 1);
  let value = min + Math.min(1, Math.max(0, share)) * (max - min);
  if (step > 0) value = min + Math.round((value - min) / step) * step;
  value = Math.min(max, Math.max(min, value));
  // As the browser gives a value: no more decimals than the step has.
  const places = step > 0 ? (String(step).split('.')[1] ?? '').length : 6;
  const text = String(Number(value.toFixed(places)));
  if (el.value === text) return false;
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/** A slide has ended: the page hears `change`, as when a finger lets go of the slider. */
export function slideEnd(el: HTMLInputElement): void {
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
