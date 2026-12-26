/**
 * What the pages with something at its real size have in common (the model,
 * the splat, the car): its size in words, in the readout, on the badge and for
 * a screen reader, and the buttons for what two fingers do.
 */

import { $, setText } from './quar-demo.js?v=1a4168b82b';

/**
 * How high above the floor the phone is taken to be held, in metres: by
 * someone standing, looking down at what is placed. Once the engine has found
 * the floor, its world is sized by it, until it has measured distances from the
 * phone's motion.
 */
export const PHONE_HEIGHT = 1.4;
/** How long the size stays shown once the fingers have let go, in milliseconds. */
const BADGE_MS = 1500;
/** What a press on Turn left or Turn right does, in degrees; and on Larger, as many times larger (Smaller, as many times smaller). */
const TURN_STEP = 15;
const SIZE_STEP = 1.25;
/** What sizes go by, in words. */
const SIZE_FROM = {
  metres: 'Metres',
  height: `The phone held ${PHONE_HEIGHT.toFixed(1)} m above the floor`,
  guess: 'A guess from how far away it is',
};

/**
 * The size of what is placed, shown, said and changed. A page gives:
 *
 * - `gestures()`: the SDK's `Gestures`, once the session is made;
 * - `placed()`: whether it is in the room;
 * - `shown(share)`: its size at that share of its real size, in words;
 * - `unsized()`: where its file may have no units: null, or `{ of, from }`,
 *   what its share is of and what its size goes by.
 *
 * `touched` counts what fingers and buttons have done since it was placed; the
 * page sets it to 0 then.
 */
export class SizeControls {
  constructor({ gestures, placed, shown, unsized = () => null }) {
    Object.assign(this, { gestures, placed, shown, unsized });
    this.touched = 0;
    this.badgeUntil = 0;
    // A press for what two fingers do: turn it a step, or size it a step,
    // stopping at its real size on the way as a pinch does.
    for (const [id, act] of [
      ['left-btn', () => gestures().turnBy(TURN_STEP)],
      ['right-btn', () => gestures().turnBy(-TURN_STEP)],
      ['smaller-btn', () => gestures().sizeBy(1 / SIZE_STEP)],
      ['larger-btn', () => gestures().sizeBy(SIZE_STEP)],
    ]) {
      $(id).addEventListener('click', () => {
        if (!gestures() || !placed()) return;
        this.touched += 1;
        act();
      });
    }
    $('real-btn').addEventListener('click', () => gestures()?.setShare(1));
  }

  /** Follow the fingers, once there is a session: the badge while they size it, the size said once it settles. */
  follow() {
    const gestures = this.gestures();
    gestures.onGesture((change) => {
      if (change.phase === 'start') this.touched += 1;
      if (change.kind === 'pinch' || change.kind === 'size') {
        this.showBadge();
        // Said once it settles: at the end of a pinch, or at once for a press.
        if (change.phase === 'end' || !gestures.active) this.say();
      }
      this.show();
    });
  }

  /** Its size as a share of its real size, in words: { share, of } for the badge, and short for the readout. */
  words() {
    const { share, sizeFrom, caught } = this.gestures();
    const percent = `${Math.round(share * 100)}%`;
    const unsized = this.unsized();
    if (unsized) return { share: percent, of: unsized.of, short: `${percent}, no units` };
    if (sizeFrom === 'guess') return { share: percent, of: 'of its guessed size', short: `${percent}, guessed` };
    const by = sizeFrom === 'height' ? ', by the phone\'s height' : '';
    if (caught) return { share: '100%', of: `Real size${by}`, short: 'Real size' };
    return { share: percent, of: `of its real size${by}`, short: percent };
  }

  /** The readout, and whether there is a real size to go back to. */
  show() {
    const placed = this.placed();
    const gestures = this.gestures();
    if (!placed) {
      for (const id of ['share', 'shown', 'size-from']) setText(id, 'Not placed');
    } else {
      const unsized = this.unsized();
      setText('share', this.words().short);
      setText('shown', gestures.sizeFrom === 'guess' || unsized ? 'Not known yet' : this.shown(gestures.share));
      setText('size-from', unsized ? unsized.from : SIZE_FROM[gestures.sizeFrom]);
    }
    $('real-btn').hidden = !placed || gestures.caught;
  }

  /** The size, large, while fingers size it, and a moment after. */
  showBadge() {
    const words = this.words();
    setText('badge-share', words.share);
    setText('badge-of', words.of);
    $('size-badge').dataset.caught = this.gestures().caught ? 'yes' : 'no';
    $('size-badge').hidden = false;
    this.badgeUntil = performance.now() + BADGE_MS;
  }

  /** The size, said to a screen reader once it has settled: after a pinch or the wheel, or a press. */
  say() {
    const words = this.words();
    const { caught, sizeFrom } = this.gestures();
    setText('size-said', caught && sizeFrom !== 'guess' && !this.unsized() ? words.of : `${words.share} ${words.of}`);
  }

  /** Every frame: the badge goes a moment after the fingers have let go. */
  update() {
    if (!$('size-badge').hidden && !this.gestures().active && performance.now() > this.badgeUntil) $('size-badge').hidden = true;
  }
}
