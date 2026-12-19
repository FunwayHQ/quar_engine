/**
 * Where everything on a panel goes (`layOut`): its items (`readPanel`) set
 * out down a page of a fixed width, in the panel's own pixels, with what
 * each pressable part does. Measuring text is handed in, so that this
 * holds no canvas and can be tested anywhere.
 */

import type { PanelItem } from './read';

/** The panel's pixels to a metre: 960 across makes it 40 cm wide. */
export const PANEL_PX_PER_M = 2400;
/** Its width, in its pixels. */
export const PANEL_WIDTH = 960;
/** The font: the site's, where the page has it. */
export const PANEL_FONT = '"Atkinson Hyperlegible Next", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Its colours: the site's (`quar.css`). */
export const PANEL_COLOURS = {
  ink: '#130c22',
  raised: '#251a40',
  line: '#35285a',
  violet: '#9a4fd8',
  violetHi: '#a855e0',
  lilac: '#cdb2f5',
  frame: '#eef0ff',
  text: '#d9d3e8',
  muted: '#a99fbe',
  coral: '#ff7a7a',
} as const;

const PAD = 28;
const GAP = 18;
const HEADER = 72;
const BUTTON_H = 68;
const OPTION_H = 60;
const BUTTON_PAD = 28;
const BUTTON_LEAST = 120;
const ROW_GAP = 12;

export interface PanelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a pressable part of the panel does. */
export type PanelTarget =
  | { kind: 'button'; el: HTMLElement }
  | { kind: 'option'; el: HTMLElement; value: string | null }
  | { kind: 'slider'; el: HTMLInputElement; track: PanelBox }
  | { kind: 'pin' }
  | { kind: 'fold' };

/** Whether two targets are the same control. */
export function sameTarget(a: PanelTarget | null, b: PanelTarget | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'pin' || a.kind === 'fold') return true;
  if (a.kind === 'option' && b.kind === 'option') return a.el === b.el && a.value === b.value;
  return (a as { el: Element }).el === (b as { el: Element }).el;
}

/** What is drawn. Boxes and points are in the panel's pixels, from its top left. */
export type PanelDraw =
  | { kind: 'back'; box: PanelBox }
  | { kind: 'text'; x: number; y: number; text: string; font: string; colour: string; align: 'left' | 'right' | 'center' }
  | { kind: 'bar'; box: PanelBox; colour: string }
  | { kind: 'rule'; box: PanelBox }
  | { kind: 'button'; box: PanelBox; target: PanelTarget; label: string; font: string; primary: boolean; on: boolean; disabled: boolean }
  | { kind: 'switch'; box: PanelBox; target: PanelTarget; on: boolean; disabled: boolean }
  | { kind: 'track'; box: PanelBox; target: PanelTarget; share: number; disabled: boolean };

export interface PanelLayout {
  width: number;
  height: number;
  draws: PanelDraw[];
  /** The pressable parts, each with what it does. */
  hits: Array<{ box: PanelBox; target: PanelTarget }>;
}

/** How wide `text` is in `font`, in the panel's pixels. */
export type Measure = (text: string, font: string) => number;

export function font(size: number, weight = 400): string {
  return `${weight} ${size}px ${PANEL_FONT}`;
}

/** `text` in lines no wider than `width` (at most `most` of them, the last cut short with an ellipsis). */
export function wrap(text: string, fontName: string, width: number, measure: Measure, most = Infinity): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const tried = line ? `${line} ${word}` : word;
    if (!line || measure(tried, fontName) <= width) line = tried;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > most) {
    lines.length = most;
    lines[most - 1] = cut(`${lines[most - 1]}…`, fontName, width, measure);
  }
  return lines.map((one) => (measure(one, fontName) > width ? cut(one, fontName, width, measure) : one));
}

/** `text` cut short, with an ellipsis, to no wider than `width`. */
export function cut(text: string, fontName: string, width: number, measure: Measure): string {
  if (measure(text, fontName) <= width) return text;
  let kept = text.replace(/…$/, '');
  while (kept.length > 1 && measure(`${kept}…`, fontName) > width) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

export interface LayOutOptions {
  title: string;
  /** Left where it is in the room, not following the person. */
  pinned: boolean;
  /** Folded down to its header and its notes. */
  folded: boolean;
  width?: number;
}

/** Lay out `items` on a panel. */
export function layOut(items: PanelItem[], measure: Measure, { title, pinned, folded, width = PANEL_WIDTH }: LayOutOptions): PanelLayout {
  const draws: PanelDraw[] = [];
  const hits: PanelLayout['hits'] = [];
  const inner = width - 2 * PAD;
  let y = PAD;

  // The header: the title, then "Fold" and "Pin here" at the right.
  const small = font(22, 600);
  const head = y;
  let right = width - PAD;
  for (const [label, target] of [
    [folded ? 'Open' : 'Fold', { kind: 'fold' }],
    [pinned ? 'Follow me' : 'Pin here', { kind: 'pin' }],
  ] as Array<[string, PanelTarget]>) {
    const w = Math.max(96, measure(label, small) + 2 * 22);
    const box = { x: right - w, y: head + 8, w, h: HEADER - 16 };
    draws.push({ kind: 'button', box, target, label, font: small, primary: false, on: target.kind === 'pin' && pinned, disabled: false });
    hits.push({ box, target });
    right -= w + ROW_GAP;
  }
  const titleFont = font(28, 800);
  draws.push({ kind: 'text', x: PAD, y: head + HEADER / 2, text: cut(title, titleFont, right - PAD - ROW_GAP, measure), font: titleFont, colour: PANEL_COLOURS.frame, align: 'left' });
  y += HEADER;
  draws.push({ kind: 'rule', box: { x: PAD, y: y + 6, w: inner, h: 2 } });
  y += 6 + 2 + GAP;

  // A row of buttons or choices, flowing onto as many lines as it needs.
  const flow = (entries: Array<{ label: string; target: PanelTarget; primary: boolean; on: boolean; disabled: boolean }>, height: number, size: number) => {
    const fontName = font(size, 600);
    let x = PAD;
    let lineTop = y;
    for (const entry of entries) {
      const w = Math.min(inner, Math.max(BUTTON_LEAST, measure(entry.label, fontName) + 2 * BUTTON_PAD));
      if (x > PAD && x + w > PAD + inner) {
        x = PAD;
        lineTop += height + ROW_GAP;
      }
      const box = { x, y: lineTop, w, h: height };
      draws.push({ kind: 'button', box, target: entry.target, label: cut(entry.label, fontName, w - 2 * 16, measure), font: fontName, primary: entry.primary, on: entry.on, disabled: entry.disabled });
      if (!entry.disabled) hits.push({ box, target: entry.target });
      x += w + ROW_GAP;
    }
    y = lineTop + height;
  };

  const caption = (text: string | null) => {
    if (!text) return;
    const fontName = font(20, 600);
    for (const line of wrap(text, fontName, inner, measure, 2)) {
      draws.push({ kind: 'text', x: PAD, y: y + 13, text: line, font: fontName, colour: PANEL_COLOURS.muted, align: 'left' });
      y += 28;
    }
    y += 6;
  };

  const shownItems = folded ? items.filter((item) => item.kind === 'text' && item.note) : items;
  for (const item of shownItems) {
    switch (item.kind) {
      case 'text': {
        const size = item.note ? 27 : 21;
        const fontName = font(size, item.note ? 600 : 400);
        const indent = item.note ? 22 : 0;
        const lines = wrap(item.text, fontName, inner - indent, measure, item.note ? 5 : 6);
        const lineHeight = Math.round(size * 1.35);
        if (item.note) draws.push({ kind: 'bar', box: { x: PAD, y, w: 6, h: lines.length * lineHeight }, colour: item.warning ? PANEL_COLOURS.coral : PANEL_COLOURS.lilac });
        for (const line of lines) {
          draws.push({ kind: 'text', x: PAD + indent, y: y + lineHeight / 2, text: line, font: fontName, colour: item.note ? PANEL_COLOURS.frame : PANEL_COLOURS.text, align: 'left' });
          y += lineHeight;
        }
        break;
      }
      case 'readings': {
        const columns = 3;
        const cellW = (inner - (columns - 1) * GAP) / columns;
        const labelFont = font(18, 400);
        const valueFont = font(24, 700);
        for (let i = 0; i < item.pairs.length; i += columns) {
          let rowHeight = 0;
          item.pairs.slice(i, i + columns).forEach(([label, value], j) => {
            const x = PAD + j * (cellW + GAP);
            draws.push({ kind: 'text', x, y: y + 12, text: cut(label, labelFont, cellW, measure), font: labelFont, colour: PANEL_COLOURS.muted, align: 'left' });
            const lines = wrap(value, valueFont, cellW, measure, 2);
            lines.forEach((line, k) => draws.push({ kind: 'text', x, y: y + 42 + k * 31, text: line, font: valueFont, colour: PANEL_COLOURS.frame, align: 'left' }));
            rowHeight = Math.max(rowHeight, 28 + lines.length * 31);
          });
          y += rowHeight + 10;
        }
        y -= 10;
        break;
      }
      case 'buttons':
        caption(item.caption);
        flow(
          item.buttons.map((b) => ({ label: b.label, target: { kind: 'button', el: b.el } as PanelTarget, primary: b.primary, on: b.pressed === true, disabled: b.disabled })),
          BUTTON_H,
          24
        );
        break;
      case 'choice':
        caption(item.caption);
        flow(
          item.options.map((o) => ({ label: o.label, target: { kind: 'option', el: o.el, value: o.value } as PanelTarget, primary: false, on: o.on, disabled: o.disabled })),
          OPTION_H,
          22
        );
        break;
      case 'toggle': {
        const fontName = font(23, 600);
        const box = { x: PAD, y, w: inner, h: BUTTON_H };
        const target: PanelTarget = { kind: 'button', el: item.el };
        const switchBox = { x: PAD + inner - 84, y: y + (BUTTON_H - 44) / 2, w: 84, h: 44 };
        const lines = wrap(item.label, fontName, inner - 84 - 24, measure, 2);
        lines.forEach((line, k) =>
          draws.push({ kind: 'text', x: PAD, y: y + BUTTON_H / 2 + (k - (lines.length - 1) / 2) * 30, text: line, font: fontName, colour: item.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.frame, align: 'left' })
        );
        draws.push({ kind: 'switch', box: switchBox, target, on: item.on, disabled: item.disabled });
        if (!item.disabled) hits.push({ box, target });
        y += BUTTON_H;
        break;
      }
      case 'slider': {
        const labelFont = font(22, 600);
        const valueFont = font(22, 700);
        const valueW = Math.min(inner / 2, measure(item.text, valueFont));
        draws.push({ kind: 'text', x: PAD, y: y + 15, text: cut(item.label, labelFont, inner - valueW - GAP, measure), font: labelFont, colour: PANEL_COLOURS.frame, align: 'left' });
        draws.push({ kind: 'text', x: PAD + inner, y: y + 15, text: cut(item.text, valueFont, inner / 2, measure), font: valueFont, colour: PANEL_COLOURS.lilac, align: 'right' });
        y += 34;
        const box = { x: PAD, y, w: inner, h: OPTION_H };
        const track = { x: PAD + 24, y: y + OPTION_H / 2 - 4, w: inner - 48, h: 8 };
        const target: PanelTarget = { kind: 'slider', el: item.el, track };
        draws.push({ kind: 'track', box: track, target, share: item.share, disabled: item.disabled });
        if (!item.disabled) hits.push({ box, target });
        y += OPTION_H;
        break;
      }
    }
    y += GAP;
  }
  const height = Math.round(Math.max(y - GAP, HEADER + PAD) + PAD);
  draws.unshift({ kind: 'back', box: { x: 0, y: 0, w: width, h: height } });
  return { width, height, draws, hits };
}

/** The pressable part at `x`, `y` of the panel's pixels, the topmost first; null where there is none. */
export function targetAt(layout: PanelLayout, x: number, y: number): PanelTarget | null {
  for (let i = layout.hits.length - 1; i >= 0; i--) {
    const { box, target } = layout.hits[i];
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return target;
  }
  return null;
}

/** Where along a slider's track `x` lies, 0 to 1. */
export function shareAlong(track: PanelBox, x: number): number {
  return Math.min(1, Math.max(0, (x - track.x) / track.w));
}
