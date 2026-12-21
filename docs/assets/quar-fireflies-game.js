/**
 * Duskjar's rules: fireflies that come out at dusk round a jar put down in
 * the room, drift within reach of the person holding the phone, are caught
 * with a pinch of thumb and forefinger, carried, and let go over the jar.
 * No Three.js and no page: the page hands each step where the camera is
 * and the hands it found, and draws what this module says. Node runs it.
 *
 * Lengths are metres, in the AR session's world (Y up): the page puts the
 * jar down only once sizes are known. Where a firefly is caught and where
 * it is let go is judged as the camera sees it (a hand's distance is only
 * as good as one camera's guess at an average hand), with its distance
 * along the line of sight let off loosely.
 */

/** The kinds of firefly: how each looks and behaves, and how often it comes. */
export const KINDS = [
  {
    id: 'emberwink',
    name: 'Emberwink',
    colour: [1.0, 0.62, 0.2],
    weight: 40,
    speed: 0.05,
    blink: { period: 2.0, on: 0.7 },
    size: 0.022,
    habit: 'Amber and unhurried: a long wink every two seconds.',
  },
  {
    id: 'meadowglow',
    name: 'Meadowglow',
    colour: [0.74, 1.0, 0.3],
    weight: 32,
    speed: 0.035,
    blink: { period: 3.2, on: 1.8 },
    size: 0.022,
    habit: 'Yellow-green and lazy, glowing long and drifting low.',
  },
  {
    id: 'dartlight',
    name: 'Dartlight',
    colour: [0.3, 1.0, 0.7],
    weight: 12,
    speed: 0.06,
    dart: 0.32,
    blink: { period: 1.1, on: 0.25 },
    size: 0.02,
    habit: 'Quick: hangs still, then darts away. Pinch it while it hangs.',
  },
  {
    id: 'frostspark',
    name: 'Frostspark',
    colour: [0.55, 0.8, 1.0],
    weight: 9,
    speed: 0.08,
    blink: { period: 1.6, on: 0.12, twice: true },
    size: 0.02,
    habit: 'Pale blue, flashing twice, never still for long.',
  },
  {
    id: 'rosequill',
    name: 'Rosequill',
    colour: [1.0, 0.45, 0.72],
    weight: 5,
    speed: 0.05,
    shy: 0.34,
    blink: { period: 2.4, on: 1.0 },
    size: 0.022,
    habit: 'Shy: it flies from an open hand that comes near. Pinch quickly.',
  },
  {
    id: 'goldheart',
    name: 'Goldheart',
    colour: [1.0, 0.82, 0.28],
    weight: 2,
    speed: 0.03,
    blink: { period: 4.0, on: 0.6 },
    size: 0.034,
    habit: 'Rare and large, dark most of the time, then a slow gold glow.',
  },
];

export const KIND_BY_ID = Object.fromEntries(KINDS.map((kind) => [kind.id, kind]));

/** The jar, in metres: its height, the radius of its body and of its mouth. */
export const JAR = { height: 0.135, radius: 0.042, mouth: 0.033 };

/** The fireflies keep this far from the eye, in metres: within reach of a hand. */
export const REACH = { near: 0.22, far: 0.58 };

/** A pinch: closed under `closed` metres between the tips of thumb and forefinger, open again over `open`. */
export const PINCH = { closed: 0.024, open: 0.042 };

/** A round, in seconds. */
export const ROUND_SECONDS = 60;

/** How many fly at once, and how often one comes, out of a round and in one. */
export const FLYING = { free: 6, round: 9 };
export const SPAWN_EVERY = { free: 1.2, round: 0.55 };

/** How long dusk takes to fall once the jar is down, in seconds. */
export const DUSK_S = 3.5;

/** How long a held firefly waits for its hand to be seen again before it gets away, in seconds. */
export const HELD_WAITS_S = 0.6;

/** How long a firefly let go over the jar takes to fly into it, in seconds. */
export const TO_JAR_S = 0.7;

/** A firefly out of view this long flies off, in seconds. */
export const OUT_OF_VIEW_S = 5;

/**
 * How near a pinch must close to a firefly as the camera sees it: in
 * shorter sides of the view, beside the firefly's own glow as seen; and
 * how far apart along the line of sight their distances may be (a ratio).
 */
export const CATCH = { across: 0.06, along: 1.6 };

/** Where the catch log is kept on the device. */
export const LOG_KEY = 'quar-duskjar-log';

/** A seeded random number from 0 to 1 (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = length(a);
  return l > 1e-12 ? scale(a, 1 / l) : [0, 0, 0];
};
const smooth = (x) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/**
 * How brightly a firefly of `kind` glows at `time` seconds, its own blink
 * begun at `phase`: from a faint ember (0.12) to 1.
 */
export function glowAt(kind, time, phase = 0) {
  const { period, on, twice } = kind.blink;
  const t = (((time + phase) % period) + period) % period;
  const pulse = (start, width) => {
    const x = (t - start) / width;
    return x > 0 && x < 1 ? Math.sin(Math.PI * x) : 0;
  };
  const lit = twice ? Math.max(pulse(0, on), pulse(on * 2, on)) : pulse(0, on);
  return 0.12 + 0.88 * lit;
}

/** Distance from a point to a segment, in two dimensions. */
function toSegment(p, a, b) {
  const ab = [b[0] - a[0], b[1] - a[1]];
  const l2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
}

/**
 * The fireflies, the jar and a round. `step(dt, view, hands)` moves them
 * on: `view` is where the camera is and how it sees (`eye`, the view's
 * `width` and `height` in its shorter sides, `focal` in shorter sides,
 * `project(point)` to `[x, y, depth]` in shorter sides from the top left,
 * or null behind it, and `unproject(x, y, depth)` back to a point of the
 * world); `hands` are the hands found, `{ id, point, pinch }`: where the
 * tips of thumb and forefinger meet, and how far apart they are.
 */
export class Meadow {
  constructor({ seed = 1, roundSeconds = ROUND_SECONDS } = {}) {
    this.random = seeded(seed);
    this.roundSeconds = roundSeconds;
    this.fireflies = [];
    this.nextId = 1;
    this.jar = null;
    this.dusk = 0;
    this.time = 0;
    this.spawnIn = 0.4;
    this.round = null;
    this.lastRound = null;
    this.inJar = 0;
    this.pinches = new Map();
    this.events = [];
  }

  /** Where the jar stands (`{ base, scale }`, its base a point of the world), or null: taken up. */
  setJar(jar) {
    if (!jar) {
      this.jar = null;
      this.dusk = 0;
      this.fireflies = [];
      this.inJar = 0;
      this.round = null;
      this.pinches.clear();
      return;
    }
    this.jar = { base: [...jar.base], scale: jar.scale ?? 1 };
  }

  /** The jar's mouth, a point of the world. */
  mouth() {
    const { base, scale: s } = this.jar;
    return [base[0], base[1] + JAR.height * s, base[2]];
  }

  /** A point inside the jar, in the jar's own metres (x and z about its axis, y up from its base). */
  insideJar() {
    const a = this.random() * Math.PI * 2;
    const r = Math.sqrt(this.random()) * JAR.radius * 0.62;
    return [Math.cos(a) * r, JAR.height * (0.18 + this.random() * 0.55), Math.sin(a) * r];
  }

  /** Where a firefly in the jar is in the world. */
  jarToWorld(local) {
    return add(this.jar.base, scale(local, this.jar.scale));
  }

  chooseKind() {
    const total = KINDS.reduce((sum, kind) => sum + kind.weight, 0);
    let pick = this.random() * total;
    for (const kind of KINDS) {
      pick -= kind.weight;
      if (pick < 0) return kind;
    }
    return KINDS[0];
  }

  /** A new firefly: rising from round the jar where the jar is in view, else somewhere in view within reach. */
  spawn(view, kind = this.chooseKind(), at = null) {
    let place = at;
    if (!place) {
      const seen = view.project(this.jar.base);
      const jarInView = seen && seen[0] > 0.05 && seen[0] < view.width - 0.05 && seen[1] > 0.05 && seen[1] < view.height - 0.05
        && seen[2] < 2.5;
      if (jarInView) {
        const a = this.random() * Math.PI * 2;
        const r = (0.06 + this.random() * 0.12) * this.jar.scale;
        place = add(this.jar.base, [Math.cos(a) * r, (0.02 + this.random() * 0.1) * this.jar.scale, Math.sin(a) * r]);
      } else {
        const x = view.width * (0.2 + this.random() * 0.6);
        const y = view.height * (0.2 + this.random() * 0.55);
        place = view.unproject(x, y, REACH.near + 0.05 + this.random() * (REACH.far - REACH.near - 0.1));
      }
    }
    const firefly = {
      id: this.nextId++,
      kind: kind.id,
      at: [...place],
      v: [0, 0.03, 0],
      phase: this.random() * kind.blink.period,
      wander: [this.random() * 6.3, this.random() * 6.3, this.random() * 6.3, 0.5 + this.random() * 0.6, 0.4 + this.random() * 0.5, 0.5 + this.random() * 0.6],
      state: 'flying',
      age: 0,
      unseen: 0,
      dartIn: 1 + this.random(),
      hand: null,
      lost: 0,
      fled: false,
    };
    this.fireflies.push(firefly);
    this.events.push({ type: 'spawn', id: firefly.id, kind: kind.id });
    return firefly;
  }

  /** A firefly of a kind sent where it can be caught (for tests and the console). */
  offer(kindId, view, at = null) {
    if (!this.jar) return null;
    return this.spawn(view, KIND_BY_ID[kindId] || KINDS[0], at || view.unproject(view.width / 2, view.height / 2, 0.4));
  }

  get flying() {
    return this.fireflies.filter((f) => f.state === 'flying').length;
  }

  /** Every firefly in the jar out of it, flying off. */
  letGo() {
    let count = 0;
    for (const firefly of this.fireflies) {
      if (firefly.state !== 'inJar') continue;
      firefly.state = 'leaving';
      firefly.at = this.jarToWorld(firefly.local);
      const a = this.random() * Math.PI * 2;
      firefly.v = [Math.cos(a) * 0.08, 0.22 + this.random() * 0.08, Math.sin(a) * 0.08];
      firefly.age = 0;
      count += 1;
    }
    this.inJar = 0;
    if (count) this.events.push({ type: 'letGo', count });
    return count;
  }

  /** A round of `roundSeconds`: the jar emptied, the fireflies coming quicker, each one in the jar counted. */
  startRound() {
    if (!this.jar) return false;
    this.letGo();
    this.round = { left: this.roundSeconds, caught: 0 };
    this.spawnIn = 0.2;
    this.events.push({ type: 'roundStart', seconds: this.roundSeconds });
    return true;
  }

  /** The round stopped before its time (taken up, or the page let it go). */
  stopRound() {
    this.round = null;
  }

  take() {
    const events = this.events;
    this.events = [];
    return events;
  }

  step(dt, view, hands = []) {
    if (!this.jar || !(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.dusk = Math.min(1, this.dusk + dt / DUSK_S);

    if (this.round) {
      this.round.left -= dt;
      if (this.round.left <= 0) {
        this.lastRound = { caught: this.round.caught };
        this.events.push({ type: 'roundEnd', caught: this.round.caught });
        this.round = null;
      }
    }

    // New ones, once dusk is half fallen.
    if (this.dusk > 0.5) {
      this.spawnIn -= dt;
      const wanted = this.round ? FLYING.round : FLYING.free;
      if (this.spawnIn <= 0 && this.flying < wanted) {
        this.spawn(view);
        this.spawnIn = (this.round ? SPAWN_EVERY.round : SPAWN_EVERY.free) * (0.7 + this.random() * 0.6);
      }
    }

    this.readHands(dt, view, hands);
    for (const firefly of this.fireflies) this.move(firefly, dt, view, hands);
    this.fireflies = this.fireflies.filter((f) => f.state !== 'gone');
  }

  /** Pinches closed and opened, catching and letting go. */
  readHands(dt, view, hands) {
    const seen = new Set();
    for (const hand of hands) {
      if (!hand || !hand.point || !(hand.pinch >= 0)) continue;
      seen.add(hand.id);
      const before = this.pinches.get(hand.id) || { closed: hand.pinch < PINCH.closed };
      let closed = before.closed;
      if (!closed && hand.pinch < PINCH.closed) closed = true;
      else if (closed && hand.pinch > PINCH.open) closed = false;
      this.pinches.set(hand.id, { closed });
      const holding = this.fireflies.find((f) => f.state === 'held' && f.hand === hand.id);
      if (closed && !before.closed && !holding) this.pinch(hand, view);
      if (!closed && before.closed && holding) this.release(holding, hand, view);
    }
    for (const id of [...this.pinches.keys()]) if (!seen.has(id)) this.pinches.delete(id);

    // A held firefly whose hand is not seen: taken over by another pinched
    // hand near it (the model lost the hand and found it under a new
    // number), else it waits a moment, then gets away.
    for (const firefly of this.fireflies) {
      if (firefly.state !== 'held') continue;
      const own = hands.find((hand) => hand.id === firefly.hand);
      if (own) {
        firefly.lost = 0;
        continue;
      }
      const other = hands.find((hand) => this.pinches.get(hand.id)?.closed
        && !this.fireflies.some((f) => f.state === 'held' && f.hand === hand.id)
        && length(sub(hand.point, firefly.at)) < 0.1);
      if (other) {
        firefly.hand = other.id;
        firefly.lost = 0;
        continue;
      }
      firefly.lost += dt;
      if (firefly.lost > HELD_WAITS_S) this.escape(firefly);
    }
  }

  /** A pinch closed: the firefly nearest it as the camera sees it, if near enough, is caught. */
  pinch(hand, view) {
    const at = view.project(hand.point);
    if (!at) return;
    let best = null;
    let bestApart = Infinity;
    let nearMiss = false;
    for (const firefly of this.fireflies) {
      if (firefly.state !== 'flying') continue;
      const seen = view.project(firefly.at);
      if (!seen) continue;
      const apart = Math.hypot(seen[0] - at[0], seen[1] - at[1]);
      const glow = (KIND_BY_ID[firefly.kind].size * view.focal) / Math.max(seen[2], 0.05);
      const reach = CATCH.across + glow * 0.5;
      const ratio = seen[2] / Math.max(at[2], 1e-3);
      const along = ratio < CATCH.along && ratio > 1 / CATCH.along;
      if (apart < reach * 2.5 && along) nearMiss = true;
      if (apart < reach && along && apart < bestApart) {
        best = firefly;
        bestApart = apart;
      }
    }
    if (!best) {
      this.events.push({ type: 'missed', near: nearMiss });
      return;
    }
    best.state = 'held';
    best.hand = hand.id;
    best.lost = 0;
    best.v = [0, 0, 0];
    this.events.push({ type: 'caught', id: best.id, kind: best.kind, hand: hand.id });
  }

  /**
   * The flying firefly a press at `x`, `y` of the view (shorter sides from
   * its top left) would catch, whatever its distance: `{ firefly, depth }`,
   * or null where none is near enough as seen.
   */
  fireflyNear(view, x, y) {
    let best = null;
    for (const firefly of this.fireflies) {
      if (firefly.state !== 'flying') continue;
      const seen = view.project(firefly.at);
      if (!seen) continue;
      const apart = Math.hypot(seen[0] - x, seen[1] - y);
      const glow = (KIND_BY_ID[firefly.kind].size * view.focal) / Math.max(seen[2], 0.05);
      if (apart < CATCH.across + glow * 0.5 && (!best || apart < best.apart)) best = { firefly, depth: seen[2], apart };
    }
    return best;
  }

  /**
   * A press that closes at once, for what is not a hand the model sees: a
   * finger or the mouse on the view, a headset's trigger. The firefly nearest
   * it, if near enough, is caught. Gives that firefly, or null.
   */
  press(hand, view) {
    const before = this.fireflies.filter((f) => f.state === 'held').length;
    this.pinches.set(hand.id, { closed: true });
    this.pinch(hand, view);
    const held = this.fireflies.find((f) => f.state === 'held' && f.hand === hand.id);
    return this.fireflies.filter((f) => f.state === 'held').length > before ? held : null;
  }

  /** That press let go: a firefly it holds goes into the jar if over it, else gets away. */
  unpress(hand, view) {
    this.pinches.delete(hand.id);
    const holding = this.fireflies.find((f) => f.state === 'held' && f.hand === hand.id);
    if (holding) this.release(holding, hand, view);
  }

  /**
   * Whether a point of the world is over the jar: just above its mouth in
   * the room, or over it as the camera sees it (a hand's distance is one
   * camera's guess, so the jar seen behind the hand is enough).
   */
  overJar(point, view) {
    const { base, scale: s } = this.jar;
    const across = Math.hypot(point[0] - base[0], point[2] - base[2]);
    const up = point[1] - base[1];
    if (across < 0.09 * s && up > 0 && up < (JAR.height + 0.3) * s) return true;
    const at = view.project(point);
    const foot = view.project(base);
    const mouth = view.project(this.mouth());
    if (!at || !foot || !mouth) return false;
    const radius = (JAR.radius * s * view.focal) / Math.max(mouth[2], 0.05);
    return toSegment(at, foot, mouth) < radius * 1.5 + 0.05;
  }

  /** A pinch opened while holding one: over the jar it flies in; anywhere else it gets away. */
  release(firefly, hand, view) {
    firefly.at = [...hand.point];
    if (this.overJar(hand.point, view)) {
      firefly.state = 'toJar';
      firefly.from = [...firefly.at];
      firefly.t = 0;
      this.events.push({ type: 'released', id: firefly.id, kind: firefly.kind });
    } else {
      this.escape(firefly);
    }
  }

  escape(firefly) {
    firefly.state = 'flying';
    firefly.hand = null;
    firefly.lost = 0;
    const a = this.random() * Math.PI * 2;
    firefly.v = [Math.cos(a) * 0.18, 0.22, Math.sin(a) * 0.18];
    firefly.dartIn = 0.8;
    this.events.push({ type: 'escaped', id: firefly.id, kind: firefly.kind });
  }

  move(firefly, dt, view, hands) {
    const kind = KIND_BY_ID[firefly.kind];
    firefly.age += dt;
    switch (firefly.state) {
      case 'held': {
        const hand = hands.find((h) => h.id === firefly.hand);
        if (hand) {
          const k = Math.min(1, dt * 20);
          firefly.at = add(firefly.at, scale(sub(hand.point, firefly.at), k));
        }
        return;
      }
      case 'toJar': {
        firefly.t += dt / TO_JAR_S;
        const end = this.mouth();
        const middle = add(scale(add(firefly.from, end), 0.5), [0, 0.12 * Math.max(0.3, length(sub(end, firefly.from))), 0]);
        const t = Math.min(1, firefly.t);
        const u = 1 - t;
        firefly.at = add(add(scale(firefly.from, u * u), scale(middle, 2 * u * t)), scale(end, t * t));
        if (firefly.t >= 1) {
          firefly.state = 'inJar';
          firefly.local = this.insideJar();
          firefly.drift = [0, 0, 0];
          this.inJar += 1;
          if (this.round) this.round.caught += 1;
          this.events.push({ type: 'jarred', id: firefly.id, kind: firefly.kind, count: this.inJar, round: this.round ? this.round.caught : null });
        }
        return;
      }
      case 'inJar': {
        // A slow drift inside the glass.
        const w = firefly.wander;
        const t = this.time;
        const want = [Math.sin(t * w[3] + w[0]) * 0.012, Math.sin(t * w[4] + w[1]) * 0.01, Math.sin(t * w[5] + w[2]) * 0.012];
        firefly.drift = add(firefly.drift, scale(sub(want, firefly.drift), Math.min(1, dt * 2)));
        const next = add(firefly.local, scale(firefly.drift, dt));
        const r = Math.hypot(next[0], next[2]);
        const most = JAR.radius * 0.7;
        if (r > most) {
          next[0] *= most / r;
          next[2] *= most / r;
        }
        next[1] = Math.max(JAR.height * 0.12, Math.min(JAR.height * 0.78, next[1]));
        firefly.local = next;
        firefly.at = this.jarToWorld(next);
        return;
      }
      case 'leaving': {
        firefly.v = add(firefly.v, scale([0, 0.05, 0], dt));
        firefly.at = add(firefly.at, scale(firefly.v, dt));
        if (firefly.age > 2.5) firefly.state = 'gone';
        return;
      }
      default:
        break;
    }

    // Flying: a wander of its own, within reach of the eye and in view.
    const w = firefly.wander;
    const t = this.time;
    const wander = unit([Math.sin(t * w[3] + w[0]), Math.sin(t * w[4] + w[1]) * 0.6, Math.sin(t * w[5] + w[2])]);
    let want = scale(wander, kind.speed);
    const fromEye = sub(firefly.at, view.eye);
    const distance = length(fromEye);
    const out = unit(fromEye);
    if (distance > REACH.far) want = add(want, scale(out, -Math.min(0.25, (distance - REACH.far) * 1.4)));
    if (distance < REACH.near) want = add(want, scale(out, Math.min(0.25, (REACH.near - distance) * 2)));
    const seen = view.project(firefly.at);
    const inside = seen && seen[0] > 0.12 * view.width && seen[0] < 0.88 * view.width && seen[1] > 0.12 * view.height && seen[1] < 0.85 * view.height;
    if (seen && seen[0] > 0 && seen[0] < view.width && seen[1] > 0 && seen[1] < view.height) firefly.unseen = 0;
    else firefly.unseen += dt;
    if (!inside) {
      const x = Math.max(0.2 * view.width, Math.min(0.8 * view.width, seen ? seen[0] : view.width / 2));
      const y = Math.max(0.2 * view.height, Math.min(0.75 * view.height, seen ? seen[1] : view.height / 2));
      const depth = Math.max(REACH.near, Math.min(REACH.far, seen ? seen[2] : 0.4));
      const target = view.unproject(x, y, depth);
      want = add(want, scale(unit(sub(target, firefly.at)), 0.12));
    }
    // Apart from the others.
    for (const other of this.fireflies) {
      if (other === firefly || other.state !== 'flying') continue;
      const gap = sub(firefly.at, other.at);
      const d = length(gap);
      if (d < 0.06 && d > 1e-6) want = add(want, scale(gap, (0.06 - d) * 4 / d));
    }
    // A shy one flies from an open hand near it.
    if (kind.shy) {
      for (const hand of hands) {
        if (this.pinches.get(hand.id)?.closed) continue;
        const gap = sub(firefly.at, hand.point);
        const d = length(gap);
        if (d < 0.12) {
          want = add(want, scale(unit(gap), kind.shy));
          if (!firefly.fled) this.events.push({ type: 'fled', id: firefly.id, kind: firefly.kind });
          firefly.fled = true;
        } else if (d > 0.2) {
          firefly.fled = false;
        }
      }
    }
    // A quick one hangs, then darts across the view.
    if (kind.dart) {
      firefly.dartIn -= dt;
      if (firefly.dartIn <= 0) {
        const a = this.random() * Math.PI * 2;
        const across = unit([Math.cos(a), Math.sin(a) * 0.4, Math.sin(a)]);
        firefly.v = add(firefly.v, scale(across, kind.dart));
        firefly.dartIn = 1.2 + this.random() * 1.2;
      }
    }
    const ease = Math.min(1, dt * (kind.dart ? 1.6 : 2.2));
    firefly.v = add(firefly.v, scale(sub(want, firefly.v), ease));
    const most = Math.max(0.4, kind.speed * 3);
    const speed = length(firefly.v);
    if (speed > most) firefly.v = scale(firefly.v, most / speed);
    firefly.at = add(firefly.at, scale(firefly.v, dt));
    if (firefly.unseen > OUT_OF_VIEW_S) {
      firefly.state = 'gone';
      this.events.push({ type: 'left', id: firefly.id, kind: firefly.kind });
    }
  }

  /** How brightly a firefly glows now, its coming and going included. */
  glowOf(firefly) {
    const kind = KIND_BY_ID[firefly.kind];
    let glow = glowAt(kind, this.time, firefly.phase);
    if (firefly.state === 'held' || firefly.state === 'toJar') glow = Math.max(glow, 0.7);
    if (firefly.state === 'flying') glow *= smooth(firefly.age / 0.8);
    if (firefly.state === 'leaving') glow *= 1 - smooth(firefly.age / 2.5);
    return glow;
  }

  state() {
    return {
      jar: this.jar ? { base: [...this.jar.base], scale: this.jar.scale, mouth: this.mouth() } : null,
      dusk: this.dusk,
      time: this.time,
      inJar: this.inJar,
      flying: this.flying,
      held: this.fireflies.filter((f) => f.state === 'held').map((f) => ({ id: f.id, kind: f.kind, hand: f.hand })),
      round: this.round ? { ...this.round } : null,
      lastRound: this.lastRound,
      fireflies: this.fireflies.map((f) => ({
        id: f.id, kind: f.kind, state: f.state, at: [...f.at], glow: this.glowOf(f),
      })),
    };
  }
}

/**
 * What has been caught, kept on the device: each kind's count and the day
 * the first was put in the jar, and the most in a round.
 */
export class FireflyLog {
  constructor(storage = null) {
    this.storage = storage;
    this.kinds = {};
    this.total = 0;
    this.best = 0;
    this.rounds = 0;
    this.read();
  }

  read() {
    if (!this.storage) return;
    try {
      const kept = JSON.parse(this.storage.getItem(LOG_KEY) || 'null');
      if (!kept || typeof kept !== 'object') return;
      if (kept.kinds && typeof kept.kinds === 'object') {
        for (const kind of KINDS) {
          const entry = kept.kinds[kind.id];
          if (!entry) continue;
          const caught = Math.floor(Number(entry.caught));
          if (!(caught > 0)) continue;
          this.kinds[kind.id] = { caught, first: typeof entry.first === 'string' ? entry.first : null };
        }
      }
      this.total = Object.values(this.kinds).reduce((sum, entry) => sum + entry.caught, 0);
      const best = Math.floor(Number(kept.best));
      this.best = best > 0 ? best : 0;
      const rounds = Math.floor(Number(kept.rounds));
      this.rounds = rounds > 0 ? rounds : 0;
    } catch {
      this.kinds = {};
      this.total = 0;
      this.best = 0;
      this.rounds = 0;
    }
  }

  write() {
    if (!this.storage) return;
    try {
      this.storage.setItem(LOG_KEY, JSON.stringify({ version: 1, kinds: this.kinds, best: this.best, rounds: this.rounds }));
    } catch {
      // A full or refused store: the log lasts this visit.
    }
  }

  /** One of `kind` put in the jar: whether it is new to the log. */
  add(kind, when = new Date()) {
    const before = this.kinds[kind];
    const day = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
    const entry = before ? { ...before } : { caught: 0, first: day };
    entry.caught += 1;
    this.kinds[kind] = entry;
    this.total += 1;
    this.write();
    return { newKind: !before, found: this.found };
  }

  /** A round done with `caught` in the jar: whether it is the most yet. */
  noteRound(caught) {
    const previous = this.best;
    this.rounds += 1;
    const record = caught > previous;
    if (record) this.best = caught;
    this.write();
    return { record, previous, best: this.best };
  }

  get found() {
    return Object.keys(this.kinds).length;
  }

  entries() {
    return KINDS.map((kind) => ({ kind, caught: this.kinds[kind.id] || null }));
  }
}
