/**
 * How well sizes are known by now, for the person to see: a ruler whose
 * marks light up one after the other, and over it a phone that slides to one
 * side and back, which is the motion the measure is read from.
 *
 * On the engine a world has no size until the accelerometer has measured it,
 * and a phone held still measures nothing, however long it is held. What is
 * put down before then is of a guessed size, and grows or shrinks once the
 * size is known. A page shows the gauge until then, and best lets things be
 * put down only after (`holdOn`, which gives up after a while).
 */

import type { ARBackendName, EngineDetails } from './types';

/** What the gauge reads of a session. An `ARSession` has all of it. */
export interface GaugedSession {
  readonly running: boolean;
  readonly backend: ARBackendName;
  readonly units: 'metres' | 'assumed';
  readonly details: Pick<EngineDetails, 'metresWaitingFor' | 'metresProgress'> | null;
}

/**
 * 'measuring': sizes are not known yet, and sliding the phone measures them.
 * 'measured': they have just become known, and the gauge is seen full for a
 * moment. Null: nothing to show (known already, or not to be had: no motion
 * sensors; or the browser's AR or the made-up room, which are in metres).
 */
export type SizeGaugeState = 'measuring' | 'measured' | null;

export interface SizeGaugeOptions {
  /** What a screen reader calls it. 'Measuring real sizes' by default. */
  label?: string;
  /** `holdOn` gives up after so long (ms): 15,000 by default, 0 for never holding on. */
  patience?: number;
}

const MARKS = 25;
const WIDE = 224;
const TALL = 56;
/** It fills within about this long (s); what is lost again goes more slowly. */
const FILLS_IN = 0.35;
const EMPTIES_IN = 5;
/** So far, and no further, until the size is measured. */
const NEARLY = 0.94;
/** Once the size is measured the gauge is seen full for this long (ms). */
export const SIZE_GAUGE_FULL_MS = 1100;
/** Said words and this gauge come after a moment (ms): a phone in motion anyway has the size by then. */
export const SIZE_GAUGE_AFTER_MS = 600;

/**
 * Without motion readings, or the frames' times, nothing can be measured.
 * They come a moment after the session starts: after so long (ms) they are
 * taken not to come at all.
 */
const COME_WITHIN_MS = 1500;
/** Once they have come, they stop now and then while a page is busy (a second at a time was seen): gone only after so long (ms). */
const BACK_WITHIN_MS = 3000;

/**
 * How exact sizes are, of how exact they have to be to count as measured, 0
 * to 1. The engine's progress (`metresProgress`) goes by the logarithm of
 * what may be wrong, from 120 times that at first (`metres.rs`); this grows
 * about as evenly as the phone is moved.
 */
export function sizeExactness(progress: number): number {
  return progress > 0 ? Math.min(120 ** (progress - 1), 1) : 0;
}

const SVG = 'http://www.w3.org/2000/svg';

function piece(name: string, attributes: Record<string, string | number>): SVGElement {
  const made = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, String(value));
  return made;
}

export class SizeGauge {
  /** The drawing, to be put where it is seen: 224 by 56 pixels, in the text's own colour. Shown by `update`. */
  readonly element: SVGElement;
  private readonly marks: SVGElement[] = [];
  private readonly phone = piece('g', {});
  private readonly arrows: SVGElement[] = [];
  private readonly patience: number;
  private slide: Animation | null = null;
  private filled = 0;
  private shown = false;
  private lit = -1;
  private at: number | null = null;
  /** Since when it has been measuring, and since when measured with the gauge in view (ms). */
  private since: number | null = null;
  private fullSince: number | null = null;
  /** Since when there has been nothing to measure with (ms), and whether there ever was. */
  private lackingSince: number | null = null;
  private came = false;
  private now: SizeGaugeState = null;

  constructor({ label = 'Measuring real sizes', patience = 15_000 }: SizeGaugeOptions = {}) {
    this.patience = patience;
    this.element = piece('svg', {
      viewBox: `0 0 ${WIDE} ${TALL}`, width: WIDE, height: TALL, class: 'size-gauge',
      role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0,
    });
    this.element.style.cssText = 'display:none;max-width:100%;overflow:visible;';
    const line = { stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' };
    const step = (WIDE - 8) / (MARKS - 1);
    for (let k = 0; k < MARKS; k += 1) {
      const x = 4 + k * step;
      const mark = piece('line', { ...line, x1: x, x2: x, y1: TALL - 2, y2: TALL - 2 - (k % 6 === 0 ? 16 : 9), opacity: 0.3 });
      this.marks.push(mark);
      this.element.append(mark);
    }
    this.phone.append(
      piece('rect', { ...line, x: -8, y: 1, width: 16, height: 29, rx: 3.5, fill: 'none' }),
      piece('line', { ...line, 'stroke-width': 1.5, x1: -2.5, x2: 2.5, y1: 25.5, y2: 25.5 }),
    );
    this.phone.style.transform = `translateX(${WIDE / 2}px)`;
    this.element.append(this.phone);
  }

  /** What `update` gave last. */
  get state(): SizeGaugeState {
    return this.now;
  }

  /**
   * Whether a page had better wait with putting things down: sizes are being
   * measured, and have been for less than `patience`. Somebody who does not
   * move the phone, or whose phone finds no size, is held up no longer.
   */
  get holdOn(): boolean {
    return this.now === 'measuring' && this.since !== null && (this.at ?? 0) - this.since < this.patience;
  }

  /** Once a frame: shows how far the measure has come, hides the gauge where there is none, and gives which. */
  update(session: GaugedSession, now: number = performance.now()): SizeGaugeState {
    const { details, units } = session;
    const measured = units === 'metres';
    const lacking = details === null || details.metresWaitingFor === 'readings' || details.metresWaitingFor === 'times';
    if (lacking) {
      this.lackingSince ??= now;
    } else {
      this.lackingSince = null;
      this.came = true;
    }
    const wanted = session.running && session.backend === 'engine' && !measured;
    if (wanted && (!lacking || now - this.lackingSince! < (this.came ? BACK_WITHIN_MS : COME_WITHIN_MS))) {
      this.since ??= now;
      this.fullSince = null;
      this.now = 'measuring';
    } else if (measured && session.running && this.since !== null) {
      // Known so soon that the gauge was hardly seen: no word of it.
      if (this.fullSince === null && now - this.since < SIZE_GAUGE_AFTER_MS) this.fullSince = -Infinity;
      this.fullSince ??= now;
      this.now = now - this.fullSince < SIZE_GAUGE_FULL_MS ? 'measured' : null;
      if (!this.now) this.since = null;
    } else if (wanted) {
      // Nothing to measure with. Should it come back, the page's patience is not begun anew.
      this.now = null;
    } else {
      this.reset();
    }
    const late = now - (this.since ?? now) >= SIZE_GAUGE_AFTER_MS;
    const shown = this.now === 'measured' || (this.now === 'measuring' && (this.shown || (late && !lacking)));
    this.shown = shown;
    this.element.style.display = shown ? 'block' : 'none';
    this.goes(shown && this.now === 'measuring');
    this.fill(details ? sizeExactness(details.metresProgress) : 0, this.now === 'measured', now);
    return this.now;
  }

  /** A new world, or the page's own start anew: nothing is known of it. */
  reset(): void {
    this.now = null;
    this.shown = false;
    this.since = null;
    this.fullSince = null;
    this.lackingSince = null;
    this.came = false;
    this.filled = 0;
  }

  /** The phone slides to and fro; for who wants less motion it stands in the middle, between two arrowheads. */
  private goes(on: boolean): void {
    if (on === (this.slide !== null)) return;
    for (const arrow of this.arrows) arrow.setAttribute('opacity', on ? '1' : '0');
    if (!on) {
      this.slide?.cancel();
      this.slide = null;
      return;
    }
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm && !this.arrows.length) {
      for (const way of [-1, 1]) {
        this.arrows.push(piece('path', {
          d: `M${WIDE / 2 + way * 24} 9l${way * 7} 7l${way * -7} 7`, fill: 'none', stroke: 'currentColor',
          'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        }));
      }
      this.element.append(...this.arrows);
    }
    const [from, to] = calm ? [WIDE / 2, WIDE / 2] : [28, WIDE - 28];
    this.slide = this.phone.animate(
      [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
      { duration: 1500, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' },
    );
  }

  private fill(known: number, measured: boolean, now: number): void {
    // After the page was out of sight it goes on from where it stood; drawn a few times a second, it is still seen full.
    const seconds = Math.min(Math.max((now - (this.at ?? now)) / 1000, 0), measured ? 1 : 0.25);
    this.at = now;
    const to = measured ? 1 : known * NEARLY;
    this.filled += (to - this.filled) * (1 - Math.exp(-seconds / (to > this.filled ? FILLS_IN : EMPTIES_IN)));
    const lit = measured && this.filled > 0.97 ? MARKS : Math.floor(this.filled * MARKS);
    if (lit === this.lit) return;
    this.lit = lit;
    this.marks.forEach((mark, k) => mark.setAttribute('opacity', k < lit ? '1' : '0.3'));
    this.element.setAttribute('aria-valuenow', String(Math.round((100 * lit) / MARKS)));
  }
}
