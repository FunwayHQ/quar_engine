/**
 * Icewell's rules: the lake under the hole, its twelve kinds of fish and
 * how they swim, nibble and bite, the fight on the line, and the catch log.
 * No Three.js and no page: the demo draws what this works out
 * (`quar-icewell.js`), and Node can fish a whole afternoon.
 *
 * Everything is in metres at the hole's real size, in the hole's own axes:
 * the origin on the floor at the hole's middle, y up. The water in the hole
 * stands just under the floor (`WATER_Y`), the ice reaches `ICE_BOTTOM`
 * below it, and the lake's bed lies about `BED_Y` down. Fish swim round the
 * hole within `LAKE_REACH`.
 *
 * Every kind of fish is the demo's own: none is a real species or any other
 * game's.
 */

// ------------------------------------------------------------------ the hole and the lake

/** The ice's top, the hole's rim, above the floor. */
export const ICE_TOP = 0.025;
/** The ice's underside. */
export const ICE_BOTTOM = -0.245;
/** The water in the hole, a little under the ice's top, as ice floats. */
export const WATER_Y = -0.004;
/** The hole's radius: 38 cm across. */
export const HOLE = 0.19;
/** The lake's bed under the hole. */
export const BED_Y = -3.6;
/** How far from the hole the fish swim. */
export const LAKE_REACH = 3.6;

/** How deep the jig can be let down, below the water: each choice's depth. */
export const DEPTHS = {
  shallow: { name: 'Shallow', below: 0.9, from: 0.4, to: 1.45 },
  middle: { name: 'Middle', below: 2.0, from: 1.45, to: 2.6 },
  bottom: { name: 'Bottom', below: 3.3, from: 2.6, to: 3.42 },
};

// ------------------------------------------------------------------ the fish

/**
 * The twelve kinds. `size` is the range of their length in centimetres
 * (most come in short of the middle, few near the top); `weight` is
 * `a L^b` grams for a length L in centimetres; `rarity` how often one is
 * met against the others; `bands` the depths they keep to. `power` how hard
 * a run pulls (1 snaps a line reeled in at full speed); `endurance` how
 * long it keeps fighting; `temper` how it fights (`TEMPERS`); `appetite`
 * how readily it comes to a jig; `nibbles` how many nibbles before it
 * bites; `window` how long its bite holds the float under, in seconds.
 * `look` is how the demo draws it: its height and width against its
 * length, and its colours and markings.
 */
export const SPECIES = [
  {
    id: 'glintling', name: 'Glintling', blurb: 'A sliver of light that darts just under the ice.',
    bands: ['shallow'], rarity: 26, size: [6, 12], weight: [0.0072, 3.05],
    power: 0.32, endurance: 3, temper: 'darting', appetite: 1.5, nibbles: [1, 3], window: 0.75,
    look: { height: 0.2, width: 0.11, back: '#5f7f8c', flank: '#d9eef2', belly: '#f4fbfb', fins: '#b9d6dc', mark: 'line', markColour: '#8fd8e6', eye: '#1a2226', shine: 1 },
  },
  {
    id: 'silverdart', name: 'Silverdart', blurb: 'Slim and quick, a dark line from nose to tail.',
    bands: ['shallow', 'middle'], rarity: 24, size: [12, 24], weight: [0.0068, 3.02],
    power: 0.5, endurance: 5, temper: 'darting', appetite: 1.25, nibbles: [1, 2], window: 0.8,
    look: { height: 0.19, width: 0.1, back: '#3d5866', flank: '#c8d6dc', belly: '#eef3f3', fins: '#8aa3ad', mark: 'line', markColour: '#25343c', eye: '#141a1d', shine: 0.9 },
  },
  {
    id: 'copperside', name: 'Copperside', blurb: 'Deep in the body, its flanks the colour of an old penny.',
    bands: ['middle'], rarity: 22, size: [16, 32], weight: [0.0138, 3.0],
    power: 0.6, endurance: 9, temper: 'steady', appetite: 1.1, nibbles: [1, 3], window: 0.95,
    look: { height: 0.33, width: 0.12, back: '#4a3a22', flank: '#c07a3c', belly: '#f0d6a8', fins: '#b8673a', mark: 'scales', markColour: '#8a4f24', eye: '#2a1608', shine: 0.6 },
  },
  {
    id: 'pebblefin', name: 'Pebblefin', blurb: 'Mottled like the stones it lies among on the bottom.',
    bands: ['bottom'], rarity: 22, size: [14, 30], weight: [0.0128, 3.0],
    power: 0.55, endurance: 9, temper: 'steady', appetite: 1.15, nibbles: [2, 3], window: 1.05,
    look: { height: 0.22, width: 0.15, back: '#5b5a4c', flank: '#8d8a72', belly: '#d8d2ba', fins: '#6f6b55', mark: 'mottle', markColour: '#3d3b30', eye: '#1b1a14', shine: 0.25 },
  },
  {
    id: 'moonbelly', name: 'Moonbelly', blurb: 'Round and slow, with a belly as pale as a winter moon.',
    bands: ['middle'], rarity: 12, size: [20, 38], weight: [0.0158, 3.0],
    power: 0.68, endurance: 11, temper: 'circling', appetite: 0.95, nibbles: [2, 3], window: 1.0,
    look: { height: 0.37, width: 0.15, back: '#2f4b57', flank: '#7f9eaa', belly: '#f6f4e6', fins: '#5d7f8b', mark: 'none', markColour: '#2f4b57', eye: '#0f1a1e', shine: 0.5 },
  },
  {
    id: 'reedjack', name: 'Reedjack', blurb: 'Long and barred like the reeds it hides in; it runs hard.',
    bands: ['shallow'], rarity: 8, size: [40, 85], weight: [0.0072, 3.0],
    power: 0.95, endurance: 14, temper: 'runs', appetite: 0.8, nibbles: [0, 1], window: 0.7,
    look: { height: 0.15, width: 0.1, back: '#384a26', flank: '#8a9a52', belly: '#e6e2c0', fins: '#7b6b3a', mark: 'bars', markColour: '#2b3a1a', eye: '#d8b44a', shine: 0.35 },
  },
  {
    id: 'inkback', name: 'Inkback', blurb: 'Black as ink above and white below; it heads for the bottom.',
    bands: ['bottom'], rarity: 10, size: [28, 55], weight: [0.0112, 3.0],
    power: 0.85, endurance: 15, temper: 'diving', appetite: 0.85, nibbles: [1, 2], window: 0.9,
    look: { height: 0.25, width: 0.14, back: '#0d0f14', flank: '#3a4150', belly: '#eceff2', fins: '#1c2029', mark: 'none', markColour: '#0d0f14', eye: '#8fa0b8', shine: 0.55 },
  },
  {
    id: 'embergill', name: 'Embergill', blurb: 'Dark and plain until it flares a red gill.',
    bands: ['middle', 'bottom'], rarity: 9, size: [24, 46], weight: [0.0121, 3.0],
    power: 0.8, endurance: 12, temper: 'runs', appetite: 0.85, nibbles: [1, 2], window: 0.85,
    look: { height: 0.27, width: 0.13, back: '#2a2a30', flank: '#5c5560', belly: '#d8cfca', fins: '#7a3a34', mark: 'gill', markColour: '#e0442e', eye: '#f0b030', shine: 0.45 },
  },
  {
    id: 'latticefin', name: 'Latticefin', blurb: 'Its scales are edged in gold, as if it swam through a net.',
    bands: ['middle'], rarity: 3.6, size: [22, 40], weight: [0.0131, 3.0],
    power: 0.75, endurance: 12, temper: 'circling', appetite: 0.75, nibbles: [2, 3], window: 0.85,
    look: { height: 0.3, width: 0.13, back: '#203a3a', flank: '#3f6b66', belly: '#dfe8d8', fins: '#c9a447', mark: 'lattice', markColour: '#e2c25a', eye: '#121a18', shine: 0.7 },
  },
  {
    id: 'starspeck', name: 'Starspeck', blurb: 'Deep blue, speckled with pale points like a night sky.',
    bands: ['bottom'], rarity: 3.4, size: [30, 52], weight: [0.0119, 3.0],
    power: 0.9, endurance: 14, temper: 'diving', appetite: 0.7, nibbles: [1, 3], window: 0.8,
    look: { height: 0.24, width: 0.13, back: '#0e1a3a', flank: '#243a78', belly: '#c8d2ea', fins: '#1b2a5a', mark: 'stars', markColour: '#eef2ff', eye: '#e8e0c0', shine: 0.65 },
  },
  {
    id: 'dawnscale', name: 'Dawnscale', blurb: 'Rose and green by turns as it turns, like the sky at first light.',
    bands: ['shallow'], rarity: 3, size: [26, 44], weight: [0.0122, 3.0],
    power: 0.85, endurance: 11, temper: 'darting', appetite: 0.7, nibbles: [1, 2], window: 0.75,
    look: { height: 0.26, width: 0.12, back: '#3c6a5a', flank: '#e48aa0', belly: '#fbe8d8', fins: '#f0a86a', mark: 'blush', markColour: '#9fe0c0', eye: '#1c1012', shine: 1 },
  },
  {
    id: 'lakewarden', name: 'Lakewarden', blurb: 'The old one of the lake: bronze, broad and seldom seen.',
    bands: ['bottom'], rarity: 0.7, size: [90, 140], weight: [0.0086, 3.0],
    power: 1.18, endurance: 34, temper: 'heavy', appetite: 0.6, nibbles: [2, 4], window: 1.15,
    look: { height: 0.21, width: 0.17, back: '#2c2a16', flank: '#8a6a2a', belly: '#e0cc96', fins: '#5a4618', mark: 'plates', markColour: '#c8a050', eye: '#f2c84a', shine: 0.5 },
  },
];

/** The kinds by their id. */
export const SPECIES_BY_ID = Object.fromEntries(SPECIES.map((kind, i) => [kind.id, { ...kind, index: i }]));

/**
 * How each temper fights: how long it rests between runs and how long a
 * run lasts (seconds), how hard a run pulls against its `power`, how often
 * it turns and swims at the hole instead (which leaves the line slack), and
 * how far it swims out to the side or down in a run.
 */
export const TEMPERS = {
  darting: { rest: [0.7, 1.8], run: [0.5, 1.1], pull: 1.0, charge: 0.34, aside: 0.7, down: 0.2 },
  steady: { rest: [1.6, 3.2], run: [1.4, 2.6], pull: 0.88, charge: 0.12, aside: 0.4, down: 0.4 },
  circling: { rest: [1.2, 2.4], run: [1.0, 2.0], pull: 0.95, charge: 0.28, aside: 0.9, down: 0.15 },
  runs: { rest: [1.4, 3.0], run: [1.8, 3.4], pull: 1.08, charge: 0.14, aside: 0.8, down: 0.25 },
  diving: { rest: [1.4, 2.8], run: [1.6, 3.0], pull: 1.02, charge: 0.1, aside: 0.3, down: 0.9 },
  heavy: { rest: [1.6, 3.0], run: [2.4, 4.4], pull: 1.0, charge: 0.12, aside: 0.6, down: 0.6 },
};

/** A fish's weight in grams for its length in centimetres. */
export function weightOf(kind, centimetres) {
  const [a, b] = kind.weight;
  return a * centimetres ** b;
}

/** A weight in words: grams under a kilogram, else kilograms to the tenth (two places under 10 kg). */
export function weightWords(grams) {
  if (grams < 1000) return `${Math.max(1, Math.round(grams))} g`;
  const kilos = grams / 1000;
  return `${kilos < 10 ? kilos.toFixed(2) : kilos.toFixed(1)} kg`;
}

/** A length in words, to the centimetre (half a centimetre under 20). */
export function lengthWords(centimetres) {
  return centimetres < 20 ? `${(Math.round(centimetres * 2) / 2).toString()} cm` : `${Math.round(centimetres)} cm`;
}

// ------------------------------------------------------------------ the fight's numbers

/** How much line a turn of the reel brings in. */
export const LINE_PER_TURN = 0.32;
/** The fastest the reel brings line in, in metres a second. */
export const REEL_TOP = 1.1;
/** What the button and keys reel at, in metres a second. */
export const REEL_HELD = 0.72;
/** How fast the jig sinks, in metres a second. */
export const SINK_SPEED = 0.85;
/** How fast the line comes up with nothing on it. */
export const RAISE_SPEED = 1.4;
/** Above this tension the line is in danger; this long over it, all told, it snaps. */
export const RED = 1;
export const SNAP_AFTER_S = 0.9;
/** Below this tension the line is slack; this long slack, the fish shakes the hook. */
export const SLACK = 0.1;
export const SHAKE_AFTER_S = 1.7;
/** Where the drag lets line go while nothing is reeled, and the tension stops there. */
export const DRAG = 0.9;
/** How near the hole a fish is landed. */
export const LANDED_AT = 0.32;
/** How long a fish takes to come out of the hole, and a snapped line to be tied again. */
export const LIFT_S = 1.1;
export const RETIE_S = 1.6;
/** How long a jig hops after a lift, and how much readier it makes the fish meanwhile. */
export const JIG_S = 2.6;
export const JIG_APPEAL = 2.4;
/** How readily a fish near the jig at its depth comes to look, a second. */
export const INTEREST_RATE = 0.2;
/** How near the jig, across, a fish has to be to notice it. */
export const NOTICE_REACH = 3.0;
/** How many fish swim round the hole at once. */
export const SCHOOL = 14;

// ------------------------------------------------------------------ randomness

/** Numbers from 0 to 1, the same for the same seed. */
export function seeded(seed) {
  let s = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const between = (random, [lo, hi]) => lo + (hi - lo) * random();

/** Which way a heading θ points across the lake: (cos θ, -sin θ), as the kart's do. */
function along(heading) {
  return [Math.cos(heading), -Math.sin(heading)];
}

/** The turn from one heading to another, from -π to π. */
function turnTo(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** How deep the bed lies at a place across the lake (a little deeper further out). */
export function bedAt(x, z) {
  const r = Math.hypot(x, z);
  return BED_Y - 0.25 * Math.min(1, r / 6) - 0.08 * Math.sin(x * 1.3 + 0.4) * Math.cos(z * 1.1 - 0.7);
}

// ------------------------------------------------------------------ the lake

/**
 * An afternoon on the ice. `step(dt)` moves it on; the player drops the
 * line (`drop`), lifts the rod (`lift`: a hop of the jig, or the strike),
 * reels (`setReel`, metres of line a second), raises the line with nothing
 * on it (`raise`), lets a landed fish go (`release`) and chooses the depth
 * (`setDepth`). `state()` says how things stand; `take()` hands over what
 * happened since it was last asked, for the sounds and the words.
 */
export class Fishing {
  constructor({ seed = Date.now(), depth = 'middle' } = {}) {
    this.random = seeded(seed);
    this.time = 0;
    this.depth = DEPTHS[depth] ? depth : 'middle';
    this.phase = 'idle';
    this.jigY = WATER_Y;
    this.lineOut = 0;
    this.jigAppeal = 0;
    this.jigHop = 0;
    this.dip = 0;
    this.twitch = 0;
    this.reel = 0;
    this.tension = 0;
    this.strain = 0;
    this.slackFor = 0;
    this.phaseTime = 0;
    this.events = [];
    this.nextId = 1;
    this.swimmers = [];
    this.visitor = null;
    this.hooked = null;
    this.catch = null;
    this.lost = 0;
    for (let i = 0; i < SCHOOL; i += 1) this.swimmers.push(this.spawn(true));
  }

  // ---------------------------------------------------------------- what the player does

  /** The depth to fish at: shallow, middle or bottom. A jig down already goes there. */
  setDepth(depth) {
    if (!DEPTHS[depth] || depth === this.depth) return false;
    this.depth = depth;
    if (this.phase === 'waiting' || this.phase === 'sinking') {
      // A fish looking at the jig loses it.
      if (this.visitor) this.letGo('moved');
      this.phase = 'sinking';
      this.phaseTime = 0;
    }
    return true;
  }

  /** Drop the jig down the hole, to the depth chosen. */
  drop() {
    if (this.phase !== 'idle') return false;
    this.phase = 'sinking';
    this.phaseTime = 0;
    this.jigY = WATER_Y;
    this.say('plop');
    return true;
  }

  /**
   * A lift of the rod: while a fish's bite holds the float under, the
   * strike that hooks it; while one only nibbles or looks, too soon, and it
   * goes; with nothing near, a hop of the jig that draws fish to it.
   */
  lift() {
    if (this.phase === 'idle') return this.drop() ? 'drop' : null;
    if (this.phase !== 'waiting' && this.phase !== 'sinking') return null;
    const visitor = this.visitor;
    if (visitor && visitor.state === 'biting') {
      this.hook(visitor);
      return 'hooked';
    }
    if (visitor && ['nibbling', 'waitingToBite', 'looking'].includes(visitor.state)) {
      this.letGo('tooSoon');
      this.jigHop = 1;
      return 'tooSoon';
    }
    this.jigHop = 1;
    this.jigAppeal = 1;
    this.say('jig');
    return 'jig';
  }

  /** How fast line is reeled in, metres a second (0 to `REEL_TOP`). */
  setReel(speed) {
    this.reel = clamp(Number(speed) || 0, 0, REEL_TOP);
  }

  /** Bring the line up with nothing on it. */
  raise() {
    if (this.phase !== 'waiting' && this.phase !== 'sinking') return false;
    if (this.visitor) this.letGo('raised');
    this.phase = 'raising';
    this.phaseTime = 0;
    return true;
  }

  /** Let a landed fish go back down the hole. */
  release() {
    if (this.phase !== 'landed') return false;
    this.say('released', { catch: this.catch });
    this.phase = 'idle';
    this.phaseTime = 0;
    this.catch = null;
    this.hooked = null;
    this.jigY = WATER_Y;
    this.lineOut = 0;
    return true;
  }

  /**
   * For the tests and the console: a fish of `kind` and `centimetres`
   * comes straight to the jig and bites as soon as it is down (with no
   * nibbles unless asked).
   */
  offer(kindId, centimetres = null, { nibbles = 0 } = {}) {
    const kind = SPECIES_BY_ID[kindId];
    if (!kind) throw new Error(`No fish called ${kindId}`);
    const length = (centimetres ?? (kind.size[0] + kind.size[1]) / 2) / 100;
    const fish = this.makeFish(kind.index, length, 1.2, this.jigY - 0.3, 0.4);
    this.swimmers.push(fish);
    this.offered = { fish, nibbles };
    return fish.id;
  }

  // ---------------------------------------------------------------- time

  /** Move the afternoon on by `dt` seconds, in steps of at most a sixtieth. */
  step(dt) {
    let left = clamp(Number(dt) || 0, 0, 0.5);
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 60);
      this.advance(h);
      left -= h;
    }
  }

  advance(dt) {
    this.time += dt;
    this.phaseTime += dt;
    this.jigAppeal = Math.max(0, this.jigAppeal - dt / JIG_S);
    this.jigHop = Math.max(0, this.jigHop - dt * 2.2);
    this.twitch = Math.max(0, this.twitch - dt * 5);
    const target = DEPTHS[this.depth];
    switch (this.phase) {
      case 'sinking': {
        const want = WATER_Y - target.below;
        const step = SINK_SPEED * dt;
        if (Math.abs(this.jigY - want) <= step) {
          this.jigY = want;
          this.phase = 'waiting';
          this.phaseTime = 0;
          this.say('down', { depth: this.depth });
        } else {
          this.jigY += Math.sign(want - this.jigY) * step;
        }
        this.lineOut = WATER_Y - this.jigY;
        break;
      }
      case 'waiting':
        this.lineOut = WATER_Y - this.jigY;
        this.wait(dt);
        break;
      case 'raising':
        this.jigY = Math.min(WATER_Y, this.jigY + RAISE_SPEED * dt);
        this.lineOut = WATER_Y - this.jigY;
        if (this.jigY >= WATER_Y) {
          this.phase = 'idle';
          this.phaseTime = 0;
          this.say('up');
        }
        break;
      case 'fighting':
        this.fight(dt);
        break;
      case 'landing':
        if (this.phaseTime >= LIFT_S) {
          this.phase = 'landed';
          this.phaseTime = 0;
        }
        break;
      case 'snapped':
        if (this.phaseTime >= RETIE_S) {
          this.phase = 'idle';
          this.phaseTime = 0;
          this.say('retied');
        }
        break;
      default:
        break;
    }
    // The float: under while a fish bites, a twitch for each nibble.
    const under = this.visitor && this.visitor.state === 'biting' ? 1 : 0;
    this.dip += (under - this.dip) * Math.min(1, dt * (under ? 14 : 6));
    for (const fish of this.swimmers) this.swim(fish, dt);
    this.swimmers = this.swimmers.filter((fish) => !fish.gone);
    while (this.swimmers.length < SCHOOL) this.swimmers.push(this.spawn(false));
  }

  // ---------------------------------------------------------------- fish swimming

  /** A fish of a kind chosen by how common it is, somewhere round the hole (at the lake's edge unless `anywhere`). */
  spawn(anywhere) {
    const random = this.random;
    let total = 0;
    for (const kind of SPECIES) total += kind.rarity;
    let pick = random() * total;
    let index = 0;
    for (; index < SPECIES.length - 1; index += 1) {
      pick -= SPECIES[index].rarity;
      if (pick < 0) break;
    }
    const kind = SPECIES[index];
    const centimetres = kind.size[0] + (kind.size[1] - kind.size[0]) * random() ** 1.7;
    const band = DEPTHS[kind.bands[Math.floor(random() * kind.bands.length)]];
    const depth = WATER_Y - between(random, [band.from, band.to]);
    const radius = anywhere ? LAKE_REACH * Math.sqrt(0.08 + 0.92 * random()) : LAKE_REACH * (0.96 + 0.04 * random());
    const a = random() * Math.PI * 2;
    const heading = anywhere ? random() * Math.PI * 2 : a + Math.PI + (random() - 0.5) * 1.2;
    return this.makeFish(index, centimetres / 100, radius * Math.cos(a), depth, -radius * Math.sin(a), heading);
  }

  makeFish(index, length, x, y, z, heading = 0) {
    const kind = SPECIES[index];
    const random = this.random;
    return {
      id: this.nextId++,
      kind: index,
      length,
      x,
      y,
      z,
      heading,
      pitch: 0,
      speed: 0.12 + 0.18 * Math.sqrt(length),
      // How fast it means to swim, and how its tail beats.
      cruise: (0.1 + 0.22 * Math.sqrt(length)) * (0.8 + 0.4 * random()),
      wag: random() * Math.PI * 2,
      beat: 1,
      keep: y,
      wander: (random() - 0.5) * 0.6,
      state: 'cruising',
      timer: 0,
      shy: 0,
      nibblesLeft: Math.round(between(random, [kind.nibbles[0], kind.nibbles[1] + 0.999]) - 0.5),
      gone: false,
    };
  }

  /** One fish's swimming for `dt`: by its state, steering to where it means to be. */
  swim(fish, dt) {
    const random = this.random;
    fish.shy = Math.max(0, fish.shy - dt);
    fish.timer += dt;
    let goal = null;
    let speed = fish.cruise;
    if (fish.state === 'hooked') {
      // Placed by the fight (`placeHooked`).
      fish.wag += dt * 16 * fish.beat;
      return;
    }
    if (fish.state === 'cruising') {
      fish.wander += (random() - 0.5) * dt * 1.4;
      fish.wander = clamp(fish.wander, -0.7, 0.7);
      fish.heading += fish.wander * dt;
      const r = Math.hypot(fish.x, fish.z);
      if (r > LAKE_REACH + 1.2) {
        fish.gone = true;
      } else if (r > LAKE_REACH) {
        // Back round towards the hole.
        const home = Math.atan2(fish.z, -fish.x);
        fish.heading += turnTo(fish.heading, home) * Math.min(1, dt * 0.8);
      }
      // Up or down to the depth it keeps to.
      goal = null;
      fish.pitch += ((fish.keep - fish.y) * 0.6 - fish.pitch) * Math.min(1, dt);
    } else if (fish.state === 'leaving') {
      speed = fish.cruise * 2.4;
      fish.pitch *= 1 - Math.min(1, dt * 2);
      if (Math.hypot(fish.x, fish.z) > LAKE_REACH + 1) fish.gone = true;
      if (fish.timer > 6) {
        fish.state = 'cruising';
        fish.timer = 0;
      }
    } else {
      // Looking, nibbling or biting: at the jig's side, facing it.
      const [ax, az] = along(fish.side);
      const near = fish.state === 'looking' ? 0.07 + fish.length * 0.55 : 0.012 + fish.length * 0.5;
      goal = [this.jigX() + ax * near, this.jigY + 0.01, this.jigZ() + az * near];
      speed = fish.state === 'looking' ? fish.cruise * 2.4 : fish.cruise * 0.6;
    }
    if (goal) {
      const [gx, gy, gz] = goal;
      const dx = gx - fish.x;
      const dz = gz - fish.z;
      const across = Math.hypot(dx, dz);
      const want = across > 0.04 ? Math.atan2(-dz, dx) : fish.side + Math.PI;
      fish.heading += turnTo(fish.heading, want) * Math.min(1, dt * 3.2);
      speed = Math.min(speed, across * 2.2 + 0.015);
      fish.pitch += (clamp((gy - fish.y) * 2.5, -0.6, 0.6) - fish.pitch) * Math.min(1, dt * 3);
      if (across < 0.03) {
        fish.x += dx * Math.min(1, dt * 4);
        fish.z += dz * Math.min(1, dt * 4);
      }
    }
    fish.speed += (speed - fish.speed) * Math.min(1, dt * 1.5);
    const [hx, hz] = along(fish.heading);
    const flat = Math.cos(fish.pitch);
    fish.x += hx * fish.speed * flat * dt;
    fish.z += hz * fish.speed * flat * dt;
    fish.y += Math.sin(fish.pitch) * fish.speed * dt;
    // Never into the ice, never into the bed.
    fish.y = clamp(fish.y, bedAt(fish.x, fish.z) + 0.06 + fish.length * 0.15, ICE_BOTTOM - 0.05 - fish.length * 0.12);
    fish.beat = 0.6 + fish.speed * 4;
    fish.wag += dt * (5 + fish.speed * 26);
    if (fish.state !== 'cruising' && fish.state !== 'leaving') this.visit(fish, dt);
  }

  /** Where the jig hangs across the hole (it swings a little). */
  jigX() {
    return 0.03 * Math.sin(this.time * 0.7);
  }

  jigZ() {
    return 0.02 * Math.cos(this.time * 0.55);
  }

  // ---------------------------------------------------------------- the wait

  /** While the jig is down: a fish may come to look, then nibble, then bite. */
  wait(dt) {
    if (this.offered) {
      const { fish, nibbles } = this.offered;
      this.offered = null;
      // A fish sent to the jig takes the place of one already there.
      if (this.visitor) this.letGo('moved');
      fish.nibblesLeft = nibbles;
      fish.x = this.jigX() + 0.12 + fish.length * 0.5;
      fish.z = this.jigZ();
      fish.y = this.jigY;
      this.welcome(fish);
      if (!nibbles) this.startBite(fish);
      return;
    }
    if (this.visitor) {
      this.quiet = 0;
      return;
    }
    // The longer nothing has come, the readier the fish nearby.
    this.quiet = (this.quiet || 0) + dt;
    const kindAppeal = (1 + JIG_APPEAL * this.jigAppeal) * (1 + this.quiet / 10);
    for (const fish of this.swimmers) {
      if (fish.state !== 'cruising' || fish.shy > 0) continue;
      const kind = SPECIES[fish.kind];
      const across = Math.hypot(fish.x - this.jigX(), fish.z - this.jigZ());
      const off = Math.abs(fish.y - this.jigY);
      if (across > NOTICE_REACH || off > 0.75) continue;
      const near = 1 - across / NOTICE_REACH;
      const chance = INTEREST_RATE * kind.appetite * kindAppeal * (0.4 + near) * dt;
      if (this.random() < chance) {
        this.welcome(fish);
        return;
      }
    }
  }

  /** A fish comes to look at the jig. */
  welcome(fish) {
    fish.state = 'looking';
    fish.timer = 0;
    // It comes up beside the jig from where it is.
    fish.side = Math.atan2(-(fish.z - this.jigZ()), fish.x - this.jigX());
    this.visitor = fish;
    this.say('looking', { kind: SPECIES[fish.kind].id });
  }

  startBite(fish) {
    fish.state = 'biting';
    fish.timer = 0;
    fish.window = SPECIES[fish.kind].window;
    this.say('bite', { kind: SPECIES[fish.kind].id });
  }

  /** A visitor at the jig: it looks, nibbles, bites, and lets go if not struck in time. */
  visit(fish, dt) {
    if (fish.state === 'looking') {
      const at = Math.hypot(fish.x - this.jigX(), fish.z - this.jigZ());
      if (at < 0.1 + fish.length * 0.6 && fish.timer > 1.1) {
        if (fish.nibblesLeft > 0) {
          fish.state = 'nibbling';
          fish.timer = 0;
          fish.nibbleIn = 0.25 + this.random() * 0.5;
        } else {
          this.startBite(fish);
        }
      } else if (fish.timer > 14) {
        this.letGo('lostInterest');
      }
    } else if (fish.state === 'nibbling') {
      fish.nibbleIn -= dt;
      if (fish.nibbleIn <= 0) {
        fish.nibblesLeft -= 1;
        this.twitch = 1;
        this.say('nibble', { kind: SPECIES[fish.kind].id });
        if (fish.nibblesLeft <= 0) {
          fish.state = 'waitingToBite';
          fish.timer = 0;
          fish.biteIn = 0.4 + this.random() * 0.9;
        } else {
          fish.nibbleIn = 0.45 + this.random() * 0.75;
        }
      }
    } else if (fish.state === 'waitingToBite') {
      fish.biteIn -= dt;
      if (fish.biteIn <= 0) this.startBite(fish);
    } else if (fish.state === 'biting') {
      fish.window -= dt;
      if (fish.window <= 0) this.letGo('missed');
    }
  }

  /** The visitor goes: struck too soon, missed, lost interest, or the line moved. */
  letGo(why) {
    const fish = this.visitor;
    this.visitor = null;
    if (!fish) return;
    fish.state = 'leaving';
    fish.timer = 0;
    fish.shy = why === 'tooSoon' || why === 'missed' ? 14 : 6;
    fish.heading = fish.side + (this.random() - 0.5) * 0.8;
    fish.nibblesLeft = Math.max(1, fish.nibblesLeft);
    if (why !== 'raised' && why !== 'moved') this.say(why, { kind: SPECIES[fish.kind].id });
  }

  // ---------------------------------------------------------------- the fight

  hook(fish) {
    const kind = SPECIES[fish.kind];
    const temper = TEMPERS[kind.temper];
    this.visitor = null;
    fish.state = 'hooked';
    this.hooked = {
      fish,
      kind,
      temper,
      // How much fight is left in it, 1 to 0.
      stamina: 1,
      // What it is doing: resting, running, charging; for how long yet. It
      // runs as soon as it feels the hook.
      doing: 'running',
      left: between(this.random, temper.run) * 1.2,
      pull: 0.3,
      // Where it is: how far off along the line, and which way from the hole.
      out: Math.max(0.4, WATER_Y - this.jigY),
      aside: 0.08,
      round: fish.side ?? 0,
      roundSpeed: 0,
      // How strong it is against an average fish of its kind, by its size.
      heft: 0.75 + 0.5 * (fish.length * 100 - kind.size[0]) / (kind.size[1] - kind.size[0]),
      time: 0,
    };
    this.phase = 'fighting';
    this.phaseTime = 0;
    this.tension = 0.35;
    this.strain = 0;
    this.slackFor = 0;
    this.say('hooked', { kind: kind.id });
  }

  /** One step of the fight: the fish's will, the reel, the tension, and how it ends. */
  fight(dt) {
    const h = this.hooked;
    const { temper, kind } = h;
    const random = this.random;
    h.time += dt;
    h.left -= dt;
    // Brought up to the hole while it still has fight in it, it dives away.
    if (h.doing === 'resting' && h.out < 0.9 && h.stamina > 0.3 && random() < dt * 1.5) h.left = 0;
    if (h.left <= 0) {
      if (h.doing === 'resting') {
        const tired = 0.35 + 0.65 * h.stamina;
        if (random() < temper.charge * (1.3 - h.stamina * 0.5)) {
          h.doing = 'charging';
          h.left = 0.8 + random() * 0.9;
        } else {
          h.doing = 'running';
          h.left = between(random, temper.run) * tired;
          h.roundSpeed = (random() < 0.5 ? -1 : 1) * temper.aside * (0.4 + random() * 0.6);
          this.say('run', { kind: kind.id });
        }
      } else {
        h.doing = 'resting';
        h.left = between(random, temper.rest) * (1.5 - h.stamina * 0.5);
        h.roundSpeed *= 0.3;
      }
    }
    // How hard it pulls: a run against its power and size, less as it tires.
    const strength = kind.power * h.heft;
    const wants = h.doing === 'running'
      ? temper.pull * strength * (0.55 + 0.45 * h.stamina)
      : h.doing === 'charging'
        ? -0.45
        : 0.32 * strength * (0.4 + 0.6 * h.stamina);
    h.pull += (wants - h.pull) * Math.min(1, dt * (h.doing === 'running' ? 5 : 3));

    // The tension: the fish's pull, and the reel against it. Swimming at
    // the hole, it leaves the line slack unless the reel keeps up.
    const reeling = this.reel / REEL_TOP;
    const pull = Math.max(0, h.pull);
    let target = pull * 0.9 + reeling * (0.25 + 0.6 * pull);
    if (h.doing === 'charging') target = Math.max(0, reeling * 0.55 - 0.12);
    // Nothing reeled: the drag lets line go rather than pass its setting.
    const dragging = reeling < 0.04 && target > DRAG;
    if (dragging) target = DRAG;
    this.tension += (target - this.tension) * Math.min(1, dt * 9);
    this.dragging = dragging;

    // The line: out with a run (slowed by the reel), in with the reel.
    let change;
    if (h.doing === 'running') {
      const runSpeed = 0.55 + 0.6 * strength;
      change = -this.reel * 0.3 + runSpeed * (1 - reeling * 0.6) * (0.5 + 0.5 * h.stamina);
    } else if (h.doing === 'charging') {
      change = -0.5;
    } else {
      change = -this.reel * (1 - 0.3 * Math.min(1, strength) * h.stamina);
    }
    const before = h.out;
    h.out = clamp(h.out + change * dt, 0, 14);
    if (change > 0.15) this.paying = h.out - before;
    else this.paying = 0;

    // It tires the harder it pulls.
    h.stamina = Math.max(0, h.stamina - (0.25 + Math.max(0, this.tension)) * dt / kind.endurance / h.heft);

    // Too tight too long, it snaps; too slack too long, it shakes free.
    if (this.tension > RED) this.strain += dt * (1 + (this.tension - RED) * 3);
    else this.strain = Math.max(0, this.strain - dt * 0.5);
    if (this.tension < SLACK) this.slackFor += dt;
    else this.slackFor = Math.max(0, this.slackFor - dt * 2);
    this.placeHooked(dt);
    if (this.strain >= SNAP_AFTER_S) {
      this.endFight('snapped');
    } else if (this.slackFor >= SHAKE_AFTER_S) {
      this.endFight('unhooked');
    } else if (h.out <= LANDED_AT) {
      this.land();
    }
  }

  /** Where the hooked fish is: along the line from the hole, out to the side as it runs, down to the bed at most. */
  placeHooked(dt) {
    const h = this.hooked;
    const fish = h.fish;
    const { temper } = h;
    h.round += h.roundSpeed * dt;
    // Out to the side in a run, straight under the hole as it comes in.
    const wantAside = h.doing === 'running' ? 0.35 + 0.4 * temper.aside : 0.18;
    const near = clamp((h.out - 0.5) / 1.5, 0, 1);
    h.aside += (wantAside * near - h.aside) * Math.min(1, dt * 0.8);
    const across = h.out * h.aside;
    let down = Math.sqrt(Math.max(0, h.out * h.out - across * across));
    const [ax, az] = along(h.round);
    const x = ax * across;
    const z = az * across;
    const deepest = WATER_Y - bedAt(x, z) - 0.15;
    if (down > deepest) down = deepest;
    const y = WATER_Y - down;
    // Facing away from the hole as it runs, towards it as it comes.
    const dx = x - fish.x;
    const dz = z - fish.z;
    const dy = y - fish.y;
    const moved = Math.hypot(dx, dz, dy);
    fish.x = x;
    fish.y = y;
    fish.z = z;
    if (moved > 1e-4) {
      fish.heading += turnTo(fish.heading, Math.atan2(-dz, dx)) * Math.min(1, dt * 6);
      fish.pitch += (Math.atan2(dy, Math.hypot(dx, dz)) - fish.pitch) * Math.min(1, dt * 4);
    }
    fish.speed = moved / Math.max(dt, 1e-3);
    fish.beat = h.doing === 'running' ? 2.2 : h.doing === 'charging' ? 1.6 : 0.9;
  }

  /** The fight over: the line snapped, or the fish shook the hook. */
  endFight(how) {
    const h = this.hooked;
    const fish = h.fish;
    fish.state = 'leaving';
    fish.timer = 0;
    fish.shy = 30;
    fish.heading = h.round;
    this.hooked = null;
    this.lost += 1;
    this.tension = 0;
    this.strain = 0;
    this.slackFor = 0;
    this.reel = 0;
    this.lineOut = 0;
    this.jigY = WATER_Y;
    this.say(how, { kind: h.kind.id });
    if (how === 'snapped') {
      this.phase = 'snapped';
    } else {
      this.phase = 'raising';
      this.jigY = WATER_Y - Math.min(h.out, 2);
    }
    this.phaseTime = 0;
  }

  /** It comes up the hole: what was caught. */
  land() {
    const h = this.hooked;
    const fish = h.fish;
    const centimetres = Math.round(fish.length * 1000) / 10;
    this.catch = {
      kind: h.kind.id,
      name: h.kind.name,
      centimetres,
      grams: Math.round(weightOf(h.kind, centimetres)),
      fought: Math.round(h.time * 10) / 10,
    };
    fish.gone = true;
    this.tension = 0;
    this.strain = 0;
    this.slackFor = 0;
    this.reel = 0;
    this.phase = 'landing';
    this.phaseTime = 0;
    this.say('landed', { catch: this.catch });
  }

  // ---------------------------------------------------------------- telling

  say(type, detail = {}) {
    this.events.push({ type, time: this.time, ...detail });
  }

  /** What happened since the last time this was asked. */
  take() {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** How things stand. */
  state() {
    const h = this.hooked;
    const visitor = this.visitor;
    return {
      phase: this.phase,
      depth: this.depth,
      jigY: this.jigY,
      jigX: this.jigX(),
      jigZ: this.jigZ(),
      jigHop: this.jigHop,
      lineOut: h ? h.out : this.lineOut,
      dip: this.dip,
      twitch: this.twitch,
      reel: this.reel,
      tension: this.tension,
      strain: this.strain / SNAP_AFTER_S,
      slack: this.slackFor / SHAKE_AFTER_S,
      dragging: Boolean(h && this.dragging),
      visitor: visitor ? { kind: SPECIES[visitor.kind].id, state: visitor.state } : null,
      hooked: h ? {
        kind: h.kind.id,
        doing: h.doing,
        stamina: h.stamina,
        out: h.out,
        x: h.fish.x,
        y: h.fish.y,
        z: h.fish.z,
        length: h.fish.length,
      } : null,
      catch: this.catch,
      phaseTime: this.phaseTime,
      lost: this.lost,
    };
  }
}

// ------------------------------------------------------------------ the catch log

/** Where the catch log is kept on the device. */
export const LOG_KEY = 'quar-icewell-log';

/**
 * Each kind caught: how many, the longest and the heaviest, and when the
 * first came. `add(catch)` notes one and says whether it was a new kind or
 * a record; kept in `storage` (the page's `localStorage`) under `LOG_KEY`.
 */
export class CatchLog {
  constructor(storage = null) {
    this.storage = storage;
    this.kinds = {};
    this.total = 0;
    this.read();
  }

  read() {
    if (!this.storage) return;
    try {
      const kept = JSON.parse(this.storage.getItem(LOG_KEY) || 'null');
      if (!kept || typeof kept !== 'object' || !kept.kinds || typeof kept.kinds !== 'object') return;
      for (const kind of SPECIES) {
        const entry = kept.kinds[kind.id];
        if (!entry) continue;
        const caught = Math.floor(Number(entry.caught));
        const longest = Number(entry.longest);
        const heaviest = Number(entry.heaviest);
        if (!(caught > 0) || !(longest > 0) || !(heaviest > 0)) continue;
        this.kinds[kind.id] = { caught, longest, heaviest, first: typeof entry.first === 'string' ? entry.first : null };
      }
      this.total = Object.values(this.kinds).reduce((sum, entry) => sum + entry.caught, 0);
    } catch {
      this.kinds = {};
      this.total = 0;
    }
  }

  write() {
    if (!this.storage) return;
    try {
      this.storage.setItem(LOG_KEY, JSON.stringify({ version: 1, kinds: this.kinds }));
    } catch {
      // A full or refused store: the log lasts this visit.
    }
  }

  /** Note a catch (`{ kind, centimetres, grams }`): what it means for the log. */
  add({ kind, centimetres, grams }, when = new Date()) {
    const before = this.kinds[kind];
    const entry = before ? { ...before } : { caught: 0, longest: 0, heaviest: 0, first: when.toISOString().slice(0, 10) };
    entry.caught += 1;
    const record = Boolean(before) && centimetres > before.longest;
    entry.longest = Math.max(entry.longest, centimetres);
    entry.heaviest = Math.max(entry.heaviest, grams);
    this.kinds[kind] = entry;
    this.total += 1;
    this.write();
    return { newKind: !before, record, previous: before ? before.longest : null, found: this.found };
  }

  /** How many kinds have been caught. */
  get found() {
    return Object.keys(this.kinds).length;
  }

  /** Every kind in order, with what has been caught of it (or null). */
  entries() {
    return SPECIES.map((kind) => ({ kind, caught: this.kinds[kind.id] || null }));
  }

  /** Forget everything caught. */
  clear() {
    this.kinds = {};
    this.total = 0;
    this.write();
  }
}
