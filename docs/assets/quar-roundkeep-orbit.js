/**
 * Roundkeep: a thing turned under one's finger. One finger turns it, two bring
 * it nearer or further, the wheel and the arrow keys do the same; let go of in
 * the middle of a turn it runs out softly.
 *
 * Where the eye is goes to the trainer's own view as a camera world to camera
 * (`camera`), and to Three.js as a place and what it looks at (`eye`, `at`).
 */

/** The view's height, as an angle: 60 degrees. */
export const VIEW_DEG = 60;
/** How far the eye may rise and sink, in radians. */
const RISE_LEAST = -0.1;
const RISE_MOST = 1.5;
/** How much nearer and further than it began one may go. */
const NEAREST = 0.2;
const FURTHEST = 2.6;
/** A finger that moved no further than this tapped. */
const TAP_PX = 8;
/** What is left of a turn's speed after a second, let go of. */
const RUNS_OUT = 0.02;

/** All of a view: its middle, and shares of its width and height. */
export const WHOLE = { across: 0.5, down: 0.5, broad: 1, high: 1 };

/** From how far off a thing so wide and so high fits what is free of a view of that shape (its width by its height). */
export function farFor(wide, high, aspect, free = WHOLE) {
  const up = 2 * Math.tan((VIEW_DEG * Math.PI) / 360);
  return Math.max(high / (up * free.high), wide / (up * aspect * free.broad)) + wide / 2;
}

export class Orbit {
  /**
   * On `element`: `changed()` whenever the view is another one, `moving()` with
   * every move of a finger, `tapped(x, y)` in the element's own pixels.
   */
  constructor(element, { changed = () => {}, moving = () => {}, tapped = () => {} } = {}) {
    Object.assign(this, { element, changed, moving, tapped });
    /** The way it looks (`turn`, `rise`, in radians), how far off the eye is, and what it looks at. */
    this.turn = 0.5;
    this.rise = 0.35;
    this.far = 1;
    this.at = [0, 0, 0];
    this.began = 1;
    /** Where in the view its middle is, across and down, and how much of the view is free: controls cover the rest. */
    this.free = WHOLE;
    /** Turning by itself, in radians a second, until it is touched. */
    this.spin = 0;
    this.fingers = new Map();
    this.speed = 0;
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const [kind, act] of Object.entries({ pointerdown: this.down, pointermove: this.move, pointerup: this.up, pointercancel: this.up, wheel: this.wheel, keydown: this.key })) {
      element.addEventListener(kind, act, { passive: false });
    }
    // (iOS does not always tell of a finger's end where the page is left.)
    document.addEventListener('visibilitychange', () => this.fingers.clear());
  }

  /** Looks at `at` from `far` off. */
  set({ at = this.at, far = this.far, turn = this.turn, rise = this.rise, free = this.free } = {}) {
    Object.assign(this, { at: [...at], far, turn, rise, free, began: far, speed: 0 });
    this.changed();
  }

  /** Which way it looks. */
  get ahead() {
    const { turn, rise } = this;
    return [-Math.cos(rise) * Math.sin(turn), -Math.sin(rise), -Math.cos(rise) * Math.cos(turn)];
  }

  get eye() {
    return this.at.map((v, i) => v - this.ahead[i] * this.far);
  }

  /** As a camera world to camera (right, down, ahead by rows) for a picture of `w` by `h` pixels. */
  camera(w, h) {
    const { ahead, eye, turn, free } = this;
    const right = [Math.cos(turn), 0, -Math.sin(turn)];
    const down = [ahead[1] * right[2] - ahead[2] * right[1], ahead[2] * right[0] - ahead[0] * right[2], ahead[0] * right[1] - ahead[1] * right[0]];
    const R = [...right, ...down, ...ahead];
    const t = [0, 1, 2].map((r) => -(R[r * 3] * eye[0] + R[r * 3 + 1] * eye[1] + R[r * 3 + 2] * eye[2]));
    return { R, t, eye, f: h / 2 / Math.tan((VIEW_DEG * Math.PI) / 360), cx: w * free.across, cy: h * free.down, w, h };
  }

  /** Where a line of sight through (x, y), in the element's own pixels, meets the level `height`; null where it does not. */
  meets(x, y, height) {
    const { R, eye, f, cx, cy } = this.camera(this.element.clientWidth, this.element.clientHeight);
    const way = [0, 1, 2].map((k) => (R[k] * (x - cx)) / f + (R[3 + k] * (y - cy)) / f + R[6 + k]);
    const far = (height - eye[1]) / way[1];
    return far > 0 && far < 20 * this.far ? eye.map((v, k) => v + way[k] * far) : null;
  }

  // ------------------------------------------------------------------- fingers

  down = (event) => {
    this.element.setPointerCapture(event.pointerId);
    if (event.isPrimary) this.fingers.clear();
    if (!this.fingers.size) this.went = 0;
    this.fingers.set(event.pointerId, [event.clientX, event.clientY]);
    this.apart = 0;
    this.speed = 0;
    this.spin = 0;
    this.movedAt = performance.now();
    this.moving();
  };

  move = (event) => {
    const was = this.fingers.get(event.pointerId);
    if (!was) return;
    const now = [event.clientX, event.clientY];
    this.fingers.set(event.pointerId, now);
    this.moving();
    this.went += Math.hypot(now[0] - was[0], now[1] - was[1]);
    if (this.fingers.size === 1) {
      const by = -(now[0] - was[0]) * 0.008;
      const time = performance.now();
      this.turn += by;
      this.speed = 0.7 * this.speed + (0.3 * by * 1000) / Math.max(8, time - this.movedAt);
      this.movedAt = time;
      this.riseTo(this.rise + (now[1] - was[1]) * 0.006);
    } else {
      const [a, b] = [...this.fingers.values()];
      const apart = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (this.apart) this.farTo((this.far * this.apart) / apart);
      this.apart = apart;
      this.speed = 0;
    }
    this.changed();
  };

  up = (event) => {
    if (!this.fingers.delete(event.pointerId)) return;
    this.apart = 0;
    if (this.fingers.size) return;
    if (event.type === 'pointerup' && this.went <= TAP_PX) {
      const box = this.element.getBoundingClientRect();
      this.speed = 0;
      this.tapped(event.clientX - box.left, event.clientY - box.top);
      return;
    }
    if (performance.now() - this.movedAt > 80 || this.calm) this.speed = 0;
    else this.runOut();
  };

  wheel = (event) => {
    event.preventDefault();
    this.spin = 0;
    this.farTo(this.far * Math.exp(event.deltaY * 0.0012));
    this.changed();
  };

  key = (event) => {
    const by = { ArrowLeft: [0.15, 0], ArrowRight: [-0.15, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[event.code];
    const nearer = { Equal: 1 / 1.15, NumpadAdd: 1 / 1.15, Minus: 1.15, NumpadSubtract: 1.15 }[event.code];
    if (!by && !nearer) return;
    event.preventDefault();
    this.spin = 0;
    if (by) {
      this.turn += by[0];
      this.riseTo(this.rise + by[1]);
    } else {
      this.farTo(this.far * nearer);
    }
    this.moving();
    this.changed();
  };

  riseTo(rise) {
    this.rise = Math.min(RISE_MOST, Math.max(RISE_LEAST, rise));
  }

  farTo(far) {
    this.far = Math.min(FURTHEST * this.began, Math.max(NEAREST * this.began, far));
  }

  /** Let go of in the middle of a turn: on by itself, slower and slower. */
  runOut() {
    let last = performance.now();
    const step = (now) => {
      if (this.fingers.size || Math.abs(this.speed) < 0.05) return;
      this.turnOn((now - last) / 1000);
      last = now;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  turnOn(seconds) {
    const passed = Math.min(0.1, seconds);
    this.turn += this.speed * passed;
    this.speed *= RUNS_OUT ** passed;
    this.changed();
  }
}
