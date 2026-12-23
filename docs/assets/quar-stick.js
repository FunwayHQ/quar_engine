/**
 * A stick for a thumb, as on a transmitter: the races', the boats' and the
 * taxi's. (The aircraft's, whose throttle stays where it is left, are their
 * own.)
 */

/** Half the knob and the stick's own edge, in the page's pixels: how much less than half of it the knob goes. */
const EDGE_PX = 26;
/** Nearer the middle than this, a stick is said to be at rest. */
const RESTS = 0.05;

/**
 * Wire `el` (`.stick`, with its `.knob`, a slider to a screen reader) as a
 * stick: the knob follows the thumb and springs back to the middle when let
 * go. Each stick follows its own finger, so both thumbs drive at once.
 * Focused, the arrow keys hold it over, as a thumb would.
 *
 * - `axis`: 'x' or 'y' for a stick that goes one way, 'both' for one that goes round.
 * - `into(x, y)`: each time it moves, -1 to 1: right and up are 1.
 * - `words`: how it stands, said: `[at rest, over to 1, over to -1]`, or a
 *   function of `x` and `y` for one that goes round.
 * - `begun`: at each touch or key, before it moves (the sounds wake there).
 *
 * Returns `{ set(x, y) }`, to put it back from outside.
 */
export function wireStick(el, { axis, into, words, begun = () => {} }) {
  const knob = el.querySelector('.knob');
  const round = axis === 'both';
  const travel = () => (axis === 'x' ? el.clientWidth : el.clientHeight) / 2 - EDGE_PX;
  const set = (rawX, rawY) => {
    const far = round ? Math.max(1, Math.hypot(rawX, rawY)) : 1;
    const along = (raw) => Math.max(-1, Math.min(1, raw / far));
    const x = axis === 'y' ? 0 : along(rawX);
    const y = axis === 'x' ? 0 : along(rawY);
    into(x, y);
    if (axis !== 'y') knob.style.setProperty('--x', `${x * travel()}px`);
    if (axis !== 'x') knob.style.setProperty('--y', `${-y * travel()}px`);
    const value = round ? Math.hypot(x, y) : axis === 'x' ? x : y;
    el.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    el.setAttribute('aria-valuetext', typeof words === 'function' ? words(x, y)
      : Math.abs(value) < RESTS ? words[0] : `${words[value > 0 ? 1 : 2]}, ${Math.round(Math.abs(value) * 100)}%`);
  };
  const rest = () => set(0, 0);

  let finger = null;
  const follow = (event) => {
    const box = el.getBoundingClientRect();
    set((event.clientX - box.left - box.width / 2) / travel(), (box.top + box.height / 2 - event.clientY) / travel());
  };
  el.addEventListener('pointerdown', (event) => {
    if (finger !== null) return;
    finger = event.pointerId;
    el.setPointerCapture?.(event.pointerId);
    el.classList.add('held');
    begun();
    follow(event);
    event.preventDefault();
  });
  el.addEventListener('pointermove', (event) => {
    if (event.pointerId === finger) follow(event);
  });
  const letGo = (event) => {
    if (event.pointerId !== finger) return;
    finger = null;
    el.classList.remove('held');
    rest();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, letGo);

  const ways = { ...(axis !== 'x' && { ArrowUp: [0, 1], ArrowDown: [0, -1] }), ...(axis !== 'y' && { ArrowRight: [1, 0], ArrowLeft: [-1, 0] }) };
  const held = new Set();
  const key = (down) => (event) => {
    if (!(event.key in ways)) return;
    if (down) {
      begun();
      held.add(event.key);
    } else held.delete(event.key);
    const over = [...held].map((one) => ways[one]);
    set(over.reduce((sum, [x]) => sum + x, 0), over.reduce((sum, [, y]) => sum + y, 0));
    event.preventDefault();
    event.stopPropagation();
  };
  el.addEventListener('keydown', key(true));
  el.addEventListener('keyup', key(false));
  el.addEventListener('blur', () => {
    held.clear();
    rest();
  });
  return { set };
}
