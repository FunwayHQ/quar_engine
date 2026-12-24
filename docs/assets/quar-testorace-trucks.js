/**
 * TestoRace's four trucks as they are seen: their bodies
 * (`quar-testorace-bodies.js`) in chrome that reflects the room and the
 * arena, their drawings, wheels, axles and springs, and the parts that come
 * off them. A page hands its Three.js in.
 *
 * One drawing for each body (two pieces of a mesh), and one for all the
 * tyres, all the springs, all the axles: a phone feels the number of
 * drawings more than that of points.
 */
import { pictureTexture } from './quar-shared.js?v=66e4bd7ac0';
import { geometryOf, paint, seen } from './quar-testorace-paint.js?v=bada7d695f';
import { HANGS, PANELS, STANDS, TRUCK, TRUCKS } from './quar-testorace-race.js?v=b78067d727';
import { AXLE, MIDDLE, PARTS, SHEET, STEEL, candy, gloss, lamp, makeBody, matt, metal, packedAs } from './quar-testorace-bodies.js?v=3f004a88f0';
import { along, ball, block, coil, lathe, placed, ring, tube } from './quar-testorace-shapes.js?v=3ee6a8cb18';

/** From a truck as large as the real thing to one in the arena. */
export const SMALL = TRUCK.base / (2 * AXLE.z);
const FONT = '"Atkinson Hyperlegible Next", system-ui, sans-serif';

// ------------------------------------------------------------------ the drawings

/** Draws on one side of the sheet in metres on the truck: `along` it (its front is +) and `up` it (from above: to its left). */
class Pen {
  constructor(ctx, side) {
    this.ctx = ctx;
    this.side = side;
    this.k = SHEET.scale;
    /** 1 where its front is on the right of the sheet. */
    this.way = side === 'left' ? -1 : 1;
  }

  at(z, y) {
    const x = (SHEET.long / 2 + this.way * z) * this.k;
    if (this.side === 'above') return [x, 2 * SHEET.side + (SHEET.across - y) * this.k];
    return [x, (this.side === 'right' ? SHEET.side : 0) + (SHEET.top - y) * this.k];
  }

  /** Keeps what is drawn on its own side of the sheet. */
  within(draw) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    const [top, high] = this.side === 'above' ? [2 * SHEET.side, SHEET.plan] : [this.side === 'right' ? SHEET.side : 0, SHEET.side];
    ctx.rect(0, top, SHEET.size, high);
    ctx.clip();
    draw(this);
    ctx.restore();
  }

  /** A closed shape through points [z, y], smooth but at points marked by a third value. */
  shape(points, fill) {
    const { ctx } = this, n = points.length;
    ctx.beginPath();
    ctx.moveTo(...this.at(points[0][0], points[0][1]));
    for (let i = 0; i < n; i += 1) {
      const [a, b, c, d] = [points[(i - 1 + n) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
      const u = b[2] ? [0, 0] : [(c[0] - a[0]) / 6, (c[1] - a[1]) / 6], w = c[2] ? [0, 0] : [(d[0] - b[0]) / 6, (d[1] - b[1]) / 6];
      ctx.bezierCurveTo(...this.at(b[0] + u[0], b[1] + u[1]), ...this.at(c[0] - w[0], c[1] - w[1]), ...this.at(c[0], c[1]));
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  corners(points, fill) { this.shape(points.map(([a, b]) => [a, b, 1]), fill); }

  dot(z, y, r, fill) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(...this.at(z, y), r * this.k, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  /** A word with its middle at a place, `high` its letters; `line` an outline round them, `turn` how far turned, `lean` how slanted. */
  word(text, z, y, high, fill, { line = null, wide = 0.05, turn = 0, lean = 0, weight = 800, most = 9 } = {}) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(...this.at(z, y));
    ctx.rotate(turn);
    ctx.transform(1, 0, -lean, 1, 0, 0);
    ctx.font = `${weight} ${(high * this.k) / 0.7}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const long = ctx.measureText(text).width;
    if (long > most * this.k) ctx.scale((most * this.k) / long, 1);
    ctx.lineJoin = 'round';
    if (line) { ctx.strokeStyle = line; ctx.lineWidth = wide * 2 * this.k; ctx.strokeText(text, 0, (high * this.k) / 2); }
    ctx.fillStyle = fill;
    ctx.fillText(text, 0, (high * this.k) / 2);
    ctx.restore();
  }

  /** Something drawn about a place in metres, y up, never mirrored. */
  put(z, y, draw, turn = 0) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(...this.at(z, y));
    ctx.rotate(turn);
    ctx.scale(this.k, -this.k);
    draw(ctx);
    ctx.restore();
  }
}

/** QUAR's mark, `high` metres high, about the place a pen is put. */
function drawMark(g, high, fill) {
  const k = high / 150;
  g.fillStyle = fill;
  g.fillRect(-52 * k, -75 * k, 32 * k, 150 * k);
  g.fillRect(20 * k, -75 * k, 32 * k, 150 * k);
  g.fillRect(-21 * k, -75 * k, 42 * k, 32 * k);
}

const DRAWINGS = {
  /** White slashes that thin out towards the back, the word and the mark. */
  quar: {
    side(pen) {
      const white = '#f6f4ff', cyan = '#35e0d0';
      pen.corners([[1.0, 1.4], [1.28, 1.4], [0.62, 2.42], [0.34, 2.42]], white);
      pen.corners([[0.76, 1.4], [0.9, 1.4], [0.24, 2.42], [0.1, 2.42]], white);
      pen.corners([[0.6, 1.4], [0.67, 1.4], [0.01, 2.42], [-0.06, 2.42]], cyan);
      pen.word('QUAR', -1.66, 2.275, 0.16, white, { lean: 0.22 });
      pen.put(-0.38, 1.88, (g) => drawMark(g, 0.4, white));
      pen.word('QUARTER TON', 1.92, 2.29, 0.075, white, { lean: 0.22 });
    },
    above(pen) {
      const white = '#f6f4ff', cyan = '#35e0d0';
      for (const s of [1, -1]) {
        pen.corners([[2.7, s * 0.2], [2.7, s * 0.02], [0.4, s * 0.02], [0.4, s * 0.2]], white);
        pen.corners([[2.7, s * 0.255], [2.7, s * 0.225], [0.4, s * 0.225], [0.4, s * 0.255]], cyan);
      }
      // The roof: the mark on its tile. It is read from behind the truck.
      pen.corners([[0.44, 0.5], [0.44, -0.5], [-0.66, -0.5], [-0.66, 0.5]], white);
      pen.put(-0.13, 0, (g) => drawMark(g, 0.62, '#6d2be0'), Math.PI / 2);
      // The wing's word, across.
      pen.corners([[-1.88, 0.94], [-1.88, -0.94], [-2.52, -0.94], [-2.52, 0.94]], white);
      pen.word('QUAR', -2.2, 0, 0.26, '#6d2be0', { turn: Math.PI / 2 });
    },
  },
  /** The van's sign, a wave of cream, slices of what it sells. */
  dill: {
    side(pen) {
      const cream = '#f7efcf', dark = '#1d5c1a', red = '#e23b2e';
      pen.shape([[1.1, 1.5], [0.6, 1.72], [0, 1.6], [-0.6, 1.76], [-1.2, 1.92], [-1.8, 2.12], [-2.5, 2.1], [-2.8, 1.96, 1], [-2.8, 1.3, 1], [1.1, 1.3, 1]], cream);
      pen.word('BIG DILL', -1.24, 2.74, 0.34, red, { line: '#fffaf0', wide: 0.045, lean: 0.12 });
      pen.word('A PICKLE WITH A GRUDGE', -1.24, 2.505, 0.075, dark, { weight: 700 });
      slice(pen, 0.26, 2.0, 0.27);
      slice(pen, -0.06, 1.72, 0.17);
    },
    above(pen) {
      const cream = '#f7efcf';
      pen.shape([[2.7, 0.34], [2.0, 0.27], [1.2, 0.2], [0.5, 0.17, 1], [0.5, -0.17, 1], [1.2, -0.2], [2.0, -0.27], [2.7, -0.34]], cream);
      slice(pen, 1.72, 0, 0.2);
      for (const y of [-0.42, 0.42]) pen.word('BIG DILL', -0.72, y, 0.2, '#e23b2e', { most: 2 });
    },
  },
  /** Pearl sweeps, daisies, her name in a flourish. */
  granny: {
    side(pen) {
      const pearl = '#fff5ec', rose = '#d81e63';
      pen.shape([[2.7, 1.98], [1.6, 2.06], [0.6, 2.02], [-0.4, 1.98], [-1.4, 2.1], [-2.8, 2.3, 1], [-2.8, 1.3, 1], [-0.4, 1.3, 1], [0.3, 1.56], [1.2, 1.78]], pearl);
      pen.word('Granny Smash', 0.02, 1.8, 0.19, rose, { lean: 0.24, most: 1.32 });
      daisy(pen, -2.28, 2.02, 0.13);
      daisy(pen, 0.5, 2.23, 0.085);
      daisy(pen, 0.3, 2.25, 0.06);
      daisy(pen, -0.62, 2.23, 0.07);
    },
    above(pen) {
      const pearl = '#fff5ec';
      pen.shape([[2.7, 0.05], [2.0, 0.24], [1.3, 0.34], [0.6, 0.38, 1], [0.6, -0.38, 1], [1.3, -0.34], [2.0, -0.24], [2.7, -0.05]], pearl);
      daisy(pen, 1.5, 0.0, 0.2);
      daisy(pen, 1.95, 0.05, 0.11);
      daisy(pen, 1.12, 0.16, 0.1);
      daisy(pen, 1.1, -0.18, 0.13);
      pen.shape([[-2.7, 0.3], [-1.9, 0.34], [-1.3, 0.3, 1], [-1.3, -0.3, 1], [-1.9, -0.34], [-2.7, -0.3]], pearl);
      pen.word('SMASH', -1.95, 0, 0.17, '#d81e63', { turn: Math.PI / 2, most: 0.56 });
      for (const s of [1, -1]) { daisy(pen, 0.2, s * 0.32, 0.12); daisy(pen, -0.62, s * 0.36, 0.1); }
    },
  },
  /** Flames of copper from the nose. */
  kettle: {
    side(pen) {
      const g = pen.ctx.createLinearGradient(pen.at(2.4, 0)[0], 0, pen.at(-1.4, 0)[0], 0);
      g.addColorStop(0, '#ffd27a');
      g.addColorStop(0.45, '#ff8a3a');
      g.addColorStop(1, '#d8441c');
      pen.shape(FLAMES, g);
      pen.word('KETTLE BLACK', -0.18, 1.68, 0.13, '#ffc48a', { most: 1.04, lean: 0.1 });
    },
    above(pen) {
      const g = pen.ctx.createLinearGradient(pen.at(2.4, 0)[0], 0, pen.at(0.3, 0)[0], 0);
      g.addColorStop(0, '#ffd27a');
      g.addColorStop(0.5, '#ff8a3a');
      g.addColorStop(1, '#d8441c');
      for (const s of [1, -1]) pen.shape([[2.7, 0, 1], [1.95, 0.05 * s], [1.35, 0.14 * s, 1], [1.75, 0.16 * s], [1.2, 0.27 * s], [0.62, 0.3 * s, 1], [1.3, 0.38 * s], [1.0, 0.5 * s], [0.55, 0.56 * s, 1], [1.4, 0.6 * s], [2.7, 0.8 * s, 1]], g);
    },
  },
};
const FLAMES = [[2.7, 2.5, 1], [1.6, 2.4], [0.7, 2.36], [-0.1, 2.31], [-0.95, 2.34, 1], [-0.1, 2.2], [0.5, 2.18], [0.95, 2.12], [0.3, 2.06], [-0.5, 2.09, 1], [0.2, 1.94], [0.8, 1.93], [1.02, 1.86], [0.5, 1.82], [0.05, 1.84, 1], [0.6, 1.7], [1.2, 1.62], [2.7, 1.4, 1]];

/** A slice of pickle. */
function slice(pen, z, y, r) {
  pen.dot(z, y, r, '#2f7d1f');
  pen.dot(z, y, r * 0.88, '#d9ee9a');
  pen.dot(z, y, r * 0.62, '#b9db66');
  for (let k = 0; k < 6; k += 1) {
    const t = (k / 6) * 2 * Math.PI + 0.3;
    pen.put(z + r * 0.4 * Math.cos(t) * pen.way, y + r * 0.4 * Math.sin(t), (g) => { g.fillStyle = '#f7f7d2'; g.beginPath(); g.ellipse(0, 0, r * 0.15, r * 0.07, t, 0, Math.PI * 2); g.fill(); });
  }
}

function daisy(pen, z, y, r) {
  pen.put(z, y, (g) => {
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#ffb3cf';
    g.lineWidth = r * 0.07;
    for (let k = 0; k < 9; k += 1) { g.save(); g.rotate((k / 9) * 2 * Math.PI); g.beginPath(); g.ellipse(0, r * 0.62, r * 0.23, r * 0.4, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.restore(); }
    g.fillStyle = '#ffc93a';
    g.beginPath();
    g.arc(0, 0, r * 0.3, 0, Math.PI * 2);
    g.fill();
  });
}

/** A truck's sheet of drawings, as a texture, `share` times as many points across; `drawn` what draws it, for one that is none of the four. */
export function sheetOf(THREE, id, share = 1, drawn = DRAWINGS[id]) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SHEET.size * share;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(share, share);
  for (const side of ['left', 'right', 'above']) new Pen(ctx, side).within((pen) => drawn[side === 'above' ? 'above' : 'side'](pen));
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// ------------------------------------------------------------------ wheels and what holds them

const RUBBER = matt(0x15151a, 0.82), WORN = matt(0x24232a, 0.7), DARK = matt(0x07070a, 0.9);
/** A tyre about the y axis, its outer side up: a carcass and two rows of lugs that meet in arrows. */
export function tyre(lite) {
  const R = AXLE.radius, w = AXLE.wide / 2, sides = lite ? 24 : 40;
  const half = [[R * 0.93, 0], [R * 0.925, w * 0.55], [R * 0.9, w * 0.8], [R * 0.84, w * 0.97], [R * 0.74, w * 1.04], [R * 0.62, w * 1.0], [R * 0.54, w * 0.86], [R * 0.52, w * 0.7]];
  const profile = [...[...half].reverse().map(([r, y]) => [r, -y]), ...half.slice(1)];
  const parts = [[lathe(profile, { sides }), RUBBER]];
  const n = lite ? 14 : 18;
  for (const s of [1, -1]) {
    for (let k = 0; k < n; k += 1) {
      const t = ((k + (s > 0 ? 0 : 0.5)) / n) * Math.PI * 2;
      const out = [Math.cos(t), 0, Math.sin(t)], round = [-Math.sin(t), 0, Math.cos(t)];
      const slant = 0.36;
      const long = [round[0] * slant, s * Math.sqrt(1 - slant * slant), round[2] * slant];
      const across = [out[1] * long[2] - out[2] * long[1], out[2] * long[0] - out[0] * long[2], out[0] * long[1] - out[1] * long[0]];
      parts.push([placed(block(0.13, 0.13, w * 0.92, lite ? 0 : 0.016), { at: [out[0] * R * 0.945 + round[0] * 0.02, s * w * 0.46, out[2] * R * 0.945 + round[2] * 0.02], x: across, y: out, z: long }), WORN]);
      // Its foot over the shoulder.
      parts.push([placed(block(0.12, w * 0.4, 0.07, 0), { at: [out[0] * R * 0.885 + round[0] * 0.19, s * w * 0.95, out[2] * R * 0.885 + round[2] * 0.19], x: round, y: [-out[0] * 0.55, s * 0.83, -out[2] * 0.55] }), WORN]);
    }
  }
  return parts;
}

/** Each truck's wheels, about the y axis, their outer side up. */
export const RIMS = {
  quar() {
    const w = AXLE.wide / 2, r = AXLE.radius * 0.55;
    const violet = candy(0x9a5cff), parts = barrel(r, w, STEEL);
    parts.push([placed(ring(r * 0.98, 0.035, { sides: 32 }), { at: [0, w * 0.88, 0] }), violet]);
    for (let k = 0; k < 6; k += 1) {
      const t = (k / 6) * 2 * Math.PI;
      for (const side of [-0.13, 0.13]) {
        const a = [Math.cos(t + side * 2.2) * 0.1, w * 0.62, Math.sin(t + side * 2.2) * 0.1], b = [Math.cos(t + side) * r * 0.95, w * 0.78, Math.sin(t + side) * r * 0.95];
        parts.push([tube([a, b], [0.05, 0.034], { sides: 6, ends: false }), STEEL]);
      }
    }
    parts.push([placed(lathe([[0.16, -0.1], [0.16, 0.05], [0.13, 0.09], [0, 0.1]], { sides: 20 }), { at: [0, w * 0.62, 0] }), violet]);
    // The mark on its hub.
    const k = 0.16 / 150, y = w * 0.62 + 0.105, white = lamp(0xf4eeff, 1.3);
    for (const [x, z, a, b] of [[-36, 0, 32, 150], [36, 0, 32, 150], [0, 59, 42, 32]]) parts.push([placed(block(a * k, 0.01, b * k, 0), { at: [x * k, y, z * k] }), white]);
    return parts;
  },
  /** A slice of pickle. */
  dill() {
    const w = AXLE.wide / 2, r = AXLE.radius * 0.55;
    const parts = barrel(r, w, STEEL);
    const y = w * 0.66;
    parts.push([placed(lathe([[r * 0.98, 0], [r * 0.98, 0.05], [r * 0.9, 0.075], [r * 0.86, 0.06]], { sides: 30 }), { at: [0, y, 0] }), candy(0x4fd23c)]);
    parts.push([placed(lathe([[r * 0.87, 0.05], [r * 0.6, 0.075], [0, 0.085]], { sides: 30 }), { at: [0, y, 0] }), gloss(0xcfe77f)]);
    for (let k = 0; k < 6; k += 1) {
      const t = (k / 6) * 2 * Math.PI;
      for (const [far, off] of [[0.5, 0.2], [0.5, -0.2], [0.68, 0]]) parts.push([placed(ball(1, { sides: 8, rings: 5 }), { at: [Math.cos(t + off) * r * far, y + 0.08, Math.sin(t + off) * r * far], x: [Math.cos(t + off), 0, Math.sin(t + off)], size: [0.055, 0.02, 0.026] }), gloss(0xfbf8d8)]);
    }
    parts.push([placed(lathe([[0.1, 0], [0.1, 0.08], [0.07, 0.11], [0, 0.115]], { sides: 16 }), { at: [0, y + 0.06, 0] }), STEEL]);
    return parts;
  },
  /** A white wall, a dome, wires. */
  granny() {
    const w = AXLE.wide / 2, r = AXLE.radius * 0.55, R = AXLE.radius;
    const parts = barrel(r, w, STEEL);
    parts.push([lathe([[R * 0.75, w * 1.05], [R * 0.68, w * 1.045], [R * 0.6, w * 0.99]].reverse(), { sides: 36 }), gloss(0xfff8f2)]);
    for (let k = 0; k < 12; k += 1) {
      const t = (k / 12) * 2 * Math.PI;
      parts.push([tube([[Math.cos(t) * 0.1, w * 0.72, Math.sin(t) * 0.1], [Math.cos(t + 0.3) * r * 0.96, w * 0.62, Math.sin(t + 0.3) * r * 0.96]], 0.02, { sides: 5, ends: false }), STEEL]);
    }
    parts.push([placed(lathe([[0.28, 0], [0.27, 0.04], [0.2, 0.11], [0.1, 0.155], [0, 0.165]], { sides: 24 }), { at: [0, w * 0.68, 0] }), candy(0xff76b4)]);
    parts.push([placed(ring(0.285, 0.022, { sides: 24, tubes: 6 }), { at: [0, w * 0.69, 0] }), STEEL]);
    return parts;
  },
  /** A stove's ring, glowing. */
  kettle() {
    const w = AXLE.wide / 2, r = AXLE.radius * 0.55, copper = metal(0xf08a4b, 0.12);
    const parts = barrel(r, w, copper);
    const y = w * 0.7;
    parts.push([placed(lathe([[r * 0.95, 0], [0, 0.0]], { sides: 28 }), { at: [0, y - 0.05, 0] }), DARK]);
    const turns = 3.6, n = 74;
    parts.push([tube(Array.from({ length: n + 1 }, (_, k) => { const t = k / n, a = t * turns * 2 * Math.PI, d = r * (0.24 + 0.62 * t); return [Math.cos(a) * d, y, Math.sin(a) * d]; }), 0.034, { sides: 6 }), lamp(0xff4a16, 1.5)]);
    for (let k = 0; k < 3; k += 1) { const t = (k / 3) * 2 * Math.PI; parts.push([placed(block(r * 1.9, 0.03, 0.05, 0), { at: [0, y - 0.04, 0], x: [Math.cos(t), 0, Math.sin(t)] }), copper]); }
    parts.push([placed(lathe([[0.1, 0], [0.1, 0.09], [0.06, 0.13], [0, 0.135]], { sides: 16 }), { at: [0, y - 0.04, 0] }), copper]);
    return parts;
  },
};
/** The deep dish every rim has, and its back. */
function barrel(r, w, how) {
  return [
    [lathe([[r * 0.99, w * 0.9], [r * 1.05, w * 0.93], [r * 1.05, w * 0.86], [r * 0.9, w * 0.5], [r * 0.86, w * 0.36], [0.1, w * 0.3]].reverse(), { sides: 30 }), how].map((v, k) => (k ? v : turnedOver(v))),
    [placed(lathe([[r * 0.98, -w * 0.8], [r * 0.6, -w * 0.55], [0, -w * 0.5]].reverse(), { sides: 20 })), DARK].map((v, k) => (k ? v : turnedOver(v))),
  ];
}
/** The same surface seen from its other side. */
const turnedOver = ({ position, normal, index }) => ({ position, normal: normal.map((v) => -v), index: index.map((v, k) => index[k - (k % 3) + [0, 2, 1][k % 3]]) });

/** An axle: its tube, its gears in the middle, about its own middle, across x. */
export function axle() {
  const grey = metal(0x9aa0a8, 0.3), across = along([1, 0, 0]);
  return [
    [tube([[-0.98, 0, 0], [0.98, 0, 0]], 0.085, { sides: 10 }), grey],
    [placed(ball(0.24, { sides: 14, rings: 8 }), { size: [0.8, 1, 1] }), grey],
    [placed(lathe([[0, -0.09], [0.2, -0.085], [0.2, 0.085], [0, 0.09]], { sides: 14 }), { at: [0.12, 0, 0], ...across }), STEEL],
    ...[-0.86, 0.86].map((x) => [placed(block(0.14, 0.34, 0.3, 0.03), { at: [x, 0, 0] }), grey]),
  ];
}

// ------------------------------------------------------------------ all four

/** Where springs and bars are held on the frame, and where on the axle ([x, up from it, z towards the middle]). */
export const HELD = {
  springs: [{ on: [0.56, 2.02, 0.42], axle: [0.74, 0.1, 0.2] }, { on: [0.56, 2.02, -0.34], axle: [0.74, 0.1, -0.16] }],
  bars: [{ on: [0.42, 1.2, 1.2], axle: [0.66, -0.1, 0.1] }, { on: [0.3, 1.58, 1.05], axle: [0.2, 0.2, 0.05] }],
};
export const SPRINGS = { quar: 0x8640ff, dill: 0xffc930, granny: 0xff4f93, kettle: 0xf08a4b };

export class Trucks {
  /**
   * `room` a picture of every direction (`CarRoom.picture`), or `shared` what
   * the paint reads (`seen`). `rest` awaited
   * between one truck and the next, so that the page stays alive.
   */
  static async make(THREE, { room = null, lite = false, shared = null, rest = async () => {} } = {}) {
    await document.fonts?.load?.(`800 40px ${FONT}`, 'QUAR').catch(() => {});
    const all = new Trucks(THREE, { room, lite, shared });
    for (const kind of TRUCKS) { all.body(kind.id); await rest(); }
    all.wheels();
    return all;
  }

  constructor(THREE, { room, lite, shared }) {
    this.THREE = THREE;
    this.lite = lite;
    this.group = new THREE.Group();
    this.shared = shared ?? seen(THREE, room);
    this.trucks = [];
    this.plain = paint(THREE, this.shared);
    this.scratch = { m: new THREE.Matrix4(), n: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
  }

  body(id) {
    const { THREE } = this;
    const { pieces, where } = makeBody(id);
    const gone = { value: [0, 0, 0, 0, 0, 0] };
    const sheet = sheetOf(THREE, id);
    // What is drawn on the kettle is copper too.
    const drawnMetal = id === 'kettle' ? 0.8 : 0;
    const material = paint(THREE, this.shared, { sheet, gone, drawnMetal });
    const whole = new THREE.Group(), inner = new THREE.Group();
    whole.name = `truck ${id}`;
    inner.rotation.y = Math.PI / 2;
    inner.scale.setScalar(SMALL);
    inner.position.y = -MIDDLE * SMALL;
    whole.add(inner);
    const geometries = pieces.map((piece) => geometryOf(THREE, piece));
    for (const geometry of geometries) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      inner.add(mesh);
    }
    this.group.add(whole);
    // What comes off: the same points, that part's triangles alone.
    const off = paint(THREE, this.shared, { sheet, drawnMetal });
    const loose = Object.fromEntries(PANELS.map((name) => {
      const { piece, start, count } = where[name];
      const geometry = new THREE.BufferGeometry();
      Object.entries(geometries[piece].attributes).forEach(([key, value]) => geometry.setAttribute(key, value));
      geometry.setIndex(geometries[piece].index);
      geometry.setDrawRange(start, count);
      return [name, { geometry, material: off }];
    }));
    this.trucks.push({ id, whole, inner, gone, loose, sheet });
  }

  wheels() {
    const { THREE, group, plain, lite } = this;
    const many = (piece, count, name, shadow = true) => {
      const mesh = new THREE.InstancedMesh(geometryOf(THREE, piece), plain, count);
      mesh.name = name;
      mesh.castShadow = shadow;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      return mesh;
    };
    this.tyres = many(packedAs(tyre(lite)), 16, 'tyres');
    this.rims = this.trucks.map(({ id }) => many(packedAs(RIMS[id]()), 4, `rims ${id}`, false));
    this.axles = many(packedAs(axle()), 8, 'axles', false);
    this.springs = many(packedAs([[coil(0.13, 0.032, { turns: 6, each: lite ? 8 : 11, sides: 5 }), gloss(0xffffff)]]), 32, 'springs', false);
    this.rods = many(packedAs([[tube([[0, 0, 0], [0, 0.55, 0]], 0.085, { sides: 8 }), STEEL], [tube([[0, 0.5, 0], [0, 1, 0]], 0.045, { sides: 6 }), STEEL]]), 32, 'shock absorbers', false);
    this.bars = many(packedAs([[tube([[0, 0, 0], [0, 1, 0]], 0.045, { sides: 6 }), STEEL]]), 32, 'bars', false);
    const tint = new THREE.Color();
    this.trucks.forEach(({ id }, k) => { for (let i = 0; i < 8; i += 1) this.springs.setColorAt(k * 8 + i, tint.set(SPRINGS[id])); });
    // Three's own colour for each needs one on every mesh that shares the paint.
    for (const mesh of [this.tyres, ...this.rims, this.axles, this.rods, this.bars]) for (let i = 0; i < mesh.count; i += 1) mesh.setColorAt(i, tint.set(0xffffff));
  }

  /** The trucks as the race has them: `list` its trucks, each `{ p, q, wheels, lostParts }`. */
  update(list) {
    const { m, n, q, p, s, a, b, up } = this.scratch;
    const half = TRUCK.base / 2, side = TRUCK.track / 2, k = SMALL;
    list.forEach((truck, i) => {
      const own = this.trucks[i];
      own.whole.position.fromArray(truck.p);
      own.whole.quaternion.fromArray(truck.q);
      own.whole.updateMatrix();
      PANELS.forEach((name, o) => { own.gone.value[PARTS.indexOf(name)] = o < truck.lostParts ? 1 : 0; });
      const world = own.whole.matrix;
      truck.wheels.forEach((wheel, w) => {
        const front = w < 2 ? 1 : -1, right = w % 2 ? 1 : -1;
        p.set(front * half, HANGS + wheel.give, right * side);
        // About its axle, then steered; its outer side away from the truck.
        n.makeRotationY((truck.steers ?? 0) * front);
        m.makeRotationZ(-wheel.turn);
        n.multiply(m);
        m.makeRotationX(right * Math.PI / 2);
        n.multiply(m).scale(s.setScalar(k)).setPosition(p);
        m.multiplyMatrices(world, n);
        this.tyres.setMatrixAt(i * 4 + w, m);
        this.rims[i].setMatrixAt(w, m);
      });
      for (const [e, front] of [[0, 1], [1, -1]]) {
        const [l, r] = [truck.wheels[e * 2].give, truck.wheels[e * 2 + 1].give];
        const high = (HANGS + (l + r) / 2) / k + MIDDLE, tilt = (l - r) / TRUCK.track;
        // In the truck's own metres: the axle leans as its wheels do.
        const on = ([x, y, z]) => [x, high + y + x * tilt, front * (AXLE.z - z)];
        n.makeRotationZ(Math.atan(tilt)).setPosition(0, high, front * AXLE.z);
        this.put(this.axles, i * 2 + e, world, n);
        for (const [o, left] of [[0, 1], [1, -1]]) {
          HELD.springs.forEach((held, h) => {
            const at = i * 8 + e * 4 + o * 2 + h;
            a.set(...on([held.axle[0] * left, held.axle[1], held.axle[2]]));
            b.set(held.on[0] * left, held.on[1], front * (AXLE.z - held.on[2]));
            this.span(n, a, b);
            this.put(this.springs, at, world, n);
            this.put(this.rods, at, world, n);
          });
          HELD.bars.forEach((held, h) => {
            a.set(...on([held.axle[0] * left, held.axle[1], held.axle[2]]));
            b.set(held.on[0] * left, held.on[1], front * (AXLE.z - held.on[2]));
            this.span(n, a, b);
            this.put(this.bars, i * 8 + e * 4 + o * 2 + h, world, n);
          });
        }
      }
    });
    for (const mesh of [this.tyres, ...this.rims, this.axles, this.springs, this.rods, this.bars]) mesh.instanceMatrix.needsUpdate = true;
    void q; void up;
  }

  /** From the truck's own metres into the arena. */
  put(mesh, i, world, matrix) {
    const { m } = this.scratch;
    this.inside ??= new this.THREE.Matrix4().makeRotationY(Math.PI / 2).scale(new this.THREE.Vector3().setScalar(SMALL)).setPosition(0, -MIDDLE * SMALL, 0);
    m.multiplyMatrices(world, this.inside).multiply(matrix);
    mesh.setMatrixAt(i, m);
  }

  /** Something one long along y, set between two places. */
  span(matrix, from, to) {
    const { q, p, s, up } = this.scratch;
    p.copy(to).sub(from);
    const long = p.length();
    q.setFromUnitVectors(up, p.divideScalar(long));
    matrix.compose(from, q, s.set(1, long, 1));
  }

  dispose() {
    this.group.traverse((one) => { if (one.isMesh) { one.geometry.dispose(); one.material.dispose(); one.dispose?.(); } });
    for (const { sheet, loose } of this.trucks) { sheet.dispose(); for (const { material } of Object.values(loose)) material.dispose(); }
  }
}

/** A truck standing still on level ground at `[x, z]`, facing `turn`: for pictures and the start screen. */
export const parked = (x, z, turn = 0, more = {}) => ({
  p: [x, STANDS, z], q: [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)], lostParts: 0,
  wheels: [0, 1, 2, 3].map(() => ({ give: TRUCK.wheel - STANDS - HANGS, turn: 0 })), ...more,
});

