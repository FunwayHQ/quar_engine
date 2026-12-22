/**
 * Slowpour's rules: liquids poured, layered, mixed and spilt on a table.
 * No Three.js here, so Node can run them.
 *
 * The bench's axes, in metres: the origin on the table at the bench's
 * middle, +y up, +z towards the person. Volumes are in millilitres.
 *
 * What stands in a glass is a stack of parcels of half a millilitre, the
 * lowest first, each with its share of every liquid. A parcel denser than
 * the one under it changes places with it, sooner the greater the
 * difference and the thinner the liquids; liquids that mix leave a little
 * of themselves behind as they pass, more the harder they were poured. Oil
 * mixes with none of the others. What is in the air is drops, each with
 * its volume; what misses a glass is a film on the table that spreads.
 */

/** The liquids: grams a millilitre, and how thick each is against water (typical figures at room temperature). */
export const LIQUIDS = [
  { id: 'honey', name: 'Honey', density: 1.42, thick: 6000, colour: [0.86, 0.46, 0.04], clear: 0.35, fact: 'Honey is about 40% denser than water: most of it is sugar, packed closely together. It is also thousands of times thicker, so it pours in a slow rope.' },
  { id: 'soap', name: 'Dish soap', density: 1.06, thick: 400, colour: [0.10, 0.62, 0.30], clear: 0.4, fact: 'Dish soap is a little denser than water. One end of its molecules holds on to water and the other to oil, which is how it lifts grease.' },
  { id: 'water', name: 'Water', density: 1.0, thick: 1, colour: [0.08, 0.36, 0.86], clear: 0.7, fact: 'A millilitre of water weighs about one gram: the gram was first defined by it. This water is dyed blue so that you can follow it.' },
  { id: 'fizz', name: 'Sparkling water', density: 1.0, thick: 1, colour: [0.72, 0.86, 0.94], clear: 0.93, fact: 'Sparkling water is water with carbon dioxide dissolved in it under pressure. Open the bottle and the gas comes out as bubbles.' },
  { id: 'oil', name: 'Vegetable oil', density: 0.92, thick: 65, colour: [0.93, 0.78, 0.16], clear: 0.65, fact: 'Oil floats on water because it is lighter, and stays apart because water molecules hold on to each other more than to oil.' },
  { id: 'alcohol', name: 'Rubbing alcohol', density: 0.79, thick: 2.4, colour: [0.84, 0.10, 0.24], clear: 0.75, fact: 'Rubbing alcohol is lighter than oil, but it mixes with water. Only a layer of oil between them keeps the two apart. It is not for drinking.' },
];
export const INDEX = Object.fromEntries(LIQUIDS.map((liquid, i) => [liquid.id, i]));
const KINDS = LIQUIDS.length;
const OIL = INDEX.oil;
const FIZZ = INDEX.fizz;
const DENSITY = LIQUIDS.map((l) => l.density);
const LOG_THICK = LIQUIDS.map((l) => Math.log(l.thick));
export const ICE_DENSITY = 0.917;
/** An ice cube's side in metres, and the millilitres it pushes aside. */
export const ICE_SIDE = 0.018;
const ICE_ASIDE = 5.5;

/** A parcel, in millilitres. */
export const PARCEL = 0.5;
/** A glass: straight sided, its inside radius and height, its floor's thickness. It holds about 255 ml to the brim. */
export const GLASS = { id: 'glass', radius: 0.026, height: 0.12, foot: 0.01, neck: 0.026, shoulder: 0.12, outer: 0.0285 };
/** A bottle: a body, a shoulder and a neck. */
export const BOTTLE = { id: 'bottle', radius: 0.03, height: 0.17, foot: 0.004, neck: 0.011, shoulder: 0.105, outer: 0.0325 };
export const BOTTLE_FILL = 260;
/** Where everything stands. */
export const GLASSES_AT = [[-0.12, 0.07], [0, 0.09], [0.12, 0.07]];
export const BOTTLES_AT = LIQUIDS.map((_, i) => {
  const a = (i - (KINDS - 1) / 2) * 0.29;
  return [Math.sin(a) * 0.34, 0.16 - Math.cos(a) * 0.3];
});
export const BENCH = { halfX: 0.3, halfZ: 0.2 };

const G = 9.81;
const STEP = 1 / 120;
export const LONGEST_FRAME_S = 0.25;
/** A bottle leans over a glass from behind and to one side: this far round from straight across. */
const BESIDE = 0.8;
/** Tipped all the way. */
export const MOST_TILT = 2.25;
export const MOST_DROPS = 420;
/** The fastest a thin liquid runs out, in millilitres a second. */
export const MOST_FLOW = 55;
/** How fast a stream leaves the lip, by how much runs. */
const leaves = (rate) => 0.04 + rate * 0.003;
export const SPREAD = { cell: 0.01, halfX: 0.5, halfZ: 0.4, thin: 0.0022 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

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

/** The inside radius of a vessel at a height above its inside floor. */
export function radiusAt(shape, y) {
  if (y <= shape.shoulder) return shape.radius;
  const t = clamp((y - shape.shoulder) / 0.03, 0, 1);
  return shape.radius + (shape.neck - shape.radius) * t * t * (3 - 2 * t);
}

/**
 * Points spread evenly through a vessel's inside, and what it holds: each
 * stands for the same volume, one to a height, so that a level found by
 * counting them moves smoothly as the vessel fills.
 */
function insideOf(shape, count = 1200) {
  const slices = 600;
  const below = new Float64Array(slices + 1);
  for (let i = 0; i < slices; i += 1) below[i + 1] = below[i] + Math.PI * radiusAt(shape, ((i + 0.5) / slices) * shape.height) ** 2 * (shape.height / slices);
  const points = new Float32Array(count * 3);
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    const share = ((i + 0.5) / count) * below[slices];
    while (below[at + 1] < share) at += 1;
    const y = ((at + (share - below[at]) / (below[at + 1] - below[at])) / slices) * shape.height;
    const a = i * 2.399963;
    const out = radiusAt(shape, y) * Math.sqrt((i * 0.754877666 + 0.5) % 1);
    points.set([Math.cos(a) * out, y, Math.sin(a) * out], i * 3);
  }
  return { points, ml: below[slices] * 1e6, count };
}
const INSIDE = { glass: insideOf(GLASS), bottle: insideOf(BOTTLE) };
export const GLASS_HOLDS = INSIDE.glass.ml;

/** How dense a mixture is, and how thick (the logarithm of it, against water). */
export function densityOf(mix, at = 0) {
  let d = 0;
  for (let k = 0; k < KINDS; k += 1) d += mix[at + k] * DENSITY[k];
  return d;
}
function thickOf(mix, at = 0) {
  let t = 0;
  for (let k = 0; k < KINDS; k += 1) t += mix[at + k] * LOG_THICK[k];
  return t;
}

/** The stack of parcels in a glass. */
export class Column {
  constructor(most) {
    this.most = Math.ceil(most / PARCEL) + 4;
    this.mix = new Float32Array(this.most * KINDS);
    this.stir = new Float32Array(this.most);
    this.count = 0;
    this.part = 0;                               // millilitres towards the next parcel
    this.partMix = new Float32Array(KINDS);
    this.partStir = 0;
    this.gas = 0;
    this.changed = 0;
  }

  get ml() { return this.count * PARCEL + this.part; }

  clear() {
    this.count = 0;
    this.part = 0;
    this.partMix.fill(0);
    this.gas = 0;
    this.changed += 1;
  }

  /** Volume of a mixture arriving at the top, as hard as `stir` (0 laid on gently, 1 dropped from high). */
  add(ml, mix, stir = 0) {
    let left = ml;
    while (left > 1e-9 && this.count < this.most - 1) {
      const take = Math.min(left, PARCEL - this.part);
      for (let k = 0; k < KINDS; k += 1) this.partMix[k] += mix[k] * take;
      this.partStir = Math.max(this.partStir, stir);
      this.part += take;
      left -= take;
      if (this.part >= PARCEL - 1e-9) {
        const at = this.count * KINDS;
        for (let k = 0; k < KINDS; k += 1) this.mix[at + k] = this.partMix[k] / PARCEL;
        this.stir[this.count] = this.partStir;
        this.count += 1;
        this.part = 0;
        this.partMix.fill(0);
        this.partStir = 0;
        this.plunge(this.count - 1, stir);
      }
    }
    this.gas += (ml - left) * mix[FIZZ];
    this.changed += 1;
  }

  /** What is poured hard dives in and stirs the top of what is there. */
  plunge(from, stir) {
    const reach = Math.round(stir * stir * 420);
    for (let n = 0; n < reach; n += 1) {
      const i = from - n;
      if (i < 1) break;
      this.blend(i, i - 1, 0.45 * Math.sqrt(stir) * (1 - n / reach));
    }
  }

  /** Two parcels share some of what they hold, if they are liquids that mix. */
  blend(i, j, share) {
    const a = i * KINDS;
    const b = j * KINDS;
    if ((this.mix[a + OIL] > 0.5) !== (this.mix[b + OIL] > 0.5)) return;
    for (let k = 0; k < KINDS; k += 1) {
      const d = (this.mix[b + k] - this.mix[a + k]) * share;
      this.mix[a + k] += d;
      this.mix[b + k] -= d;
    }
  }

  /** Taken off the top: returns the millilitres taken, their mixture put in `out`. */
  take(ml, out) {
    out.fill(0);
    let taken = 0;
    const part = Math.min(this.part, ml);
    if (part > 0) {
      for (let k = 0; k < KINDS; k += 1) {
        const share = this.partMix[k] * (part / this.part);
        out[k] += share;
        this.partMix[k] -= share;
      }
      this.part -= part;
      taken += part;
    }
    while (ml - taken > 1e-9 && this.count > 0) {
      const need = Math.min(PARCEL, ml - taken);
      const at = (this.count - 1) * KINDS;
      for (let k = 0; k < KINDS; k += 1) out[k] += this.mix[at + k] * need;
      this.count -= 1;
      taken += need;
      if (need < PARCEL) {
        this.part = PARCEL - need;
        for (let k = 0; k < KINDS; k += 1) this.partMix[k] = this.mix[at + k] * this.part;
      }
    }
    if (taken > 0) for (let k = 0; k < KINDS; k += 1) out[k] /= taken;
    this.gas = Math.min(this.gas, this.ml);
    this.changed += 1;
    return taken;
  }

  /** The heavy sinks, the light rises: `dt` seconds of it. */
  settle(dt, random) {
    let moved = 0;
    const { mix, stir } = this;
    // Both ways in turn, so that neither sinking nor rising is favoured.
    this.up = !this.up;
    for (let n = 1; n < this.count; n += 1) {
      const i = this.up ? n : this.count - n;
      const a = i * KINDS;
      const b = a - KINDS;
      const heavier = densityOf(mix, a) - densityOf(mix, b);
      if (heavier <= 0.0015) continue;
      const thick = Math.max(thickOf(mix, a), thickOf(mix, b));
      // Parcels passed a second: thin liquids quickly, honey slowly.
      const rate = (3000 * Math.sqrt(heavier)) / (1 + thick * 2.2);
      if (random() > rate * dt) continue;
      this.blend(i, i - 1, 0.0015 + 0.05 * Math.max(stir[i], stir[i - 1]));
      for (let k = 0; k < KINDS; k += 1) {
        const keep = mix[a + k];
        mix[a + k] = mix[b + k];
        mix[b + k] = keep;
      }
      const s = stir[i];
      stir[i] = stir[i - 1];
      stir[i - 1] = s;
      moved += 1;
    }
    const calm = Math.exp(-dt / 0.8);
    for (let i = 0; i < this.count; i += 1) stir[i] *= calm;
    if (moved) this.changed += 1;
    return moved;
  }

  /** The layers as a person would name them, the lowest first: `{ id, ml, pure }`, `id` 'mixed' where none is most of it. */
  layers(least = 4) {
    const found = [];
    for (let i = 0; i < this.count; i += 1) {
      const at = i * KINDS;
      let best = 0;
      for (let k = 1; k < KINDS; k += 1) if (this.mix[at + k] > this.mix[at + best]) best = k;
      const id = this.mix[at + best] >= 0.7 ? LIQUIDS[best].id : 'mixed';
      const last = found[found.length - 1];
      if (last && last.id === id) {
        last.ml += PARCEL;
        last.pure += this.mix[at + best] * PARCEL;
      } else found.push({ id, ml: PARCEL, pure: this.mix[at + best] * PARCEL });
    }
    const out = [];
    for (const layer of found) {
      if (layer.ml < least) continue;
      const last = out[out.length - 1];
      if (last && last.id === layer.id) {
        last.ml += layer.ml;
        last.pure += layer.pure;
      } else out.push({ ...layer });
    }
    return out.map((layer) => ({ id: layer.id, ml: layer.ml, pure: layer.pure / layer.ml }));
  }

  /** How much of each liquid there is, in millilitres. */
  totals() {
    const out = Array.from(this.partMix);
    for (let i = 0; i < this.count; i += 1) for (let k = 0; k < KINDS; k += 1) out[k] += this.mix[i * KINDS + k] * PARCEL;
    return out;
  }
}

/** The cards to match: what stands in the glass, the lowest first, in millilitres. */
export const RECIPES = [
  { id: 'first', name: 'Oil on water', layers: [['water', 70], ['oil', 50]] },
  { id: 'sunrise', name: 'Slow sunrise', layers: [['honey', 40], ['water', 70], ['oil', 40]] },
  { id: 'flag', name: 'The keeper', layers: [['water', 60], ['oil', 40], ['alcohol', 60]] },
  { id: 'meadow', name: 'Green meadow', layers: [['honey', 45], ['soap', 45], ['water', 60]] },
  { id: 'tower', name: 'The tower', layers: [['honey', 35], ['soap', 35], ['water', 35], ['oil', 35], ['alcohol', 35]] },
];

/** How close a glass comes to a card, 0 to 100: at each height, is what stands there what the card says? */
export function scoreOf(column, recipe) {
  const wanted = [];
  for (const [id, ml] of recipe.layers) for (let i = 0; i < ml / PARCEL; i += 1) wanted.push(INDEX[id]);
  const most = Math.max(wanted.length, column.count);
  if (!column.count) return 0;
  let right = 0;
  for (let i = 0; i < Math.min(wanted.length, column.count); i += 1) right += column.mix[i * KINDS + wanted[i]];
  // Boundaries a few millilitres off are forgiven a little.
  return Math.round(100 * Math.min(1, (right / most) * 1.04));
}

class Vessel {
  constructor(shape, at, kind = null) {
    this.shape = shape;
    this.home = [at[0], 0, at[1]];
    this.at = [...this.home];
    this.kind = kind;                             // a bottle's liquid
    this.tilt = 0;
    this.way = 0;                                 // the way it leans: an angle about up, 0 towards +x
    this.sway = [0, 0];
    this.swaying = [0, 0];
    this.column = kind === null ? new Column(INSIDE.glass.ml) : null;
    this.held = kind === null ? 0 : BOTTLE_FILL;
    this.foam = 0;
    this.ice = [];
    this.last = [...this.home];
    this.moving = [0, 0];
  }

  get ml() { return this.column ? this.column.ml : this.held; }
  get holds() { return INSIDE[this.shape.id].ml; }

  /** Up, as the vessel leaning has it: which way its own axes see gravity's opposite. */
  up() {
    const s = Math.sin(this.tilt);
    const x = -s * Math.cos(this.way) + this.sway[0];
    const z = -s * Math.sin(this.way) + this.sway[1];
    // Leaning towards `way` puts the low side there: up leans the other way in its axes.
    const y = Math.cos(this.tilt);
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  }

  /** A point of its own axes (its inside floor at y 0) in the bench's: turned about its foot. */
  toBench([x, y, z]) {
    const c = Math.cos(this.tilt);
    const s = Math.sin(this.tilt);
    const wx = Math.cos(this.way);
    const wz = Math.sin(this.way);
    const along = x * wx + z * wz;
    const aside = -x * wz + z * wx;
    const h = y + this.shape.foot;
    const a = along * c + h * s;
    return [this.at[0] + a * wx - aside * wz, this.at[1] + h * c - along * s, this.at[2] + a * wz + aside * wx];
  }

  /** The lowest point of its rim, in its own axes. */
  lip() {
    const r = this.shape.neck;
    return [Math.cos(this.way) * r, this.shape.height, Math.sin(this.way) * r];
  }

  /** The liquid's level along `up`, for a volume: the plane under which that much of its inside lies. */
  levels(shares, up = this.up()) {
    const { points, count } = INSIDE[this.shape.id];
    const d = this.sorted || (this.sorted = new Float32Array(count));
    for (let i = 0; i < count; i += 1) d[i] = points[i * 3] * up[0] + points[i * 3 + 1] * up[1] + points[i * 3 + 2] * up[2];
    d.sort();
    return shares.map((share) => {
      const at = clamp(share, 0, 1) * count - 0.5;
      const i = clamp(Math.floor(at), 0, count - 2);
      return d[i] + (d[i + 1] - d[i]) * clamp(at - i, 0, 1);
    });
  }

  /** What stands in it with its ice, in millilitres: ice pushes aside what it weighs. */
  get stands() { return this.ml + (this.ml > 0 ? this.ice.length * ICE_ASIDE : 0); }

  /** How far the liquid stands above the lip (metres; under 0, nothing runs out). */
  head() {
    if (this.ml <= 0.05) return -1;
    const up = this.up();
    const lip = this.lip();
    return this.levels([this.ml / this.holds], up)[0] - (lip[0] * up[0] + lip[1] * up[1] + lip[2] * up[2]);
  }
}

/** The film on the table: how deep, and of what colour. */
export class Spill {
  constructor() {
    this.nx = Math.round((2 * SPREAD.halfX) / SPREAD.cell);
    this.nz = Math.round((2 * SPREAD.halfZ) / SPREAD.cell);
    this.ml = new Float32Array(this.nx * this.nz);
    this.mix = new Float32Array(this.nx * this.nz * KINDS);
    this.table = new Uint8Array(this.nx * this.nz).fill(1);
    this.total = 0;
    this.lost = 0;
    this.changed = 0;
    this.busy = 0;
  }

  cellAt(x, z) {
    const i = Math.floor((x + SPREAD.halfX) / SPREAD.cell);
    const j = Math.floor((z + SPREAD.halfZ) / SPREAD.cell);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }

  middleOf(c) {
    return [((c % this.nx) + 0.5) * SPREAD.cell - SPREAD.halfX, (Math.floor(c / this.nx) + 0.5) * SPREAD.cell - SPREAD.halfZ];
  }

  /** The table's edge, as the tracking found it: `inside(x, z)` for each cell. */
  setTable(inside) {
    for (let c = 0; c < this.table.length; c += 1) this.table[c] = inside(...this.middleOf(c)) ? 1 : 0;
  }

  onTable(x, z) {
    const c = this.cellAt(x, z);
    return c >= 0 && this.table[c] === 1;
  }

  add(x, z, ml, mix) {
    const c = this.cellAt(x, z);
    if (c < 0 || !this.table[c]) {
      this.lost += ml;
      return false;
    }
    this.pour(c, ml, mix, 0);
    this.total += ml;
    this.busy = 4;
    this.changed += 1;
    return true;
  }

  pour(c, ml, mix, at) {
    const sum = this.ml[c] + ml;
    for (let k = 0; k < KINDS; k += 1) this.mix[c * KINDS + k] = (this.mix[c * KINDS + k] * this.ml[c] + mix[at + k] * ml) / sum;
    this.ml[c] = sum;
  }

  /** What is deeper than a film can stand runs to the cells beside it, and off the table's edge. */
  step(dt) {
    if (this.busy <= 0) return;
    this.busy -= dt;
    const stand = SPREAD.thin * SPREAD.cell * SPREAD.cell * 1e6;
    const ways = [1, -1, this.nx, -this.nx];
    let moved = 0;
    for (let c = 0; c < this.ml.length; c += 1) {
      const over = this.ml[c] - stand;
      if (over <= 0.002) continue;
      const i = c % this.nx;
      const flow = clamp((9 * dt) / (1 + thickOf(this.mix, c * KINDS) * 0.9), 0, 0.22);
      for (const way of ways) {
        const edge = (way === 1 && i === this.nx - 1) || (way === -1 && i === 0) || c + way < 0 || c + way >= this.ml.length;
        const there = edge || !this.table[c + way] ? -1 : this.ml[c + way];
        if (there >= this.ml[c]) continue;
        const ml = Math.min(over * flow, there < 0 ? over : (this.ml[c] - there) * 0.2);
        this.ml[c] -= ml;
        if (there < 0) {
          this.lost += ml;
          this.total -= ml;
        } else this.pour(c + way, ml, this.mix, c * KINDS);
        moved += ml;
      }
    }
    if (moved > 1e-4) {
      this.busy = Math.max(this.busy, 0.5);
      this.changed += 1;
    }
  }

  wipe() {
    this.ml.fill(0);
    this.mix.fill(0);
    this.total = 0;
    this.busy = 0;
    this.changed += 1;
  }
}

/** The whole table. */
export class Lab {
  constructor({ seed = 1 } = {}) {
    this.random = seeded(seed);
    this.glasses = GLASSES_AT.map((at) => new Vessel(GLASS, at));
    this.bottles = BOTTLES_AT.map((at, i) => new Vessel(BOTTLE, at, i));
    this.vessels = [...this.glasses, ...this.bottles];
    this.spill = new Spill();
    this.drops = [];
    this.inHand = null;                           // { vessel, over, tip, to: [x, z] }
    this.time = 0;
    this.owed = 0;
    this.events = [];
    this.flow = 0;
    this.flow0 = 0;
    this.poured = 0;
    this.scratch = new Float32Array(KINDS);
  }

  tell(type, more = {}) { this.events.push({ type, ...more }); }
  take() { return this.events.splice(0); }

  /** Picks a vessel up. */
  pick(vessel) {
    if (this.inHand) this.putDown();
    this.inHand = { vessel, over: null, aside: 0, tip: 0, to: [vessel.at[0], vessel.at[2]] };
    this.tell('pick', { bottle: vessel.kind });
    return vessel;
  }

  /** Carries it to a place over the table; near a glass it waits over that glass, its lip over the middle. */
  carry(x, z) {
    const hand = this.inHand;
    if (!hand) return null;
    hand.to = [clamp(x, -SPREAD.halfX, SPREAD.halfX), clamp(z, -SPREAD.halfZ, SPREAD.halfZ)];
    let near = null;
    let least = hand.over ? 0.085 : 0.06;
    for (const glass of this.glasses) {
      if (glass === hand.vessel) continue;
      const d = Math.hypot(glass.at[0] - x, glass.at[2] - z);
      if (d < least) {
        least = d;
        near = glass;
      }
    }
    // A little to one side of its middle, as the finger is: far enough, and it misses.
    hand.aside = near ? clamp((x - near.at[0]) * 0.7, -0.05, 0.05) : 0;
    if (near !== hand.over) this.tell(near ? 'over' : 'away', {});
    hand.over = near;
    return near;
  }

  /** Straight over a glass (the buttons and a headset). */
  holdOver(glass) {
    if (!this.inHand) return;
    this.inHand.to = [glass.at[0], glass.at[2]];
    this.inHand.over = glass;
    this.inHand.aside = 0;
  }

  /** How far it is tipped, 0 upright to 1. */
  tip(amount) { if (this.inHand) this.inHand.tip = clamp(amount, 0, 1); }

  putDown() {
    const hand = this.inHand;
    if (!hand) return;
    this.inHand = null;
    this.tell('down', { bottle: hand.vessel.kind });
  }

  /** An ice cube into a glass: false where there is no room. */
  addIce(glass) {
    if (glass.ice.length >= 3 || glass.ml + 12 > glass.holds) return false;
    glass.ice.push({ y: GLASS.height + 0.03, v: 0, turn: this.random() * 6, ml: 6 });
    this.tell('ice', {});
    return true;
  }

  empty(glass) {
    glass.column.clear();
    glass.foam = 0;
    glass.ice = [];
    this.tell('empty', {});
  }

  wipe() {
    this.spill.wipe();
    this.tell('wipe', {});
  }

  step(dt) {
    this.owed = Math.min(LONGEST_FRAME_S, this.owed + dt);
    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.tick(STEP);
    }
  }

  tick(dt) {
    this.time += dt;
    const hand = this.inHand;
    // The flow a moment ago, eased: the hand follows it.
    this.flow0 += (this.flow - this.flow0) * (1 - Math.exp(-dt / 0.05));
    this.flow = 0;
    for (const vessel of this.vessels) this.move(vessel, hand && hand.vessel === vessel ? hand : null, dt);
    if (hand) this.runOut(hand, dt);
    this.fall(dt);
    this.turnTick = !this.turnTick;
    if (this.turnTick) {
      for (const glass of this.glasses) {
        glass.column.settle(dt * 2, this.random);
        this.bubble(glass, dt * 2);
        this.float(glass, dt * 2);
      }
      this.spill.step(dt * 2);
    }
    // A bottle back in its place is filled up again, a little at a time.
    for (const bottle of this.bottles) if ((!hand || hand.vessel !== bottle) && bottle.held < BOTTLE_FILL) bottle.held = Math.min(BOTTLE_FILL, bottle.held + 60 * dt);
  }

  /** Towards where the hand has it, or home; and the liquid in it swaying as it goes. */
  move(vessel, hand, dt) {
    const ease = 1 - Math.exp(-dt / 0.07);
    let to = vessel.home;
    let tilt = 0;
    if (hand) {
      tilt = hand.tip * MOST_TILT;
      if (hand.over) {
        // It leans towards the glass from the side it came from, its lip kept over the glass's middle.
        const side = Math.sign(vessel.home[0] - hand.over.at[0]) || 1;
        // From behind and to one side, so that it passes between the glasses.
        vessel.way = side > 0 ? Math.PI - BESIDE : BESIDE;
        const [lx, ly] = [vessel.shape.neck, vessel.shape.height + vessel.shape.foot];
        const c = Math.cos(vessel.tilt);
        const s = Math.sin(vessel.tilt);
        const reach = lx * c + ly * s;
        const fall = ly * c - lx * s;
        const lipY = GLASS.height + GLASS.foot + 0.018;
        // Held back by as far as the stream carries before it meets what is in the glass.
        const level = GLASS.foot + (hand.over.ml / hand.over.holds) * GLASS.height;
        const carries = this.flow0 > 0 ? leaves(this.flow0) * Math.sqrt((2 * (lipY - level)) / G) : 0;
        // Upright, it waits beside the glass, over the table.
        const back = reach + carries;
        to = [hand.over.at[0] + hand.aside - Math.cos(vessel.way) * back, Math.max(0.03, lipY - fall), hand.over.at[2] - Math.sin(vessel.way) * back];
        if (vessel.tilt < 0.25) {
          const off = 0.055 * (1 - vessel.tilt / 0.25);
          to[0] -= Math.cos(vessel.way) * off;
          to[2] -= Math.sin(vessel.way) * off;
        }
      } else {
        // Over the table it leans towards the middle.
        if (vessel.tilt < 0.05) vessel.way = hand.to[0] > 0 ? Math.PI : 0;
        const drop = (vessel.shape.height + vessel.shape.foot) * Math.cos(vessel.tilt) - vessel.shape.neck * Math.sin(vessel.tilt);
        // Its lip well above the table, however far it is tipped.
        to = [hand.to[0], Math.max(0.06, 0.05 - drop), hand.to[1]];
      }
    }
    vessel.tilt += (tilt - vessel.tilt) * (1 - Math.exp(-dt / 0.09));
    for (let k = 0; k < 3; k += 1) vessel.at[k] += (to[k] - vessel.at[k]) * ease;
    // The sway: pushed by how its speed changes, springing back, sooner still in thick liquids.
    const thick = vessel.column ? (vessel.column.count ? thickOf(vessel.column.mix, (vessel.column.count - 1) * KINDS) : 0) : LOG_THICK[vessel.kind];
    for (let k = 0; k < 2; k += 1) {
      const speed = (vessel.at[k * 2] - vessel.last[k * 2]) / dt;
      const push = (speed - vessel.moving[k]) / dt / G;
      vessel.moving[k] = speed;
      vessel.swaying[k] += (clamp(push, -1.5, 1.5) * 260 - vessel.sway[k] * 420 - vessel.swaying[k] * (3 + thick * 5)) * dt;
      vessel.sway[k] = clamp(vessel.sway[k] + vessel.swaying[k] * dt, -0.35, 0.35);
    }
    vessel.last = [...vessel.at];
  }

  /** Out over the lip, as fast as the liquid stands above it and as thick as it is. */
  runOut(hand, dt) {
    const { vessel } = hand;
    if (vessel.tilt < 0.05) return;
    const head = vessel.head();
    if (head <= 0) return;
    const mix = this.scratch;
    let thick;
    if (vessel.column) thick = vessel.column.count ? thickOf(vessel.column.mix, (vessel.column.count - 1) * KINDS) : 0;
    else thick = LOG_THICK[vessel.kind];
    const rate = Math.min(MOST_FLOW, 900 * head + 0.8) / (1 + thick * 0.42);
    let ml = rate * dt;
    if (vessel.column) ml = vessel.column.take(ml, mix);
    else {
      ml = Math.min(ml, vessel.held);
      vessel.held -= ml;
      mix.fill(0);
      mix[vessel.kind] = 1;
    }
    if (ml <= 0) return;
    this.flow = rate;
    this.poured += ml;
    const lip = vessel.toBench(vessel.lip());
    const speed = leaves(rate);
    // Drops leave often enough to make an unbroken stream.
    const last = this.drops[this.drops.length - 1];
    if (last && last.stream && last.age < 0.012 && last.from === vessel) {
      last.ml += ml;
      return;
    }
    if (this.drops.length >= MOST_DROPS) {
      last.ml += ml;
      return;
    }
    this.drops.push({
      x: lip[0], y: lip[1], z: lip[2],
      vx: Math.cos(vessel.way) * speed, vy: 0, vz: Math.sin(vessel.way) * speed,
      ml, mix: Float32Array.from(mix), rate, age: 0, stream: true, from: vessel, top: lip[1],
    });
  }

  /** The drops fall: into a glass, on the table, or past its edge. */
  fall(dt) {
    let keep = 0;
    for (const drop of this.drops) {
      drop.age += dt;
      drop.vy -= G * dt;
      const before = drop.y;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      drop.z += drop.vz * dt;
      if (!this.lands(drop, before)) this.drops[keep++] = drop;
    }
    this.drops.length = keep;
  }

  lands(drop, before) {
    for (const glass of this.glasses) {
      if (drop.from === glass || glass.tilt > 0.05) continue;
      const d = Math.hypot(drop.x - glass.at[0], drop.z - glass.at[2]);
      if (d > GLASS.radius) continue;
      const rim = glass.at[1] + GLASS.foot + GLASS.height;
      const surface = glass.at[1] + GLASS.foot + (glass.stands / glass.holds) * GLASS.height;
      if (before < surface - 0.01 || drop.y > surface) continue;
      if (surface >= rim - 1e-4) {
        // Over the brim it goes, down the side and on to the table.
        const a = this.random() * Math.PI * 2;
        this.spillAt(glass.at[0] + Math.cos(a) * 0.036, glass.at[2] + Math.sin(a) * 0.036, drop);
        this.tell('brim', {});
        return true;
      }
      const thin = Math.exp(-thickOf(drop.mix) * 0.35);
      // How hard it lands: its fall, and how much comes at once.
      const hard = clamp((-drop.vy - 0.75) / 1.3, 0, 1) * 0.45 + clamp((drop.rate - 9) / 26, 0, 1) * 0.8;
      const stir = clamp(hard, 0, 1) * thin;
      if (drop.stream && stir > 0.35 && this.random() < stir * 0.16 && this.drops.length < MOST_DROPS - 40) this.splash(drop, surface, stir);
      glass.column.add(drop.ml, drop.mix, stir);
      this.tell('land', { glass: this.glasses.indexOf(glass), ml: drop.ml, stir, full: glass.ml / glass.holds });
      return true;
    }
    if (before > 0 && drop.y <= 0 && this.spill.onTable(drop.x, drop.z)) {
      this.spillAt(drop.x, drop.z, drop);
      return true;
    }
    if (drop.y < -1.6 || drop.age > 3) {
      this.spill.lost += drop.ml;
      return true;
    }
    return false;
  }

  spillAt(x, z, drop) {
    if (this.spill.add(x, z, drop.ml, drop.mix)) this.tell('spill', { ml: drop.ml, x, z });
  }

  splash(drop, surface, stir) {
    const ml = Math.min(drop.ml * 0.4, 0.06);
    if (ml < 0.004) return;
    drop.ml -= ml;
    const a = this.random() * Math.PI * 2;
    const out = 0.05 + this.random() * 0.22 * stir;
    this.drops.push({
      x: drop.x, y: surface + 0.002, z: drop.z, vx: Math.cos(a) * out, vy: 0.6 + this.random() * 0.8 * stir, vz: Math.sin(a) * out,
      ml, mix: drop.mix, rate: 0, age: 0, stream: false, from: null, top: surface,
    });
  }

  /** Gas comes out of sparkling water, sooner round ice, and stands a while as foam. */
  bubble(glass, dt) {
    const { column } = glass;
    if (column.gas > 0) {
      const out = column.gas * (1 - Math.exp(-dt / (glass.ice.length ? 14 : 24)));
      column.gas -= out;
      if (column.gas < 0.05) column.gas = 0;
      glass.foam += out * 0.5;
      glass.fizzing = out / dt;
    } else glass.fizzing = 0;
    glass.foam *= Math.exp(-dt / 1.6);
    const room = glass.holds - glass.ml;
    glass.foam = Math.min(glass.foam, Math.max(0, room));
  }

  /** Ice bobs where it weighs what it pushes aside: on water and on oil, but not on alcohol. */
  float(glass, dt) {
    const { column } = glass;
    const surface = (glass.stands / glass.holds) * GLASS.height;
    const half = ICE_SIDE / 2;
    glass.ice.forEach((cube, n) => {
      let lift = 0;
      const slices = 6;
      for (let s = 0; s < slices; s += 1) {
        const y = cube.y - half + ((s + 0.5) / slices) * 2 * half;
        if (y > surface || !column.count) continue;
        const i = clamp(Math.floor((y / surface) * column.count), 0, column.count - 1);
        lift += densityOf(column.mix, i * KINDS) / slices;
      }
      const wet = lift > 0 ? 1 : 0;
      cube.v += (G * (lift / ICE_DENSITY - 1) - cube.v * (wet ? 7 : 0.2)) * dt;
      const falling = cube.v;
      cube.y += cube.v * dt;
      const floor = half + n * 0.0001;
      if (cube.y < floor) {
        cube.y = floor;
        if (falling < -0.15) this.tell('clink', { hard: Math.min(1, -falling) });
        cube.v = falling < -0.15 ? -falling * 0.25 : 0;
      }
      if (wet && !cube.wet) this.tell('plop', {});
      cube.wet = wet;
    });
  }

  state() {
    return {
      time: this.time,
      poured: this.poured,
      flow: this.flow,
      drops: this.drops.length,
      spilt: this.spill.total,
      lost: this.spill.lost,
      inHand: this.inHand ? { bottle: this.inHand.vessel.kind, over: this.inHand.over ? this.glasses.indexOf(this.inHand.over) : null, tip: this.inHand.tip, tilt: this.inHand.vessel.tilt } : null,
      glasses: this.glasses.map((glass) => ({ ml: glass.ml, layers: glass.column.layers(), foam: glass.foam, gas: glass.column.gas, ice: glass.ice.map((cube) => cube.y) })),
    };
  }
}

/** The best score for each card, kept on the device. */
export class Best {
  constructor(storage) {
    this.storage = storage;
    this.scores = {};
    try {
      const kept = JSON.parse(storage?.getItem('quar-slowpour-best') ?? 'null');
      for (const { id } of RECIPES) if (Number.isFinite(kept?.[id])) this.scores[id] = clamp(Math.round(kept[id]), 0, 100);
    } catch {
      // Begun afresh.
    }
  }

  note(id, score) {
    const before = this.scores[id] ?? null;
    const record = before === null || score > before;
    if (record) this.scores[id] = score;
    try {
      this.storage?.setItem('quar-slowpour-best', JSON.stringify(this.scores));
    } catch {
      // Kept for this visit.
    }
    return { before, record };
  }
}

/** A glass's layers in words, from the top down. */
export function layerWords(layers) {
  if (!layers.length) return 'Empty';
  return [...layers].reverse().map((layer) => `${layer.id === 'mixed' ? 'a mixture' : LIQUIDS[INDEX[layer.id]].name.toLowerCase()} ${Math.round(layer.ml)} ml`).join(', on ');
}
