/**
 * Highglass, where everything stands: a small city of glass towers on a plate
 * a metre wide. Its streets, its towers as shapes that say how far away they
 * are, the pads where flying cars land, the lanes the traffic keeps to in the
 * air, and the way from one place to another between the towers. Numbers only
 * (no Three.js), so that Node can check them.
 *
 * Metres in the city's own axes: y up from the underside of its plate, +z
 * towards the person who put it down.
 */

export const CITY = { x: 0.5, z: 0.425, ground: 0.02, ceiling: 0.84, reach: [0.62, 0.54] };
/** A storey, and a bay between two mullions. */
export const FLOOR = 0.008;
export const BAY = 0.0092;
/** One block of the street grid, from the middle of one avenue to the next. */
export const BLOCK = 0.155;

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** The same numbers in the same order for the same seed. */
export function seeded(seed) {
  let a = (seed * 2654435761 + 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------- streets

/** A place on the street grid, in blocks (avenues at whole `u`, streets at `v` and a half), to metres: the grid is bent, so that no avenue runs straight. */
export function street(u, v) {
  return [u * BLOCK + 0.021 * Math.sin(v * 1.05 + 0.5), v * BLOCK + 0.018 * Math.sin(u * 0.92 - 0.6)];
}

/** How the grid is turned at a place there: the angle about up that turns +x to the way `u` runs. */
export function streetTurn(u, v) {
  const [a, b] = [street(u - 0.01, v), street(u + 0.01, v)];
  return -Math.atan2(b[1] - a[1], b[0] - a[0]);
}

// -------------------------------------------------------------------- towers

/** What goes on inside a tower. */
export const USES = {
  office: { words: 'Offices', lit: 0.5 },
  flats: { words: 'Flats', lit: 0.55 },
  hotel: { words: 'A hotel', lit: 0.6 },
  farm: { words: 'A farm', lit: 1 },
  water: { words: 'An aquarium', lit: 1 },
  books: { words: 'A library', lit: 0.92 },
  cars: { words: 'A car park', lit: 0.9 },
  hall: { words: 'A concert hall', lit: 1 },
};

/**
 * The towers, by the block they stand on (column 0 to 5 from the left, row 0
 * to 4 from the back). `a`, `b` half its width and depth, `n` how square (2 a
 * round one, 8 nearly a box) or `sides` for a corner one; `h` its height;
 * `twist` its turn from foot to top; `as` how it narrows on the way up.
 */
const TOWERS = [
  { id: 'cobalt', name: 'Cobalt House', at: [0, 0], a: 0.043, b: 0.04, n: 5, h: 0.41, twist: 0.7, use: 'office', tint: 0x2f5d9c, frame: 0xc8d4e6, about: 'It turns 40 degrees on its way up, so every office looks out over a different street.' },
  { id: 'reed-west', name: 'The West Reed', at: [1, 0], a: 0.036, b: 0.045, n: 3.2, h: 0.5, use: 'hotel', tint: 0x3f7f86, frame: 0xe8dcc0, as: 'taper', about: 'One of two reeds. The skybridges carry breakfast from one to the other.' },
  { id: 'reed-east', name: 'The East Reed', at: [2, 0], a: 0.036, b: 0.045, n: 3.2, h: 0.455, use: 'hotel', tint: 0x3f7f86, frame: 0xe8dcc0, as: 'taper', about: 'The shorter reed, by one ballroom.' },
  { id: 'lumen', name: 'Lumen', at: [3, 0], sides: 6, a: 0.045, soft: 0.25, h: 0.57, use: 'office', tint: 0x5a4a9a, frame: 0xd8d0f0, as: 'taper', about: 'Six sides, and a lamp at the top that the ferry pilots used to steer by.' },
  { id: 'court', name: 'Stillwater Court', at: [4, 0], a: 0.045, b: 0.042, n: 6, h: 0.37, use: 'flats', tint: 0x6d7f8e, frame: 0xf0ece4, as: 'steps', about: 'Every fourth neighbour has a garden, on the roof of the flat below.' },
  { id: 'tidewell', name: 'Tidewell', at: [5, 0], a: 0.041, b: 0.041, n: 2, h: 0.31, use: 'water', tint: 0x1f7fae, frame: 0xbfe3f2, about: 'One tank from foot to top. The fish take the tour; the visitors take the lift.' },
  { id: 'sail', name: 'The Sail', at: [0, 1], a: 0.03, b: 0.049, n: 2.6, h: 0.45, use: 'flats', tint: 0x4d86a8, frame: 0xffffff, as: 'sail', about: 'Its curve turns the wind round it, so the balconies can be used in any weather.' },
  { id: 'marlow', name: 'Marlow Mansions', at: [1, 1], a: 0.044, b: 0.04, n: 7, h: 0.29, use: 'flats', tint: 0x8a7a68, frame: 0xf2e6d2, about: 'The oldest tower here, and the only one with a doorman.' },
  { id: 'highglass', name: 'Highglass', at: [2, 1], sides: 3, a: 0.056, soft: 0.62, h: 0.655, twist: 2.1, use: 'office', tint: 0x7a5ad0, frame: 0xf0d89a, as: 'taper', about: 'The tower the city is named after: all glass, and turned a third of the way round.' },
  { id: 'terrace', name: 'Terrace Nine', at: [3, 1], a: 0.049, b: 0.046, n: 4, h: 0.36, use: 'flats', tint: 0x5f8f7a, frame: 0xf4f0e8, as: 'steps', green: true, about: 'Nine storeys of trees on five terraces. The postman counts squirrels.' },
  { id: 'needle', name: 'Pin House', at: [4, 1], a: 0.031, b: 0.031, n: 4, h: 0.49, use: 'office', tint: 0x33475e, frame: 0xc9a86a, about: 'One office to a floor. The lift is the largest room.' },
  { id: 'orchid', name: 'Orchid Row', at: [5, 1], sides: 5, a: 0.046, soft: 0.5, h: 0.27, twist: -0.5, use: 'flats', tint: 0xa05a8a, frame: 0xf6e4ee, about: 'Five sides, so nobody has the view next door.' },
  { id: 'greenstack', name: 'Greenstack', at: [0, 2], a: 0.043, b: 0.043, n: 2, h: 0.33, use: 'farm', tint: 0x4f9a5c, frame: 0xe4f4e0, about: 'Lettuce on forty floors. It is always harvest somewhere in it.' },
  { id: 'lantern', name: 'The Lantern', at: [1, 2], a: 0.046, b: 0.046, n: 2, h: 0.215, use: 'books', tint: 0xb88a4a, frame: 0xffe9c0, as: 'waist', about: 'The library. It shuts last, and its light is how people find their way home.' },
  { id: 'arden', name: 'Arden Works', at: [5, 2], a: 0.042, b: 0.044, n: 8, h: 0.34, use: 'office', tint: 0x3c6a74, frame: 0xa8bcc4, about: 'They design the other towers here, and argue about them at lunch.' },
  { id: 'stack', name: 'Stack Nine', at: [0, 3], a: 0.044, b: 0.044, n: 3, h: 0.235, use: 'cars', tint: 0x58606e, frame: 0xffb45a, about: 'Two hundred flying cars, parked by a lift that never drops one.' },
  { id: 'finch', name: 'Finch Street 12', at: [1, 3], a: 0.043, b: 0.036, n: 6, h: 0.2, use: 'flats', tint: 0x7f6f94, frame: 0xf0eaf6, about: 'Flats above, a noodle bar below, and a queue in between.' },
  { id: 'pebble', name: 'The Pebble', at: [2, 3], a: 0.05, b: 0.043, n: 2.2, h: 0.082, use: 'hall', tint: 0xc9b48a, frame: 0xfff0d0, as: 'dome', about: 'The concert hall. Rain on its glass is part of the programme.' },
  { id: 'prism', name: 'Prism', at: [4, 3], sides: 3, a: 0.05, soft: 0.3, h: 0.185, use: 'office', tint: 0x4aa0a8, frame: 0xe6ffff, about: 'The museum of light. The best piece in it is four in the afternoon.' },
  { id: 'halyard', name: 'Halyard', at: [5, 3], a: 0.04, b: 0.043, n: 5, h: 0.235, twist: -0.6, use: 'flats', tint: 0x4a6fa0, frame: 0xe8eefc, about: 'Built by sailors. Nothing in it is square.' },
  { id: 'market', name: 'The Night Market', at: [0, 4], a: 0.049, b: 0.042, n: 6, h: 0.05, use: 'hall', tint: 0xd06a4a, frame: 0xffd8a0, about: 'Opens at dusk. Ask for the dumplings on the second floor.' },
  { id: 'quill', name: 'Quill Yard', at: [1, 4], a: 0.041, b: 0.038, n: 4, h: 0.145, use: 'office', tint: 0x59627e, frame: 0xdce2f4, about: 'Newspapers once. Now they write what the billboards say.' },
  { id: 'baths', name: 'The Upper Baths', at: [2, 4], a: 0.047, b: 0.04, n: 4, h: 0.085, use: 'water', tint: 0x2f9ab0, frame: 0xdffaff, about: 'Warm water on the third floor, steam on the fourth, gossip throughout.' },
  { id: 'clover', name: 'Clover School', at: [3, 4], a: 0.046, b: 0.04, n: 7, h: 0.108, use: 'office', tint: 0xb09a4a, frame: 0xfff6d8, about: 'Flying lessons on Tuesdays. Keep clear on Tuesdays.' },
  { id: 'glasshouse', name: 'The Glasshouse', at: [4, 4], a: 0.048, b: 0.041, n: 3, h: 0.068, use: 'farm', tint: 0x6ab070, frame: 0xffffff, as: 'dome', about: 'Palms from every coast there is, and one very old cactus.' },
  { id: 'ferry', name: 'Ferry Point', at: [5, 4], a: 0.041, b: 0.038, n: 3, h: 0.165, use: 'flats', tint: 0x5f7f96, frame: 0xf0f6fa, twist: 0.4, about: 'There has been no ferry since the cars learnt to fly.' },
];

/** The steps a stepped tower goes in by: up to this share of its height, this share of its foot. */
const STEPS = [[0.3, 1], [0.52, 0.86], [0.72, 0.7], [0.88, 0.54], [1, 0.38]];

/** The Ring stands over the avenue between columns 3 and 4, in row 2: the traffic goes through it. */
export const RING = { id: 'ring', name: 'The Ring', use: 'hotel', u: 1, v: 0, r: 0.108, thick: 0.024, wide: 0.03, tint: 0x46b0c8, frame: 0xf4f7ff, h: 0.29, about: 'Rooms go all the way round. Nobody has worked out which floor is the top.' };
/** The skybridges between the Reeds. */
const BRIDGES = [{ y: 0.17, thick: 0.007, wide: 0.022, pad: true }, { y: 0.335, thick: 0.006, wide: 0.014 }];

/** A tower's own shape: how far out its glass is, at an angle about its axis and a share of its height. */
function shapeOf(spec) {
  const { a, b = a, n = 4, sides = 0, soft = 0.4, twist = 0, as = null } = spec;
  const flat = sides
    ? (angle) => { const part = (Math.PI * 2) / sides; const off = (((angle % part) + part) % part) - part / 2; const side = Math.cos(part / 2) / Math.cos(off); return a * lerp(side, 0.5 + 0.5 * Math.cos(part / 2), soft * 0.55) * (1 + 0.12 * soft); }
    : (angle) => (Math.abs(Math.sin(angle) / a) ** n + Math.abs(Math.cos(angle) / b) ** n) ** (-1 / n);
  const narrow = {
    taper: (t) => 1 - 0.36 * t ** 1.7,
    waist: (t) => 0.8 + 0.8 * (t - 0.52) ** 2,
    dome: (t) => Math.sqrt(Math.max(0.0001, 1 - (0.93 * t) ** 2.4)),
    sail: (t) => 1 - 0.45 * t ** 2.4,
  }[as] ?? (() => 1);
  return { flat, narrow, twist };
}

export class Tower {
  constructor(spec, index) {
    Object.assign(this, spec);
    this.index = index;
    const [i, j] = spec.at;
    [this.u, this.v] = [i - 2.5, j - 2];
    [this.x, this.z] = street(this.u, this.v);
    this.turn = streetTurn(this.u, this.v);
    this.shape = shapeOf(spec);
    this.top = CITY.ground + this.h;
    /** Stacked parts, each up to a share of the height; one but for the stepped ones. */
    this.tiers = spec.as === 'steps' ? STEPS.map(([to, scale]) => ({ to, scale })) : [{ to: 1, scale: 1 }];
    this.floors = Math.round(this.h / FLOOR);
    this.most = 0;
    for (let k = 0; k < 72; k += 1) this.most = Math.max(this.most, this.radius((k / 72) * Math.PI * 2, 0), this.radius((k / 72) * Math.PI * 2, 0.5));
    this.bays = Math.max(8, Math.round(this.round() / BAY));
  }

  /** How far out its glass is, at an angle (0 towards its own +z) and a share of its height, on the part that share is in. */
  radius(angle, t, tier = null) {
    const part = tier ?? this.tiers.find(({ to }) => t <= to + 1e-9) ?? this.tiers[this.tiers.length - 1];
    return this.shape.flat(angle - this.shape.twist * t) * this.shape.narrow(t) * part.scale;
  }

  /** Round its foot. */
  round() {
    let sum = 0;
    let last = null;
    for (let k = 0; k <= 96; k += 1) { const angle = (k / 96) * Math.PI * 2; const r = this.radius(angle, 0); const at = [Math.sin(angle) * r, Math.cos(angle) * r]; if (last) sum += Math.hypot(at[0] - last[0], at[1] - last[1]); last = at; }
    return sum;
  }

  /** A place on its glass in the city's axes, `out` beyond it. */
  onGlass(angle, y, out = 0) {
    const r = this.radius(angle, clamp((y - CITY.ground) / this.h)) + out;
    const way = angle + this.turn;
    return [this.x + Math.sin(way) * r, y, this.z + Math.cos(way) * r];
  }

  /** How far a place is from it (less than nothing inside). */
  apart(x, y, z) {
    const [dx, dz] = [x - this.x, z - this.z];
    const far = Math.hypot(dx, dz);
    if (far > this.most + 0.12) return far - this.most;
    const angle = Math.atan2(dx, dz) - this.turn;
    let least = Infinity;
    let from = 0;
    for (const tier of this.tiers) {
      const top = CITY.ground + tier.to * this.h;
      const t = clamp((y - CITY.ground) / this.h, from, tier.to);
      const side = (far - this.radius(angle, t, tier)) * 0.93;
      const above = y - top;
      const d = above <= 0 ? Math.max(side, above) : side > 0 ? Math.hypot(side, above) : above;
      least = Math.min(least, d);
      from = tier.to;
    }
    return least;
  }

  /** Inside its glass at a height, give or take. */
  holds(x, y, z, margin = 0) { return y < this.top && this.apart(x, y, z) < margin; }
}

// ---------------------------------------------------------------------- pads

/** Where flying cars land: `on` the tower whose roof it is, or a shelf of its own out over the street. */
const PADS = [
  { id: 'market', name: 'the Night Market', on: 'market' },
  { id: 'baths', name: 'the Upper Baths', on: 'baths' },
  { id: 'clover', name: 'Clover School', on: 'clover' },
  { id: 'quill', name: 'Quill Yard', on: 'quill' },
  { id: 'ferry', name: 'Ferry Point', on: 'ferry' },
  { id: 'finch', name: 'Finch Street', on: 'finch' },
  { id: 'prism', name: 'Prism', on: 'prism' },
  { id: 'stack', name: 'Stack Nine', on: 'stack' },
  { id: 'lantern', name: 'the Lantern', on: 'lantern' },
  { id: 'greenstack', name: 'Greenstack', on: 'greenstack' },
  { id: 'tidewell', name: 'Tidewell', on: 'tidewell' },
  { id: 'arden', name: 'Arden Works', on: 'arden' },
  { id: 'crown', name: 'the Highglass terrace', shelf: 'highglass', y: 0.455, way: 0.25 },
  { id: 'needle', name: 'Pin House', shelf: 'needle', y: 0.33, way: -0.5 },
  { id: 'sail', name: 'the Sail', shelf: 'sail', y: 0.255, way: 0.15 },
  { id: 'reeds', name: 'the Reeds\' skybridge', bridge: 0 },
  { id: 'ring', name: 'the Ring', ring: true },
  { id: 'plaza', name: 'Founders\' Plaza', street: [-0.5, 0] },
];
export const PAD = 0.0195;

// --------------------------------------------------------------------- lanes

/**
 * The lanes: each a loop round some blocks, at a height of its own, so that
 * none ever meets another. `box` in blocks (left, right, back, front), `off`
 * how far beside the middle of the avenue, `way` 1 clockwise from above.
 */
const LANES = [
  { box: [-3, 3, -2.5, 2.5], y: 0.082, off: 0.022, way: 1, speed: 0.085, gap: 0.085 },
  { box: [-3, 3, -2.5, 2.5], y: 0.132, off: 0.036, way: -1, speed: 0.1, gap: 0.1 },
  { box: [-2, 1, -1.5, 1.5], y: 0.118, off: 0.006, way: 1, speed: 0.075, gap: 0.075 },
  { box: [1, 2, -2.5, 1.5], y: 0.152, off: 0.004, way: 1, speed: 0.07, gap: 0.085 },
  { box: [-1, 3, -0.5, 2.5], y: 0.196, off: 0, way: -1, speed: 0.08, gap: 0.09 },
  { box: [0, 1, -1.5, 0.5], y: 0.232, off: 0.002, way: -1, speed: 0.07, gap: 0.1 },
  { box: [-3, 0, -2.5, 0.5], y: 0.268, off: 0, way: 1, speed: 0.085, gap: 0.11 },
  { box: [-2, 2, -1.5, 1.5], y: 0.306, off: 0, way: -1, speed: 0.095, gap: 0.12 },
  { box: [-1, 1, -2.5, 1.5], y: 0.386, off: 0, way: 1, speed: 0.1, gap: 0.14 },
  { box: [-3, 3, -2.5, 2.5], y: 0.43, off: 0.01, way: -1, speed: 0.13, gap: 0.26 },
  { box: [-2, 3, -2.5, 0.5], y: 0.5, off: 0, way: 1, speed: 0.12, gap: 0.24 },
];

/** The monorail's track, low over the avenues, on posts. */
const RAIL = { box: [-2, 2, -1.5, 1.5], y: 0.05, off: 0, way: 1, speed: 0.09, gap: 0, level: true };

/** A lane as places every few millimetres, by how far along. */
export class Lane {
  constructor(spec, index) {
    Object.assign(this, spec);
    this.index = index;
    const [l, r, b, f] = spec.box;
    const e = spec.off / BLOCK;
    const [x0, x1, z0, z1] = [l - e, r + e, b - e, f + e];
    const round = Math.min(0.34, (x1 - x0) / 2.2, (z1 - z0) / 2.2);
    const line = [];
    const corner = (cx, cz, from) => { for (let k = 0; k <= 14; k += 1) { const a = from + (k / 14) * (Math.PI / 2); line.push([cx + Math.sin(a) * round, cz - Math.cos(a) * round]); } };
    const run = (ax, az, bx, bz) => { const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 12)); for (let k = 1; k < steps; k += 1) line.push([lerp(ax, bx, k / steps), lerp(az, bz, k / steps)]); };
    run(x0 + round, z0, x1 - round, z0); corner(x1 - round, z0 + round, 0);
    run(x1, z0 + round, x1, z1 - round); corner(x1 - round, z1 - round, Math.PI / 2);
    run(x1 - round, z1, x0 + round, z1); corner(x0 + round, z1 - round, Math.PI);
    run(x0, z1 - round, x0, z0 + round); corner(x0 + round, z0 + round, Math.PI * 1.5);
    if (spec.way < 0) line.reverse();
    const at = line.map(([u, v]) => street(u, v));
    at.push(at[0]);
    this.points = at;
    this.far = [0];
    for (let k = 1; k < at.length; k += 1) this.far.push(this.far[k - 1] + Math.hypot(at[k][0] - at[k - 1][0], at[k][1] - at[k - 1][1]));
    this.long = this.far[this.far.length - 1];
  }

  /** The place `s` metres along it, and the way it runs there. */
  at(s) {
    const t = ((s % this.long) + this.long) % this.long;
    let [low, high] = [0, this.far.length - 1];
    while (high - low > 1) { const middle = (low + high) >> 1; if (this.far[middle] <= t) low = middle; else high = middle; }
    const [a, b] = [this.points[low], this.points[high]];
    const part = (t - this.far[low]) / Math.max(1e-9, this.far[high] - this.far[low]);
    return { x: lerp(a[0], b[0], part), y: this.y + (this.level ? 0 : 0.004) * Math.sin((t / this.long) * Math.PI * 6 + this.index), z: lerp(a[1], b[1], part), way: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }

  /** How far along it a place is nearest to. */
  nearest(x, z) {
    let best = [Infinity, 0];
    for (let k = 0; k < this.points.length - 1; k += 1) {
      const [a, b] = [this.points[k], this.points[k + 1]];
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1));
      const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
      if (d < best[0]) best = [d, this.far[k] + t * (this.far[k + 1] - this.far[k])];
    }
    return best[1];
  }
}

// ----------------------------------------------------------------- the whole

/** The city's plan: `towers`, `ring`, `bridges`, `pads`, `lanes`, and how far any place in the air is from something solid. */
export class Plan {
  constructor() {
    this.towers = TOWERS.map((spec, index) => new Tower(spec, index));
    this.byId = Object.fromEntries(this.towers.map((tower) => [tower.id, tower]));
    const [x, z] = street(RING.u, RING.v);
    // It faces along the avenue it stands over.
    const [p, q] = [street(RING.u, RING.v - 0.05), street(RING.u, RING.v + 0.05)];
    this.ring = { ...RING, index: this.towers.length, x, z, turn: Math.atan2(q[0] - p[0], q[1] - p[1]), y: CITY.ground + RING.r + RING.thick + 0.006, floors: 34 };
    const [w, e] = [this.byId['reed-west'], this.byId['reed-east']];
    this.bridges = BRIDGES.map((spec) => {
      const way = Math.atan2(e.x - w.x, e.z - w.z);
      const [ra, rb] = [w.radius(way - w.turn, (spec.y - CITY.ground) / w.h), e.radius(way + Math.PI - e.turn, (spec.y - CITY.ground) / e.h)];
      const apart = Math.hypot(e.x - w.x, e.z - w.z);
      const [from, to] = [ra - 0.003, apart - rb + 0.003];
      const middle = (from + to) / 2;
      return { ...spec, x: w.x + Math.sin(way) * middle, z: w.z + Math.cos(way) * middle, long: to - from, turn: way };
    });
    this.pads = PADS.map((spec, index) => this.pad(spec, index));
    this.padBy = Object.fromEntries(this.pads.map((pad) => [pad.id, pad]));
    this.lanes = LANES.map((spec, index) => new Lane(spec, index));
    this.rail = new Lane(RAIL, LANES.length);
  }

  pad(spec, index) {
    const base = { ...spec, index, r: PAD };
    if (spec.on) { const tower = this.byId[spec.on]; return { ...base, x: tower.x, y: tower.top + 0.0055, z: tower.z, tower }; }
    if (spec.shelf) {
      const tower = this.byId[spec.shelf];
      // Turned towards the person, wherever the tower itself has turned to.
      const [x, , z] = tower.onGlass(spec.way - tower.turn, spec.y, PAD + 0.003);
      return { ...base, x, y: spec.y, z, tower, way: spec.way };
    }
    if (spec.ring) { const { ring } = this; return { ...base, x: ring.x, y: ring.y + ring.r + ring.thick + 0.0045, z: ring.z, tower: ring }; }
    if (spec.bridge !== undefined) { const bridge = this.bridges[spec.bridge]; return { ...base, x: bridge.x, y: bridge.y + bridge.thick / 2 + 0.0055, z: bridge.z, tower: this.byId['reed-west'] }; }
    const [x, z] = street(...spec.street);
    return { ...base, x, y: CITY.ground + 0.0055, z, tower: null };
  }

  /** The Ring's own distance: a tube, wider than it is thick, standing on its foot. */
  ringApart(x, y, z) {
    const { ring } = this;
    const [c, s] = [Math.cos(ring.turn), Math.sin(ring.turn)];
    const [dx, dz] = [x - ring.x, z - ring.z];
    const across = dx * c - dz * s;
    const along = dx * s + dz * c;
    const up = y - ring.y;
    const off = Math.abs(Math.hypot(across, up) - ring.r) - ring.thick * 0.72;
    const deep = Math.abs(along) - ring.wide * 0.72;
    const tube = Math.min(Math.max(off, deep), 0) + Math.hypot(Math.max(off, 0), Math.max(deep, 0)) - ring.thick * 0.28;
    const foot = [Math.abs(across) - 0.045, y - (CITY.ground + 0.022), Math.abs(along) - 0.026];
    return Math.min(tube, Math.min(Math.max(...foot), 0) + Math.hypot(...foot.map((v) => Math.max(v, 0))));
  }

  /** How far a place is from anything solid, and which tower that is. `pads` false: without the landing pads. */
  apart(x, y, z, { pads = true } = {}) {
    let least = y - CITY.ground;
    let what = null;
    for (const tower of this.towers) { const d = tower.apart(x, y, z); if (d < least) { least = d; what = tower; } }
    const ring = this.ringApart(x, y, z);
    if (ring < least) { least = ring; what = this.ring; }
    for (const bridge of this.bridges) {
      const [c, s] = [Math.cos(bridge.turn), Math.sin(bridge.turn)];
      const [dx, dz] = [x - bridge.x, z - bridge.z];
      const d = [Math.abs(dx * c - dz * s) - bridge.wide / 2, Math.abs(y - bridge.y) - bridge.thick / 2, Math.abs(dx * s + dz * c) - bridge.long / 2];
      const off = Math.min(Math.max(...d), 0) + Math.hypot(...d.map((v) => Math.max(v, 0)));
      if (off < least) { least = off; what = bridge; }
    }
    if (pads) {
      for (const pad of this.pads) {
        const side = Math.hypot(x - pad.x, z - pad.z) - pad.r;
        const up = Math.abs(y - pad.y + 0.0015) - 0.0015;
        const off = Math.min(Math.max(side, up), 0) + Math.hypot(Math.max(side, 0), Math.max(up, 0));
        if (off < least) { least = off; what = pad; }
      }
    }
    return { d: least, what };
  }

  /** The way out from what is nearest. */
  away(x, y, z, options) {
    const e = 0.0008;
    const d = (a, b, c) => this.apart(a, b, c, options).d;
    const n = [d(x + e, y, z) - d(x - e, y, z), d(x, y + e, z) - d(x, y - e, z), d(x, y, z + e) - d(x, y, z - e)];
    const long = Math.hypot(...n) || 1;
    return n.map((v) => v / long);
  }

  /** The first thing a line meets: `{ at, far, what }`, or null. */
  along(origin, direction, { most = 6, pads = true } = {}) {
    // From where it enters the city's box.
    const low = [-CITY.reach[0], 0, -CITY.reach[1]];
    const high = [CITY.reach[0], CITY.ceiling, CITY.reach[1]];
    let [t, end] = [0, most];
    for (let k = 0; k < 3; k += 1) {
      if (Math.abs(direction[k]) < 1e-9) { if (origin[k] < low[k] || origin[k] > high[k]) return null; continue; }
      const [a, b] = [(low[k] - origin[k]) / direction[k], (high[k] - origin[k]) / direction[k]];
      t = Math.max(t, Math.min(a, b));
      end = Math.min(end, Math.max(a, b));
    }
    if (t > end) return null;
    for (let k = 0; k < 220 && t < end; k += 1) {
      const at = origin.map((v, i) => v + direction[i] * t);
      const { d, what } = this.apart(...at, { pads });
      if (d < 0.0008) return Math.abs(at[0]) < CITY.x + 0.02 && Math.abs(at[2]) < CITY.z + 0.02 ? { at, far: t, what } : null;
      t += Math.max(0.0008, d * 0.9);
    }
    return null;
  }
}

// ------------------------------------------------------- the way between towers

/** The way from one place in the air to another, clear of the towers: a coarse grid searched (A*), then pulled straight. */
export class Ways {
  constructor(plan, { cell = 0.03, room = 0.0165 } = {}) {
    this.plan = plan;
    this.cell = cell;
    this.room = room;
    this.low = [-0.6, 0.05, -0.53];
    this.n = [Math.round(1.2 / cell) + 1, Math.round(0.72 / cell) + 1, Math.round(1.06 / cell) + 1];
    const [nx, ny, nz] = this.n;
    this.free = new Uint8Array(nx * ny * nz);
    for (let k = 0; k < nz; k += 1) for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) if (plan.apart(...this.place(i, j, k)).d > room) this.free[this.of(i, j, k)] = 1;
    this.cost = new Float32Array(this.free.length);
    this.from = new Int32Array(this.free.length);
  }

  of(i, j, k) { return (k * this.n[1] + j) * this.n[0] + i; }
  place(i, j, k) { return [this.low[0] + i * this.cell, this.low[1] + j * this.cell, this.low[2] + k * this.cell]; }

  /** The free cell nearest a place, looking a little way round it (up first: a pad is left upwards). */
  near(at) {
    const [i, j, k] = at.map((v, a) => clamp(Math.round((v - this.low[a]) / this.cell), 0, this.n[a] - 1));
    let best = null;
    for (let r = 0; r <= 4 && !best; r += 1) {
      for (let c = -r; c <= r; c += 1) for (let b = -r; b <= r; b += 1) for (let a = -r; a <= r; a += 1) {
        if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== r) continue;
        const [x, y, z] = [i + a, j + b, k + c];
        if (x < 0 || y < 0 || z < 0 || x >= this.n[0] || y >= this.n[1] || z >= this.n[2] || !this.free[this.of(x, y, z)]) continue;
        const p = this.place(x, y, z);
        const off = Math.hypot(p[0] - at[0], (p[1] - at[1]) * (p[1] < at[1] ? 3 : 0.7), p[2] - at[2]);
        if (!best || off < best.off) best = { off, i: x, j: y, k: z };
      }
    }
    return best;
  }

  /** Whether the straight line between two places keeps clear of the towers. */
  clear(a, b, room = this.room * 0.85) {
    const far = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let s = 0; s < far;) {
      const t = s / far;
      const { d } = this.plan.apart(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
      if (d < room) return false;
      s += Math.max(0.004, d - room * 0.6);
    }
    return true;
  }

  /** The way as places, both ends among them; null where there is none. */
  between(from, to) {
    const [a, b] = [this.near(from), this.near(to)];
    if (!a || !b) return null;
    const [nx, ny, nz] = this.n;
    const { free, cost } = this;
    const start = this.of(a.i, a.j, a.k);
    const goal = this.of(b.i, b.j, b.k);
    cost.fill(Infinity);
    cost[start] = 0;
    this.from[start] = -1;
    const heap = [[0, start]];
    const push = (item) => { let at = heap.push(item) - 1; while (at) { const up = (at - 1) >> 1; if (heap[up][0] <= heap[at][0]) break; [heap[up], heap[at]] = [heap[at], heap[up]]; at = up; } };
    const pop = () => { const first = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let at = 0; for (;;) { const l = at * 2 + 1; if (l >= heap.length) break; const r = l + 1; const next = r < heap.length && heap[r][0] < heap[l][0] ? r : l; if (heap[at][0] <= heap[next][0]) break; [heap[at], heap[next]] = [heap[next], heap[at]]; at = next; } } return first; };
    let found = false;
    while (heap.length) {
      const [f, at] = pop();
      if (at === goal) { found = true; break; }
      const i = at % nx;
      const j = Math.floor(at / nx) % ny;
      const k = Math.floor(at / (nx * ny));
      if (f > cost[at] + Math.hypot(i - b.i, j - b.j, k - b.k) + 1e-3) continue;
      for (let c = -1; c <= 1; c += 1) for (let d = -1; d <= 1; d += 1) for (let e = -1; e <= 1; e += 1) {
        if (!(c || d || e)) continue;
        const [x, y, z] = [i + e, j + d, k + c];
        if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
        const next = this.of(x, y, z);
        if (!free[next]) continue;
        const g = cost[at] + Math.hypot(c, d * 1.15, e);
        if (g >= cost[next] - 1e-4) continue;
        cost[next] = g;
        this.from[next] = at;
        push([g + Math.hypot(x - b.i, y - b.j, z - b.k), next]);
      }
    }
    if (!found) return null;
    const cells = [];
    for (let at = goal; at >= 0; at = this.from[at]) cells.push(this.place(at % nx, Math.floor(at / nx) % ny, Math.floor(at / (nx * ny))));
    cells.reverse();
    const way = [from, ...cells, to];
    // Pulled straight: from each place on to the furthest one seen from it.
    const kept = [from];
    let at = 0;
    while (at < way.length - 1) {
      let next = at + 1;
      for (let far = Math.min(way.length - 1, at + 26); far > at + 1; far -= 1) if (this.clear(way[at], way[far])) { next = far; break; }
      kept.push(way[next]);
      at = next;
    }
    return kept;
  }
}

/** Places every `step` metres along a line of places, with the way it runs. */
export function every(line, step, most = 200) {
  const out = [];
  let left = step;
  for (let i = 0; i < line.length - 1 && out.length < most; i += 1) {
    const [a, b] = [line[i], line[i + 1]];
    const far = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    while (left <= far && out.length < most) { const t = left / far; out.push({ at: [0, 1, 2].map((k) => lerp(a[k], b[k], t)), way: [0, 1, 2].map((k) => (b[k] - a[k]) / far) }); left += step; }
    left -= far;
  }
  return out;
}

export const lengthOf = (line) => line.slice(1).reduce((sum, b, i) => sum + Math.hypot(b[0] - line[i][0], b[1] - line[i][1], b[2] - line[i][2]), 0);
