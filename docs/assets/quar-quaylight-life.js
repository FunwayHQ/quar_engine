/**
 * What lives in Quaylight: the water of its canals, the hour and the tide, the
 * bridges that rise, the boats and who steers them, the errands, the people
 * and the pigeons. No Three.js: Node can run a day of it. The drawing is in
 * quar-quaylight.js, the plan in quar-quaylight-plan.js.
 *
 * Axes and lengths are the plan's. A way is an angle about up: 0 is +z, a
 * quarter turn +x; what is on the right of someone going that way is
 * (-cos, sin).
 */
import { CITY, SQUARES, TOWER, Course, seeded } from './quar-quaylight-plan.js?v=3c93c4252b';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** The turn from one way to another, the short way round. */
export const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** A frame is counted up to this long, so that a slow page falls behind rather than leaps. */
export const LONGEST_FRAME_S = 0.25;
const STEP_S = 1 / 60;

// ------------------------------------------------------------------ the water

/** How fast a wave runs along a canal (metres a second), and what is left of it after a step. */
const WAVE_SPEED = 0.066;
const WAVE_KEEP = 0.9875;
/** Foam is gone to a third in this long (seconds). */
const FOAM_S = 2.6;

/** The canals' surface: waves on a grid over the block, thrown back by the quays, let out at its edges; and the foam boats leave. */
export class Canals {
  constructor(shore, cell = 0.004) {
    this.cell = cell;
    this.nx = Math.round((2 * CITY.x) / cell);
    this.nz = Math.round((2 * CITY.z) / cell);
    const { nx, nz } = this;
    this.h = new Float32Array(nx * nz);
    this.v = new Float32Array(nx * nz);
    this.foam = new Float32Array(nx * nz);
    const wet = new Int32Array(nx * nz).fill(-1);
    const cells = [];
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) if (shore.at(-CITY.x + (i + 0.5) * cell, -CITY.z + (j + 0.5) * cell) < 0.001) { wet[j * nx + i] = cells.length; cells.push(j * nx + i); }
    this.cells = Int32Array.from(cells);
    this.wet = wet;
    // Each cell's four neighbours; where that is land, the cell itself: a wall.
    this.near = new Int32Array(cells.length * 4);
    this.keep = new Float32Array(cells.length);
    cells.forEach((o, k) => {
      const i = o % nx;
      const j = (o - i) / nx;
      [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].forEach(([a, b], n) => { const p = b * nx + a; this.near[k * 4 + n] = a < 0 || b < 0 || a >= nx || b >= nz || wet[p] < 0 ? o : p; });
      const edge = Math.min(i, nx - 1 - i, j, nz - 1 - j);
      this.keep[k] = edge < 7 ? 0.82 + 0.024 * edge : WAVE_KEEP;
    });
    this.late = 0;
  }

  /** Push the water at a place: down (or up) by `depth` over `radius`, and leave `foam` there. */
  press(x, z, depth, radius, foam = 0) {
    const { cell, nx, nz } = this;
    const reach = Math.ceil((radius * 1.8) / cell);
    const ci = (x + CITY.x) / cell - 0.5;
    const cj = (z + CITY.z) / cell - 0.5;
    for (let j = Math.max(0, Math.floor(cj) - reach); j <= Math.min(nz - 1, Math.floor(cj) + reach + 1); j += 1) {
      for (let i = Math.max(0, Math.floor(ci) - reach); i <= Math.min(nx - 1, Math.floor(ci) + reach + 1); i += 1) {
        const o = j * nx + i;
        if (this.wet[o] < 0) continue;
        const q = (((i - ci) ** 2 + (j - cj) ** 2) * cell * cell) / (radius * radius);
        if (q > 3.2) continue;
        const share = Math.exp(-q * 1.4);
        this.v[o] += depth * share;
        if (foam) this.foam[o] = Math.min(1, this.foam[o] + foam * share);
      }
    }
  }

  step(dt) {
    this.late = Math.min(LONGEST_FRAME_S, this.late + dt);
    while (this.late >= STEP_S) { this.late -= STEP_S; this.once(); }
  }

  once() {
    const { h, v, foam, cells, near, keep, cell } = this;
    const pull = (WAVE_SPEED / cell) ** 2 * STEP_S;
    const fade = Math.exp(-STEP_S / FOAM_S);
    for (let k = 0; k < cells.length; k += 1) {
      const o = cells[k];
      const n = k * 4;
      v[o] = (v[o] + (h[near[n]] + h[near[n + 1]] + h[near[n + 2]] + h[near[n + 3]] - 4 * h[o]) * pull) * keep[k];
    }
    for (let k = 0; k < cells.length; k += 1) {
      const o = cells[k];
      h[o] = (h[o] + v[o] * STEP_S) * 0.9995;
      if (foam[o] > 0.002) foam[o] *= fade;
      else foam[o] = 0;
    }
  }

  heightAt(x, z) {
    const i = Math.floor((x + CITY.x) / this.cell);
    const j = Math.floor((z + CITY.z) / this.cell);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? 0 : this.h[j * this.nx + i];
  }

  /** For the drawing: the slopes along x and z, the foam and the height, each in a byte. */
  pack(bytes) {
    const { h, foam, cells, near, cell } = this;
    for (let k = 0; k < cells.length; k += 1) {
      const o = cells[k];
      const n = k * 4;
      bytes[o * 4] = clamp(128 + ((h[near[n + 1]] - h[near[n]]) / (2 * cell)) * 420, 0, 255);
      bytes[o * 4 + 1] = clamp(128 + ((h[near[n + 3]] - h[near[n + 2]]) / (2 * cell)) * 420, 0, 255);
      bytes[o * 4 + 2] = clamp(foam[o] * 255, 0, 255);
      bytes[o * 4 + 3] = clamp(128 + h[o] * 40000, 0, 255);
    }
  }
}

// ------------------------------------------------------------------ the boats

/**
 * Kinds of boats: how long and wide, how high they stand over the water
 * (`duck`: with who stands in it stooping), how fast by themselves (`goes`) and
 * under your hand (`top`), how quickly they answer, and what they carry.
 */
export const BOATS = {
  gondola: { name: 'rowing boat', long: 0.044, beam: 0.0075, tall: 0.0112, duck: 0.0066, goes: 0.026, top: 0.048, pick: 1.1, turn: 2.3, weight: 1, carries: 'people' },
  taxi: { name: 'motor launch', long: 0.036, beam: 0.0112, tall: 0.0068, goes: 0.042, top: 0.095, pick: 1.5, turn: 2.6, weight: 1.6, motor: 1, carries: 'people' },
  barge: { name: 'barge', long: 0.05, beam: 0.0145, tall: 0.0088, goes: 0.026, top: 0.055, pick: 0.8, turn: 1.7, weight: 3, motor: 0.7, carries: 'goods' },
  bus: { name: 'water bus', long: 0.082, beam: 0.0185, tall: 0.0135, goes: 0.032, top: 0.055, pick: 0.6, turn: 1.25, weight: 6, motor: 1, carries: 'people' },
  ship: { name: 'sailing ship', long: 0.116, beam: 0.0245, tall: 0.094, goes: 0.028, top: 0.048, pick: 0.45, turn: 0.95, weight: 9, carries: 'goods' },
};

const FLEET = [
  { id: 'civetta', name: 'Civetta', kind: 'gondola' },
  { id: 'rondine', name: 'Rondine', kind: 'gondola' },
  { id: 'nerina', name: 'Nerina', kind: 'gondola' },
  { id: 'saltina', name: 'Saltina', kind: 'gondola' },
  { id: 'lucciola', name: 'Lucciola', kind: 'taxi' },
  { id: 'freccia', name: 'Freccia', kind: 'taxi' },
  { id: 'mulo', name: 'Mulo', kind: 'barge' },
  { id: 'panettiera', name: 'Panettiera', kind: 'barge' },
  { id: 'line', name: 'Line 1', kind: 'bus' },
  { id: 'white', name: 'White Night', kind: 'ship' },
];

/** What is on the quays to be fetched. */
const LOADS = {
  people: ['two travellers', 'a bride and groom', 'an accordion player', 'a doctor in a hurry', 'three painters', 'a class of six', 'a cellist and a cello', 'the lamplighter'],
  goods: ['flour', 'lemons', 'glass lamps', 'a grand piano', 'fresh bread', 'barrels of oil', 'oranges', 'books', 'paint', 'flowers'],
};

/** How far apart the canals' nodes are, for finding a way through them. */
const NODE = 0.01;

/** The canals as places joined to each other, and the shortest way between two. */
class Chart {
  constructor(courses) {
    this.nodes = [];
    this.first = {};
    for (const course of courses) {
      const count = Math.round(course.long / NODE);
      this.first[course.id] = this.nodes.length;
      for (let k = 0; k <= count; k += 1) {
        const s = (k / count) * course.long;
        this.nodes.push({ ...course.at(s), s, canal: course.id, half: course.half, to: [] });
        if (k) this.join(this.nodes.length - 1, this.nodes.length - 2);
      }
    }
    // Where a canal ends in another.
    for (const course of courses) {
      const from = this.first[course.id];
      const last = from + Math.round(course.long / NODE);
      for (const end of [from, last]) {
        const node = this.nodes[end];
        if (Math.abs(node.x) > CITY.x || Math.abs(node.z) > CITY.z) { node.out = true; continue; }
        let best = -1;
        let far = 0.13;
        this.nodes.forEach((other, n) => { const d = Math.hypot(other.x - node.x, other.z - node.z); if (other.canal !== course.id && d < far) { far = d; best = n; } });
        if (best >= 0) this.join(end, best);
      }
    }
    this.outs = this.nodes.map((node, n) => (node.out ? n : -1)).filter((n) => n >= 0);
  }

  join(a, b) {
    const far = Math.hypot(this.nodes[a].x - this.nodes[b].x, this.nodes[a].z - this.nodes[b].z);
    this.nodes[a].to.push([b, far]);
    this.nodes[b].to.push([a, far]);
  }

  nearest(x, z, canals = null) {
    let best = -1;
    let far = Infinity;
    this.nodes.forEach((node, n) => { const d = Math.hypot(node.x - x, node.z - z); if (d < far && (!canals || canals.includes(node.canal))) { far = d; best = n; } });
    return best;
  }

  at(canal, s) { return this.first[canal] + Math.round(s / NODE * (Math.round(this.courseLong(canal) / NODE) * NODE) / this.courseLong(canal)); }

  courseLong(canal) {
    let n = this.first[canal];
    while (this.nodes[n + 1]?.canal === canal) n += 1;
    return this.nodes[n].s;
  }

  /** The nodes from one to another, `open(node)` false where this boat cannot go; null where there is no way. `first(node)`: whether it can set off that way. */
  way(from, to, open, first = null) {
    const far = new Float64Array(this.nodes.length).fill(Infinity);
    const back = new Int32Array(this.nodes.length).fill(-1);
    const done = new Uint8Array(this.nodes.length);
    far[from] = 0;
    for (;;) {
      let n = -1;
      for (let k = 0; k < far.length; k += 1) if (!done[k] && far[k] < Infinity && (n < 0 || far[k] < far[n])) n = k;
      if (n < 0) return null;
      if (n === to) break;
      done[n] = 1;
      for (const [m, d] of this.nodes[n].to) if (far[n] + d < far[m] && open(this.nodes[m]) && (n !== from || !first || first(this.nodes[m]))) { far[m] = far[n] + d; back[m] = n; }
    }
    const list = [];
    for (let n = to; n >= 0; n = back[n]) list.unshift(n);
    return { list, long: far[to] };
  }
}

/** A boat on the canals. */
class Boat {
  constructor(spec, index) {
    Object.assign(this, spec, BOATS[spec.kind], { boat: BOATS[spec.kind].name, name: spec.name, duck_: BOATS[spec.kind].duck ?? null });
    this.index = index;
    this.x = 0;
    this.z = 0;
    this.way = 0;
    this.v = 0;          // ahead
    this.slip = 0;       // to its right
    this.spin = 0;       // turning to its right, radians a second
    this.y = 0;          // over the water at rest
    this.roll = 0;
    this.pitch = 0;
    this.throttle = 0;
    this.rudder = 0;
    this.row = 0;        // the oar's stroke
    this.duck = 0;
    this.state = 'gone'; // gone, under way, moored, held (at a bridge), helm
    this.wait = 0;
    this.course = null;
    this.s = 0;
    this.stuck = 0;
    this.ghost = 0;
    this.aside = 0;
    this.wedged = 0;
    this.bumped = 0;
    this.load = null;
    const n = Math.max(2, Math.round(this.long / this.beam));
    this.hull = Array.from({ length: n }, (_, k) => lerp(-1, 1, k / (n - 1)) * (this.long / 2 - this.beam * 0.42));
  }

  /** A place in the boat's own axes (`right`, `ahead`), in the city's. */
  point(right, ahead) {
    const c = Math.cos(this.way);
    const s = Math.sin(this.way);
    return [this.x + ahead * s - right * c, this.z + ahead * c + right * s];
  }
}

// ----------------------------------------------------------------- the bridges

/** The bell before a bridge rises, how long its leaves take, and how long it stays up at least. */
export const LIFT = { bell: 2.4, rise: 3.8, up: 2.5 };
/** The hours at which both stand open for the night's ships (28 is four in the morning). */
export const NIGHT_LIFT = [24, 28];

/** Morning begins and the night's lamps are lit by the hour, from 6 to 30. */
export const DAY = { from: 6, to: 30, rise: 6.6, set: 19.2, hour: 18 };
export function darkAt(hour) {
  const h = hour >= 30 ? hour - 24 : hour;
  return h < 12 ? 1 - smoothstep(5.8, 7.1, h) : smoothstep(18.4, 20.3, h) * (1 - smoothstep(29.2, 30.6, h));
}
/** An hour from 6 to 30 as a clock says it. */
export function clockWords(hour) {
  const minutes = Math.floor((hour % 24) * 60 + 1e-6);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.floor((minutes % 60) / 5) * 5).padStart(2, '0')}`;
}

/** Stars for an errand: three for no bump and in good time, two for one of them, one for doing it. */
export const starsFor = ({ bumps, seconds, par }) => 1 + (bumps === 0 ? 1 : 0) + (seconds <= par ? 1 : 0);
const LOADING_S = 1.3;
/** How near a landing stage and how slowly a boat has to come for people to step across. */
export const ALONGSIDE = { near: 0.022, slow: 0.014 };

/** What was delivered, kept on the device. */
export class Ledger {
  constructor(storage = null, key = 'quar-quaylight-log') {
    this.storage = storage;
    this.key = key;
    this.runs = 0;
    this.stars = 0;
    this.perfect = 0;
    try {
      const kept = JSON.parse(storage?.getItem(key) ?? 'null');
      if (kept?.version === 1) for (const name of ['runs', 'stars', 'perfect']) if (Number.isInteger(kept[name]) && kept[name] >= 0) this[name] = kept[name];
    } catch { /* begun afresh */ }
  }

  note(stars) {
    this.runs += 1;
    this.stars += stars;
    if (stars === 3) this.perfect += 1;
    try { this.storage?.setItem(this.key, JSON.stringify({ version: 1, runs: this.runs, stars: this.stars, perfect: this.perfect })); } catch { /* for this visit only */ }
  }
}

// -------------------------------------------------------------------- the city

export class City {
  constructor(plan, { seed = 1, people = 70, pigeons = 26 } = {}) {
    this.plan = plan;
    this.rand = seeded(seed);
    this.time = 0;
    this.hour = 16.5;
    this.passing = true;
    this.strikes = 0;
    this.nextStrike = 0;
    this.tide = 0;
    this.high = false;
    this.walkways = 0;
    this.news = [];
    this.canals = new Canals(plan.shore);
    this.chart = new Chart(plan.courses);
    this.bridges = plan.bridges.map((bridge) => ({ ...bridge, lift: 0, state: 'down', since: 0, asked: 0, kept: false, on: 0 }));
    this.boats = FLEET.map((spec, index) => new Boat(spec, index));
    this.helm = null;
    this.job = null;
    this.rungAt = -10;
    this.setOut();
    this.fillStreets(people, pigeons);
  }

  say(kind, more = {}) { this.news.push({ kind, ...more }); }

  /** What happened since it was last asked. */
  take() { const { news } = this; this.news = []; return news; }

  get dark() { return darkAt(this.hour); }

  /** How high the water stands over what the city stands on. */
  get waterY() { return CITY.water + CITY.tide * this.tide; }

  // ------------------------------------------------------- the hour and the tide

  setHour(hour) {
    const before = this.hour;
    this.hour = DAY.from + ((((hour - DAY.from) % 24) + 24) % 24);
    this.strike(before, this.hour);
  }

  /** The tower strikes an hour that has just been passed: once, and noon and midnight in full. */
  strike(before, now) {
    const hour = Math.floor(now);
    if (Math.floor(before) === hour) return;
    this.strikes = hour % 12 === 0 ? 12 : 1;
    this.nextStrike = 0.35;
  }

  setHigh(on) {
    if (this.high === on) return;
    this.high = on;
    this.say(on ? 'siren' : 'ebb');
  }

  stepHours(dt) {
    if (this.passing) this.setHour(this.hour + dt / DAY.hour);
    if (this.strikes > 0) {
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) {
        this.say('bell', { left: this.strikes });
        this.scare(TOWER.x, TOWER.z, 0.06);
        this.strikes -= 1;
        this.nextStrike = 0.95;
      }
    }
    // The walkways are put out before the water comes, and taken in after it has gone.
    this.walkways = clamp(this.walkways + (this.high || this.tide > 0.12 ? dt / 2.5 : -dt / 2.5));
    const to = this.high && this.walkways > 0.9 ? 1 : 0;
    this.tide = to > this.tide ? Math.min(to, this.tide + dt / 15) : Math.max(to, this.tide - dt / 15);
  }

  // --------------------------------------------------------------- the bridges

  bridge(id) { return this.bridges.find((bridge) => bridge.id === id); }

  /** How high a boat may stand and pass under a bridge now (over the water). */
  clearUnder(bridge) { return bridge.lift > 0.9 ? Infinity : bridge.clear - CITY.tide * this.tide; }

  /** Ring for a bridge: it rises for a while, or, with `keep`, until it is told to come down. */
  ring(bridge, { keep = null } = {}) {
    if (!bridge?.rises) return false;
    if (keep !== null) bridge.kept = keep;
    if (keep === false) bridge.asked = 0;
    else bridge.asked = Math.max(bridge.asked, 0.5);
    return true;
  }

  /** Your bell: the rising bridge nearest your boat goes up, and stays up long enough to sail through. Null where none is near. */
  ringAhead() {
    const ahead = this.bridgeAhead();
    if (!ahead) return null;
    this.ring(ahead.bridge);
    ahead.bridge.asked = Math.max(ahead.bridge.asked, 13 + ahead.far / 0.05);
    return ahead.bridge;
  }

  /** A tap on a bridge: up, and it stays up; or down again. */
  toggle(bridge) { return this.ring(bridge, { keep: !(bridge.kept || bridge.state === 'up' || bridge.state === 'rising' || bridge.state === 'bell') }); }

  stepBridges(dt) {
    const night = this.hour >= NIGHT_LIFT[0] && this.hour < NIGHT_LIFT[1];
    for (const bridge of this.bridges) {
      if (!bridge.rises) continue;
      bridge.since += dt;
      bridge.asked = Math.max(0, bridge.asked - dt);
      // Nobody is let down upon: it stays up over a boat too tall for it. (Yours, waiting in front of it, has to ring.)
      const under = this.boats.some((boat) => boat.state !== 'gone' && this.nearBridge(boat, bridge, boat === this.helm ? -0.002 : 0.012) && boat.tall > bridge.clear - CITY.tide * this.tide);
      const wanted = night || bridge.kept || bridge.asked > 0 || under;
      const to = (state) => { bridge.state = state; bridge.since = 0; this.say('bridge', { id: bridge.id, state }); };
      if (bridge.state === 'down' && wanted) to('bell');
      else if (bridge.state === 'bell') {
        if (bridge.since > LIFT.bell && bridge.on === 0) to('rising');
      } else if (bridge.state === 'rising') {
        bridge.lift = Math.min(1, bridge.lift + dt / LIFT.rise);
        if (bridge.lift >= 1) to('up');
      } else if (bridge.state === 'up') {
        if (!wanted && bridge.since > LIFT.up) to('lowering');
      } else if (bridge.state === 'lowering') {
        if (wanted) to('rising');
        else {
          bridge.lift = Math.max(0, bridge.lift - dt / LIFT.rise);
          if (bridge.lift <= 0) to('down');
        }
      }
    }
  }

  /** Whether any of a boat lies under a bridge, or within `more` of it. */
  nearBridge(boat, bridge, more = 0) {
    const c = Math.cos(bridge.way);
    const s = Math.sin(bridge.way);
    const dx = boat.x - bridge.x;
    const dz = boat.z - bridge.z;
    const along = dx * s + dz * c;
    const across = dx * c - dz * s;
    const lies = Math.abs(Math.cos(boat.way - bridge.way)) * boat.long / 2 + Math.abs(Math.sin(boat.way - bridge.way)) * boat.beam / 2;
    return Math.abs(across) < bridge.half + 0.01 && Math.abs(along) < bridge.wide / 2 + lies + more;
  }

  // ----------------------------------------------------------------- the boats

  setOut() {
    const { stages } = this.plan;
    const moored = { civetta: 'market', nerina: 'piazza', lucciola: 'fish', mulo: 'ovens', line: 'rope' };
    for (const boat of this.boats) {
      const stage = stages.find((one) => one.id === moored[boat.id]);
      if (stage) {
        [boat.x, boat.z] = stage.berth(boat.beam, boat.long);
        boat.way = stage.way + (this.rand() < 0.5 ? Math.PI : 0);
        boat.state = 'moored';
        boat.stage = stage.id;
        boat.wait = 2 + 9 * this.rand();
      } else {
        boat.state = 'gone';
        boat.wait = 0.5 + boat.index * 1.7;
      }
    }
  }

  /** Which canals a boat can use at all. */
  fits(boat, node) {
    if (node.canal !== 'grand' && (boat.kind === 'bus' || boat.kind === 'ship')) return false;
    const low = this.low ??= this.lowNodes();
    const bridge = low.get(node);
    return !bridge || (boat.duck_ ?? boat.tall) < this.clearUnder(bridge) - 0.0002;
  }

  /** The nodes that lie under an arch. */
  lowNodes() {
    const low = new Map();
    for (const bridge of this.bridges) if (!bridge.rises) for (const node of this.chart.nodes) if (node.canal === bridge.canal && Math.abs(node.s - bridge.s) < 0.012) low.set(node, bridge);
    return low;
  }

  /** The line a boat takes from where it is to a node, keeping to the right; the last of it to `berth`. */
  lay(boat, to, berth = null) {
    const { nodes } = this.chart;
    const only = boat.kind === 'bus' || boat.kind === 'ship' ? ['grand'] : null;
    const from = this.chart.nearest(...boat.point(0, boat.long * 0.3), only);
    // In a canal too narrow to turn round in, it sets off the way it lies.
    const here = nodes[from];
    const tight = here.half * 2 < boat.long * 1.5;
    const found = this.chart.way(from, to, (node) => this.fits(boat, node), tight ? (node) => Math.abs(turnTo(boat.way, Math.atan2(node.x - here.x, node.z - here.z))) < 1.9 : null);
    if (!found) return false;
    const { list } = found;
    const line = [[boat.x, boat.z]];
    list.forEach((n, k) => {
      const a = nodes[list[Math.max(0, k - 1)]];
      const b = nodes[list[Math.min(list.length - 1, k + 1)]];
      const node = nodes[n];
      const way = list.length > 1 ? Math.atan2(b.x - a.x, b.z - a.z) : node.way;
      const keep = boat.kind === 'ship' ? 0 : Math.min(node.half * 0.42, node.half - boat.beam / 2 - 0.004);
      const x = node.x - Math.cos(way) * keep;
      const z = node.z + Math.sin(way) * keep;
      if (Math.hypot(x - boat.x, z - boat.z) > 0.012 && (k > 3 || (x - boat.x) * Math.sin(boat.way) + (z - boat.z) * Math.cos(boat.way) > 0 || !tight) && (!berth || Math.hypot(x - berth[0], z - berth[1]) > 0.028)) line.push([x, z]);
    });
    if (berth) {
      // Along the quay for the last of it, coming in from the side it comes from.
      const node = nodes[to];
      const last = line[line.length - 1];
      const ahead = Math.sign((berth[0] - last[0]) * Math.sin(node.way) + (berth[1] - last[1]) * Math.cos(node.way)) || 1;
      line.push([berth[0] - Math.sin(node.way) * ahead * 0.014, berth[1] - Math.cos(node.way) * ahead * 0.014], berth);
    }
    if (line.length < 2) return false;
    boat.course = new Course(smooth(line));
    boat.s = 0;
    boat.goal = { to, berth };
    boat.long_ = found.long;
    return true;
  }

  /** Where a boat goes next, by itself. */
  sendOff(boat) {
    const { stages } = this.plan;
    const { outs, nodes } = this.chart;
    for (let tries = 0; tries < 8; tries += 1) {
      const leave = boat.kind === 'ship' || this.rand() < (boat.kind === 'bus' ? 0.34 : 0.22);
      if (leave) {
        const far = outs.filter((n) => Math.hypot(nodes[n].x - boat.x, nodes[n].z - boat.z) > 0.35 && (boat.kind !== 'ship' || nodes[n].canal === 'grand'));
        const to = far[Math.floor(this.rand() * far.length)];
        if (to !== undefined && this.lay(boat, to)) { boat.state = 'under way'; boat.stage = null; return true; }
      } else {
        const free = stages.filter((stage) => stage.id !== boat.stage && (boat.kind !== 'bus' || stage.canal === 'grand') && !this.boats.some((other) => other !== boat && (other.stage === stage.id || other.bound === stage.id)));
        const stage = free[Math.floor(this.rand() * free.length)];
        if (stage && this.lay(boat, this.chart.at(stage.canal, stage.s), stage.berth(boat.beam, boat.long))) { boat.state = 'under way'; boat.stage = null; boat.bound = stage.id; return true; }
      }
    }
    return false;
  }

  /** One that had gone out of the city comes back in from its edge. */
  comeBack(boat) {
    const { outs, nodes } = this.chart;
    const ways = outs.filter((n) => boat.kind !== 'ship' && boat.kind !== 'bus' ? true : nodes[n].canal === 'grand');
    const n = ways[Math.floor(this.rand() * ways.length)];
    const node = nodes[n];
    const inward = nodes[node.to[0][0]];
    if (this.boats.some((other) => other !== boat && other.state !== 'gone' && Math.hypot(other.x - node.x, other.z - node.z) < 0.12)) return false;
    boat.way = Math.atan2(inward.x - node.x, inward.z - node.z);
    boat.x = node.x;
    boat.z = node.z;
    boat.v = boat.goes * 0.8;
    boat.slip = 0;
    boat.spin = 0;
    return this.sendOff(boat);
  }

  /** What a boat's own pilot does: along its course, slow for turns, for others ahead and for a bridge that is down. */
  pilot(boat, dt) {
    boat.wait -= dt;
    if (boat.state === 'gone') { if (boat.wait <= 0 && !this.comeBack(boat)) boat.wait = 1.5; return; }
    if (boat.state === 'moored') {
      const stage = this.plan.stages.find((one) => one.id === boat.stage);
      if (stage) {
        const [x, z] = stage.berth(boat.beam, boat.long);
        const ease = 1 - Math.exp(-dt * 2.2);
        boat.x += (x - boat.x) * ease;
        boat.z += (z - boat.z) * ease;
        const along = Math.cos(boat.way - stage.way) >= 0 ? stage.way : stage.way + Math.PI;
        boat.way += turnTo(boat.way, along) * ease;
      }
      boat.v = 0;
      boat.slip = 0;
      boat.spin = 0;
      boat.throttle = 0;
      if (boat.wait <= 0 && !this.sendOff(boat)) boat.wait = 4;
      return;
    }
    const { course } = boat;
    if (!course) { boat.state = 'moored'; boat.wait = 1; return; }
    // How far along: looked for just ahead of where it was.
    let best = Infinity;
    for (let s = boat.s; s < boat.s + 0.05 && s <= course.long + 1e-6; s += 0.002) { const p = course.at(s); const d = Math.hypot(p.x - boat.x, p.z - boat.z); if (d < best) { best = d; boat.s_ = s; } }
    boat.s = boat.s_ ?? boat.s;
    const left = course.long - boat.s;
    // Near enough to its berth, it is handed in by the ropes.
    if (left < 0.006 || (boat.goal.berth && left < 0.036 && boat.stuck > 1.5)) {
      if (boat.goal.berth) { boat.state = 'moored'; boat.stage = boat.bound; boat.wait = 4 + 8 * this.rand(); this.say('moor', { id: boat.id }); } else { boat.state = 'gone'; boat.wait = boat.kind === 'ship' ? 14 + 10 * this.rand() : 3 + 8 * this.rand(); }
      boat.bound = null;
      boat.course = null;
      return;
    }
    const target = course.at(boat.s + Math.min(left, 0.016 + boat.long * 0.32 + boat.v * 0.35));
    const off = turnTo(boat.way, Math.atan2(target.x - boat.x, target.z - boat.z));
    let go = boat.goes * (1 - 0.62 * clamp(Math.abs(off) / 1.1));
    if (boat.goal.berth) go = Math.min(go, 0.006 + left * 0.42);
    const hold = boat.ghost > 0 ? 1 : this.roomAhead(boat, left);
    go *= hold;
    boat.rudder = clamp(-off * 2.4, -1, 1);
    boat.throttle = clamp((go - boat.v) * 40 + go / boat.top, -1, 1);
    // One that has stood still too long among others slips past them.
    boat.ghost = Math.max(0, boat.ghost - dt);
    if (hold < 0.25 && !boat.atBridge) boat.stuck += dt;
    else if (Math.abs(boat.v) < 0.003 && !boat.atBridge) boat.stuck += dt * 0.7;
    else boat.stuck = Math.max(0, boat.stuck - dt * 2);
    if (boat.stuck > 5) { boat.stuck = 0; boat.ghost = 5; if (this.rand() < 0.4) this.say('horn', { id: boat.id, x: boat.x }); }
  }

  /** From 1, all clear, to 0: stop. */
  roomAhead(boat, left) {
    let room = 1;
    boat.atBridge = null;
    for (const bridge of this.bridges) {
      const tall = boat.duck_ ?? boat.tall;
      if (tall < bridge.clear - CITY.tide * this.tide) continue;
      const c = Math.cos(bridge.way);
      const s = Math.sin(bridge.way);
      const along = (boat.x - bridge.x) * s + (boat.z - bridge.z) * c;
      const across = (boat.x - bridge.x) * c - (boat.z - bridge.z) * s;
      const ahead = -Math.sign(along) * Math.cos(boat.way - bridge.way);
      if (Math.abs(across) > bridge.half + 0.03 || ahead < 0.3) continue;
      const gap = Math.abs(along) - bridge.wide / 2 - boat.long / 2;
      if (gap < -0.004 || gap > left + 0.05) continue;
      if (bridge.rises && gap < 0.19) this.ring(bridge);
      if (gap < 0.11 && tall >= this.clearUnder(bridge)) { boat.atBridge = bridge.id; room = Math.min(room, clamp((gap - 0.02) / 0.06)); }
    }
    const [sin, cos] = [Math.sin(boat.way), Math.cos(boat.way)];
    for (const other of this.boats) {
      if (other === boat || other.state === 'gone' || other.ghost > 0) continue;
      const dx = other.x - boat.x;
      const dz = other.z - boat.z;
      const ahead = dx * sin + dz * cos;
      if (ahead < 0) continue;
      const turned = Math.abs(Math.cos(other.way - boat.way));
      const reach = boat.long / 2 + (other.long / 2) * turned + (other.beam / 2) * (1 - turned);
      const wide = boat.beam / 2 + (other.beam / 2) * turned + (other.long / 2) * Math.sqrt(1 - turned * turned) + 0.0025;
      const gap = ahead - reach;
      if (gap > 0.05 || Math.abs(dx * -cos + dz * sin) > wide) continue;
      room = Math.min(room, clamp((gap - 0.006) / 0.03));
    }
    return room;
  }

  /** The water under a boat, its motor or oar, its rudder and what it runs into. */
  sail(boat, dt) {
    const { top, pick, turn } = boat;
    const push = boat.throttle * (boat.throttle < 0 ? 0.55 : 1) * top * pick;
    boat.v += (push - boat.v * pick) * dt;
    boat.slip *= Math.exp(-dt * 3.4);
    const bite = clamp(Math.abs(boat.v) / (top * 0.3)) * (boat.v < -0.001 ? -1 : 1) + 0.34 * Math.max(0, boat.throttle) * (boat.v >= -0.001 ? 1 : 0);
    const want = boat.rudder * turn * clamp(bite, -1, 1);
    boat.spin += (want - boat.spin) * (1 - Math.exp(-dt * 4.2));
    boat.way -= boat.spin * dt;
    // Turning, a boat slides outwards.
    boat.slip -= boat.spin * boat.v * 0.55 * dt * 3;
    const [s, c] = [Math.sin(boat.way), Math.cos(boat.way)];
    boat.x += (boat.v * s - boat.slip * c) * dt;
    boat.z += (boat.v * c + boat.slip * s) * dt;
    boat.bumped = Math.max(0, boat.bumped - dt);
    this.fendOff(boat);
  }

  /** Off the quays, and off a bridge it is too tall for. */
  fendOff(boat) {
    const { shore } = this.plan;
    const r = boat.beam / 2;
    const [s, c] = [Math.sin(boat.way), Math.cos(boat.way)];
    const low = this.bridges.filter((bridge) => (boat.duck_ ?? boat.tall) >= this.clearUnder(bridge) && Math.hypot(boat.x - bridge.x, boat.z - bridge.z) < bridge.half + boat.long + 0.03);
    for (const along of boat.hull) {
      const x = boat.x + along * s;
      const z = boat.z + along * c;
      const deep = shore.at(x, z) + r;
      if (deep > 0 && Math.abs(x) < CITY.x + 0.06 && Math.abs(z) < CITY.z + 0.06) { const [gx, gz] = shore.way(x, z); this.shove(boat, along, -gx, -gz, deep, 'quay'); }
      for (const bridge of low) {
        const bc = Math.cos(bridge.way);
        const bs = Math.sin(bridge.way);
        const v = (x - bridge.x) * bs + (z - bridge.z) * bc;
        const u = (x - bridge.x) * bc - (z - bridge.z) * bs;
        const into = bridge.wide / 2 + r - Math.abs(v);
        if (into > 0 && Math.abs(u) < bridge.half + 0.01 && bridge.lift < 0.9) { const side = Math.sign((boat.x - bridge.x) * bs + (boat.z - bridge.z) * bc) || 1; this.shove(boat, along, bs * side, bc * side, Math.min(into, 0.004), 'bridge', bridge.id); }
      }
    }
  }

  /** Something pushes a boat `deep` along (nx, nz), at a place `along` its hull. */
  shove(boat, along, nx, nz, deep, by, what = null) {
    const [s, c] = [Math.sin(boat.way), Math.cos(boat.way)];
    boat.x += nx * deep;
    boat.z += nz * deep;
    const vx = boat.v * s - boat.slip * c;
    const vz = boat.v * c + boat.slip * s;
    const into = -(vx * nx + vz * nz);
    // Pushed at one end, it turns: the arm times what crosses the boat.
    const across = nx * -c + nz * s;
    boat.spin += clamp((across * along) / (boat.long * boat.long) * (deep * 26 + Math.max(0, into) * 1.6), -0.6, 0.6);
    if (into > 0) {
      const ahead = nx * s + nz * c;
      boat.v += ahead * into * 1.12;
      boat.slip += across * into * 1.12;
      if (into > 0.011 && boat.bumped <= 0) {
        boat.bumped = 0.7;
        const at = boat.point(0, along);
        this.canals.press(at[0], at[1], 0.02, 0.006, 0.6);
        this.say('bump', { id: boat.id, by, what, hard: clamp(into / 0.06), yours: boat === this.helm });
        if (boat === this.helm && this.job?.state === 'carry') this.job.bumps += 1;
      }
    }
  }

  /** Your boat wedged among others, pushing and getting nowhere: after a moment they make way for it. */
  makeWay(dt) {
    for (const boat of this.boats) boat.aside = Math.max(0, boat.aside - dt);
    const { helm } = this;
    if (!helm) return;
    helm.wedged = Math.abs(helm.throttle) > 0.3 && Math.hypot(helm.v, helm.slip) < 0.004 ? helm.wedged + dt : 0;
    if (helm.wedged < 1.4) return;
    helm.wedged = 0;
    let made = 0;
    for (const boat of this.boats) if (boat !== helm && boat.state !== 'gone' && Math.hypot(boat.x - helm.x, boat.z - helm.z) < (boat.long + helm.long) / 2 + 0.012) { boat.aside = 3.5; boat.ghost = Math.max(boat.ghost, 3.5); made += 1; }
    // Nobody in the way: it lies across a canal too narrow for it, or against a wall.
    if (!made && !this.tooTall()) this.say('wedged', { ahead: helm.throttle > 0 });
  }

  /** Boats keep off each other. */
  partBoats() {
    const { boats } = this;
    for (let i = 0; i < boats.length; i += 1) {
      for (let j = i + 1; j < boats.length; j += 1) {
        const a = boats[i];
        const b = boats[j];
        if (a.state === 'gone' || b.state === 'gone' || Math.hypot(a.x - b.x, a.z - b.z) > (a.long + b.long) / 2 + 0.01) continue;
        if ((a.ghost > 0 || b.ghost > 0) && a !== this.helm && b !== this.helm) continue;
        if (a.aside > 0 || b.aside > 0) continue;
        const least = (a.beam + b.beam) / 2;
        for (const p of a.hull) {
          for (const q of b.hull) {
            const [ax, az] = a.point(0, p);
            const [bx, bz] = b.point(0, q);
            const far = Math.hypot(ax - bx, az - bz) || 1e-6;
            if (far >= least) continue;
            const nx = (ax - bx) / far;
            const nz = (az - bz) / far;
            const share = b.weight / (a.weight + b.weight);
            if (a.state !== 'moored') this.shove(a, p, nx, nz, (least - far) * share, 'boat', b.id);
            if (b.state !== 'moored') this.shove(b, q, -nx, -nz, (least - far) * (1 - share), 'boat', a.id);
          }
        }
      }
    }
  }

  /** The waves a boat makes and how it lies on them. */
  float(boat, dt) {
    const { canals } = this;
    const [bx, bz] = boat.point(0, boat.long * 0.42);
    const [sx, sz] = boat.point(0, -boat.long * 0.46);
    const speed = Math.abs(boat.v);
    const bulk = boat.beam / 0.012;
    if (speed > 0.004) {
      const strong = speed * bulk * dt * 0.3;
      canals.press(bx, bz, strong * 0.62, boat.beam * 0.62, speed > 0.05 ? (speed - 0.05) * 14 * dt * 6 : 0);
      canals.press(sx, sz, -strong * 0.5, boat.beam * 0.62, boat.motor ? clamp(Math.abs(boat.throttle) * 0.9 + speed * 6) * boat.motor * dt * 6.5 : 0);
    } else if (boat.motor && Math.abs(boat.throttle) > 0.2) canals.press(sx, sz, -0.0002 * bulk, boat.beam * 0.6, dt * 3);
    if (boat.kind === 'gondola') {
      const before = boat.row;
      boat.row += dt * (0.35 + 1.05 * clamp(Math.abs(boat.throttle) + speed / boat.top));
      if (Math.floor(before) !== Math.floor(boat.row) && speed > 0.006) { const [x, z] = boat.point(0.0075, -boat.long * 0.27); canals.press(x, z, -0.005, 0.004, 0.22); if (boat === this.helm) this.say('oar'); }
    }
    const right = canals.heightAt(...boat.point(boat.beam * 0.5, 0));
    const left = canals.heightAt(...boat.point(-boat.beam * 0.5, 0));
    const bow = canals.heightAt(bx, bz);
    const stern = canals.heightAt(sx, sz);
    const ease = 1 - Math.exp(-dt * 6);
    boat.y += ((bow + stern + right + left) / 4 + Math.sin(this.time * 1.7 + boat.index * 2) * 0.00022 - boat.y) * ease;
    boat.roll += (clamp(((right - left) / boat.beam) * 0.7 - boat.spin * boat.v * 1.8 + Math.sin(this.time * 1.25 + boat.index) * 0.016, -0.22, 0.22) - boat.roll) * ease;
    boat.pitch += (clamp(((bow - stern) / boat.long) * 0.9 + boat.v * (boat.motor ? 0.55 : 0.1), -0.12, 0.12) - boat.pitch) * ease;
    // Who stands in it stoops under an arch.
    const under = boat.duck_ && this.bridges.some((bridge) => !bridge.rises || bridge.lift < 0.5 ? this.nearBridge(boat, bridge, 0.004) && boat.tall > this.clearUnder(bridge) - 0.0032 : false);
    boat.duck += ((under ? 1 : 0) - boat.duck) * (1 - Math.exp(-dt * 7));
  }

  // ------------------------------------------------------------------ the helm

  /** Take the helm of a boat. */
  takeHelm(id) {
    const boat = this.boats.find((one) => one.id === id);
    if (!boat || boat.state === 'gone') return false;
    this.leaveHelm();
    this.helm = boat;
    Object.assign(boat, { state: 'helm', course: null, bound: null, stage: null, ghost: 0, stuck: 0, throttle: 0, rudder: 0 });
    this.say('helm', { id });
    return true;
  }

  /** Hand it back: its own pilot takes it on from where it is. */
  leaveHelm() {
    const boat = this.helm;
    if (!boat) return false;
    this.helm = null;
    this.job = null;
    boat.throttle = 0;
    boat.rudder = 0;
    if (!this.sendOff(boat)) { boat.state = 'moored'; boat.stage = null; boat.wait = 3; }
    this.say('left', { id: boat.id });
    return true;
  }

  /** Your sticks: ahead and astern, left and right, each from -1 to 1. */
  drive(throttle, rudder) {
    if (!this.helm) return;
    this.helm.throttle = clamp(throttle, -1, 1);
    this.helm.rudder = clamp(rudder, -1, 1);
  }

  /** The bridge ahead of your boat that rises, and how far off it is; null where there is none within reach of its bell. */
  bridgeAhead(boat = this.helm, within = 0.42) {
    if (!boat) return null;
    let best = null;
    for (const bridge of this.bridges) {
      if (!bridge.rises) continue;
      const far = Math.hypot(boat.x - bridge.x, boat.z - bridge.z);
      if (far < within && (!best || far < best.far)) best = { bridge, far };
    }
    return best;
  }

  /** Whether your boat cannot pass under a bridge close ahead as it is, and why. */
  tooTall(boat = this.helm) {
    if (!boat) return null;
    return this.bridges.find((bridge) => (boat.duck_ ?? boat.tall) >= this.clearUnder(bridge) && Math.hypot(boat.x - bridge.x, boat.z - bridge.z) < bridge.half + boat.long / 2 + 0.05) ?? null;
  }

  // --------------------------------------------------------------- the errands

  /** An errand for your boat: something to fetch at one landing stage and bring to another. */
  newJob() {
    const boat = this.helm;
    if (!boat) return null;
    const { stages } = this.plan;
    const { nodes } = this.chart;
    const only = boat.kind === 'bus' || boat.kind === 'ship' ? ['grand'] : null;
    const here = this.chart.nearest(boat.x, boat.z, only);
    const can = stages.filter((stage) => !only || only.includes(stage.canal)).map((stage) => ({ stage, node: this.chart.at(stage.canal, stage.s) }));
    const far = (from, to) => this.chart.way(from, to, (node) => this.fits(boat, node))?.long ?? Infinity;
    const from = can.map((one) => ({ ...one, far: far(here, one.node) })).filter((one) => one.far < Infinity && one.stage.id !== this.job?.to?.id).sort((a, b) => a.far - b.far).slice(0, 4);
    const pick = from[Math.floor(this.rand() * from.length)];
    if (!pick) return null;
    const to = can.map((one) => ({ ...one, far: far(pick.node, one.node) })).filter((one) => one.far > 0.24 && one.far < 1.25);
    const drop = to[Math.floor(this.rand() * to.length)];
    if (!drop) return null;
    const loads = LOADS[boat.carries];
    this.job = { from: pick.stage, to: drop.stage, load: loads[Math.floor(this.rand() * loads.length)], state: 'fetch', hold: 0, bumps: 0, seconds: 0, par: Math.round(drop.far / (boat.top * 0.55) + 9), long: drop.far, stars: 0 };
    this.say('job');
    void nodes;
    return this.job;
  }

  stepJob(dt) {
    const { job, helm } = this;
    if (!job || !helm || job.state === 'done') return;
    if (job.state === 'carry') job.seconds += dt;
    const stage = job.state === 'fetch' ? job.from : job.to;
    const [x, z] = stage.berth(helm.beam, helm.long);
    const near = Math.hypot(helm.x - x, helm.z - z) < ALONGSIDE.near + helm.long * 0.18 && Math.hypot(helm.v, helm.slip) < ALONGSIDE.slow;
    job.hold = near ? job.hold + dt : Math.max(0, job.hold - dt * 2);
    if (job.hold < LOADING_S) return;
    job.hold = 0;
    if (job.state === 'fetch') { job.state = 'carry'; helm.load = job.load; this.say('loaded', { load: job.load }); } else {
      job.state = 'done';
      job.stars = starsFor(job);
      helm.load = null;
      this.say('done', { stars: job.stars, load: job.load });
    }
  }

  /** The way on the water from your boat to where the errand wants it: places a little apart. */
  guide(count = 26, apart = 0.014) {
    const { job, helm } = this;
    if (!job || !helm || job.state === 'done') return [];
    const stage = job.state === 'fetch' ? job.from : job.to;
    const { nodes } = this.chart;
    const only = helm.kind === 'bus' || helm.kind === 'ship' ? ['grand'] : null;
    // The way through the canals is looked for again only when your boat has come to another of their places.
    const from = this.chart.nearest(helm.x, helm.z, only);
    const asked = `${helm.id} ${from} ${stage.id} ${this.tide > 0.5}`;
    if (this.guided?.asked !== asked) this.guided = { asked, found: this.chart.way(from, this.chart.at(stage.canal, stage.s), (node) => this.fits(helm, node)) };
    const { found } = this.guided;
    const line = [[helm.x, helm.z], ...(found?.list ?? []).slice(1).map((n) => [nodes[n].x, nodes[n].z]), stage.berth(helm.beam, helm.long)];
    if (line.length < 2) return [];
    const course = new Course(line);
    const out = [];
    for (let s = helm.long * 0.75; s < course.long && out.length < count; s += apart) out.push(course.at(s));
    return out;
  }

  // -------------------------------------------------------- people and pigeons

  fillStreets(people, pigeons) {
    const { walks } = this.plan;
    const { rand } = this;
    const spots = [...SQUARES.map((square) => walks.cellOf(...square.at)), ...this.plan.stages.map((stage) => this.nearCell(stage.x - stage.out[0] * 0.007, stage.z - stage.out[1] * 0.007))]
      .map((o) => (o >= 0 && walks.kind[o] === 1 ? o : this.nearCell(...walks.middle(o % walks.nx, Math.floor(o / walks.nx)))));
    this.goals = [...new Set(spots)].map((cell) => ({ cell, far: walks.field(cell) }));
    this.people = Array.from({ length: people }, (_, index) => {
      const near = rand() < 0.45;
      let cell = walks.main[Math.floor(rand() * walks.main.length)];
      if (near) { const [x, z] = SQUARES[index % 2].at; cell = this.nearCell(x + (rand() - 0.5) * 0.1, z + (rand() - 0.5) * 0.09); }
      const [x, z] = walks.middle(cell % walks.nx, Math.floor(cell / walks.nx));
      return { index, x, z, y: walks.y[cell], way: rand() * 6.28, goes: 0.0055 + 0.0035 * rand(), stride: rand() * 6, goal: Math.floor(rand() * this.goals.length), pause: rand() * 6, held: 0, walking: 0, off: (rand() - 0.5) * 0.0022, wet: 0, out: 1, homeAt: 20.5 + 3.2 * rand(), night: rand() < 0.26 };
    });
    const [px, pz] = SQUARES[0].at;
    this.birds = Array.from({ length: pigeons }, (_, index) => { const a = rand() * 6.28; const r = 0.048 * Math.sqrt(rand()); return { index, x: px - 0.02 + Math.cos(a) * r, z: pz + 0.03 + Math.sin(a) * r * 0.6, y: 0, way: rand() * 6.28, air: 0, turn: rand() * 6.28, next: rand() * 3, peck: 0 }; });
    // The walkways of a high water: the ways people take between the squares, where it floods.
    const flood = CITY.water + CITY.tide;
    this.planks = [];
    // From the ways on to the great square and the market to the church's door and each other.
    const [px0, pz0] = SQUARES[0].at;
    const door = this.nearCell(px0 + 0.012, pz0 - 0.008);
    const ends = [[px0 - 0.045, pz0 + 0.075], [px0 + 0.05, pz0 + 0.05], [px0 - 0.03, pz0 - 0.07], SQUARES[1].at].map(([x, z]) => this.nearCell(x, z));
    const toDoor = walks.field(door);
    for (const cell of ends) {
      let line = [];
      for (let o = cell, k = 0; o >= 0 && k < 200 && toDoor[o] > 0; k += 1, o = this.down(toDoor, o)) if (walks.kind[o] === 1 && walks.y[o] < flood + 0.0012) line.push(walks.middle(o % walks.nx, Math.floor(o / walks.nx)));
      // Straightened a little: they are laid by people, not by cells.
      for (let round = 0; round < 6; round += 1) line = line.map((p, k) => (k && k < line.length - 1 ? [0, 1].map((n) => (line[k - 1][n] + 2 * p[n] + line[k + 1][n]) / 4) : p));
      if (line.length > 4) this.planks.push(line);
    }
    this.onPlank = new Uint8Array(walks.kind.length);
    for (const line of this.planks) for (const [x, z] of line) for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const o = walks.cellOf(x + dx * walks.cell, z + dz * walks.cell); if (o >= 0) this.onPlank[o] = 1; }
  }

  /** The walkable cell nearest a place. */
  nearCell(x, z) {
    const { walks } = this.plan;
    let best = walks.main[0];
    let far = Infinity;
    for (const o of walks.main) { const [a, b] = walks.middle(o % walks.nx, Math.floor(o / walks.nx)); const d = (a - x) ** 2 + (b - z) ** 2; if (d < far) { far = d; best = o; } }
    return best;
  }

  /** The next cell on the way down a field: of the eight round it, the nearest to the goal. */
  down(far, o) {
    const { walks } = this.plan;
    const { nx, kind } = walks;
    let best = -1;
    let least = far[o];
    for (const dj of [-1, 0, 1]) {
      for (const di of [-1, 0, 1]) {
        if (!di && !dj) continue;
        const n = o + dj * nx + di;
        if (n < 0 || n >= kind.length || !kind[n] || (di && dj && (!kind[o + di] || !kind[o + dj * nx]))) continue;
        const d = far[n] + (di && dj ? 0.4 : 0);
        if (d < least) { least = d; best = n; }
      }
    }
    return best;
  }

  stepPeople(dt) {
    const { walks } = this.plan;
    const { rand, hour } = this;
    for (const bridge of this.bridges) bridge.on = 0;
    for (const one of this.people) {
      // Most go home for the night, in at the nearest door.
      const out = one.night || (hour > 6.4 + (one.index % 13) * 0.09 && hour < one.homeAt) ? 1 : 0;
      one.out += clamp(out - one.out, -dt / 0.8, dt / 0.8);
      const cell = walks.cellOf(one.x, one.z);
      const kind = cell >= 0 ? walks.kind[cell] : 0;
      const on = kind > 1 ? this.bridges[kind - 2] : null;
      if (on && one.out > 0.5) on.on += 1;
      const { far } = this.goals[one.goal];
      const anew = () => { let next = Math.floor(rand() * this.goals.length); for (let k = 0; k < 6 && (next === one.goal || (one.held > 6 && this.goals[next].far[cell] > 90)); k += 1) next = Math.floor(rand() * this.goals.length); one.goal = next; };
      let go = 0;
      one.pause -= dt;
      // Nobody lingers on a bridge whose bell rings.
      if (on?.rises && on.state !== 'down') one.pause = 0;
      if (kind && one.pause <= 0) {
        let next = this.down(far, cell);
        if (next >= 0) { const after = this.down(far, next); if (after >= 0) next = after; }
        if (next < 0 || far[cell] < 4 + (one.index % 5)) { one.pause = 2 + 7 * rand(); anew(); } else {
          const to = walks.kind[next] > 1 ? this.bridges[walks.kind[next] - 2] : null;
          if (to && to !== on && to.rises && to.state !== 'down') {
            // The barrier is down: they wait, and after a while some turn back.
            one.held += dt;
            if (one.held > 9 + (one.index % 7)) { anew(); one.held = 0; }
          } else {
            one.held = 0;
            const [tx, tz] = walks.middle(next % walks.nx, Math.floor(next / walks.nx));
            const want = Math.atan2(tx + one.off - one.x, tz + one.off * 0.6 - one.z);
            one.way += turnTo(one.way, want) * (1 - Math.exp(-dt * 7));
            go = one.goes * (on?.rises && on.state !== 'down' ? 2.4 : 1);
          }
        }
      }
      if (!kind) { const back = this.nearCell(one.x, one.z); [one.x, one.z] = walks.middle(back % walks.nx, Math.floor(back / walks.nx)); }
      one.walking += ((go ? 1 : 0) - one.walking) * (1 - Math.exp(-dt * 6));
      const nx = one.x + Math.sin(one.way) * go * dt;
      const nz = one.z + Math.cos(one.way) * go * dt;
      const there = walks.cellOf(nx, nz);
      if (there >= 0 && walks.kind[there]) { one.x = nx; one.z = nz; } else if (go) one.way += dt * 5 * (one.index % 2 ? 1 : -1);
      one.stride += dt * go * 1500;
      const at = walks.cellOf(one.x, one.z);
      if (at >= 0) {
        const plank = this.onPlank[at] && walks.kind[at] === 1 ? smoothstep(0.5, 1, this.walkways) * 0.0031 : 0;
        one.y += (walks.y[at] + plank - one.y) * (1 - Math.exp(-dt * 9));
        one.wet = Math.max(0, this.waterY - one.y);
      }
    }
  }

  /** Something startles the pigeons near a place: up they go. */
  scare(x, z, within = 0.055) {
    let up = 0;
    for (const bird of this.birds) if (bird.air <= 0 && Math.hypot(bird.x - x, bird.z - z) < within) { bird.air = 5.5 + 3.5 * this.rand(); bird.from = [bird.x, bird.y, bird.z]; bird.flown = 0; bird.next = this.rand() * 0.25; up += 1; }
    if (up) this.say('flutter', { count: up });
    return up;
  }

  stepBirds(dt) {
    const { walks } = this.plan;
    const { rand } = this;
    const [px, pz] = SQUARES[0].at;
    for (const bird of this.birds) {
      if (bird.air > 0) {
        bird.next -= dt;
        if (bird.next > 0) continue;
        bird.air -= dt;
        bird.flown += dt;
        // Round the tower, each on a ring of its own, and down again somewhere on the square.
        const a = bird.turn + bird.flown * (1.25 + 0.12 * (bird.index % 5));
        const r = 0.05 + 0.011 * (bird.index % 6);
        const over = 0.1 + 0.006 * (bird.index % 8) + 0.006 * Math.sin(bird.flown * 2 + bird.index);
        const up = smoothstep(0, 1.6, bird.flown) * smoothstep(0, 1.8, bird.air);
        bird.land ??= [px - 0.02 + (rand() - 0.5) * 0.085, pz + 0.026 + (rand() - 0.5) * 0.06];
        const start = bird.air > 1.8 ? bird.from : [bird.land[0], CITY.quay, bird.land[1]];
        const x = lerp(start[0], TOWER.x + Math.sin(a) * r, up);
        const z = lerp(start[2], TOWER.z + Math.cos(a) * r, up);
        const y = lerp(start[1], over, up);
        if (Math.hypot(x - bird.x, z - bird.z) > 1e-6) bird.way += turnTo(bird.way, Math.atan2(x - bird.x, z - bird.z)) * (1 - Math.exp(-dt * 9));
        bird.x = x;
        bird.z = z;
        bird.y = y;
        if (bird.air <= 0) { bird.air = 0; bird.land = null; bird.next = rand() * 2; }
        continue;
      }
      const cell = walks.cellOf(bird.x, bird.z);
      const ground = cell >= 0 && walks.kind[cell] ? walks.y[cell] : CITY.quay;
      bird.y = Math.max(ground, this.waterY + (this.tide > 0.3 ? 0.0002 : -1));
      // The flood takes their square: off they fly, and settle on the roofs of the air until it is gone.
      if (this.waterY > ground + 0.0003) { bird.air = 6 + 4 * rand(); bird.from = [bird.x, bird.y, bird.z]; bird.flown = 0; bird.next = rand() * 1.5; continue; }
      bird.next -= dt;
      bird.peck = Math.max(0, bird.peck - dt);
      if (bird.next <= 0) { bird.next = 0.5 + 2.4 * rand(); if (rand() < 0.5) bird.peck = 0.5; else { bird.way += (rand() - 0.5) * 2.4; bird.step = 0.0016 + 0.004 * rand(); } }
      if (bird.step > 0) {
        const go = Math.min(bird.step, 0.011 * dt);
        const x = bird.x + Math.sin(bird.way) * go;
        const z = bird.z + Math.cos(bird.way) * go;
        const next = walks.cellOf(x, z);
        if (next >= 0 && walks.kind[next] === 1 && Math.hypot(x - px, z - pz) < 0.075) { bird.x = x; bird.z = z; } else bird.way += Math.PI * 0.7;
        bird.step -= go;
      }
    }
    // Someone walking through them puts a few up.
    if (this.time % 0.5 < STEP_S * 1.5) for (const one of this.people) if (one.out > 0.5 && one.walking > 0.5) for (const bird of this.birds) if (bird.air <= 0 && Math.hypot(bird.x - one.x, bird.z - one.z) < 0.0032) { bird.way = one.way + (rand() - 0.5); bird.step = 0.006; }
  }

  // ----------------------------------------------------------------- one frame

  step(dt) {
    let left = clamp(dt, 0, LONGEST_FRAME_S);
    this.late = (this.late ?? 0) + left;
    left = 0;
    while (this.late >= STEP_S) {
      this.late -= STEP_S;
      this.time += STEP_S;
      this.stepHours(STEP_S);
      this.stepBridges(STEP_S);
      for (const boat of this.boats) {
        if (boat !== this.helm) this.pilot(boat, STEP_S);
        if (boat.state === 'gone') continue;
        if (boat.state !== 'moored') this.sail(boat, STEP_S);
        this.float(boat, STEP_S);
      }
      this.makeWay(STEP_S);
      this.partBoats();
      if (this.helm) this.keepIn(this.helm);
      this.stepJob(STEP_S);
      this.canals.once();
      this.count = (this.count ?? 0) + 1;
      // People and pigeons need no more than thirty steps a second.
      if (this.count % 2 === 0) { this.stepPeople(STEP_S * 2); this.stepBirds(STEP_S * 2); }
    }
  }

  /** Your boat stays in the city. */
  keepIn(boat) {
    const x = CITY.x - boat.long * 0.3;
    const z = CITY.z - boat.long * 0.3;
    if (Math.abs(boat.x) > x) { boat.x = Math.sign(boat.x) * x; boat.v *= 0.9; }
    if (Math.abs(boat.z) > z) { boat.z = Math.sign(boat.z) * z; boat.v *= 0.9; }
  }

  /** The boat a line of sight meets, or passes nearest to within `more` (metres at the boat): origin and direction in the city's axes. */
  boatAlong(origin, direction, more = 0.012) {
    let best = null;
    for (const boat of this.boats) {
      if (boat.state === 'gone' || Math.abs(boat.x) > CITY.x || Math.abs(boat.z) > CITY.z) continue;
      const tall = boat.kind === 'ship' ? [0.004, 0.03, 0.06] : [0.004];
      for (const up of tall) {
        for (const along of boat.hull) {
          const [x, z] = boat.point(0, along);
          const v = [x - origin[0], this.waterY + up - origin[1], z - origin[2]];
          const t = v[0] * direction[0] + v[1] * direction[1] + v[2] * direction[2];
          if (t <= 0) continue;
          const off = Math.hypot(v[0] - direction[0] * t, v[1] - direction[1] * t, v[2] - direction[2] * t) - boat.beam / 2;
          if (off < more && (!best || off < best.off)) best = { boat, off, t };
        }
      }
    }
    return best;
  }

  /** The rising bridge a line of sight meets, whose leaves it lands on, or null. */
  bridgeAlong(origin, direction, more = 0.008) {
    let best = null;
    for (const bridge of this.bridges) {
      if (!bridge.rises) continue;
      const c = Math.cos(bridge.way);
      const s = Math.sin(bridge.way);
      // Its deck where it lies, and its leaves where they stand.
      for (const up of bridge.lift > 0.3 ? [0.02, 0.034, 0.048] : [0.02]) {
        const t = (CITY.water + up - origin[1]) / direction[1];
        if (!(t > 0)) continue;
        const dx = origin[0] + direction[0] * t - bridge.x;
        const dz = origin[2] + direction[2] * t - bridge.z;
        if (Math.abs(dx * c - dz * s) < bridge.half + 0.03 && Math.abs(dx * s + dz * c) < bridge.wide / 2 + more && (!best || t < best.t)) best = { bridge, t };
      }
    }
    return best;
  }

  /** Where a line of sight comes down on the ground or the water: `[x, z]`, or null. */
  groundAlong(origin, direction) {
    const t = (Math.max(CITY.quay, this.waterY) - origin[1]) / direction[1];
    if (!(t > 0)) return null;
    const at = [origin[0] + direction[0] * t, origin[2] + direction[2] * t];
    return Math.abs(at[0]) <= CITY.x && Math.abs(at[1]) <= CITY.z ? at : null;
  }

  state() {
    return {
      time: this.time, hour: this.hour, dark: this.dark, tide: this.tide, waterY: this.waterY, walkways: this.walkways,
      bridges: this.bridges.filter((bridge) => bridge.rises).map(({ id, lift, state, on }) => ({ id, lift, state, on })),
      boats: this.boats.map(({ id, kind, x, z, way, v, state, load }) => ({ id, kind, x, z, way, v, state, load })),
      helm: this.helm?.id ?? null,
      job: this.job ? { from: this.job.from.id, to: this.job.to.id, load: this.job.load, state: this.job.state, bumps: this.job.bumps, seconds: this.job.seconds, par: this.job.par, stars: this.job.stars } : null,
      people: this.people.filter((one) => one.out > 0.5).length,
      flying: this.birds.filter((bird) => bird.air > 0).length,
    };
  }
}

/** A line with its corners taken off. */
function smooth(line) {
  let now = line;
  for (let round = 0; round < 2; round += 1) {
    const next = [now[0]];
    for (let i = 0; i < now.length - 1; i += 1) { const [a, b] = [now[i], now[i + 1]]; next.push([lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)], [lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)]); }
    next.push(now[now.length - 1]);
    now = next;
  }
  return now;
}
