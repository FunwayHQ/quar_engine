/**
 * The sixteen animals and the bacterium of Speleorex AR, as numbers: where each point of
 * their surfaces lies, which joint of the body carries it, and what the
 * surface there is made of. They are the animals of the game Speleorex, made
 * for it from drawings and descriptions; no scan or photograph went into them.
 *
 * Nothing here knows Three.js or a page: the shapes can be made anywhere,
 * and come out the same each time (each begins from its own seed).
 *
 * An animal looks along +Z, with Y up, and is about one unit long. A surface
 * is drawn as a net: `u` goes round it and `v` along it, both from 0 to 1,
 * and a function says where each point lies (`x`, `y`, `z`), which joint
 * carries it (`b`; between two joints `b1` and the share `w`), how far along
 * the body it is (`al`), how far the gut shines through (`gu`), how light its
 * colour is (`ti`), and what it is made of (`pat`, below).
 */

const { sin, cos, PI, abs, pow, min, max, floor, sqrt, exp, hypot } = Math;

/** What a surface is made of. The part after the point is how deep in a crease it lies: see `crease`. */
export const MADE_OF = {
  RINGED: 0, CHITIN: 1, HAIR: 2, SHELL: 3, LEG: 4, SOFT: 5, SULPHUR: 6, GUT: 7, VELVET: 8,
};

let seed = 7;
const random = () => {
  seed = seed * 16807 % 2147483647;
  return seed / 2147483647;
};
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x, low = 0, high = 1) => min(high, max(low, x));
/** How dark a crease is, from 0 to 1, put behind the point of what the surface is made of. */
const crease = (x) => 0.44 * clamp(x);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** One surface, or several in one, being drawn. */
class Shape {
  constructor() {
    this.position = [];
    this.normal = [];
    this.skin = [];
    this.made = [];
    this.index = [];
  }

  /**
   * A net of `across` by `along` fields; `point(u, v, p)` lays each of its
   * points. Where the net closes on itself, the light goes round without a seam.
   */
  grid(across, along, point) {
    const first = this.position.length / 3;
    const row = across + 1;
    const points = [];
    for (let j = 0; j <= along; j++) {
      for (let i = 0; i <= across; i++) {
        const p = { x: 0, y: 0, z: 0, b: 0, b1: -1, w: 0, off: 0, al: 0, gu: 0, pat: 1, ti: 0 };
        point(i / across, j / along, p);
        points.push(p);
        this.position.push(p.x, p.y, p.z);
        this.skin.push(p.b, p.b1 < 0 ? p.b : p.b1, p.w, p.b1 < 0 ? 0 : p.off);
        this.made.push(p.al, p.gu, p.pat, p.ti);
      }
    }
    const at = (i, j) => points[j * row + i];
    // Along a body of many joints each point is told from its own joint: from the first one again.
    const depth = (p) => p.z - (p.b1 < 0 ? 0 : p.b * p.off);
    const middle = along >> 1;
    const closed = hypot(at(0, middle).x - at(across, middle).x, at(0, middle).y - at(across, middle).y, at(0, middle).z - at(across, middle).z) < 0.00001;
    const normals = [];
    for (let j = 0; j <= along; j++) {
      for (let i = 0; i <= across; i++) {
        const left = at(i ? i - 1 : closed ? across - 1 : 0, j);
        const right = at(i < across ? i + 1 : closed ? 1 : across, j);
        const before = at(i, max(0, j - 1));
        const after = at(i, min(along, j + 1));
        const ax = right.x - left.x, ay = right.y - left.y, az = depth(right) - depth(left);
        const bx = after.x - before.x, by = after.y - before.y, bz = depth(after) - depth(before);
        const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
        const length = hypot(x, y, z);
        normals.push(length > 1e-12 ? [x / length, y / length, z / length] : null);
      }
    }
    for (let j = 0; j <= along; j++) {
      for (let i = 0; i <= across; i++) {
        // A tip, where the net is drawn together to a point, takes its neighbour's.
        this.normal.push(...(normals[j * row + i] || normals[(j ? j - 1 : 1) * row + i] || normals[(j < along ? j + 1 : along - 1) * row + i] || [0, 1, 0]));
        if (i < across && j < along) {
          const a = first + j * row + i;
          this.index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
        }
      }
    }
    return this;
  }

  /** One hair, bristle or spine, three-sided, from a point outwards. `more.b` is the joint that carries it. */
  hair(x, y, z, dx, dy, dz, length, radius, more) {
    const first = this.position.length / 3;
    const far = hypot(dx, dy, dz) || 1;
    dx /= far;
    dy /= far;
    dz /= far;
    // Two directions across it.
    let ax = abs(dy) < 0.9 ? -dz : 1;
    let az = abs(dy) < 0.9 ? dx : 0;
    const wide = hypot(ax, 0, az);
    ax /= wide;
    az /= wide;
    const bx = dy * az - dz * 0;
    const by = dz * ax - dx * az;
    const bz = dx * 0 - dy * ax;
    for (let i = 0; i < 3; i++) {
      const across = cos(i * 2.0944);
      const up = sin(i * 2.0944);
      const nx = ax * across + bx * up;
      const ny = 0 * across + by * up;
      const nz = az * across + bz * up;
      this.position.push(x + nx * radius, y + ny * radius, z + nz * radius);
      this.normal.push(nx, ny, nz);
    }
    this.position.push(x + dx * length, y + dy * length, z + dz * length);
    this.normal.push(dx, dy, dz);
    for (let i = 0; i < 4; i++) {
      this.skin.push(more.b, more.b1 ?? more.b, more.w ?? 0, more.off ?? 0);
      this.made.push(more.al ?? 0, 0, MADE_OF.HAIR, i === 3 ? 1 : 0.3);
    }
    this.index.push(first, first + 1, first + 3, first + 1, first + 2, first + 3, first + 2, first, first + 3);
  }

  /** A ball, or an egg by its three radii. */
  ball(x, y, z, rx, ry, rz, more, across = 8, along = 6) {
    return this.grid(across, along, (u, v, p) => {
      const turn = u * 2 * PI;
      const round = v * PI;
      p.x = x + cos(turn) * sin(round) * rx;
      p.y = y + cos(round) * ry;
      p.z = z + sin(turn) * sin(round) * rz;
      Object.assign(p, more);
    });
  }

  build() {
    return { position: this.position, normal: this.normal, skin: this.skin, made: this.made, index: this.index };
  }
}

/** Put a point of a long body on its joints: `z` along it (0 at the head, less behind), `bones` joints of `piece` each, from joint `first` on. */
function along(p, z, bones, piece, first = 0) {
  const at = clamp(-z / piece, 0, bones - 1.001);
  const joint = floor(at);
  p.b = first + joint;
  p.b1 = first + joint + 1;
  const share = at - joint;
  p.w = share * share * (3 - 2 * share);
  p.z = z + joint * piece;
  p.off = piece;
}

/**
* One part of a leg, from its joint along +Z: thicker at both ends, `bow` bent
* upwards, with `hairs`, `spines` below it and a pair of claws where asked.
*/
function limb(shape, bone, length, r, r2, more = {}) {
  const { hairs = 0, hl = 0.05, hr = 0.003, al0 = 0, al1 = 1, pat = MADE_OF.LEG, ti = 0, bow = 0, nu = 9, nv = 9, claw = 0, spines = 0 } = more;
  const thickness = (t) => mix(r, r2, t) * (1 + 0.28 * exp(-pow((t - 0.95) / 0.07, 2)) + 0.16 * exp(-pow((t - 0.05) / 0.06, 2)) - 0.1 * sin(t * PI));
  shape.grid(nu, nv + 2, (u, v, p) => {
    const s = clamp((v * (nv + 2) - 1) / nv);
    const end = v === 0 ? -1 : +(v === 1);
    const turn = u * 2 * PI;
    const radius = end ? 0 : thickness(s) * (s < 0.001 || s > 0.999 ? 0.8 : 1);
    p.x = cos(turn) * radius;
    p.y = sin(turn) * radius * 1.08 + bow * sin(s * PI) * length;
    p.z = s * length + end * thickness(s) * 0.55;
    p.b = bone;
    p.al = mix(al0, al1, s);
    p.pat = pat + crease(0.65 * (1 - smooth(0, 0.3, s)) + 0.35 * max(0, -sin(turn)));
    p.ti = ti + 0.25 * (exp(-pow((s - 0.95) / 0.06, 2)) + exp(-pow((s - 0.03) / 0.05, 2)));
  });
  for (let i = 0; i < hairs; i++) {
    const at = 0.08 + 0.88 * random();
    const angle = random() * 2 * PI;
    const out = thickness(at) * 0.9;
    shape.hair(cos(angle) * out, sin(angle) * out + bow * sin(at * PI) * length, at * length, cos(angle), sin(angle), 0.75, hl * (0.5 + 0.8 * random()), hr, { b: bone, al: at });
  }
  for (let i = 0; i < spines; i++) {
    const at = (i + 1) / (spines + 1);
    const side = i % 2 ? 1 : -1;
    const out = thickness(at);
    shape.hair(side * out * 0.5, -out * 0.6, at * length, side * 0.8, -0.7, 0.8, hl * 1.9, hr * 2.4, { b: bone, al: at });
  }
  if (claw) {
    for (const side of [-1, 1]) {
      shape.hair(side * r2 * 0.4, 0, length, side * 0.35, -0.55, 1, claw, r2 * 0.55, { b: bone, al: 1 });
    }
  }
}

/** A feeler of beads over several joints. */
function feeler(shape, bone, bones, length, rings, r2, r3, more = {}) {
  const { hairs = 40, hl = 0.03, hr = 0.0014, ti = 0.2, nu = 8 } = more;
  const piece = length / bones;
  const put = (p, z) => {
    const at = clamp(z / piece, 0, bones - 1.001);
    const joint = floor(at);
    p.b = bone + joint;
    p.b1 = bone + joint + 1;
    p.w = at - joint;
    p.off = -piece;
    p.z = z - joint * piece;
  };
  shape.grid(nu, rings * 4, (u, v, p) => {
    const turn = u * 2 * PI;
    const bead = v * rings % 1;
    const radius = mix(r2, r3, pow(v, 0.8)) * (0.7 + 0.38 * pow(sin(clamp(bead, 0.02, 0.98) * PI), 0.5)) * (v === 1 || v === 0 ? 0 : 1);
    p.x = cos(turn) * radius;
    p.y = sin(turn) * radius;
    put(p, v * length);
    p.al = v;
    p.pat = MADE_OF.LEG;
    p.ti = ti + 0.4 * v;
  });
  for (let i = 0; i < hairs; i++) {
    const place = random();
    const angle = random() * 2 * PI;
    const r = mix(r2, r3, place) * 0.9;
    const place2 = {};
    put(place2, place * length * 0.99);
    shape.hair(cos(angle) * r, sin(angle) * r, place2.z, cos(angle), sin(angle), 0.5, hl * (0.6 + 0.7 * random()), hr, { ...place2, al: place });
  }
}

/**
* One plate of an armoured back: an arch lying over the one behind it. `flare`
* draws its corners back, `suture` presses two furrows into it, `tub` covers it
* with warts.
*/
function plate(shape, bone, length, width, height, more = {}) {
  const { al0 = 0, al1 = 1, flare = 0.6, over = 1.42, arc = 1.55, suture = 0, tub = 0, hairs = 12, hl = 0.02, hr = 0.0016, nu = 30, z0 = 0, edge = 0.03, front = 0.95 } = more;
  shape.grid(nu, 11, (u, v, p) => {
    const side = u * 2 - 1;
    const aside = abs(side);
    const back = min(v / 0.82, 1);
    const under = max(0, (v - 0.82) / 0.18);
    const high = height * cos(side * arc) + height * 0.05;
    const x = width * sin(side * arc * 0.97) * (1 + edge * pow(aside, 6) * 6);
    const groove = suture ? exp(-pow((aside - suture) / 0.035, 2)) * height * 0.07 : 0;
    const ridge = exp(-pow((back - 0.96) / 0.06, 2)) * height * 0.06;
    const radius = (1 - under * 0.13) * mix(front, 1, smooth(0, 0.7, back));
    p.x = x * radius;
    p.y = (high - groove + ridge + height * 0.05 * sin(back * PI)) * radius;
    p.z = z0 - (back - under * 0.22) * length * over - flare * pow(aside, 3.2) * length;
    p.b = bone;
    p.al = mix(al0, al1, back);
    p.gu = pow(max(0, 1 - aside * 2.6), 1.2);
    p.pat = MADE_OF.CHITIN + crease(0.95 * (1 - smooth(0, 0.3, back)) + under + 0.45 * smooth(0.75, 1, aside));
    p.ti = 0.55 * pow(back, 4) + 0.35 * pow(aside, 5) + groove / height * 4;
  });
  for (let i = 0; i < hairs; i++) {
    const at = (i + 0.5) / hairs * 2 - 1;
    const z = z0 - length * over * (0.93 + 0.05 * random()) - flare * pow(abs(at), 3.2) * length;
    shape.hair(width * sin(at * arc * 0.97), height * cos(at * arc) + height * 0.05, z, sin(at * arc) * 0.7, cos(at * arc) * 0.7, -1, hl * (0.6 + 0.8 * random()), hr, { b: bone, al: al1 });
  }
  if (tub) {
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 9; j++) {
        const at = ((j + 0.5 + i * 0.5) / 9.5 * 2 - 1) * 0.86;
        const size = tub * (0.7 + 0.6 * random());
        shape.ball(width * sin(at * arc * 0.97), height * cos(at * arc) + height * 0.07, z0 - length * (0.35 + i * 0.5) - flare * pow(abs(at), 3.2) * length, size, size * 0.8, size, { b: bone, pat: MADE_OF.CHITIN, ti: 0.45, al: al0 }, 7, 4);
      }
    }
  }
}

/**
* A thread of the sulphur bacterium Thiothrix: eight cells in a sheath, each
* with its grains of stored sulphur and a coil inside, and short threads on the
* outside.
*/
function bacteriumShape() {
  seed = 11;
  const shape = new Shape();
  const skin = new Shape();
  const R = 0.125;
  for (let i = 0; i < 8; i++) {
    const capsule = (r) => (t, k, m) => {
      const z = k * 2 - 1;
      const turn = t * 2 * PI;
      const radius = r * sqrt(max(0, 1 - pow(abs(z), 7)));
      m.x = cos(turn) * radius;
      m.y = sin(turn) * radius;
      m.z = -z * 0.25 * 0.5 * (r / R * 0.15 + 0.85);
      m.b = i;
      m.al = i / 8;
      m.pat = MADE_OF.SOFT;
    };
    skin.grid(24, 16, capsule(R));
    skin.grid(20, 12, capsule(R * 0.84));
    for (let j = 0; j < 26; j++) {
      const angle = random() * 2 * PI;
      const at = (random() - 0.5) * 0.25 * 0.8;
      skin.hair(cos(angle) * R, sin(angle) * R, at, cos(angle), sin(angle), (random() - 0.5) * 1.4, 0.05 + 0.07 * random(), 0.0022, { b: i });
    }
    for (let j = 0; j < 9; j++) {
      const angle = random() * 2 * PI;
      const out = R * 0.66 * sqrt(random());
      const r = 0.013 + 0.024 * random() * random();
      shape.ball(cos(angle) * out, sin(angle) * out, (random() - 0.5) * 0.25 * 0.66, r, r, r, { b: i, pat: MADE_OF.SULPHUR, al: i / 8, gu: 1 }, 9, 7);
    }
    const start = random() * 6;
    shape.grid(6, 26, (u, v, p) => {
      const coil = v * 11 + start;
      const radius = 0.034 * sin(v * PI);
      const turn = u * 2 * PI;
      const radius2 = 0.0065 * sin(v * PI) + 0.001;
      p.x = cos(coil) * radius + cos(turn) * radius2;
      p.y = sin(coil) * radius + sin(turn) * radius2;
      p.z = (v - 0.5) * 0.25 * 0.62;
      p.b = i;
      p.pat = MADE_OF.SOFT;
      p.ti = 0.8;
      p.al = i / 8;
    });
  }
  return { solid: shape.build(), skin: skin.build(), joints: 8, piece: 0.25 };
}

/**
* The roundworm Panagrolaimus: its ringed skin, and through it the mouth, the
* gullet with its two bulbs, the gut, and the ovary with a row of eggs.
*/
function nematodeShape() {
  seed = 23;
  const shape = new Shape();
  const skin = new Shape();
  const piece = 1 / 27;
  const body = (t) => 0.029 * mix(0.4, 1, smooth(0, 0.16, t)) * mix(1, 0.02, pow(smooth(0.66, 1, t), 1.2));
  for (const one of [1, 0.87]) {
    skin.grid(22, 190, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = body(v) * one * (v === 0 ? 0.25 : 1);
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius;
      along(p, -v, 28, piece);
      p.al = v;
      p.pat = MADE_OF.RINGED;
    });
  }
  const tube = (from, to, wide, what, around = 10, rings = 40, dx = () => 0, dy = () => 0) => shape.grid(around, rings, (u, v, p) => {
    const s = mix(from, to, v);
    const turn = u * 2 * PI;
    const radius = wide(v, s) * (v === 0 || v === 1 ? 0 : 1);
    p.x = cos(turn) * radius + dx(s);
    p.y = sin(turn) * radius + dy(s);
    along(p, -s, 28, piece);
    p.al = s;
    Object.assign(p, what);
  });
  tube(0.002, 0.04, () => 0.0036, { pat: MADE_OF.CHITIN, ti: 1 }, 8, 8);
  tube(0.035, 0.205, (t, k) => 0.0058 + 0.006 * smooth(0.07, 0.05, k) + 0.0115 * exp(-pow((k - 0.112) / 0.011, 2)) + 0.0135 * exp(-pow((k - 0.19) / 0.012, 2)), { pat: MADE_OF.SOFT, ti: 0.35 }, 12, 60);
  tube(0.205, 0.9, (t, k) => min(body(k) * 0.6, 0.0165 + 0.0022 * sin(k * 95) + 0.0014 * sin(k * 41 + 1)), { pat: MADE_OF.GUT, gu: 1 }, 12, 130, (t) => 0.004 * sin(t * 17));
  tube(0.36, 0.8, (t) => 0.0065 * pow(sin(t * PI), 0.5), { pat: MADE_OF.SOFT, ti: 0.75 }, 9, 60, (t) => 0.0125 * cos(t * 13), (t) => 0.009 * sin(t * 13));
  for (let i = 0; i < 5; i++) {
    const at = 0.47 + i * 0.036;
    tube(at, at + 0.03, (t) => 0.0092 * sqrt(max(0, 1 - pow(t * 2 - 1, 2))), { pat: MADE_OF.SOFT, ti: 1 }, 10, 8, () => -0.0085, () => 0.006);
  }
  for (let i = 0; i < 6; i++) {
    const angle = i / 6 * 2 * PI;
    shape.ball(cos(angle) * 0.0062, sin(angle) * 0.0062, 0.001, 0.0042, 0.0042, 0.0058, { b: 0, pat: MADE_OF.SOFT, ti: 0.5 });
    skin.hair(cos(angle) * 0.0105, sin(angle) * 0.0105, -0.006, cos(angle), sin(angle), 0.5, 0.012, 0.0011, { b: 0 });
  }
  return { solid: shape.build(), skin: skin.build(), joints: 28, piece };
}

/**
* A bdelloid rotifer, Habrotrocha: the glassy skin, the jaws and the gut
* inside, the foot it holds on by, and the two crowns of hairs.
*/
function rotiferShape() {
  seed = 103;
  const shape = new Shape();
  const skin = new Shape();
  const put = (p, z) => {
    const at = clamp(z / 0.125, 0, 7.999);
    const joint = floor(at);
    const share = at - joint;
    p.b = joint;
    p.b1 = joint + 1;
    p.w = share * share * (3 - 2 * share);
    p.z = z - joint * 0.125;
    p.off = -0.125;
  };
  const body = (t) => 0.028 + 0.1 * pow(smooth(0.12, 0.42, t) * (1 - smooth(0.6, 0.86, t)), 0.8) + 0.04 * smooth(0.1, 0.3, t) * (1 - smooth(0.9, 1, t) * 0.3) + 0.006 * abs(sin(t * 34));
  for (const one of [1, 0.86]) {
    skin.grid(24, 74, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = body(v) * one * (v === 0 ? 0.3 : 1);
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius;
      put(p, v);
      p.al = v;
      p.pat = MADE_OF.RINGED;
    });
  }
  const part = (from, to, wide, what, around = 10, rings = 20) => shape.grid(around, rings, (u, v, p) => {
    const turn = u * 2 * PI;
    const radius = wide(v) * (v === 0 || v === 1 ? 0 : 1);
    p.x = cos(turn) * radius + (what.x || 0);
    p.y = sin(turn) * radius;
    put(p, mix(from, to, v));
    p.al = 0.3;
    p.gu = what.gu || 0;
    p.pat = what.pat;
    p.ti = what.ti || 0;
  });
  part(0.24, 0.66, (t) => 0.062 * pow(sin(t * PI), 0.7) * (1 + 0.12 * sin(t * 26)), { pat: MADE_OF.GUT, gu: 1 }, 14, 40);
  part(0.66, 0.97, (t) => 0.014 + 0.006 * sin(t * 9), { pat: MADE_OF.SOFT, ti: 0.4 });
  part(0.34, 0.52, (t) => 0.04 * sin(t * PI), { pat: MADE_OF.SOFT, ti: 1, x: 0.062 }, 12, 14);
  for (const side of [-1, 1]) {
    shape.grid(10, 12, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = 0.026 * sin(v * PI);
      p.x = side * 0.016 + cos(turn) * r * 0.6;
      p.y = sin(turn) * r;
      put(p, 0.68 + v * 0.075);
      p.al = 0.2;
      p.pat = MADE_OF.CHITIN;
      p.ti = 1;
    });
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      skin.hair(side * (0.01 + i * 0.012), 0, 0, side * (0.4 + i * 0.4), 0, -1, 0.055, 0.006, { b: 0 });
    }
  }
  for (let i = 0; i < 2; i++) {
    const bone = 9 + i;
    skin.grid(30, 5, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = 0.105 * v;
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius;
      p.z = 0.018 * (1 - v * v) + 0.006 * sin(turn * 5);
      p.b = bone;
      p.al = 1;
      p.pat = MADE_OF.SOFT;
    });
    for (let j = 0; j < 64; j++) {
      const angle = j / 64 * 2 * PI;
      const across = cos(angle);
      const up = sin(angle);
      const out = 0.055 + 0.035 * (0.5 + 0.5 * sin(angle * 6));
      skin.hair(across * 0.104, up * 0.104, 0, across + 0.55 * -up, up + 0.55 * across, 0.75, out, 0.003, { b: bone });
      if (j % 2) {
        shape.ball(across * 0.098, up * 0.098, 0.002, 0.006, 0.006, 0.006, { b: bone, pat: MADE_OF.SOFT, ti: 1 }, 5, 4);
      }
    }
  }
  return { solid: shape.build(), skin: skin.build(), joints: 11, piece: 0.125 };
}

/**
* The copepod Eucyclops: the body in rings, the tail with its two forks and
* their bristles, two long feelers in three parts, the swimming legs, and two
* sacs of eggs.
*/
function copepodShape() {
  seed = 107;
  const shape = new Shape();
  shape.grid(26, 44, (u, v, p) => {
    const turn = u * 2 * PI;
    const across = cos(turn);
    const up = sin(turn);
    const step = v > 0.46 ? 0.018 * pow(abs(sin((v - 0.46) * PI * 7.4)), 0.4) : 0.018;
    const radius = 0.165 * pow(sin(clamp(v * 0.92 + 0.06, 0, 1) * PI), 0.62) * (0.9 + step * 5) * (v === 0 || v === 1 ? 0 : 1);
    p.x = across * radius;
    p.y = up * radius * (up > 0 ? 0.8 : 0.62);
    p.z = 0.34 - v * 0.64;
    p.b = 0;
    p.al = v * 0.6;
    p.gu = pow(max(0, up), 2) * 0.8;
    p.pat = MADE_OF.CHITIN + crease(v > 0.46 ? 0.7 * (1 - step / 0.018) : 0);
    p.ti = 0.25 + 0.4 * (1 - step / 0.018);
  });
  shape.grid(16, 34, (u, v, p) => {
    const turn = u * 2 * PI;
    const radius = mix(0.05, 0.026, v) * (0.82 + 0.22 * pow(abs(sin(v * PI * 5)), 0.4)) * (v === 1 ? 0 : 1);
    p.x = cos(turn) * radius;
    p.y = sin(turn) * radius;
    p.z = -v * 0.3;
    p.b = 1;
    p.al = 0.6 + v * 0.4;
    p.gu = 0.7;
    p.pat = MADE_OF.CHITIN;
    p.ti = 0.35;
  });
  for (const side of [-1, 1]) {
    shape.grid(8, 8, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = 0.013 * (1 - v * 0.4) * (v === 1 ? 0 : 1);
      p.x = side * (0.016 + 0.02 * v) + cos(turn) * r;
      p.y = sin(turn) * r;
      p.z = -0.29 - v * 0.11;
      p.b = 1;
      p.pat = MADE_OF.LEG;
      p.ti = 0.5;
    });
    for (let i = 0; i < 4; i++) {
      const length = [0.17, 0.34, 0.29, 0.12][i];
      const x = side * 0.036;
      const dx = side * (0.06 + i * 0.1);
      shape.hair(x, 0, -0.395, dx, 0.02, -1, length, 0.0038, { b: 1, al: 1 });
      for (let j = 0; j < 12; j++) {
        const at = (j + 1) / 13;
        shape.hair(x + dx * length * at, 0, -0.395 - length * at, j % 2 ? 1 : -1, 0.1, -0.5, 0.035 * (1 - at * 0.6), 0.001, { b: 1, al: 1 });
      }
    }
    for (let i = 0; i < 26; i++) {
      const angle = i * 2.4;
      const at = i / 25;
      const r = 0.036 * sin((at * 0.86 + 0.1) * PI);
      const x = sin(angle) * r;
      shape.ball(side * (0.07 + 0.012 * at) + cos(angle) * r, -0.008 + x, -0.035 - at * 0.205, 0.022, 0.022, 0.022, { b: 1, pat: MADE_OF.SOFT, ti: 0.95, al: 0.3, gu: 0.6 }, 9, 7);
    }
  }
  for (let i = 0; i < 2; i++) {
    feeler(shape, 2 + i * 3, 3, 0.46, 12, 0.016, 0.005, { hairs: 34, hl: 0.045, hr: 0.0016 });
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = 0.1 - i * 0.075;
      shape.grid(6, 9, (u, v, p) => {
        const turn = u * 2 * PI;
        const r = mix(0.017, 0.007, v) * (v === 1 ? 0 : 1);
        p.x = side * (0.035 + 0.035 * v) + cos(turn) * r;
        p.y = -0.07 - v * 0.13;
        p.z = z - v * 0.06 + sin(turn) * r;
        p.b = 8;
        p.pat = MADE_OF.LEG;
        p.ti = 0.3;
      });
      for (let j = 0; j < 6; j++) {
        shape.hair(side * 0.066, -0.16 - j * 0.008, z - 0.05, side * (0.4 - j * 0.1), -0.8, -0.5, 0.085, 0.0016, { b: 8 });
      }
    }
  }
  for (const side of [-1, 1]) {
    limb(shape, 0, 0.03, 0.012, 0.006, { nu: 5, nv: 3 });
    for (let i = 0; i < 3; i++) {
      shape.hair(side * (0.02 + i * 0.018), -0.085, 0.24 - i * 0.03, side * 0.3, -0.5, 0.7, 0.075, 0.006, { b: 0 });
    }
  }
  return { solid: shape.build(), joints: 9 };
}

/**
* A springtail: the round, haired body in rings, six short legs, two feelers,
* and the fork folded under its tail.
*/
function springtailShape() {
  seed = 83;
  const shape = new Shape();
  shape.grid(20, 48, (u, v, p) => {
    const turn = u * 2 * PI;
    const up = sin(turn);
    const ring = 0.9 + 0.13 * pow(abs(sin(v * PI * 7)), 0.5);
    const radius = 0.135 * pow(sin(clamp(v, 0.015, 0.985) * PI), 0.5) * mix(0.8, 1.12, v) * ring * (v === 0 || v === 1 ? 0 : 1);
    p.x = cos(turn) * radius;
    p.y = 0.15 + up * radius * 1.05;
    p.z = 0.45 - v * 0.9;
    p.b = 0;
    p.al = v;
    p.gu = 0.6 * max(0, up);
    p.pat = MADE_OF.VELVET;
    p.ti = 0.3 * (1 - ring);
  });
  for (let i = 0; i < 90; i++) {
    const place = random();
    const angle = random() * PI;
    const r = 0.13 * pow(sin(place * PI), 0.5);
    shape.hair(cos(angle) * r, 0.15 + sin(angle) * r, 0.45 - place * 0.9, cos(angle), sin(angle), -0.5, 0.05 + 0.05 * random(), 0.004, { b: 0 });
  }
  for (let i = 0; i < 2; i++) {
    limb(shape, 1 + i, 0.38, 0.03, 0.014, { hairs: 20, hl: 0.04, hr: 0.003, ti: 0.3 });
  }
  for (const side of [-1, 1]) {
    shape.grid(7, 10, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = mix(0.028, 0.008, v) * (v === 0 || v === 1 ? 0 : 1);
      p.x = side * (0.02 + 0.035 * v) + cos(turn) * r;
      p.y = sin(turn) * r;
      p.z = v * 0.36;
      p.b = 3;
      p.pat = MADE_OF.LEG;
      p.ti = 0.5;
    });
    for (let i = 0; i < 3; i++) {
      shape.grid(6, 8, (u, v, p) => {
        const turn = u * 2 * PI;
        const r = mix(0.024, 0.009, v) * (v === 0 || v === 1 ? 0 : 1);
        p.x = side * (0.07 + 0.13 * sin(v * 2)) + cos(turn) * r;
        p.y = 0.1 * (1 - v) + 0.04 * sin(v * PI) + 0.008;
        p.z = 0.28 - i * 0.17 + sin(turn) * r + (1 - i) * 0.05 * v;
        p.b = 0;
        p.pat = MADE_OF.LEG;
        p.ti = 0.4;
      });
    }
  }
  return { solid: shape.build(), joints: 4 };
}

/** The opening of the shell: how far from its axis, and how wide and high. */
export const SNAIL = { open: 0.185, rx: 0.256, ry: 0.318 };

/**
* The cave's snail: a high-spired shell of five turns with its lip, the lid
* that shuts it, the foot, the head with its snout, and two feelers without
* eyes.
*/
function snailShape() {
  seed = 31;
  const shape = new Shape();
  shape.grid(24, 230, (u, v, p) => {
    const grown = exp(-2.55 * (1 - v));
    const coil = -10.6 * PI * (1 - v);
    const lip = smooth(0.975, 1, v);
    const tube = 0.245 * grown * (1 + 0.1 * lip);
    const turn = u * 2 * PI;
    const radius = 0.185 * grown + cos(turn) * tube * 0.95;
    p.x = cos(coil) * radius;
    p.z = sin(coil) * radius;
    p.y = 0.98 * (1 - grown) + sin(turn) * tube * 1.18;
    p.b = 4;
    p.al = v;
    p.pat = MADE_OF.SHELL + crease(pow(max(0, sin(turn)), 3) * 0.9 * (1 - lip));
    p.ti = 0.5 + 0.5 * cos(turn);
    p.gu = 0.35 * (1 - v);
  });
  shape.grid(8, 40, (u, v, p) => {
    const round = v * 2 * PI;
    const turn = u * 2 * PI;
    p.x = SNAIL.open + cos(round) * (SNAIL.rx + cos(turn) * 0.013);
    p.y = sin(round) * (SNAIL.ry + cos(turn) * 0.013);
    p.z = sin(turn) * 0.013;
    p.b = 4;
    p.al = 1;
    p.pat = MADE_OF.SHELL;
    p.ti = 1;
  });
  shape.grid(24, 34, (u, v, p) => {
    const at = 0.9 + 0.087 * min(1, v / 0.72);
    const grown = exp(-2.55 * (1 - at));
    const coil = -10.6 * PI * (1 - at);
    const close = v <= 0.72 ? 1 : cos((v - 0.72) / 0.28 * PI / 2);
    const tube = 0.245 * grown * 0.955 * close;
    const turn = u * 2 * PI;
    const radius = 0.185 * grown + cos(turn) * tube * 0.95;
    const radius2 = 0.045 * (1 - close * close);
    p.x = cos(coil) * radius - sin(coil) * radius2;
    p.z = sin(coil) * radius + cos(coil) * radius2;
    p.y = 0.98 * (1 - grown) + sin(turn) * tube * 1.18;
    p.b = 4;
    p.al = 1;
    p.pat = MADE_OF.SOFT;
    p.ti = 0.12;
  });
  shape.ball(0, 0.1, 0.05, 0.104, 0.115, 0.185, { b: 1, pat: MADE_OF.SOFT, ti: 0.12 }, 22, 14);
  shape.grid(24, 48, (u, v, p) => {
    const turn = u * 2 * PI;
    const across = cos(turn);
    const up = sin(turn);
    const end = v === 0 || v === 1 ? 0 : 1;
    const radius = mix(0.172, 0.15, v) * pow(sin(clamp(v * 0.93 + 0.035) * PI), 0.34) * (1 - 0.55 * smooth(0.62, 1, v)) * end;
    const high = 0.06 * pow(sin(clamp(v * 0.9 + 0.06) * PI), 0.5) * end;
    p.x = across * radius * (1 + 0.035 * sin(v * 74) * max(0, -up));
    p.y = up > 0 ? pow(up, 0.8) * high * 1.5 : up * high * 0.35;
    along(p, 0.16 - v * 0.98, 4, 0.27);
    p.al = v;
    p.pat = MADE_OF.SOFT;
    p.ti = 0.15 + 0.35 * pow(abs(across), 6);
  });
  shape.grid(20, 46, (u, v, p) => {
    const turn = u * 2 * PI;
    const across = cos(turn);
    const up = sin(turn);
    const at = mix(-0.36, 0.235, v);
    const tip = smooth(0.8, 0.97, v);
    const radius = (mix(0.098, 0.06, smooth(-0.03, 0.15, at)) + 0.016 * exp(-pow((at + 0.01) / 0.07, 2)) + 0.01 * tip) * (1 + 0.018 * sin(at * 150) * smooth(0.02, 0.1, at) * (1 - tip)) * (v === 0 || v === 1 ? 0 : v > 0.965 ? 0.72 : 1);
    p.x = across * radius * (1.1 + 0.16 * tip);
    p.y = up * radius * 0.86 + 0.125 * smooth(-0.04, -0.34, at);
    p.z = at - 0.035 * tip * pow(1 - abs(across), 2);
    p.b = 5;
    p.al = 1 - v;
    p.pat = MADE_OF.SOFT;
    p.ti = 0.12 + 0.35 * smooth(0.05, 0.2, at);
  });
  for (const one of [0, 1]) {
    shape.grid(9, 26, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = mix(0.02, 0.0065, pow(v, 0.7)) * (v === 1 ? 0 : 1);
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius;
      p.z = v * 0.32 - 0.02;
      p.b = 6 + one;
      p.al = v;
      p.pat = MADE_OF.SOFT;
      p.ti = 0.3 * v;
    });
    for (let i = 0; i < 26; i++) {
      const angle = random() * 2 * PI;
      const place = random();
      shape.hair(cos(angle) * 0.013, sin(angle) * 0.013, place * 0.3, cos(angle), sin(angle), 0.3, 0.016, 0.0014, { b: 6 + one });
    }
  }
  shape.grid(26, 8, (u, v, p) => {
    const turn = u * 2 * PI;
    const back = 1 - v;
    p.x = cos(turn) * v * (SNAIL.rx - 0.022);
    p.z = sin(turn) * v * (SNAIL.ry - 0.026);
    p.y = 0.01 * back + 0.004 * sin(v * 26 + turn);
    p.b = 8;
    p.pat = MADE_OF.SHELL + crease(0.35 * back);
    p.al = v;
    p.ti = 0.35 + 0.3 * v;
  });
  return { solid: shape.build(), joints: 9 };
}

/** The three parts of an arm, and the two of a leg. */
export const PSEUDOSCORPION = { palp: [0.3, 0.22, 0.42], a: 0.2, b: 0.22 };

/**
* The pseudoscorpion Roncus dragobete: a front without eyes, the ringed
* abdomen, two arms ending in pincers whose finger moves, and eight legs.
*/
function pseudoscorpionShape() {
  seed = 131;
  const shape = new Shape();
  shape.grid(24, 16, (u, v, p) => {
    const turn = u * 2 * PI;
    const round = v * PI;
    const across = cos(turn);
    const up = sin(turn);
    p.x = Math.sign(across) * pow(abs(across), 0.7) * pow(sin(round), 0.35) * mix(0.155, 0.125, v);
    p.y = 0.02 + up * pow(sin(round), 0.5) * (up > 0 ? 0.085 : 0.05);
    p.z = 0.16 - v * 0.34;
    p.b = 0;
    p.al = 0.2;
    p.gu = max(0, up) * 0.3;
    p.pat = MADE_OF.CHITIN;
    p.ti = 0.7 - 0.5 * v;
  });
  shape.grid(28, 66, (u, v, p) => {
    const turn = u * 2 * PI;
    const across = cos(turn);
    const up = sin(turn);
    const ring = pow(abs(sin(v * PI * 10)), 0.4);
    const radius = 0.2 * pow(sin(clamp(v * 0.86 + 0.13, 0, 0.985) * PI), 0.55) * (0.92 + 0.09 * ring) * (v === 1 ? 0 : 1);
    p.x = across * radius;
    p.y = 0.02 + up * radius * 0.62;
    p.z = -v * 0.56;
    p.b = 1;
    p.al = 0.3 + v * 0.7;
    p.gu = pow(max(0, up), 3) * 0.9;
    p.pat = MADE_OF.CHITIN + crease(0.75 * (1 - ring) + 0.4 * max(0, -up));
    p.ti = 0.15 + 0.35 * ring;
  });
  for (let i = 0; i < 90; i++) {
    const angle = random() * PI;
    const place = random();
    const r = 0.19 * pow(sin(clamp(place * 0.86 + 0.13) * PI), 0.55);
    shape.hair(cos(angle) * r, 0.02 + sin(angle) * r * 0.6, -place * 0.56, cos(angle), sin(angle), -0.5, 0.035 + 0.03 * random(), 0.0022, { b: 1, al: 1 });
  }
  for (const side of [-1, 1]) {
    shape.grid(9, 9, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = 0.045 * (1 - v * 0.7) * (v === 1 ? 0 : 1);
      p.x = side * 0.055 + cos(turn) * r;
      p.y = 0.015 + sin(turn) * r;
      p.z = 0.13 + v * 0.13;
      p.b = 0;
      p.pat = MADE_OF.CHITIN;
      p.ti = 0.8;
    });
  }
  for (let i = 0; i < 2; i++) {
    const bone = 2 + i * 4;
    const more = { hairs: 12, hl: 0.05, hr: 0.002, nu: 9, ti: 0.5 };
    limb(shape, bone, PSEUDOSCORPION.palp[0], 0.038, 0.05, more);
    limb(shape, bone + 1, PSEUDOSCORPION.palp[1], 0.036, 0.062, more);
    shape.grid(16, 16, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = v < 0.5 ? 0.092 * pow(sin(clamp(v * 1.7 + 0.1) * PI * 0.62), 0.7) : mix(0.085, 0.004, pow((v - 0.5) * 2, 0.55));
      p.x = cos(turn) * radius * (v > 0.5 ? 0.55 : 1);
      p.y = sin(turn) * radius * 0.8 - (v > 0.5 ? 0.035 * (v - 0.5) * 2 : 0);
      p.z = v * PSEUDOSCORPION.palp[2];
      p.b = bone + 2;
      p.al = 0.1;
      p.pat = MADE_OF.CHITIN;
      p.ti = 0.55 + 0.4 * v;
    });
    shape.grid(10, 12, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = 0.03 * pow(1 - v, 0.6) + 0.001;
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius + 0.03 * sin(v * PI);
      p.z = v * PSEUDOSCORPION.palp[2] * 0.56;
      p.b = bone + 3;
      p.pat = MADE_OF.CHITIN;
      p.ti = 0.9;
    });
    for (let j = 0; j < 9; j++) {
      shape.hair(0, -0.045, PSEUDOSCORPION.palp[2] * (0.52 + j * 0.045), 0, 1, 0, 0.02, 0.006, { b: bone + 2 });
    }
    for (let j = 0; j < 8; j++) {
      const angle = random() * 6.28;
      shape.hair(cos(angle) * 0.06, sin(angle) * 0.05, PSEUDOSCORPION.palp[2] * (0.25 + random() * 0.5), cos(angle), sin(angle), 0.3, 0.14, 0.0018, { b: bone + 2 });
    }
  }
  for (let i = 0; i < 8; i++) {
    limb(shape, 10 + i * 2, PSEUDOSCORPION.a, 0.032, 0.022, { hairs: 7, hl: 0.035, hr: 0.0017, nu: 7, nv: 6 });
    limb(shape, 11 + i * 2, PSEUDOSCORPION.b, 0.021, 0.007, { hairs: 9, hl: 0.03, hr: 0.0015, nu: 7, nv: 7, claw: 0.02 });
  }
  return { solid: shape.build(), joints: 26 };
}

/** The two parts of a leg. */
export const BEETLE = { a: 0.13, b: 0.15 };

/**
* The rove beetle Medon dobrogicus: a wide head with jaws, the short wing
* covers, the long bare abdomen it can curl up, and six legs.
*/
function beetleShape() {
  seed = 139;
  const shape = new Shape();
  shape.grid(22, 18, (u, v, p) => {
    const turn = u * 2 * PI;
    const round = v * PI;
    const across = cos(turn);
    const up = sin(turn);
    p.x = Math.sign(across) * pow(abs(across), 0.8) * pow(sin(round), 0.5) * 0.098;
    p.y = up * pow(sin(round), 0.7) * 0.055;
    p.z = 0.1 + cos(round) * 0.105;
    p.b = 0;
    p.al = 0.05;
    p.pat = MADE_OF.CHITIN;
    p.ti = 0.1;
  });
  for (const side of [-1, 1]) {
    shape.grid(9, 10, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = 0.019 * pow(1 - v, 0.7) + 0.001;
      p.x = side * (0.05 - 0.05 * v * v) + cos(turn) * r;
      p.y = -0.012 + sin(turn) * r;
      p.z = 0.185 + v * 0.095;
      p.b = 0;
      p.pat = MADE_OF.CHITIN;
      p.ti = 0.9;
    });
  }
  shape.grid(24, 14, (u, v, p) => {
    const turn = u * 2 * PI;
    const across = cos(turn);
    const up = sin(turn);
    const radius = 0.112 * pow(sin(clamp(v * 0.9 + 0.07) * PI), 0.28) * (v === 0 || v === 1 ? 0.3 : 1);
    p.x = across * radius;
    p.y = up * radius * 0.55;
    p.z = 0 - v * 0.165;
    p.b = 1;
    p.al = 0.15;
    p.pat = MADE_OF.CHITIN + crease(0.5 * smooth(0.85, 1, v));
    p.ti = 0.2;
  });
  for (const side of [-1, 1]) {
    shape.grid(14, 16, (u, v, p) => {
      const round = mix(0.02, 1.75, u);
      const length = mix(0.11, 0.125, v);
      p.x = side * sin(round) * length;
      p.y = 0.008 + cos(round) * 0.07 * (1 - 0.14 * pow(v, 4));
      p.z = -0.15 - v * 0.185;
      p.b = 1;
      p.al = 0.25;
      p.pat = MADE_OF.CHITIN + crease(u < 0.03 ? 0.9 : 0.55 * (1 - smooth(0, 0.15, v)));
      p.ti = 0.45 + 0.2 * v;
    });
  }
  shape.grid(22, 14, (u, v, p) => {
    const turn = u * 2 * PI;
    const up = sin(turn);
    const radius = 0.104 * pow(sin(clamp(v * 0.94 + 0.03) * PI), 0.3) * (v === 0 || v === 1 ? 0 : 1);
    p.x = cos(turn) * radius;
    p.y = -0.006 + up * radius * (up > 0 ? 0.56 : 0.58);
    p.z = -0.125 - v * 0.205;
    p.b = 1;
    p.al = 0.25;
    p.pat = MADE_OF.CHITIN + crease(0.35);
    p.ti = 0.1;
  });
  shape.ball(0, 0, 0.012, 0.098, 0.05, 0.055, { b: 2, pat: MADE_OF.CHITIN + crease(0.5), ti: 0.1, al: 0.3 }, 20, 10);
  shape.grid(22, 84, (u, v, p) => {
    const turn = u * 2 * PI;
    const up = sin(turn);
    const ring = smooth(0, 0.3, v * 7 % 1);
    const radius = mix(0.108, 0.046, pow(v, 1.6)) * (0.9 + 0.11 * ring) * (v === 1 ? 0 : 1);
    const length = v * 0.48;
    const at = clamp(length / 0.12, 0, 2.999);
    const joint = floor(at);
    p.x = cos(turn) * radius;
    p.y = up * radius * 0.52;
    p.b = 2 + joint;
    p.b1 = 3 + joint;
    p.w = at - joint;
    p.off = 0.12;
    p.z = -(length - joint * 0.12);
    p.al = 0.3 + v * 0.7;
    p.gu = 0.55 * pow(max(0, up), 2);
    p.pat = MADE_OF.CHITIN + crease(0.8 * (1 - ring));
    p.ti = 0.1 + 0.3 * (1 - ring);
  });
  for (let i = 0; i < 120; i++) {
    const place = random();
    const angle = random() * PI;
    const joint = min(3, floor(place * 4));
    const r = mix(0.105, 0.046, place);
    shape.hair(cos(angle) * r, sin(angle) * r * 0.5, -(place * 0.48 - joint * 0.12), cos(angle), sin(angle), -0.9, 0.025 + 0.025 * random(), 0.0016, { b: 2 + joint, al: 1 });
  }
  for (let i = 0; i < 2; i++) {
    feeler(shape, 6 + i * 2, 2, 0.27, 11, 0.013, 0.016, { hairs: 36, hl: 0.018, hr: 0.001, ti: 0.3 });
  }
  for (let i = 0; i < 6; i++) {
    limb(shape, 10 + i * 2, BEETLE.a, 0.025, 0.018, { hairs: 7, hl: 0.02, hr: 0.0014, nu: 7, nv: 6, ti: 0.3 });
    limb(shape, 11 + i * 2, BEETLE.b, 0.016, 0.006, { hairs: 10, hl: 0.02, hr: 0.0012, spines: 4, nu: 7, nv: 8, claw: 0.016, ti: 0.3 });
  }
  return { solid: shape.build(), joints: 22 };
}

/** The two parts of a leg, a feeler and a tail. */
/** Its tail threads are 2.4 times as long as its body, as they were measured on the first one found. */
export const DIPLURAN = { a: 0.13, b: 0.17, ant: 0.52, cerc: 2.1, cercs: 10 };

/**
* The two-tailed bristletail Plusiocampa euxina: a pale, soft body, beaded
* feelers and two tails nearly as long as it, and six legs.
*/
function dipluranShape() {
  seed = 137;
  const shape = new Shape();
  shape.grid(18, 14, (u, v, p) => {
    const turn = u * 2 * PI;
    const round = v * PI;
    p.x = cos(turn) * sin(round) * 0.07;
    p.y = sin(turn) * sin(round) * 0.048;
    p.z = 0.07 + cos(round) * 0.08;
    p.b = 0;
    p.al = 0.05;
    p.pat = MADE_OF.VELVET;
    p.ti = 0.6;
  });
  shape.grid(20, 40, (u, v, p) => {
    const turn = u * 2 * PI;
    const up = sin(turn);
    const ring = pow(abs(sin(v * PI * 3)), 0.45);
    const radius = (0.05 + 0.028 * ring) * (v === 0 || v === 1 ? 0.5 : 1);
    p.x = cos(turn) * radius;
    p.y = up * radius * 0.72;
    p.z = 0.02 - v * 0.26;
    p.b = 1;
    p.al = 0.1 + v * 0.2;
    p.gu = 0.8 * pow(max(0, up), 2);
    p.pat = MADE_OF.VELVET + crease(0.7 * (1 - ring));
    p.ti = 0.5;
  });
  shape.grid(20, 90, (u, v, p) => {
    const turn = u * 2 * PI;
    const up = sin(turn);
    const ring = pow(abs(sin(v * PI * 10)), 0.45);
    const radius = mix(0.064, 0.04, v * v) * (0.8 + 0.22 * ring) * (v === 1 ? 0 : 1);
    const length = v * 0.48;
    const at = clamp(length / 0.16, 0, 1.999);
    const joint = floor(at);
    p.x = cos(turn) * radius;
    p.y = up * radius * 0.74;
    p.b = 2 + joint;
    p.b1 = 3 + joint;
    p.w = at - joint;
    p.off = 0.16;
    p.z = -(length - joint * 0.16);
    p.al = 0.3 + v * 0.7;
    p.gu = 0.9 * pow(max(0, up), 2);
    p.pat = MADE_OF.VELVET + crease(0.7 * (1 - ring));
    p.ti = 0.5;
  });
  shape.ball(0, 0, 0.012, 0.058, 0.043, 0.062, { b: 2, pat: MADE_OF.VELVET, ti: 0.45, al: 0.3 }, 18, 12);
  for (let i = 0; i < 110; i++) {
    const place = random();
    const angle = random() * PI;
    const joint = min(2, floor(place * 3));
    shape.hair(cos(angle) * 0.058, sin(angle) * 0.045, -(place * 0.48 - joint * 0.16), cos(angle), sin(angle), -0.7, 0.03 + 0.03 * random(), 0.0015, { b: 2 + joint, al: 1 });
  }
  for (let i = 0; i < 2; i++) {
    feeler(shape, 5 + i * 5, 5, DIPLURAN.ant, 24, 0.013, 0.006, { hairs: 80, hl: 0.024, hr: 0.0009, ti: 0.5 });
    feeler(shape, 15 + i * DIPLURAN.cercs, DIPLURAN.cercs, DIPLURAN.cerc, 40, 0.015, 0.004, { hairs: 220, hl: 0.05, hr: 0.001, ti: 0.5 });
  }
  for (let i = 0; i < 6; i++) {
    limb(shape, 35 + i * 2, DIPLURAN.a, 0.019, 0.013, { hairs: 8, hl: 0.025, hr: 0.0011, nu: 7, nv: 6, ti: 0.4 });
    limb(shape, 36 + i * 2, DIPLURAN.b, 0.012, 0.005, { hairs: 12, hl: 0.022, hr: 0.001, nu: 7, nv: 8, claw: 0.016, ti: 0.4 });
  }
  return { solid: shape.build(), joints: 47 };
}

/**
* The amphipod Pontoniphargus: a curved body in rings, pressed flat from the
* sides, two pairs of feelers, the grasping hands, the swimming legs and the
* tail.
*/
function amphipodShape() {
  seed = 113;
  const shape = new Shape();
  const back = (t) => {
    const angle = mix(0.5, -2.35, t);
    return { z: sin(angle) * 0.42 + 0.05, y: cos(angle) * 0.3 - 0.04, a: angle };
  };
  shape.grid(26, 96, (u, v, p) => {
    const at = back(v);
    const turn = u * 2 * PI;
    const across = cos(turn);
    const up = sin(turn);
    const ring = pow(abs(sin(v * PI * 13)), 0.35);
    const r = mix(0.105, 0.04, smooth(0.55, 1, v)) * pow(sin(clamp(v + 0.06, 0, 0.97) * PI * 0.96 + 0.06), 0.3);
    const radius = r * 0.46;
    const high = (up > 0 ? up * r * 0.72 : up * r * 1.25) * (0.93 + 0.07 * ring);
    const a = at.a;
    p.x = across * radius * (0.9 + 0.1 * ring);
    p.y = at.y + cos(a) * high;
    p.z = at.z + sin(a) * high;
    if (v === 0 || v === 1) {
      p.x *= 0.1;
    }
    p.b = 0;
    p.al = v;
    p.gu = pow(max(0, 1 - abs(across)), 0.6) * 0.7;
    p.pat = MADE_OF.CHITIN + crease(0.65 * (1 - ring));
    p.ti = 0.75 - 0.3 * ring;
  });
  for (let i = 0; i < 90; i++) {
    const at = back(random());
    shape.hair((random() - 0.5) * 0.03, at.y + cos(at.a) * 0.085, at.z + sin(at.a) * 0.085, (random() - 0.5) * 0.5, cos(at.a), sin(at.a) - 0.4, 0.02 + 0.02 * random(), 0.0012, { b: 0 });
  }
  for (let i = 0; i < 2; i++) {
    feeler(shape, 1 + i * 3, 3, 0.55, 18, 0.014, 0.004, { hairs: 30, hl: 0.022, hr: 0.001 });
  }
  for (let i = 0; i < 2; i++) {
    limb(shape, 7 + i, 0.3, 0.013, 0.005, { hairs: 18, hl: 0.03, hr: 0.0011, nv: 12 });
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const at = back(0.17 + i * 0.07);
      shape.ball(side * 0.035, at.y - 0.17, at.z + 0.03, 0.02, 0.034, 0.042, { b: 9, pat: MADE_OF.CHITIN, ti: 0.5 }, 9, 7);
      shape.hair(side * 0.035, at.y - 0.155, at.z + 0.065, 0, -1, -0.3, 0.055, 0.007, { b: 9 });
      shape.grid(6, 8, (u, v, p) => {
        const turn = u * 2 * PI;
        p.x = side * 0.035 + cos(turn) * 0.012;
        p.y = at.y - 0.05 - v * 0.1;
        p.z = at.z + sin(turn) * 0.012 + v * 0.02;
        p.b = 9;
        p.pat = MADE_OF.LEG;
        p.ti = 0.4;
      });
    }
    for (let i = 0; i < 5; i++) {
      const at = back(0.34 + i * 0.085);
      const z = at.z - 0.02 - i * 0.045;
      const length = 0.15 + i * 0.028;
      for (let j = 0; j < 3; j++) {
        shape.grid(6, 6, (u, v, p) => {
          const turn = u * 2 * PI;
          const r = mix(0.02, 0.01, v) / (1 + j * 0.7);
          const s = (j + v) / 3;
          p.x = side * (0.035 + 0.05 * sin(s * PI)) + cos(turn) * r;
          p.y = at.y - 0.06 - s * length;
          p.z = mix(at.z, z, s) + (j === 1 ? -0.03 * sin(v * PI) : 0) + sin(turn) * r;
          p.b = 10;
          p.pat = MADE_OF.LEG;
          p.ti = 0.35;
        });
      }
      shape.hair(side * 0.035, at.y - 0.06 - length, z, 0, -1, 0.4, 0.03, 0.004, { b: 10 });
    }
    const at2 = back(0.985);
    shape.hair(side * 0.018, at2.y, at2.z, side * 0.1, -0.35, -1, 0.2, 0.01, { b: 0, al: 1 });
    shape.hair(side * 0.022, at2.y, at2.z, side * 0.22, -0.55, -1, 0.1, 0.007, { b: 0, al: 1 });
  }
  return { solid: shape.build(), joints: 11 };
}

/**
* The flatworm Dendrocoelum obstinatum: one thin, rippling sheet, with the
* branching gut showing through its back.
*/
function flatwormShape() {
  seed = 109;
  const shape = new Shape();
  const piece = 1 / 17;
  shape.grid(54, 210, (u, v, p) => {
    const top = u < 0.5;
    const side = top ? u * 4 - 1 : 3 - u * 4;
    const aside = abs(side);
    const radius = (0.086 * pow(clamp(sin(clamp(v * 0.975 + 0.012, 0, 1) * PI)), 0.62) * mix(1.05, 0.95, v) + 0.034 * smooth(0, 0.012, v) * (1 - smooth(0.05, 0.16, v)) + 0.014 * exp(-pow((v - 0.04) / 0.018, 2))) * (1 - 0.22 * exp(-pow((v - 0.092) / 0.026, 2)));
    const ripple = pow(aside, 6) * 0.007 * sin(v * 38 + side);
    p.x = side * radius;
    p.y = (top ? 0.017 : -0.006) * pow(max(0, 1 - pow(aside, 2.6)), 0.6) * pow(sin(clamp(v, 0.01, 0.99) * PI), 0.3) + ripple + 0.004;
    along(p, -v, 18, piece);
    p.al = v;
    const edge = v < 0.5 ? aside : abs(aside - 0.34 * smooth(0.5, 0.62, v));
    const gut = pow(max(0, cos(v * 150 + aside * 5)), 1.6) * smooth(0.9, 0.55, aside) * smooth(0.05, 0.12, v) * (1 - smooth(0.9, 0.97, v));
    p.gu = top ? clamp(exp(-pow(edge / 0.11, 2)) * smooth(0.06, 0.1, v) + gut) : 0;
    p.pat = MADE_OF.SOFT + crease(top ? 0 : 0.8);
    p.ti = 0.92 - 0.92 * p.gu;
  });
  shape.grid(12, 14, (u, v, p) => {
    const turn = u * 2 * PI;
    const radius = 0.013 * sin(v * PI);
    p.x = cos(turn) * radius;
    p.y = 0.012 + sin(turn) * radius * 0.5;
    along(p, -(0.5 + v * 0.1), 18, piece);
    p.al = 0.1;
    p.pat = MADE_OF.SOFT;
    p.ti = 1;
  });
  return { solid: shape.build(), joints: 18, piece };
}

/**
* The woodlouse's plates (how long and how wide each is, and where it begins),
* and the lengths of a leg's two parts and of a feeler's four.
*/
export const WOODLOUSE = {
  segs: 14,
  legs: 7,
  /** How long each ring is, from the head back, and half its width. */
  len: [0.095, 0.1, 0.098, 0.098, 0.098, 0.096, 0.092, 0.088, 0.036, 0.035, 0.034, 0.033, 0.032, 0.055],
  w: [0.15, 0.205, 0.228, 0.24, 0.244, 0.238, 0.226, 0.21, 0.188, 0.174, 0.156, 0.134, 0.108, 0.07],
  /** Where each ring begins. */
  z: [],
  legA: 0.115,
  legB: 0.125,
  /** The pieces of a feeler. */
  ant: [0.05, 0.07, 0.1, 0.12],
};
WOODLOUSE.len.reduce((at, long) => {
  WOODLOUSE.z.push(at);
  return at + long;
}, 0);

/**
* The woodlouse Armadillidium tabacarui: thirteen plates over a soft body, a
* warty head, fourteen legs of three parts each, and two bent feelers.
*/
function woodlouseShape() {
  seed = 41;
  const shape = new Shape();
  for (let i = 1; i < 14; i++) {
    const tail = i > 7;
    plate(shape, i, WOODLOUSE.len[i], WOODLOUSE.w[i], WOODLOUSE.w[i] * (tail ? 0.6 : 0.66), { al0: WOODLOUSE.z[i], al1: WOODLOUSE.z[i] + WOODLOUSE.len[i], flare: tail ? 1.3 : 0.55, tub: tail ? 0 : 0.0075, hairs: tail ? 9 : 16, over: i === 13 ? 1.1 : tail ? 1.8 : 1.42, hl: 0.02, hr: 0.0013, front: i === 1 ? 0.7 : 0.95, z0: i === 1 ? 0.022 : 0 });
  }
  shape.grid(28, 16, (u, v, p) => {
    const turn = u * 2 * PI;
    const round = v * PI;
    const across = cos(turn);
    const up = sin(turn);
    p.x = across * sin(round) * 0.15 * (1 - 0.12 * pow(max(0, cos(round)), 2));
    p.y = 0.014 + up * sin(round) * (up > 0 ? 0.104 : 0.064);
    p.z = -0.05 + cos(round) * 0.078 + (up > 0 ? 0.01 * sin(round) * (1 - across * across) : 0);
    p.b = 0;
    p.al = 0.02;
    p.gu = max(0, up) * 0.3;
    p.pat = MADE_OF.CHITIN;
    p.ti = 0.2 + 0.3 * pow(abs(across), 4);
  });
  for (let i = 0; i < 26; i++) {
    const angle = random() * PI;
    const down = 0.3 + random() * 1.2;
    shape.ball(cos(angle) * sin(down) * 0.147, 0.012 + sin(angle) * sin(down) * 0.096, -0.045 + cos(down) * 0.068, 0.005, 0.004, 0.005, { b: 0, pat: MADE_OF.CHITIN, ti: 0.5 }, 6, 4);
  }
  for (const side of [-1, 1]) {
    limb(shape, 0, 0.05, 0.016, 0.006, { nu: 7, nv: 4 });
    shape.hair(side * 0.022, -0.03, 0.01, -side * 0.5, -0.5, 0.6, 0.035, 0.011, { b: 0 });
    shape.hair(side * 0.045, -0.03, 0, -side * 0.2, -0.7, 0.5, 0.03, 0.009, { b: 0 });
  }
  shape.grid(16, 13, (u, v, p) => {
    const turn = u * 2 * PI;
    const at = v * 13;
    const ring = min(13, floor(at));
    const share = min(1, at - ring);
    const radius = mix(WOODLOUSE.w[ring], WOODLOUSE.w[min(13, ring + 1)], share) * 0.72 * (v === 0 || v === 1 ? 0.3 : 1);
    p.x = cos(turn) * radius;
    p.y = -0.012 + sin(turn) * (sin(turn) > 0 ? radius * 0.5 : 0.052);
    p.b = ring;
    p.z = 0;
    p.al = v;
    p.pat = MADE_OF.SOFT;
    p.ti = 0.15;
  });
  for (const side of [-1, 1]) {
    shape.grid(8, 8, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = 0.017 * (1 - v * 0.85) * !!v;
      p.x = side * (0.055 + v * 0.02) + cos(turn) * r;
      p.y = 0.012 + sin(turn) * r * 0.6;
      p.z = -0.02 - v * 0.075;
      p.b = 13;
      p.al = 1;
      p.pat = MADE_OF.CHITIN;
      p.ti = 0.6;
    });
  }
  for (let i = 0; i < 14; i++) {
    const bone = 14 + i * 3;
    limb(shape, bone, WOODLOUSE.legA, 0.0155, 0.0115, { hairs: 9, hl: 0.02, hr: 0.0014, spines: 2 });
    limb(shape, bone + 1, WOODLOUSE.legB * 0.62, 0.0115, 0.0085, { hairs: 9, hl: 0.02, hr: 0.0014, spines: 5 });
    limb(shape, bone + 2, WOODLOUSE.legB * 0.42, 0.008, 0.0035, { hairs: 6, hl: 0.014, hr: 0.001, claw: 0.016 });
  }
  for (let i = 0; i < 2; i++) {
    WOODLOUSE.ant.forEach((t, k) => limb(shape, 56 + i * 4 + k, t, [0.0135, 0.012, 0.0098, 0.0072][k], [0.0115, 0.0095, 0.0072, 0.0022][k], { hairs: 14 + k * 4, hl: 0.013, hr: 0.0009, ti: k === 3 ? 0.5 : 0 }));
  }
  return { solid: shape.build(), joints: 64 };
}

/**
* The spider's leg in three parts, how far each pair reaches and to where, and
* where the legs are joined on.
*/
export const SPIDER = { a: 0.54, b: 0.52, c: 0.58, reach: [1.05, 0.92, 0.84, 1.12], fan: [0.62, 0.16, -0.26, -0.74], hx: 0.135, hz: [0.1, 0.035, -0.035, -0.1] };

/**
* The spider Agraecina cristiani: the front with its furrow and no eyes, the
* furred abdomen, the fangs, the two palps, the spinnerets, and eight legs of
* three parts each.
*/
function spiderShape() {
  seed = 53;
  const shape = new Shape();
  shape.grid(34, 26, (u, v, p) => {
    const turn = u * 2 * PI;
    const round = v * PI;
    const across = cos(turn);
    const up = sin(turn);
    const forward = cos(round);
    const front = smooth(0.25, 0.75, forward);
    const wide = 0.178 * mix(1, 0.6, front);
    const top = max(0, up);
    const bearing = Math.atan2(across * sin(round), forward + 0.28);
    const furrow = top * 0.01 * pow(abs(cos(bearing * 4)), 10) * smooth(0.95, 0.2, abs(forward + 0.1));
    const pit = top * 0.016 * exp(-(pow(across * sin(round) / 0.09, 2) + pow((forward + 0.28) / 0.16, 2)));
    p.x = across * sin(round) * wide;
    p.y = up * sin(round) * (up > 0 ? mix(0.115, 0.108, front) : 0.055) - furrow - pit;
    p.z = forward * 0.228;
    p.b = 0;
    p.al = 0.2 - forward * 0.2;
    p.gu = pow(top, 4) * 0.35;
    p.pat = MADE_OF.CHITIN + crease(furrow * 60 + pit * 26 + 0.5 * (1 - top));
    p.ti = furrow * 40 + 0.25 * (1 - top);
  });
  for (let i = 0; i < 70; i++) {
    const angle = PI * (0.1 + 0.8 * random());
    const down = 0.35 + random() * 2;
    shape.hair(cos(angle) * sin(down) * 0.15, sin(angle) * sin(down) * 0.108, cos(down) * 0.222, cos(angle) * 0.5, 1, 0.6 * cos(down) + 0.3, 0.03 + 0.03 * random(), 0.0017, { b: 0 });
  }
  shape.grid(30, 28, (u, v, p) => {
    const turn = u * 2 * PI;
    const round = v * PI;
    const across = cos(turn);
    const up = sin(turn);
    const back = (1 - cos(round)) * 0.5;
    const radius = pow(sin(round), 0.86) * mix(0.92, 1.08, back);
    p.x = across * radius * 0.178;
    p.y = 0.035 + up * radius * 0.158 + 0.02 * sin(back * PI);
    p.z = -0.015 - back * 0.57;
    p.b = 1;
    p.al = 0.4 + back * 0.6;
    p.gu = pow(max(0, up), 5) * (0.55 + 0.45 * cos(back * 40));
    p.pat = MADE_OF.VELVET + crease(0.7 * max(0, -up) + 0.6 * smooth(0.12, 0, back));
    p.ti = 0.15 + 0.25 * pow(max(0, up), 3) * pow(abs(sin(back * 13)), 6);
  });
  for (let i = 0; i < 420; i++) {
    const angle = random() * 2 * PI;
    const down = 0.25 + random() * 2.7;
    const across = cos(angle);
    const up = sin(angle);
    const back = (1 - cos(down)) * 0.5;
    const girth = pow(sin(down), 0.86) * mix(0.92, 1.08, back);
    shape.hair(across * girth * 0.176, 0.035 + up * girth * 0.156 + 0.02 * sin(back * PI), -0.015 - back * 0.57, across * 0.6, up * 0.6 + 0.1, -0.9, 0.032 + 0.034 * random(), 0.0015, { b: 1, al: 1 });
  }
  for (const [t, n] of [[-0.022, 0.02], [0.022, 0.02], [-0.02, -0.012], [0.02, -0.012]]) {
    shape.grid(8, 6, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = 0.015 * (1 - v * 0.6) * (v === 1 ? 0 : 1);
      p.x = t + cos(turn) * r;
      p.y = n + sin(turn) * r;
      p.z = -0.565 - v * 0.07;
      p.b = 1;
      p.pat = MADE_OF.LEG;
      p.ti = 0.5;
    });
  }
  shape.ball(0, 0.01, -0.225, 0.03, 0.03, 0.05, { b: 0, pat: MADE_OF.SOFT }, 10, 8);
  for (let i = 0; i < 2; i++) {
    limb(shape, 2 + i, 0.125, 0.04, 0.03, { hairs: 16, hl: 0.03, hr: 0.0014, spines: 3, ti: 0.35, nu: 12 });
    shape.grid(8, 12, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = 0.0125 * (1 - v) + 0.0006;
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius - 0.035 * v * v;
      p.z = v * 0.085;
      p.b = 4 + i;
      p.pat = MADE_OF.CHITIN;
      p.ti = 1;
    });
    limb(shape, 6 + i * 2, 0.15, 0.019, 0.015, { hairs: 16, hl: 0.03, hr: 0.0013 });
    limb(shape, 7 + i * 2, 0.17, 0.015, 0.009, { hairs: 26, hl: 0.028, hr: 0.0013 });
  }
  for (let i = 0; i < 8; i++) {
    const bone = 10 + i * 3;
    limb(shape, bone, SPIDER.a, 0.036, 0.025, { hairs: 34, hl: 0.055, hr: 0.0017, spines: 4, nu: 10, nv: 12, bow: 0.035 });
    limb(shape, bone + 1, SPIDER.b, 0.025, 0.016, { hairs: 36, hl: 0.058, hr: 0.0016, spines: 7, nu: 10, nv: 12 });
    limb(shape, bone + 2, SPIDER.c, 0.0155, 0.0065, { hairs: 48, hl: 0.04, hr: 0.0014, spines: 5, claw: 0.028, nv: 14 });
  }
  return { solid: shape.build(), joints: 34 };
}

/**
* The millipede Archiboreoiulus serbansarbui: sixty-two rings, two pairs of
* legs to nearly each, and two short feelers.
*/
function millipedeShape() {
  seed = 127;
  const shape = new Shape();
  const body = (t) => 0.0225 * pow(clamp(sin(clamp(t * 0.975 + 0.018, 0, 1) * PI)), 0.16);
  shape.grid(16, 248, (u, v, p) => {
    const turn = u * 2 * PI;
    const ring = v * 62 % 1;
    const radius = body(v) * (0.93 + 0.1 * smooth(0.1, 0.75, ring)) * (v === 0 || v === 1 ? 0 : 1);
    const up = sin(turn);
    p.x = cos(turn) * radius;
    p.y = up * radius * (up < 0 ? 0.7 : 1);
    along(p, -v, 26, 0.04);
    p.al = v;
    p.gu = 0.8 * pow(max(0, up), 4);
    p.pat = MADE_OF.CHITIN + crease(0.9 * (1 - smooth(0, 0.22, ring)) + 0.5 * max(0, -up));
    p.ti = 0.35 + 0.5 * smooth(0.6, 0.95, ring);
  });
  for (let i = 1; i < 61; i++) {
    for (const side of [-1, 1]) {
      const at = (i + 0.5) / 62;
      const place = {};
      along(place, -at, 26, 0.04);
      shape.ball(side * body(at) * 0.93, 0.004, place.z, 0.0024, 0.0024, 0.0024, { b: place.b, b1: place.b1, w: place.w, off: place.off, pat: MADE_OF.SOFT, ti: 0, al: at }, 4, 3);
      for (let j = 0; j < 2; j++) {
        const z = -at + (j - 0.5) * 0.0075;
        shape.grid(4, 4, (u, v, p) => {
          const turn = u * 2 * PI;
          const r = mix(0.003, 0.0011, v) * (v === 1 ? 0 : 1);
          p.x = side * (0.012 + 0.04 * sin(v * 1.9)) + cos(turn) * r;
          p.y = -0.013 - 0.02 * v * v + 0.006 * sin(v * PI);
          along(p, z, 26, 0.04);
          p.z += sin(turn) * r;
          p.al = at;
          p.gu = v;
          p.pat = MADE_OF.LEG;
          p.ti = 0.5;
        });
      }
    }
  }
  shape.ball(0, 0.001, 0.004, 0.022, 0.022, 0.02, { b: 0, pat: MADE_OF.CHITIN, ti: 0.5 }, 16, 10);
  for (let i = 0; i < 2; i++) {
    limb(shape, 26 + i, 0.055, 0.0042, 0.005, { hairs: 14, hl: 0.01, hr: 0.0006, nu: 7, nv: 14, ti: 0.4 });
  }
  return { solid: shape.build(), joints: 28, piece: 0.04 };
}

/** The two parts of a grasping leg. */
export const WATER_SCORPION = { a: 0.26, b: 0.24 };

/**
* The water scorpion Nepa anophthalma: a flat body with folded wing covers and
* no eyes, the breathing tube behind, the two grasping front legs, and four
* legs to walk with.
*/
function waterScorpionShape() {
  seed = 71;
  const shape = new Shape();
  shape.grid(34, 34, (u, v, p) => {
    const turn = u * 2 * PI;
    const across = cos(turn);
    const up = sin(turn);
    const radius = v < 0.22 ? mix(0.055, 0.135, smooth(0, 0.2, v)) : mix(0.15, 0.012, pow(smooth(0.5, 1, v), 1.5));
    const end = v === 0 || v === 1 ? 0 : 1;
    const fold = up > 0 ? 0.006 * exp(-pow((across - (v - 0.3) * 0.5) / 0.05, 2)) * smooth(0.2, 0.3, v) : 0;
    p.x = Math.sign(across) * pow(abs(across), 0.8) * radius * end;
    p.y = up * (up > 0 ? 0.058 : 0.03) * end * mix(0.75, 1, sin(v * PI)) - fold + (v > 0.19 && v < 0.24 ? -0.012 * max(0, up) : 0);
    p.z = 0.22 - v * 0.78;
    p.b = 0;
    p.al = v;
    p.gu = pow(max(0, up), 6) * 0.5;
    p.pat = MADE_OF.CHITIN;
    p.ti = 0.2 + fold * 60 + 0.3 * pow(abs(across), 6);
  });
  shape.grid(12, 10, (u, v, p) => {
    const turn = u * 2 * PI;
    const radius = 0.05 * sin(clamp(v, 0, 1) * PI * 0.9 + 0.1);
    p.x = cos(turn) * radius;
    p.y = sin(turn) * radius * 0.7;
    p.z = 0.2 + v * 0.085;
    p.b = 0;
    p.pat = MADE_OF.CHITIN;
    p.ti = 0.4;
  });
  shape.hair(0, -0.01, 0.275, 0, -0.8, 0.6, 0.075, 0.012, { b: 0 });
  for (const side of [-1, 1]) {
    shape.grid(6, 24, (u, v, p) => {
      const turn = u * 2 * PI;
      const r = 0.0055 * (1 - v * 0.5);
      p.x = side * 0.005 + cos(turn) * r;
      p.y = 0.012 + sin(turn) * r + 0.03 * v * v;
      p.z = -0.55 - v * 0.44;
      p.b = 0;
      p.pat = MADE_OF.LEG;
      p.ti = 0.5;
    });
  }
  for (let i = 0; i < 80; i++) {
    const place = random();
    const way = random() < 0.5 ? -1 : 1;
    const z = place < 0.22 ? 0.12 : mix(0.15, 0.02, pow(smooth(0.5, 1, place), 1.5));
    shape.hair(way * z * 0.97, 0, 0.22 - place * 0.78, way, 0.1, -0.5, 0.02 + 0.02 * random(), 0.0014, { b: 0 });
  }
  for (let i = 0; i < 2; i++) {
    limb(shape, 1 + i * 2, WATER_SCORPION.a, 0.042, 0.026, { nu: 12, nv: 12, hairs: 26, hl: 0.02, hr: 0.0014, spines: 9, ti: 0.2 });
    limb(shape, 2 + i * 2, WATER_SCORPION.b, 0.02, 0.006, { hairs: 14, hl: 0.014, hr: 0.001, claw: 0.03, ti: 0.6 });
  }
  for (let i = 0; i < 4; i++) {
    limb(shape, 5 + i * 2, 0.19, 0.013, 0.01, { hairs: 12, hl: 0.02, hr: 0.001 });
    limb(shape, 6 + i * 2, 0.24, 0.01, 0.004, { hairs: 26, hl: 0.03, hr: 0.001, claw: 0.02 });
  }
  return { solid: shape.build(), joints: 13 };
}

/**
* The leech Haemopis caeca: a ringed body, flat below, with a sucker at each
* end.
*/
function leechShape() {
  seed = 97;
  const shape = new Shape();
  const piece = 1 / 21;
  shape.grid(26, 220, (u, v, p) => {
    const turn = u * 2 * PI;
    const radius = 0.062 * mix(0.38, 1, smooth(0, 0.45, v)) * mix(1, 0.55, smooth(0.86, 0.95, v)) * (1 + 0.35 * exp(-pow((v - 0.985) / 0.012, 2))) * (1 + 0.035 * sin(v * 2 * PI * 95)) * (v === 0 || v === 1 ? 0 : 1);
    p.x = cos(turn) * radius;
    p.y = sin(turn) * radius * 0.42;
    along(p, -v, 22, piece);
    p.al = v;
    p.gu = 0.7 * pow(max(0, sin(turn)), 2);
    p.pat = MADE_OF.RINGED;
    p.ti = 0.3 * pow(abs(cos(turn)), 8);
  });
  return { solid: shape.build(), joints: 22, piece };
}

/**
* Speleorex: its plates and where each begins, how wide it is along its length,
* the lengths of its feelers and legs, and which joint moves what.
*/
const SPELEOREX_RINGS = 21;
const SPELEOREX_HEAD = 0.06;
const SPELEOREX_RING = (1 - SPELEOREX_HEAD) / SPELEOREX_RINGS;
export const SPELEOREX = {
  n: SPELEOREX_RINGS,
  head: SPELEOREX_HEAD,
  /** How long a ring is, and where the head and each ring begin. */
  dl: SPELEOREX_RING,
  nb: SPELEOREX_RINGS + 1,
  at: Array.from({ length: SPELEOREX_RINGS + 1 }, (_, i) => (i ? SPELEOREX_HEAD + (i - 1) * SPELEOREX_RING : 0)),
  ant: 0.192,
  antB: 6,
  legA: 0.04,
  legB: 0.058,
  /** Half the width of ring `i`. */
  w: (i) => 0.0325 * (i === 0 ? 1.02 : mix(0.9, 1, smooth(0, 4, i)) * mix(1, 0.72, smooth(15, 21, i))),
  /** The first joint of ring `i`'s leg on `side`, of a feeler and of a fang. */
  legBone: (i, side) => 22 + ((i - 1) * 2 + side) * 2,
  antBone: (side) => 106 + side * 6,
  fangBone: (side) => 118 + side * 2,
};

/**
* Cryptops speleorex: the head and twenty-one plates, each with its pair of
* legs, the last pair longer; the venom claws under the head; two feelers of
* beads.
*/
function speleorexShape() {
  seed = 67;
  const shape = new Shape();
  const { n: n2, dl } = SPELEOREX;
  for (let i = 1; i <= n2; i++) {
    const wide = SPELEOREX.w(i);
    const high = [1, 2, 4, 6, 9, 11, 13, 15, 17, 19].includes(i) ? 0.86 : 1.05;
    const at = SPELEOREX.head + (i - 1) * dl;
    plate(shape, i, dl * high, wide, wide * 0.6, { al0: at, al1: at + dl, flare: 0.1, over: 1.16, arc: 1.34, suture: 0.36, hairs: 14, hl: 0.0085, hr: 0.00055, z0: dl * 0.1, edge: 0.012, nu: 38 });
    for (let j = 0; j < 16; j++) {
      const aside = (random() * 2 - 1) * 1.2;
      const z = -random() * dl;
      shape.hair(wide * sin(aside), wide * 0.62 * cos(aside), z, sin(aside), cos(aside), -0.7, 0.006 + 0.006 * random(), 0.0004, { b: i });
    }
    shape.grid(14, 6, (u, v, p) => {
      const turn = PI + u * PI;
      const swell = pow(sin(v * PI), 0.25);
      p.x = cos(turn) * wide * 0.74 * swell;
      p.y = sin(turn) * wide * 0.44 - wide * 0.04;
      p.z = dl * 0.02 - v * dl * 0.92;
      p.b = i;
      p.al = at;
      p.pat = MADE_OF.CHITIN;
      p.ti = 0.1;
    });
  }
  shape.grid(18, 126, (u, v, p) => {
    const turn = u * 2 * PI;
    -v * 0.988;
    const ring = clamp((v - SPELEOREX.head) / dl + 1, 0, 21);
    const radius = SPELEOREX.w(ring) * 0.9 * (v === 0 || v === 1 ? 0.2 : 1) * (1 - 0.07 * pow(abs(sin(v * PI * 21.5)), 6));
    p.x = cos(turn) * radius;
    p.y = sin(turn) * radius * 0.5 - radius * 0.03;
    const at = clamp(ring - 0.5, 0, 20.999);
    const joint = floor(at);
    p.b = joint;
    p.b1 = joint + 1;
    const share = at - joint;
    p.w = share * share * (3 - 2 * share);
    p.off = dl;
    p.z = -(v - (joint ? SPELEOREX.head + (joint - 1) * dl : SPELEOREX.head - dl));
    p.al = v;
    p.gu = 0.5 * pow(abs(sin(turn)), 3);
    p.pat = MADE_OF.SOFT;
    p.ti = 0.1;
  });
  shape.grid(34, 22, (u, v, p) => {
    const turn = u * 2 * PI;
    const round = v * PI;
    const across = cos(turn);
    const up = sin(turn);
    const x = Math.sign(across) * pow(abs(across), 0.85);
    const keel = up > 0 ? 0.0014 * exp(-pow(across / 0.06, 2)) : 0;
    p.x = x * pow(sin(round), 0.72) * 0.0335;
    p.y = 0.002 + up * pow(sin(round), 0.8) * (up > 0 ? 0.0165 : 0.0125) - keel;
    p.z = 0.005 - (1 - cos(round)) * 0.5 * 0.064;
    p.b = 0;
    p.al = 0.02;
    p.gu = max(0, up) * 0.25;
    p.pat = MADE_OF.CHITIN;
    p.ti = 0.35 + keel * 300;
  });
  for (let i = 0; i < 60; i++) {
    const angle = random() * PI;
    const down = 0.3 + random() * 2.3;
    shape.hair(cos(angle) * sin(down) * 0.032, 0.002 + sin(angle) * sin(down) * 0.016, 0.005 - (1 - cos(down)) * 0.032, cos(angle), sin(angle), 0.3, 0.007 + 0.006 * random(), 0.00042, { b: 0 });
  }
  for (let i = 1; i <= n2; i++) {
    for (let j = 0; j < 2; j++) {
      const bone = SPELEOREX.legBone(i, j);
      const last = i === n2;
      const size = last ? 1.75 : mix(0.92, 1.12, i / n2);
      limb(shape, bone, SPELEOREX.legA * size, last ? 0.0088 : 0.0074, last ? 0.0072 : 0.0056, { hairs: 14, hl: 0.0095, hr: 0.0005, nu: 8, nv: 8, spines: 2 });
      limb(shape, bone + 1, SPELEOREX.legB * size, last ? 0.007 : 0.0054, 0.0018, { hairs: 18, hl: 0.0085, hr: 0.00045, nu: 8, nv: 11, claw: 0.0075, ti: 0.1 });
      if (last) {
        for (let k = 0; k < 11; k++) {
          shape.hair(0, -0.006, SPELEOREX.legB * size * (0.06 + k * 0.045), 0, -1, -0.25, 0.0062, 0.0017, { b: bone + 1 });
        }
      }
    }
  }
  const joints = SPELEOREX.antB;
  const piece = SPELEOREX.ant / joints;
  for (let i = 0; i < 2; i++) {
    const first = SPELEOREX.antBone(i);
    const put = (p, z) => {
      const at = clamp(z / piece, 0, joints - 1.001);
      const joint = floor(at);
      const share = at - joint;
      p.b = first + joint;
      p.b1 = first + joint + 1;
      p.w = share;
      p.off = -piece;
      p.z = z - joint * piece;
    };
    shape.grid(10, 102, (u, v, p) => {
      const turn = u * 2 * PI;
      const bead = v * 17 % 1;
      const radius = mix(0.0066, 0.002, pow(v, 0.8)) * (0.72 + 0.36 * pow(sin(clamp(bead, 0.02, 0.98) * PI), 0.5)) * (v === 1 ? 0 : 1);
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius;
      put(p, v * SPELEOREX.ant);
      p.al = v;
      p.pat = MADE_OF.LEG;
      p.ti = 0.15 + 0.5 * v;
    });
    for (let j = 0; j < 150; j++) {
      const place = random();
      const angle = random() * 2 * PI;
      const r = mix(0.0062, 0.0018, place);
      const place2 = {};
      put(place2, place * SPELEOREX.ant * 0.99);
      shape.hair(cos(angle) * r, sin(angle) * r, place2.z, cos(angle), sin(angle), 0.55, 0.0075, 0.00036, { ...place2, al: place });
    }
    const fang = SPELEOREX.fangBone(i);
    limb(shape, fang, 0.03, 0.0125, 0.0095, { nu: 11, hairs: 9, hl: 0.006, hr: 0.0004, ti: 0.3 });
    shape.grid(10, 14, (u, v, p) => {
      const turn = u * 2 * PI;
      const radius = 0.0082 * pow(1 - v, 0.75) + 0.0002;
      p.x = cos(turn) * radius;
      p.y = sin(turn) * radius - 0.004 * v;
      p.z = v * 0.034;
      p.b = fang + 1;
      p.pat = MADE_OF.CHITIN;
      p.ti = 0.5 + 0.5 * v;
    });
  }
  return { solid: shape.build(), joints: 122 };
}

/** Each animal's shape, by its name here: `solid`, its glassy `skin` where it has one, how many joints, and how long a `piece` between two is. */
export const SHAPES = {
  bacterium: bacteriumShape,
  nematode: nematodeShape,
  rotifer: rotiferShape,
  copepod: copepodShape,
  springtail: springtailShape,
  snail: snailShape,
  pseudoscorpion: pseudoscorpionShape,
  beetle: beetleShape,
  dipluran: dipluranShape,
  amphipod: amphipodShape,
  flatworm: flatwormShape,
  woodlouse: woodlouseShape,
  spider: spiderShape,
  millipede: millipedeShape,
  waterScorpion: waterScorpionShape,
  leech: leechShape,
  speleorex: speleorexShape,
};
