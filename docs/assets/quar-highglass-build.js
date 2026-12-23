/**
 * The shapes Highglass is made of, from its plan: towers of glass, their
 * roofs, crowns and gardens, the Ring, skybridges, pads, streets, the
 * monorail, the cars, the people, the signs, and what is inside a tower.
 * Numbers only (no Three.js): each shape is gathered in a `Soup`, and the
 * drawing (quar-highglass.js) makes meshes of them and paints them.
 *
 * What the four numbers of a corner (`extra`) say is noted at each part; the
 * first is the tower it belongs to wherever it can be opened, else -1.
 */
import { Soup, light, unit } from './quar-soup.js?v=7d02315182';
import { BAY, BLOCK, CITY, FLOOR, PAD, seeded, street } from './quar-highglass-plan.js?v=7d02315182';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const G = CITY.ground;

/** What goes on inside, as a number for the paint. */
export const USE = { office: 0, flats: 1, hotel: 2, farm: 3, water: 4, books: 5, cars: 6, hall: 7 };

const CONCRETE = light(0xb9bcc6);
const DARK = light(0x2a2e3c);
const GOLD = light(0xe2b45a);
const WHITE = light(0xf2f3f8);

const scaled = (c, k) => c.map((v) => v * k);

// -------------------------------------------------------------------- towers

/**
 * A tower: its `glass` (uv in bays and storeys; extra: tower, use, seed, its
 * frames' colour packed in one number), `stone` (roofs, ledges, balconies,
 * fins; extra: tower, what it is, ...), where its trees stand and where its
 * red lamps blink.
 */
export function buildTower(plan, tower) {
  const glass = new Soup();
  const stone = new Soup();
  const trees = [];
  const lamps = [];
  const rand = seeded(tower.index * 31 + 5);
  const seed = Math.floor(rand() * 900) + 1;
  const tint = light(tower.tint);
  const frame = light(tower.frame);
  const segments = tower.sides ? tower.sides * 16 : 48;
  const extra = [tower.index, USE[tower.use], seed, tower.frame];
  const has = plan.pads.find((pad) => pad.on === tower.id);

  // How far round each step is, measured once a third of the way up.
  const arc = [0];
  for (let i = 1; i <= segments; i += 1) {
    const [a, b] = [i - 1, i].map((k) => { const angle = (k / segments) * Math.PI * 2; const r = tower.radius(angle, 0); return [Math.sin(angle) * r, Math.cos(angle) * r]; });
    arc.push(arc[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const place = (i, t, tier, out = 0, twist = true) => {
    const angle = (i / segments) * Math.PI * 2 + (twist ? tower.shape.twist * t : 0);
    const r = Math.max(0.0005, tower.radius(angle, t, tier) + out);
    const way = angle + tower.turn;
    return [tower.x + Math.sin(way) * r, tower.z + Math.cos(way) * r];
  };
  const ring = (y, t, tier, out = 0) => Array.from({ length: segments + 1 }, (_, i) => { const [x, z] = place(i, t, tier, out); return [x, y, z]; });

  let from = 0;
  tower.tiers.forEach((tier, k) => {
    const tall = (tier.to - from) * tower.h;
    const curved = Boolean(tower.twist || tower.as);
    const rows = curved ? Math.max(2, Math.ceil(tall / (tower.as === 'dome' ? 0.004 : 0.012))) : 1;
    const bays = Math.max(6, Math.round((arc[segments] / BAY) * tier.scale));
    const sheet = Array.from({ length: rows + 1 }, (_, j) => { const t = lerp(from, tier.to, j / rows); return ring(G + t * tower.h, t, tier); });
    glass.sheet(sheet, { colour: tint, extra, uv: (i, j) => [(arc[i] / arc[segments]) * bays, (lerp(from, tier.to, j / rows) * tower.h) / FLOOR] });

    // The edge it ends in, and the roof within or the ledge to the next part.
    const y = G + tier.to * tower.h;
    const t = tier.to;
    const lip = 0.0021;
    const next = tower.tiers[k + 1];
    const wall = { colour: frame, extra: [tower.index, 0, 0, 0] };
    stone.sheet([ring(y - 0.0012, t, tier, 0.0007), ring(y + lip, t, tier, 0.0007)], wall);
    stone.sheet([ring(y + lip, t, tier, 0.0007), ring(y + lip, t, tier, -0.0009)], wall);
    stone.sheet([ring(y + lip, t, tier, -0.0009), ring(y, t, tier, -0.0009)], wall);
    const garden = tower.green || (tower.as === 'steps' && k % 2 === 0) || (tower.use === 'farm');
    const floor = { colour: garden ? light(0x5f8f4e) : CONCRETE, extra: [tower.index, garden ? 2 : 1, 0, 0] };
    const inner = next ? ring(y, t, next, -0.001) : Array.from({ length: segments + 1 }, () => [tower.x, y, tower.z]);
    stone.sheet([ring(y, t, tier, -0.0009), inner], floor);
    if (garden) {
      const count = next ? 14 : 8;
      for (let n = 0; n < count; n += 1) {
        const i = ((n + 0.3 * rand()) / count) * segments;
        const a = place(i, t, tier, -0.0042);
        const b = next ? place(i, t, next, 0.003) : place(i, t, tier, -0.02);
        const m = 0.25 + 0.5 * rand();
        const at = [lerp(a[0], b[0], m), y, lerp(a[1], b[1], m)];
        if (!has || Math.hypot(at[0] - has.x, at[2] - has.z) > PAD + 0.002) trees.push({ at, size: 0.0075 + 0.005 * rand() });
      }
    }
    from = tier.to;
  });

  const top = tower.top;
  const extraOf = [tower.index, 0, 0, 0];
  // Balconies: a slab at every other storey.
  if (['sail', 'marlow', 'finch', 'halyard'].includes(tower.id)) {
    const sides = 40;
    for (let j = 2; j < tower.floors - 1; j += 2) {
      const y = G + j * FLOOR;
      const t = (y - G) / tower.h;
      const slab = (out, dy) => Array.from({ length: sides + 1 }, (_, i) => { const [x, z] = place((i / sides) * segments, t, null, out); return [x, y + dy, z]; });
      const style = { colour: scaled(frame, 0.92), extra: extraOf };
      stone.sheet([slab(-0.0004, -0.0007), slab(0.0021, -0.0007)], { ...style, flip: false });
      stone.sheet([slab(0.0021, -0.0007), slab(0.0021, 0.0012)], style);
      stone.sheet([slab(0.0021, 0.0012), slab(0.0017, 0.0012)], style);
      stone.sheet([slab(0.0021, 0.0002), slab(-0.0004, 0.0002)], style);
    }
  }
  // Fins from foot to top.
  if (['needle', 'arden', 'lumen'].includes(tower.id)) {
    const count = tower.sides ? tower.sides : 16;
    for (let n = 0; n < count; n += 1) {
      const i = (n / count) * segments;
      const steps = tower.as ? 14 : 1;
      for (let j = 0; j < steps; j += 1) {
        const [t0, t1] = [j / steps, (j + 1) / steps];
        const [a, b] = [place(i, t0, null, 0.0009), place(i, t1, null, 0.0009)];
        stone.bar([a[0], G + t0 * tower.h, a[1]], [b[0], G + t1 * tower.h + (j === steps - 1 ? 0.006 : 0), b[1]], tower.sides ? 0.0014 : 0.0009, { colour: tower.id === 'needle' ? GOLD : frame, extra: extraOf, sides: 4 });
      }
    }
  }
  // The Lantern's lattice.
  if (tower.id === 'lantern') {
    for (const way of [1, -1]) for (let n = 0; n < 14; n += 1) {
      let last = null;
      for (let j = 0; j <= 12; j += 1) {
        const t = j / 12;
        const [x, z] = place((n / 14) * segments + way * t * segments * 0.17, t, null, 0.0011);
        const at = [x, G + t * tower.h, z];
        if (last) stone.bar(last, at, 0.00085, { colour: WHITE, extra: extraOf, sides: 4 });
        last = at;
      }
    }
  }
  // Highglass: gold along its three corners, which go on past the roof to a crown and a spire.
  if (tower.id === 'highglass') {
    const corners = [];
    for (let n = 0; n < 3; n += 1) {
      let last = null;
      for (let j = 0; j <= 56; j += 1) {
        const t = j / 56;
        const [x, z] = place((n / 3) * segments, t, null, 0.0007);
        const at = [x, G + t * tower.h, z];
        if (last) stone.bar(last, at, 0.0013, { colour: GOLD, extra: extraOf, sides: 5 });
        last = at;
      }
      corners.push(last);
    }
    const tip = [tower.x, top + 0.046, tower.z];
    for (const corner of corners) {
      let last = corner;
      for (let j = 1; j <= 8; j += 1) { const t = j / 8; const at = [lerp(corner[0], tip[0], t ** 1.7), lerp(corner[1], tip[1], t), lerp(corner[2], tip[2], t ** 1.7)]; stone.bar(last, at, 0.0013 - 0.0005 * t, { colour: GOLD, extra: extraOf, sides: 5 }); last = at; }
    }
    stone.lathe([tower.x, top, tower.z], [[0.006, 0], [0.0065, 0.012], [0.0045, 0.02], [0.0009, 0.03], [0.0006, 0.09], [0, 0.092]], 10, { colour: WHITE, extra: [tower.index, 4, 0, 0] });
    lamps.push([tower.x, top + 0.093, tower.z]);
  } else if (!has) {
    // Machines on the roof, and a mast on the tall ones.
    if (tower.h > 0.26) {
      const narrow = tower.radius(0, 1) * 0.42;
      stone.lathe([tower.x, top, tower.z], [[narrow, 0], [narrow, 0.0055], [narrow * 0.9, 0.0062], [0, 0.0062]], 16, { colour: scaled(CONCRETE, 0.8), extra: [tower.index, 0, 0, 0] });
      const tall = 0.018 + tower.h * 0.07;
      stone.bar([tower.x, top + 0.005, tower.z], [tower.x, top + tall, tower.z], 0.0008, { colour: WHITE, extra: extraOf, sides: 5, thin: 0.0003 });
      lamps.push([tower.x, top + tall, tower.z]);
      for (const k of [0, 1, 2]) { const a = k * 2.1 + rand(); stone.box([tower.x + Math.sin(a) * narrow * 1.6, top + 0.0016, tower.z + Math.cos(a) * narrow * 1.6], [0.0052, 0.0034, 0.0038], a, { colour: scaled(CONCRETE, 0.66), extra: extraOf }); }
    }
  }
  return { glass, stone, trees, lamps, extra };
}

/** The Ring: a tube of glass, wider than it is thick, on a foot of stone. */
export function buildRing(plan) {
  const { ring } = plan;
  const glass = new Soup();
  const stone = new Soup();
  const [c, s] = [Math.cos(ring.turn), Math.sin(ring.turn)];
  const out = (across, up, along) => [ring.x + across * c + along * s, ring.y + up, ring.z - across * s + along * c];
  const [around, across] = [96, 26];
  const n = 3.4;
  const bays = Math.round((Math.PI * 2 * ring.r) / BAY);
  const girth = 4 * (ring.thick + ring.wide) * 0.86;
  const deep = Math.round(girth / FLOOR);
  const rows = Array.from({ length: across + 1 }, (_, j) => {
    const b = (j / across) * Math.PI * 2;
    const k = (Math.abs(Math.cos(b)) ** n + Math.abs(Math.sin(b)) ** n) ** (-1 / n);
    const [far, side] = [ring.r + ring.thick * Math.cos(b) * k, ring.wide * Math.sin(b) * k];
    return Array.from({ length: around + 1 }, (_, i) => { const a = (i / around) * Math.PI * 2; return out(Math.sin(a) * far, -Math.cos(a) * far, side); });
  });
  glass.sheet(rows, { colour: light(ring.tint), extra: [ring.index, USE.hotel, 77, ring.frame], uv: (i, j) => [(i / around) * bays, (j / across) * deep] });
  // White bands at its four corners, and its foot.
  for (const [k, side] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    let last = null;
    for (let i = 0; i <= around; i += 2) { const a = (i / around) * Math.PI * 2; const far = ring.r + ring.thick * 0.84 * k; const at = out(Math.sin(a) * far, -Math.cos(a) * far, ring.wide * 0.84 * side); if (last) stone.bar(last, at, 0.0015, { colour: WHITE, extra: [ring.index, 0, 0, 0], sides: 5 }); last = at; }
  }
  stone.box([ring.x, G + 0.011, ring.z], [0.09, 0.022, 0.052], ring.turn, { colour: scaled(CONCRETE, 0.8), extra: [-1, 0, 0, 0], skip: ['bottom'] });
  return { glass, stone, trees: [], lamps: [], extra: [ring.index, USE.hotel, 77, ring.frame] };
}

/** The skybridges between the Reeds: a tube of glass each. */
export function buildBridges(plan, { glass, stone }) {
  for (const bridge of plan.bridges) {
    const at = (across, up, along) => [bridge.x + across * Math.cos(bridge.turn) + along * Math.sin(bridge.turn), bridge.y + up, bridge.z - across * Math.sin(bridge.turn) + along * Math.cos(bridge.turn)];
    const [w, h, l] = [bridge.wide / 2, bridge.thick / 2, bridge.long / 2];
    const extra = [-1, USE.hotel, 41, 0xf2f6ff];
    const colour = light(0x6fa8b0);
    const bays = Math.round(bridge.long / BAY);
    for (const side of [1, -1]) glass.quad(at(side * w, -h, side * l), at(side * w, -h, -side * l), at(side * w, h, -side * l), at(side * w, h, side * l), { colour, extra, uv: [[0, 0], [bays, 0], [bays, 1], [0, 1]] });
    stone.box([bridge.x, bridge.y + h + 0.0004, bridge.z], [bridge.wide + 0.001, 0.0012, bridge.long], bridge.turn, { colour: WHITE, extra: [-1, 0, 0, 0] });
    stone.box([bridge.x, bridge.y - h - 0.0004, bridge.z], [bridge.wide + 0.001, 0.0012, bridge.long], bridge.turn, { colour: WHITE, extra: [-1, 0, 0, 0] });
  }
}

// ---------------------------------------------------------------------- pads

/** The landing pads (uv from the middle, 1 at the rim; extra: -1, what it is, its number) and what holds up those out over the street. */
export function buildPads(plan, { pads, stone }) {
  for (const pad of plan.pads) {
    const r = pad.r;
    const at = [pad.x, pad.y, pad.z];
    const sides = 36;
    const disc = [1, 0.5, 0].map((k) => Array.from({ length: sides + 1 }, (_, i) => { const a = (i / sides) * Math.PI * 2; return [at[0] + Math.sin(a) * r * Math.max(k, 0.0001), at[1], at[2] + Math.cos(a) * r * Math.max(k, 0.0001)]; }));
    pads.sheet(disc, { colour: light(0x3a3f52), extra: [-1, 1, pad.index, 0], uv: (i, j) => { const a = (i / sides) * Math.PI * 2; const k = [1, 0.5, 0][j]; return [Math.sin(a) * k, Math.cos(a) * k]; } });
    pads.lathe([at[0], at[1] - 0.0026, at[2]], [[r * 0.86, 0], [r, 0.0008], [r, 0.0026]], sides, { colour: WHITE, extra: [-1, 2, pad.index, 0] });
    if (pad.shelf || pad.bridge !== undefined) pads.lathe([at[0], at[1] - 0.0027, at[2]], [[0.0001, 0], [r * 0.86, 0.0002]], sides, { colour: scaled(DARK, 1.4), extra: [-1, 3, pad.index, 0] });
    if (pad.shelf) {
      // Two struts back to the tower.
      const { tower } = pad;
      const way = Math.atan2(pad.x - tower.x, pad.z - tower.z);
      for (const k of [-0.32, 0.32]) {
        const [x, y, z] = tower.onGlass(way + k - tower.turn, pad.y - 0.021, -0.001);
        stone.bar([x, y, z], [pad.x - Math.sin(way) * r * 0.1 + Math.cos(way) * k * r, pad.y - 0.0022, pad.z - Math.cos(way) * r * 0.1 - Math.sin(way) * k * r], 0.0012, { colour: WHITE, extra: [-1, 0, 0, 0], sides: 6 });
      }
    } else if (pad.on || pad.ring) stone.lathe([at[0], at[1] - 0.0062, at[2]], [[r * 0.5, 0], [r * 0.5, 0.004]], 18, { colour: scaled(CONCRETE, 0.7), extra: [-1, 0, 0, 0] });
  }
}

// ------------------------------------------------------------------- streets

/** The way back from metres to the street grid. */
export function blockAt(x, z) {
  let [u, v] = [x / BLOCK, z / BLOCK];
  for (let k = 0; k < 8; k += 1) { const at = street(u, v); u += (x - at[0]) / BLOCK; v += (z - at[1]) / BLOCK; }
  return [u, v];
}

/** The ground (uv on the street grid) and the plate's sides. */
export function buildGround({ ground, plate }) {
  const [nx, nz] = [62, 54];
  const rows = Array.from({ length: nz + 1 }, (_, j) => Array.from({ length: nx + 1 }, (_, i) => [lerp(-CITY.x, CITY.x, i / nx), G, lerp(CITY.z, -CITY.z, j / nz)]));
  const at = (i, j) => blockAt(rows[j][i][0], rows[j][i][2]);
  ground.sheet(rows, { colour: [1, 1, 1], extra: [-1, 0, 0, 0], uv: at });
  const [x, z] = [CITY.x, CITY.z];
  const rim = 0.004;
  const edge = [[-x, z], [x, z], [x, -z], [-x, -z]];
  edge.forEach(([ax, az], k) => {
    const [bx, bz] = edge[(k + 1) % 4];
    const long = Math.hypot(bx - ax, bz - az);
    const uv = [[0, 0], [long, 0], [long, G + 0.0015], [0, G + 0.0015]];
    const n = unit([bz - az, 0, ax - bx]);
    const o = (px, pz, y, k2) => [px + n[0] * k2, y, pz + n[2] * k2];
    // Each side reaches round the corner to the next.
    const [ex, ez] = [((bx - ax) / long) * rim, ((bz - az) / long) * rim];
    plate.quad(o(ax - ex, az - ez, 0, rim), o(bx + ex, bz + ez, 0, rim), o(bx + ex, bz + ez, G + 0.0015, rim), o(ax - ex, az - ez, G + 0.0015, rim), { colour: light(0x1d2030), extra: [-1, k === 0 ? 1 : 0, 0, 0], uv });
    plate.quad(o(ax - ex, az - ez, G + 0.0015, rim), o(bx + ex, bz + ez, G + 0.0015, rim), o(bx, bz, G + 0.0015, 0), o(ax, az, G + 0.0015, 0), { colour: light(0x39405a), extra: [-1, 2, 0, 0], uv });
    plate.quad(o(ax, az, G + 0.0015, 0), o(bx, bz, G + 0.0015, 0), o(bx, bz, G, 0), o(ax, az, G, 0), { colour: light(0x2a2f44), extra: [-1, 0, 0, 0], uv });
  });
}

/** Where trees stand along the streets, in the park and on the plaza. */
export function streetTrees(plan) {
  const rand = seeded(9);
  const trees = [];
  const free = (x, z, room = 0.004) => Math.abs(x) < CITY.x - 0.006 && Math.abs(z) < CITY.z - 0.006 && plan.apart(x, G + 0.006, z).d > room;
  const add = (u, v, size, room) => { const [x, z] = street(u, v); if (free(x, z, room)) trees.push({ at: [x, G, z], size }); };
  for (let i = -2; i <= 2; i += 1) for (let k = -13; k <= 13; k += 1) for (const side of [-1, 1]) if ((k + 26) % 5 !== 0) add(i + side * 0.235, k * 0.2, 0.0085 + 0.003 * rand());
  for (let j = -2; j <= 1; j += 1) for (let k = -14; k <= 14; k += 1) if (k % 5 !== 0) for (const side of [-1, 1]) if (rand() < 0.55) add(k * 0.2, j + 0.5 + side * 0.235, 0.0085 + 0.003 * rand());
  // The park, round its pond, and the ring of trees on Founders' Plaza.
  for (let k = 0; k < 60; k += 1) { const [u, v] = [0.5 + (rand() - 0.5) * 0.66, 1 + (rand() - 0.5) * 0.66]; if (Math.hypot((u - 0.52) / 0.2, (v - 1.04) / 0.13) > 1.15) add(u, v, 0.009 + 0.008 * rand(), 0.001); }
  for (let k = 0; k < 12; k += 1) { const a = (k / 12) * Math.PI * 2; add(-0.5 + Math.sin(a) * 0.27, Math.cos(a) * 0.27, 0.0095, 0.001); }
  return trees;
}

/** A tree, one unit high. */
export function buildTree() {
  const soup = new Soup();
  soup.lathe([0, 0, 0], [[0.05, 0], [0.035, 0.4]], 5, { colour: light(0x5a4434), extra: [-1, 0, 0, 0] });
  soup.lathe([0, 0.3, 0], [[0.02, 0], [0.24, 0.1], [0.33, 0.3], [0.24, 0.52], [0.1, 0.66], [0, 0.7]], 7, { colour: [1, 1, 1], extra: [-1, 1, 0, 0] });
  return soup;
}

/** The monorail's beam and posts. */
export function buildRail(plan, { stone }) {
  const { rail } = plan;
  const steps = 220;
  const at = (k, out, up) => { const p = rail.at((k / steps) * rail.long); return [p.x + Math.cos(p.way) * out, p.y + up, p.z - Math.sin(p.way) * out]; };
  const [w, h] = [0.0016, 0.0022];
  const beam = [[w, -h], [w, 0], [-w, 0], [-w, -h], [w, -h]];
  for (let e = 0; e < 4; e += 1) stone.sheet([beam[e], beam[e + 1]].map(([out, up]) => Array.from({ length: steps + 1 }, (_, k) => at(k, out, up - 0.0034))), { colour: scaled(WHITE, 0.8), extra: [-1, 0, 0, 0], flip: true });
  for (let k = 0; k < steps; k += 9) { const p = at(k, 0, -0.0052); if (plan.apart(p[0], p[1] - 0.012, p[2]).d > 0.003) stone.bar([p[0], G, p[2]], p, 0.0012, { colour: scaled(CONCRETE, 0.8), extra: [-1, 0, 0, 0], sides: 6 }); }
}

// ---------------------------------------------------------------------- cars

/**
 * Bodies drawn out along z: `[z, half width, bottom, top, square]` from the
 * tail (-z) to the nose. The paint reads extra.y: 0 its own colour, 1 the
 * car's paint, 2 glass, 3 white lamps, 4 red lamps, 5 the glow it rides on,
 * 6 the taxi sign.
 */
function hull(soup, stations, { colour = [1, 1, 1], kind = 1, sides = 10, upper = 1 } = {}) {
  const rows = stations.map(([z, half, low, high, n = 2.6]) => Array.from({ length: sides + 1 }, (_, k) => {
    const a = (k / sides) * Math.PI * 2;
    const [s, c] = [Math.sin(a), Math.cos(a)];
    const m = (Math.abs(s) ** n + Math.abs(c) ** n) ** (-1 / n);
    const middle = (low + high) / 2;
    const tuck = c > 0 ? 1 - (1 - upper) * c : 1;
    return [s * m * half * tuck, middle + c * m * ((high - low) / 2), z];
  }));
  soup.sheet(rows, { colour, extra: [-1, kind, 0, 0], flip: false });
}

const lampPair = (soup, [x, y, z], size, kind) => { for (const k of [-1, 1]) soup.box([k * x, y, z], size, 0, { colour: kind === 3 ? [1, 1, 1] : [1, 0.12, 0.1], extra: [-1, kind, 0, 0] }); };

/** What a car rides on: a pad at each corner with a glow under it. */
function lifts(soup, x, z, r, y = 0.0009) {
  for (const i of [-1, 1]) for (const k of [-1, 1]) {
    soup.lathe([i * x, y - 0.0005, k * z], [[r, 0], [r * 1.12, 0.0006], [r * 0.9, 0.0013], [0, 0.0014]], 6, { colour: DARK, extra: [-1, 0, 0, 0] });
    soup.lathe([i * x, y - 0.0009, k * z], [[0.0001, 0], [r * 0.82, 0.0002]], 6, { colour: [1, 1, 1], extra: [-1, 5, 0, 0] });
  }
}

/** The five cars, a courier and the monorail's carriage, nose to +z, standing 3.4 mm under their middle. */
export function buildCars() {
  const make = (body) => { const soup = new Soup(); body(soup); return soup; };
  const sign = (soup, y, z) => { soup.box([0, y, z], [0.0042, 0.0014, 0.0016], 0, { colour: [1, 1, 1], extra: [-1, 6, 0, 0] }); };
  const down = (soup) => { for (const piece of [...soup.pieces, soup.now]) for (let k = 1; k < piece.position.length; k += 3) piece.position[k] -= 0.0034; return soup; };
  return {
    cab: down(make((s) => {
      hull(s, [[-0.0084, 0.0012, 0.0021, 0.0034], [-0.008, 0.0029, 0.0014, 0.0042], [-0.0055, 0.0037, 0.0012, 0.0046], [0, 0.0039, 0.0011, 0.0045], [0.0052, 0.0036, 0.0012, 0.0039], [0.0078, 0.0028, 0.0015, 0.0033], [0.0086, 0.0013, 0.0019, 0.0028]]);
      hull(s, [[-0.0062, 0.0014, 0.004, 0.0049], [-0.0045, 0.0029, 0.0038, 0.0068], [-0.001, 0.0031, 0.0038, 0.0073], [0.0022, 0.0029, 0.0037, 0.0067], [0.005, 0.0015, 0.0034, 0.0045]], { kind: 2, colour: [0.05, 0.06, 0.09], upper: 0.72 });
      s.box([0, 0.0033, 0], [0.00795, 0.0008, 0.0092], 0, { colour: light(0x8a5bff), extra: [-1, 0, 0, 0] });
      lifts(s, 0.0031, 0.0054, 0.0016);
      lampPair(s, [0.0019, 0.0027, 0.0081], [0.0014, 0.0007, 0.0007], 3); lampPair(s, [0.002, 0.0034, -0.0079], [0.0015, 0.0006, 0.0006], 4);
      sign(s, 0.008, -0.001);
    })),
    dart: down(make((s) => {
      hull(s, [[-0.0091, 0.0016, 0.0022, 0.0034], [-0.0084, 0.0034, 0.0014, 0.0042, 3], [-0.005, 0.0038, 0.0012, 0.0043], [0.001, 0.0033, 0.0011, 0.0037], [0.006, 0.0022, 0.0012, 0.0029], [0.0092, 0.0005, 0.0017, 0.0021]]);
      hull(s, [[-0.0066, 0.0012, 0.0038, 0.0044], [-0.0042, 0.0022, 0.0035, 0.0057], [-0.001, 0.0024, 0.0033, 0.006], [0.0022, 0.002, 0.003, 0.005], [0.0048, 0.0008, 0.0026, 0.0033]], { kind: 2, colour: [0.04, 0.05, 0.08], upper: 0.7 });
      for (const k of [-1, 1]) { s.quad([k * 0.0024, 0.0042, -0.0086], [k * 0.0024, 0.0042, -0.0058], [k * 0.003, 0.0066, -0.0084], [k * 0.003, 0.0066, -0.0094], { colour: [1, 1, 1], extra: [-1, 1, 0, 0] }); s.quad([k * 0.0024, 0.0042, -0.0058], [k * 0.0024, 0.0042, -0.0086], [k * 0.003, 0.0066, -0.0094], [k * 0.003, 0.0066, -0.0084], { colour: [1, 1, 1], extra: [-1, 1, 0, 0] }); }
      lifts(s, 0.0029, 0.0056, 0.0014);
      lampPair(s, [0.0012, 0.0023, 0.0076], [0.0013, 0.0004, 0.0012], 3); s.box([0, 0.0034, -0.009], [0.0054, 0.0004, 0.0005], 0, { colour: [1, 0.12, 0.1], extra: [-1, 4, 0, 0] });
      sign(s, 0.0066, -0.0014);
    })),
    van: down(make((s) => {
      hull(s, [[-0.0093, 0.0034, 0.0016, 0.0074, 6], [-0.0088, 0.0042, 0.0012, 0.008, 6], [0.002, 0.0042, 0.0012, 0.008, 6], [0.0056, 0.0039, 0.0012, 0.0066, 4], [0.0086, 0.0033, 0.0014, 0.0042, 3], [0.0094, 0.0018, 0.002, 0.0032, 3]]);
      hull(s, [[0.0028, 0.0036, 0.0046, 0.0081, 5], [0.0046, 0.0038, 0.0043, 0.0076, 4], [0.0074, 0.0032, 0.0038, 0.0054, 3]], { kind: 2, colour: [0.05, 0.06, 0.09] });
      s.box([0, 0.0052, -0.0036], [0.0087, 0.0011, 0.0098], 0, { colour: light(0xffc24a), extra: [-1, 0, 0, 0] });
      lifts(s, 0.0036, 0.006, 0.0018);
      lampPair(s, [0.0025, 0.0028, 0.0089], [0.0013, 0.0009, 0.0008], 3); lampPair(s, [0.0033, 0.005, -0.0093], [0.0008, 0.0024, 0.0004], 4);
      sign(s, 0.0087, 0.001);
    })),
    pod: down(make((s) => {
      hull(s, [[-0.0058, 0.0012, 0.0022, 0.0046, 2.2], [-0.0048, 0.0034, 0.0013, 0.0058, 2.2], [-0.0015, 0.0043, 0.001, 0.0062, 2.2], [0.002, 0.0043, 0.001, 0.0056, 2.2], [0.0046, 0.0032, 0.0013, 0.0044, 2.2], [0.0058, 0.0011, 0.0021, 0.0033, 2.2]]);
      hull(s, [[-0.0022, 0.0026, 0.0048, 0.0066, 2.2], [0, 0.0037, 0.004, 0.0075, 2.2], [0.0028, 0.0034, 0.0034, 0.0066, 2.2], [0.0051, 0.0014, 0.0032, 0.0043, 2.2]], { kind: 2, colour: [0.05, 0.06, 0.09] });
      lifts(s, 0.0034, 0.0032, 0.0014);
      lampPair(s, [0.0018, 0.0026, 0.0052], [0.0011, 0.0011, 0.0008], 3); lampPair(s, [0.0018, 0.0038, -0.0053], [0.0011, 0.0011, 0.0006], 4);
      sign(s, 0.0081, -0.0006);
    })),
    coach: down(make((s) => {
      hull(s, [[-0.0156, 0.0034, 0.0018, 0.0072, 5], [-0.015, 0.0042, 0.0012, 0.0082, 5], [0.0112, 0.0042, 0.0012, 0.0082, 5], [0.0146, 0.0037, 0.0014, 0.0066, 4], [0.0157, 0.002, 0.002, 0.0044, 3]]);
      hull(s, [[-0.0146, 0.00425, 0.0046, 0.0074, 8], [0.011, 0.00425, 0.0046, 0.0074, 8], [0.0136, 0.0039, 0.0044, 0.0071, 5], [0.0152, 0.0028, 0.0042, 0.0056, 4]], { kind: 2, colour: [0.05, 0.06, 0.09] });
      for (const z of [-0.009, 0.009]) lifts(s, 0.0037, Math.abs(z), 0.0019);
      lampPair(s, [0.0026, 0.003, 0.0149], [0.0014, 0.0008, 0.0008], 3); lampPair(s, [0.0034, 0.004, -0.0156], [0.0008, 0.0016, 0.0004], 4);
      sign(s, 0.0089, 0.0085);
    })),
    courier: down(make((s) => {
      hull(s, [[-0.0032, 0.0008, 0.0036, 0.0048], [-0.0022, 0.0019, 0.0032, 0.0056], [0.0018, 0.0019, 0.0032, 0.0054], [0.0032, 0.0008, 0.0036, 0.0045]], { kind: 0, colour: WHITE, sides: 10 });
      s.box([0, 0.0016, 0], [0.0036, 0.0031, 0.0036], 0, { colour: light(0xc9935a), extra: [-1, 7, 0, 0] });
      for (const i of [-1, 1]) for (const k of [-1, 1]) { s.bar([i * 0.0012, 0.0045, k * 0.0012], [i * 0.0042, 0.0049, k * 0.0042], 0.0003, { colour: DARK, extra: [-1, 0, 0, 0], sides: 4 }); s.lathe([i * 0.0042, 0.0049, k * 0.0042], [[0.0021, 0], [0.0021, 0.0005], [0.0018, 0.0005]], 10, { colour: light(0x8a5bff), extra: [-1, 0, 0, 0] }); }
      s.box([0, 0.0044, 0.0032], [0.0014, 0.0005, 0.0004], 0, { colour: [1, 1, 1], extra: [-1, 3, 0, 0] });
    })),
    carriage: make((s) => {
      hull(s, [[-0.0118, 0.0026, -0.0012, 0.0052, 4], [-0.011, 0.0035, -0.0018, 0.0062, 4], [0.011, 0.0035, -0.0018, 0.0062, 4], [0.0118, 0.0026, -0.0012, 0.0052, 4]], { kind: 0, colour: WHITE });
      hull(s, [[-0.0106, 0.0036, 0.0016, 0.0046, 8], [0.0106, 0.0036, 0.0016, 0.0046, 8]], { kind: 8, colour: [1, 0.86, 0.6] });
      s.box([0, -0.0004, 0], [0.0073, 0.0007, 0.0222], 0, { colour: light(0x6d3be0), extra: [-1, 0, 0, 0] });
    }),
  };
}

/** The airship: its envelope, fins and gondola; uv on its sides for the name. */
export function buildAirship() {
  const s = new Soup();
  const long = 0.075;
  const rows = Array.from({ length: 25 }, (_, j) => { const t = j / 24; const z = lerp(-long, long, t); const r = 0.021 * Math.max(0.02, (1 - Math.abs(2 * t - 1.06) ** 2.6)) ** 0.62; return Array.from({ length: 25 }, (_, k) => { const a = (k / 24) * Math.PI * 2; return [Math.sin(a) * r, Math.cos(a) * r, z]; }); });
  s.sheet(rows, { colour: WHITE, extra: [-1, 9, 0, 0], uv: (i, j) => [i / 24, j / 24] });
  for (const a of [0, 1, 2, 3]) {
    const way = Math.PI / 4 + (a * Math.PI) / 2;
    const p = (r, z) => [Math.sin(way) * r, Math.cos(way) * r, z];
    const fin = [p(0.01, -0.052), p(0.014, -0.036), p(0.027, -0.058), p(0.027, -0.069)];
    s.quad(...fin, { colour: light(0x8a5bff), extra: [-1, 0, 0, 0] });
    s.quad(...[...fin].reverse(), { colour: light(0x8a5bff), extra: [-1, 0, 0, 0] });
  }
  hull(s, [[-0.014, 0.002, -0.0262, -0.022, 3], [-0.011, 0.0042, -0.0275, -0.0195, 3], [0.012, 0.0042, -0.0275, -0.0195, 3], [0.017, 0.002, -0.025, -0.021, 3]], { kind: 8, colour: [1, 0.86, 0.6] });
  return s;
}

/** Someone, 5.4 mm tall. extra.y: 0 as it is, 1 their coat; extra.x: which limb (1 and 2 legs, 3 an arm, 4 the arm that waves). */
export function buildPerson() {
  const s = new Soup();
  const u = 0.00065;
  for (const k of [-1, 1]) s.bar([k * 0.45 * u, 0, 0], [k * 0.4 * u, 3.9 * u, 0], 0.44 * u, { colour: light(0x2a2c36), extra: [k > 0 ? 1 : 2, 0, 0, 0], sides: 5 });
  s.lathe([0, 3.5 * u, 0], [[1.15 * u, 0], [1.05 * u, 1.6 * u], [1.05 * u, 3.0 * u], [0.3 * u, 3.5 * u]], 8, { colour: [1, 1, 1], extra: [0, 1, 0, 0], squash: 0.7 });
  s.bar([-1.05 * u, 6.3 * u, 0], [-1.3 * u, 3.7 * u, 0.2 * u], 0.3 * u, { colour: [0.86, 0.86, 0.86], extra: [3, 1, 0, 0], sides: 4 });
  s.bar([1.05 * u, 6.3 * u, 0], [1.3 * u, 3.7 * u, 0.2 * u], 0.3 * u, { colour: [0.86, 0.86, 0.86], extra: [4, 1, 0, 0], sides: 4 });
  s.lathe([0, 7 * u, 0], [[0.3 * u, 0], [0.66 * u, 0.4 * u], [0.72 * u, 0.9 * u], [0.5 * u, 1.35 * u], [0, 1.55 * u]], 8, { colour: light(0xd9a27c), extra: [0, 0, 1, 0] });
  s.lathe([0, 7.75 * u, -0.08 * u], [[0.76 * u, 0], [0.72 * u, 0.4 * u], [0.42 * u, 0.82 * u], [0, 0.9 * u]], 8, { colour: light(0x3a2a20), extra: [0, 0, 2, 0] });
  return s;
}

// --------------------------------------------------------------------- signs

/** The words on the signs, each in a cell of the picture they are painted in: eight wide ones, eight tall ones. */
export const WORDS = {
  wide: ['QUAR', 'HIGHGLASS', 'NIGHT MARKET', 'TIDEWELL', 'THE LANTERN', 'NOODLES', 'FLY SLOWLY', 'UPPER BATHS'],
  tall: ['LUMEN', 'HOTEL', 'NOODLES', 'TEA', 'CARS', 'SKY BAR', 'PRISM', 'QUAR'],
};
/** Which sign goes where: `word` in WORDS, on a tower at a turn towards the person and a height; `flag` out from the wall. */
const SIGNS = [
  { wide: 1, on: 'highglass', y: 0.565, way: 0.1, size: 0.05, tone: 0xf3c95c },
  { wide: 0, on: 'cobalt', y: 0.375, way: 0.25, size: 0.056, tone: 0x9a5bff },
  { wide: 2, on: 'market', y: 0.052, way: 0, size: 0.062, tone: 0xff5a4a },
  { wide: 3, on: 'tidewell', y: 0.27, way: -0.2, size: 0.052, tone: 0x35c8ff },
  { wide: 4, on: 'lantern', y: 0.225, way: 0.1, size: 0.05, tone: 0xffb84a },
  { wide: 5, on: 'finch', y: 0.075, way: 0.05, size: 0.05, tone: 0xff4fa0 },
  { wide: 6, on: 'clover', y: 0.106, way: 0, size: 0.05, tone: 0x59e08a },
  { wide: 7, on: 'baths', y: 0.083, way: 0, size: 0.052, tone: 0x46e0e8 },
  { wide: 0, on: 'arden', y: 0.31, way: -0.3, size: 0.05, tone: 0xb98cff },
  { tall: 0, on: 'lumen', y: 0.4, way: 0.55, size: 0.066, tone: 0xb07cff, flag: true },
  { tall: 1, on: 'reed-west', y: 0.3, way: -0.5, size: 0.06, tone: 0xff5f7a, flag: true },
  { tall: 2, on: 'quill', y: 0.1, way: 0.75, size: 0.05, tone: 0xffa23a, flag: true },
  { tall: 3, on: 'marlow', y: 0.21, way: -0.7, size: 0.046, tone: 0x5fe39a, flag: true },
  { tall: 4, on: 'stack', y: 0.16, way: 0.7, size: 0.056, tone: 0xffb45a, flag: true },
  { tall: 5, on: 'needle', y: 0.41, way: 0.6, size: 0.056, tone: 0x4fc3ff, flag: true },
  { tall: 6, on: 'prism', y: 0.12, way: -0.95, size: 0.05, tone: 0x5ff0e0, flag: true },
  { tall: 2, on: 'halyard', y: 0.12, way: -0.75, size: 0.05, tone: 0xff4fa0, flag: true },
  { tall: 7, on: 'orchid', y: 0.2, way: -0.6, size: 0.05, tone: 0x9a5bff, flag: true },
  { screen: 1, on: 'arden', y: 0.2, way: -0.25, size: 0.05, tall: 0.07, tone: 0xffffff },
  { screen: 2, on: 'cobalt', y: 0.22, way: 0.35, size: 0.052, tall: 0.085, tone: 0xffffff },
  { screen: 3, on: 'terrace', y: 0.09, way: 0.2, size: 0.05, tall: 0.05, tone: 0xffffff },
];

/** The signs (uv in the picture; extra: -1, 0 words or which moving picture, a number of its own, 0) and where each glows. */
export function buildSigns(plan, { signs, stone }) {
  const glows = [];
  SIGNS.forEach((sign, k) => {
    const tower = plan.byId[sign.on];
    const tone = light(sign.tone);
    const [ox, oz] = [Math.sin(sign.way), Math.cos(sign.way)];
    // Clear of the glass all across it, however that bends.
    let out = 0;
    const half = sign.flag ? 0 : sign.size / 2;
    const tall = (sign.screen ? sign.tall : sign.size / 4) / 2;
    for (let i = -6; i <= 6; i += 1) for (const dy of [-tall, 0, tall]) for (let a = -0.9; a <= 0.9; a += 0.06) { const [gx, , gz] = tower.onGlass(sign.way + a - tower.turn, sign.flag ? sign.y : sign.y + dy); const [dx, dz] = [gx - tower.x, gz - tower.z]; if (Math.abs(dx * oz - dz * ox) <= half + 0.002) out = Math.max(out, dx * ox + dz * oz); if (sign.flag) break; }
    if (sign.flag) out = tower.radius(sign.way - tower.turn, clamp((sign.y - G) / tower.h));
    const [x, y, z] = [tower.x + ox * (out + (sign.flag ? 0.0006 : 0.0036)), sign.y, tower.z + oz * (out + (sign.flag ? 0.0006 : 0.0036))];
    if (sign.flag) {
      // Out from the wall, read from both sides.
      const [h, w] = [sign.size, sign.size / 4];
      const from = [x, z];
      const to = [x + ox * w, z + oz * w];
      const cell = sign.tall;
      const uv = (flip) => { const [u0, u1] = [cell / 8, (cell + 1) / 8]; const [a, b] = flip ? [u1, u0] : [u0, u1]; return [[a, 0], [b, 0], [b, 0.5], [a, 0.5]]; };
      const e = 0.0008;
      const [nx, nz] = [oz * e, -ox * e];
      for (const side of [1, -1]) {
        const p = (at, yy) => [at[0] + nx * side, yy, at[1] + nz * side];
        const [a, b] = side > 0 ? [to, from] : [from, to];
        signs.quad(p(a, y - h / 2), p(b, y - h / 2), p(b, y + h / 2), p(a, y + h / 2), { colour: tone, extra: [-1, 0, k, 0], uv: uv(false) });
      }
      stone.box([(from[0] + to[0]) / 2, y, (from[1] + to[1]) / 2], [e * 1.7, h * 1.03, w * 1.06], sign.way, { colour: DARK, extra: [-1, 0, 0, 0] });
      glows.push({ at: [(from[0] + to[0]) / 2, y, (from[1] + to[1]) / 2], wide: w * 1.6, high: h * 0.72, tone });
      return;
    }
    const w = sign.size;
    const h = sign.screen ? sign.tall : w / 4;
    const [rx, rz] = [oz, -ox];
    const p = (a, b) => [x + rx * a, y + b, z + rz * a];
    const uv = sign.screen ? [[0, 0], [1, 0], [1, 1], [0, 1]] : (() => { const [i, j] = [sign.wide % 2, Math.floor(sign.wide / 2)]; const [u0, v0] = [i / 2, 1 - (j + 1) / 8]; return [[u0, v0], [u0 + 0.5, v0], [u0 + 0.5, v0 + 0.125], [u0, v0 + 0.125]]; })();
    signs.quad(p(-w / 2, -h / 2), p(w / 2, -h / 2), p(w / 2, h / 2), p(-w / 2, h / 2), { colour: tone, extra: [-1, sign.screen ?? 0, k, 0], uv });
    stone.box([x - ox * 0.0018, y, z - oz * 0.0018], [w * 1.03, h * (sign.screen ? 1.02 : 1.12), 0.0032], sign.way, { colour: DARK, extra: [-1, 0, 0, 0] });
    glows.push({ at: [x + ox * 0.002, y, z + oz * 0.002], wide: w * 0.72, high: h * (sign.screen ? 0.72 : 1.25), tone: sign.screen ? light([0x6fa0ff, 0xff7ab0, 0x7affc0][sign.screen - 1]) : tone });
  });
  return glows;
}

// ------------------------------------------------------------ inside a tower

/**
 * What a tower holds, seen once its glass clears: floors, a core with lifts,
 * furniture by its use, lamps and people. (extra: tower, 0 lit by the day or
 * how brightly it glows itself, 0, 0.) Gives the soup, the people standing
 * about in it, and what moves: `lifts`, `fish`, `cars`.
 */
export function buildInside(plan, tower) {
  const soup = new Soup();
  const people = [];
  const cars = [];
  const lifts = [];
  const fish = [];
  const rand = seeded(tower.index * 77 + 3);
  const glow = (k) => [tower.index, k, 0, 0];
  if (tower.id === 'ring') return ringInside(plan, soup, people, rand);
  const sides = 28;
  const use = tower.use;
  const at = (angle, r, y) => [tower.x + Math.sin(angle + tower.turn) * r, y, tower.z + Math.cos(angle + tower.turn) * r];
  const reach = (angle, t) => tower.radius(angle, t) - 0.0022;
  const slab = { office: 0x8f95a6, flats: 0x9c7a55, hotel: 0x7f5a4c, farm: 0x8fa394, water: 0x5f8494, books: 0x8a5a34, cars: 0x6a6f7a, hall: 0x6a332f }[use];
  const step = use === 'hall' ? 4 : use === 'cars' ? 2 : use === 'farm' ? 1 : 1;
  const core = Math.max(0.0065, tower.radius(0, 1) * (use === 'water' ? 0.62 : 0.3));
  const box = (angle, r, y, size, colour, k = 0, spin = 0) => soup.box([...at(angle, r, y + size[1] / 2)], size, angle + tower.turn + spin, { colour, extra: glow(k), skip: ['bottom'] });
  const pick = (list) => light(list[Math.floor(rand() * list.length)]);

  for (let j = 0; j < tower.floors; j += step) {
    const y = G + j * FLOOR + 0.0002;
    const t = Math.min(1, (j * FLOOR) / tower.h);
    if (y > tower.top - FLOOR * 0.7) break;
    const twist = tower.shape.twist * t;
    const edge = (dy, k = 1) => Array.from({ length: sides + 1 }, (_, i) => { const angle = (i / sides) * Math.PI * 2 + twist; return at(angle, reach(angle, t) * k, y + dy); });
    const inner = Array.from({ length: sides + 1 }, (_, i) => at((i / sides) * Math.PI * 2 + twist, use === 'water' ? core * 1.12 : 0.0002, y));
    soup.sheet([edge(-0.0007), edge(0)], { colour: light(0xc4c8d4), extra: glow(0) });
    soup.sheet([edge(0), inner], { colour: light(slab), extra: glow(0) });
    // Its own ceiling's lamps are under the floor above: a ring of light at the edge of each slab.
    soup.sheet([edge(-0.0011, 0.9), edge(-0.0011, 0.8)], { colour: { farm: [1, 0.35, 0.95], water: [0.35, 0.8, 1], flats: [1, 0.72, 0.42], hotel: [1, 0.68, 0.4], books: [1, 0.74, 0.42], hall: [1, 0.66, 0.34] }[use] ?? [0.95, 0.97, 1], extra: glow(use === 'farm' ? 1.5 : 1.1), flip: true });
    const y1 = y;
    const mid = (angle, k) => lerp(core, reach(angle, t), k);
    if (use === 'office') {
      for (let n = 0; n < 7; n += 1) {
        const a = (n / 7) * Math.PI * 2 + j * 0.37;
        const r = mid(a, 0.62);
        if (j % 6 === 3) { if (n < 2) { box(a * 2, mid(a * 2, 0.55), y1, [0.0095, 0.0022, 0.0045], light(0x7a5638)); for (const k of [-1, 1]) people.push({ at: at(a * 2 + k * 0.28, mid(a * 2, 0.55), y1), way: a * 2 + (k > 0 ? -1.4 : 1.4), sit: 1 }); } else box(a, mid(a, 0.8), y1, [0.003, 0.004, 0.003], light(0x4f8f4a)); continue; }
        box(a, r, y1, [0.0062, 0.002, 0.003], light(0xf0f0f4));
        box(a, r + 0.0004, y1 + 0.002, [0.003, 0.0019, 0.0003], [0.35, 0.65, 1], 0.9);
        if (rand() < 0.62) people.push({ at: at(a, r - 0.003, y1), way: a, sit: 1 });
      }
    } else if (use === 'flats' || use === 'hotel') {
      const rooms = use === 'hotel' ? 7 : 4;
      const tone = pick([0xc46a5a, 0x5a7ac4, 0x6aa06a, 0xc4a05a, 0x9a6ac4]);
      for (let n = 0; n < rooms; n += 1) {
        const a = ((n + 0.5) / rooms) * Math.PI * 2 + twist;
        const wall = (n / rooms) * Math.PI * 2 + twist;
        const [r0, r1] = [core * 0.9, reach(wall, t)];
        soup.box(at(wall, (r0 + r1) / 2, y1 + FLOOR * 0.44), [0.0005, FLOOR * 0.88, r1 - r0], wall + tower.turn, { colour: light(0xf3ece0), extra: glow(0), skip: ['bottom'] });
        box(a - 0.16, mid(a, 0.68), y1, [0.0052, 0.0018, 0.0068], light(0xf4f4f6)); box(a - 0.16, mid(a, 0.6), y1 + 0.0018, [0.0052, 0.0005, 0.0042], tone);
        if (use === 'flats') { box(a + 0.34, mid(a, 0.5), y1, [0.0062, 0.0024, 0.0028], pick([0x6d5a8a, 0x8a5a4a, 0x4a6a8a])); box(a + 0.34, mid(a, 0.84), y1, [0.0022, 0.0042, 0.0022], light(0x4f8f4a)); }
        box(a + 0.1, mid(a, 0.3), y1, [0.0008, 0.0048, 0.0008], [1, 0.75, 0.42], 1.3);
        if (rand() < 0.4) people.push({ at: at(a + 0.12, mid(a, 0.6), y1), way: rand() * 6, sit: 0 });
      }
    } else if (use === 'farm') {
      for (const k of [0.35, 0.62, 0.88]) for (let n = 0; n < Math.round(6 + k * 8); n += 1) {
        const a = (n / Math.round(6 + k * 8)) * Math.PI * 2;
        const green = 0.7 + 0.6 * rand();
        box(a, mid(a, k), y1, [0.0052, 0.0012, 0.0036], light(0xe8ece8));
        box(a, mid(a, k), y1 + 0.0012, [0.0048, 0.0014 + 0.0018 * rand(), 0.0032], scaled(light(rand() < 0.16 ? 0xc0392b : 0x4fae3c), green), 0.12);
      }
      if (j % 5 === 2) people.push({ at: at(j, mid(j, 0.5), y1), way: rand() * 6, sit: 0 });
    } else if (use === 'water') {
      for (let n = 0; n < 5; n += 1) if (rand() < 0.75) { const a = rand() * Math.PI * 2; people.push({ at: at(a, mid(a, 0.45), y1), way: a + Math.PI + (rand() - 0.5), sit: 0 }); }
    } else if (use === 'books') {
      const colours = [0x9a3b34, 0x355f8a, 0x4a7a4a, 0xb08a3a, 0x6a4a7a, 0x2f4a4a];
      for (let n = 0; n < 12; n += 1) {
        const a = (n / 12) * Math.PI * 2 + (j % 2) * 0.26;
        const [r0, r1] = [mid(a, 0.12), mid(a, 0.66)];
        const parts = 5;
        for (let k = 0; k < parts; k += 1) soup.box(at(a, lerp(r0, r1, (k + 0.5) / parts), y1 + 0.0026), [0.0016, 0.0052, ((r1 - r0) / parts) * 0.94], a + tower.turn, { colour: pick(colours), extra: glow(0.05), skip: ['bottom'] });
      }
      for (let n = 0; n < 4; n += 1) { const a = (n / 4) * Math.PI * 2 + 0.3; box(a, mid(a, 0.86), y1, [0.0052, 0.0018, 0.0026], light(0x8a5a34)); box(a, mid(a, 0.86), y1 + 0.0018, [0.0008, 0.0014, 0.0008], [1, 0.72, 0.35], 1.6); if (rand() < 0.8) people.push({ at: at(a, mid(a, 0.72), y1), way: a, sit: 1 }); }
    } else if (use === 'cars') {
      const count = 9;
      for (let n = 0; n < count; n += 1) if (rand() < 0.86) { const a = ((n + 0.5) / count) * Math.PI * 2 + j * 0.2; const r = mid(a, 0.7); const p = at(a, r, y1 + 0.0036); cars.push({ at: p, way: a + tower.turn, paint: Math.floor(rand() * 9), kind: ['cab', 'dart', 'pod', 'van'][Math.floor(rand() * 4)] }); }
    } else if (use === 'hall') {
      if (j === 0) {
        box(Math.PI, 0.026, y1, [0.034, 0.003, 0.016], light(0x8a5a34));
        for (let row = 0; row < 5; row += 1) for (let n = 0; n < 9 + row; n += 1) { const a = lerp(-1.15, 1.15, n / (8 + row)); const r = 0.006 + row * 0.0062; const p = [Math.sin(a) * r, y1 + row * 0.0022, 0.004 + Math.cos(a) * r]; if (Math.hypot(p[0], p[2]) < reach(a, 0.1) - 0.003) { const w = [tower.x + p[0] * Math.cos(tower.turn) + p[2] * Math.sin(tower.turn), p[1], tower.z - p[0] * Math.sin(tower.turn) + p[2] * Math.cos(tower.turn)]; soup.box([w[0], w[1] + 0.001, w[2]], [0.0026, 0.002, 0.0024], a + tower.turn, { colour: light(0x9a2f3a), extra: glow(0) }); if (rand() < 0.7) people.push({ at: w, way: Math.PI + a * 0.3, sit: 1 }); } }
        for (let n = 0; n < 9; n += 1) { const a = Math.PI + lerp(-0.5, 0.5, n / 8); people.push({ at: at(a, 0.021 + (n % 2) * 0.006, y1 + 0.003), way: 0, sit: n % 2 }); }
      }
    }
  }
  // The core, and what goes up and down beside it.
  const tall = tower.h - FLOOR;
  if (use === 'water') {
    const tank = [[core, 0], [core, tall * 0.98]];
    soup.lathe([tower.x, G, tower.z], tank, 28, { colour: [0.05, 0.42, 0.72], extra: glow(0.75) });
    const count = 64;
    for (let n = 0; n < count; n += 1) fish.push({ r: core + 0.0012 + 0.0022 * rand(), y: G + 0.008 + (tall - 0.02) * rand(), at: rand() * 6.28, speed: (0.16 + 0.3 * rand()) * (n % 3 ? 1 : -1), size: 0.6 + 1.1 * rand() ** 2, tone: Math.floor(rand() * 5) });
  } else if (use !== 'hall') {
    soup.lathe([tower.x, G, tower.z], [[core * 0.72, 0], [core * 0.72, tall]], 12, { colour: light(0x565c6c), extra: glow(0) });
    for (let k = 0; k < 4; k += 1) { const a = (k / 4) * Math.PI * 2 + 0.5; lifts.push({ at: at(a, core * 0.72 + 0.0021, G), tall: tall - 0.006, off: rand() * 9, pace: 0.03 + 0.02 * rand() }); }
  }
  return { soup, people, cars, lifts, fish };
}

/** The Ring's rooms, all the way round it. */
function ringInside(plan, soup, people, rand) {
  const { ring } = plan;
  const [c, s] = [Math.cos(ring.turn), Math.sin(ring.turn)];
  const out = (across, up, along) => [ring.x + across * c + along * s, ring.y + up, ring.z - across * s + along * c];
  const rooms = 40;
  const extra = [ring.index, 0, 0, 0];
  const [near, far, half] = [ring.r - ring.thick * 0.78, ring.r + ring.thick * 0.78, ring.wide * 0.78];
  for (let n = 0; n < rooms; n += 1) {
    const a = (n / rooms) * Math.PI * 2;
    const p = (r, along) => out(Math.sin(a) * r, -Math.cos(a) * r, along);
    for (const flip of [false, true]) { const q = [p(near, half), p(far, half), p(far, -half), p(near, -half)]; if (flip) q.reverse(); soup.quad(...q, { colour: light(0xb9a48c), extra }); }
    // A bed on each storey's floor, whichever way that is, and a lamp.
    const b = a + Math.PI / rooms;
    const q = (r, along) => out(Math.sin(b) * r, -Math.cos(b) * r, along);
    for (const k of [-0.5, 0.5]) { soup.bar(q(ring.r + 0.011, k * half), q(ring.r + 0.0135, k * half), 0.0034, { colour: light([0xc46a5a, 0x5a7ac4, 0x6aa06a, 0xc4a05a][n % 4]), extra, sides: 6 }); soup.bar(q(ring.r - 0.008, k * half), q(ring.r - 0.0062, k * half), 0.001, { colour: [1, 0.72, 0.4], extra: [ring.index, 1.4, 0, 0], sides: 5 }); }
    if (Math.abs(Math.sin(a)) < 0.4 && Math.cos(a) > 0) people.push({ at: out(Math.sin(b) * (ring.r + 0.012), -Math.cos(b) * (ring.r + 0.012) + 0.002, (rand() - 0.5) * half), way: rand() * 6, sit: 0 });
  }
  return { soup, people, cars: [], lifts: [], fish: [] };
}

/** A lift's car and a fish, for what moves inside. */
export function buildLift() { const s = new Soup(); s.box([0, 0.0028, 0], [0.0036, 0.0054, 0.0036], 0, { colour: [1, 0.9, 0.7], extra: [-1, 1.5, 0, 0] }); return s; }
export function buildFish() {
  const s = new Soup();
  const rows = [[-0.0018, 0.0001, 0.0001], [-0.0008, 0.0003, 0.0007], [0.0006, 0.0005, 0.0011], [0.0016, 0.0002, 0.0005], [0.0019, 0.00005, 0.0001]].map(([z, w, h]) => Array.from({ length: 7 }, (_, k) => { const a = (k / 6) * Math.PI * 2; return [Math.sin(a) * w, Math.cos(a) * h, z]; }));
  s.sheet(rows, { colour: [1, 1, 1], extra: [-1, 0.35, 0, 0] });
  for (const flip of [0, 1]) { const q = [[0, 0, -0.0016], [0, 0.0011, -0.003], [0, 0, -0.0026], [0, -0.0011, -0.003]]; if (flip) q.reverse(); s.quad(...q, { colour: [1, 1, 1], extra: [-1, 0.35, 0, 0] }); }
  return s;
}
