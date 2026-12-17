/**
 * What the gestures helper (`Gestures`) tells the rest of the session.
 * Internal: pages use `Gestures`.
 *
 * - A tap on the view is a select (`onSelect`); a press that became a drag
 *   or a pinch is not. On the browser's AR the page is shown over the view
 *   and its pointer events come as they do anywhere, but the browser also
 *   makes a "select" of the touch once it ends, whatever the finger did
 *   meanwhile, and it may come just before the page hears the finger lift
 *   or a little after. The session offers each select to the gate: while
 *   fingers are on the thing it waits, and is let through if they made a
 *   tap of it, dropped if a drag or a pinch; for `GESTURE_QUIET_MS` after a
 *   drag or a pinch, a select is taken for its end and dropped too.
 * - A press the helper takes (on the thing it moves) is not the desktop
 *   preview's to turn the view with, nor a wheel turn over it to walk with.
 */

/** How long after a gesture's fingers lift a select is still taken for its end, in milliseconds. */
export const GESTURE_QUIET_MS = 400;

export class SelectGate {
  private holding = false;
  private quietUntil = -Infinity;
  /** A select that came while fingers were down: delivered if they made a tap. */
  private waiting: (() => void) | null = null;

  /** Fingers have taken something: no select until they are lifted. */
  hold(): void {
    this.holding = true;
    this.waiting = null;
  }

  /**
   * The fingers are lifted; selects pass again `quietMs` from `now` (0: at
   * once, as after a tap, and a select that came while they were down is
   * delivered now).
   */
  free(now: number, quietMs: number): void {
    if (!this.holding) return;
    this.holding = false;
    this.quietUntil = now + quietMs;
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting && quietMs <= 0) waiting();
  }

  /** Whether a select at `now` is a tap of its own, not the end of a gesture. */
  passes(now: number): boolean {
    return !this.holding && now >= this.quietUntil;
  }

  /** A select at `now`: `deliver` is called now, when the fingers lift (if a tap), or never (the end of a gesture). */
  offer(now: number, deliver: () => void): void {
    if (this.holding) this.waiting = deliver;
    else if (now >= this.quietUntil) deliver();
  }
}

const gates = new WeakMap<object, SelectGate>();

/** The gate of a session, made the first time it is asked for. */
export function selectGate(session: object): SelectGate {
  let gate = gates.get(session);
  if (!gate) {
    gate = new SelectGate();
    gates.set(session, gate);
  }
  return gate;
}

const taken = new WeakSet<Event>();

/** A press (or a wheel turn) that the gestures helper has taken for itself. */
export function takeEvent(event: Event): void {
  taken.add(event);
}

/** Whether the gestures helper took `event` (it sees events first: it listens as they come down). */
export function eventTaken(event: Event): boolean {
  return taken.has(event);
}
