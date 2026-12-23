/**
 * Feltway, mini golf on your floor, drawn: nine holes of a toy course (green felt
 * on painted boards, wooden rails, painted blocks, rubber posts, sliding
 * gates, a windmill, a loop, a stream with a bridge), the ball, the pin,
 * the aim, and the course's own light and shadow on the real floor. The
 * rules, and how the ball rolls, are in `quar-golf-game.js`; this draws
 * what they work out, and makes the sounds.
 *
 * Nothing is downloaded: every piece is made here from simple shapes, its
 * textures drawn when the page opens. Sizes are metres at the course's real
 * size; the page scales the root where the world is not in metres. The
 * root's origin is on the floor at the tee, y up; the hole runs away from
 * the person along -z, and its front, +z, faces them.
 */

import {
  HOLES, BALL, CUP, CUP_DEPTH, FELT, RAIL_HEIGHT, RAIL_WIDTH, groundAt, insidePolygon, seeded,
} from './quar-golf-game.js?v=2cdc81ab75';
import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

export {
  HOLES, PAR, BALL, CUP, FELT, MOST_STROKES, MAX_PUTT, MIN_PUTT, Golf, Scorecard, CARD_KEY, scoreWords, toPar,
  strengthFor, groundAt,
} from './quar-golf-game.js?v=2cdc81ab75';

/** How far off a hole of its real size is typically seen when it is put down: sizes it by distance where nothing else can. */
export const VIEW_DISTANCE = 2.4;
/** Seconds for a hole to rise out of the floor, and to sink back into it. */
export const RISE_S = 0.7;
export const SINK_S = 0.35;
/** The aim's dotted line, longest, at full strength. */
const AIM_LONGEST = 0.75;
const AIM_DOTS = 30;
/** The pin is lifted out of the cup once a moving ball is this near. */
const LIFT_NEAR = 0.35;

/** Each hole's colour, on its flag and its sign. */
const HOLE_COLOURS = ['#e0453a', '#f2a93b', '#f2d03b', '#5bbf5a', '#3aa7d8', '#4b6fd8', '#8b5bd8', '#d85bb0', '#f07a3a'];
const PAINT = {
  wall: '#d84a3c',
  bank: '#3b6fd6',
  funnel: '#f0c234',
  base: '#1f5a36',
  gate: '#f0c234',
  plaster: '#f3ede0',
  roof: '#b8463a',
  trim: '#5a3a26',
};

// ------------------------------------------------------------------ textures

function canvasOf(width, height = width) {
  if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function texture(THREE, canvas, { repeat = true, colour = true } = {}) {
  const map = pictureTexture(THREE, canvas);
  if (repeat) {
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
  }
  if (colour) map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Felt: a green with fibres in it, a little darker and lighter here and there. */
function feltPicture(size = 256) {
  const canvas = canvasOf(size);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const random = seeded(31);
  const blotch = new Float32Array(size * size);
  // A soft blotchiness, tiling: a few broad waves.
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      blotch[y * size + x] = 0.5 * Math.sin(u * 2 + Math.sin(v * 3)) * Math.cos(v * 2) + 0.3 * Math.sin(u * 5 + v * 4);
    }
  }
  for (let i = 0; i < size * size; i += 1) {
    const fibre = random() * 2 - 1;
    const shade = 1 + 0.07 * blotch[i] + 0.13 * fibre;
    image.data[i * 4] = Math.min(255, 52 * shade);
    image.data[i * 4 + 1] = Math.min(255, 138 * shade);
    image.data[i * 4 + 2] = Math.min(255, 70 * shade);
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  // Fibres: short light and dark strokes every way.
  for (let i = 0; i < size * 6; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const a = random() * Math.PI;
    const l = 1 + random() * 3;
    ctx.strokeStyle = random() < 0.5 ? 'rgba(120,200,120,0.22)' : 'rgba(10,50,20,0.25)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  return canvas;
}

/** Varnished beech: a honey colour with its grain running along. */
function woodPicture(width = 512, height = 64) {
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d');
  const random = seeded(17);
  ctx.fillStyle = '#d6a466';
  ctx.fillRect(0, 0, width, height);
  for (let line = 0; line < 46; line += 1) {
    const y0 = random() * height;
    const wave = 1 + random() * 3;
    const shade = random();
    ctx.strokeStyle = shade < 0.5 ? `rgba(150,92,40,${0.18 + random() * 0.25})` : `rgba(246,204,150,${0.15 + random() * 0.2})`;
    ctx.lineWidth = 0.6 + random() * 1.6;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 8) {
      const y = y0 + Math.sin((x / width) * Math.PI * 2 * wave + line) * 2.5;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // A few pores.
  for (let i = 0; i < 900; i += 1) {
    ctx.fillStyle = `rgba(120,70,30,${0.15 + random() * 0.2})`;
    ctx.fillRect(random() * width, random() * height, 1 + random() * 2, 0.8);
  }
  return canvas;
}

/** Pebbles for the stream's bed. */
function pebblePicture(size = 256) {
  const canvas = canvasOf(size);
  const ctx = canvas.getContext('2d');
  const random = seeded(23);
  ctx.fillStyle = '#5e5648';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 520; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = 2 + random() * 6;
    const g = 90 + random() * 110;
    ctx.fillStyle = `rgb(${g + random() * 30},${g + random() * 20},${g - random() * 25})`;
    for (const [dx, dy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx, y + dy, r, r * (0.6 + random() * 0.4), random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvas;
}

/** Ripples on the water: a normal map of a few waves that tile. */
function ripplePicture(size = 128) {
  const canvas = canvasOf(size);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const waves = [[3, 1, 0.6], [-2, 3, 0.5], [5, -2, 0.3], [1, -6, 0.25]];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let dx = 0;
      let dy = 0;
      for (const [kx, ky, a] of waves) {
        const phase = ((kx * x + ky * y) / size) * Math.PI * 2;
        dx += a * kx * Math.cos(phase);
        dy += a * ky * Math.cos(phase);
      }
      const i = (y * size + x) * 4;
      image.data[i] = 128 + dx * 9;
      image.data[i + 1] = 128 + dy * 9;
      image.data[i + 2] = 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** A golf ball's dimples, as a bump map over its sphere. */
function dimplePicture(width = 256, height = 128) {
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  const rows = 14;
  for (let row = 1; row < rows; row += 1) {
    const lat = (row / rows) * Math.PI;
    const around = Math.max(1, Math.round(28 * Math.sin(lat)));
    const y = (row / rows) * height;
    for (let k = 0; k < around; k += 1) {
      const x = ((k + (row % 2) * 0.5) / around) * width;
      ctx.beginPath();
      ctx.ellipse(x, y, (width / around) * 0.32, height / rows * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvas;
}

/** Stripes for the gates. */
function stripePicture(size = 64) {
  const canvas = canvasOf(size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAINT.gate;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#26221e';
  for (let i = -2; i < 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * size * 0.5, size);
    ctx.lineTo(i * size * 0.5 + size * 0.25, size);
    ctx.lineTo(i * size * 0.5 + size * 0.75, 0);
    ctx.lineTo(i * size * 0.5 + size * 0.5, 0);
    ctx.fill();
  }
  return canvas;
}

/** The sign at each tee: the hole's number, its name and its par. */
function signPicture(hole) {
  const canvas = canvasOf(256, 160);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7f0e2';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#5a3a26';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 150);
  ctx.fillStyle = HOLE_COLOURS[hole.index];
  ctx.beginPath();
  ctx.arc(62, 80, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '800 60px "Atkinson Hyperlegible Next", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(hole.index + 1), 62, 84);
  ctx.fillStyle = '#2a1e16';
  ctx.textAlign = 'left';
  ctx.font = '800 25px "Atkinson Hyperlegible Next", system-ui, sans-serif';
  const words = hole.name.split(' ');
  const lines = words.length > 2 ? [words.slice(0, 2).join(' '), words.slice(2).join(' ')] : [hole.name];
  lines.forEach((line, i) => ctx.fillText(line, 118, 56 + i * 30));
  ctx.font = '700 22px "Atkinson Hyperlegible Next", system-ui, sans-serif';
  ctx.fillStyle = '#6a5040';
  ctx.fillText(`Par ${hole.par}`, 118, 56 + lines.length * 30 + 8);
  return canvas;
}

/** The flag: the hole's colour and number. */
function flagPicture(index) {
  const canvas = canvasOf(128, 80);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = HOLE_COLOURS[index];
  ctx.fillRect(0, 0, 128, 80);
  ctx.fillStyle = '#fff';
  ctx.font = '800 52px "Atkinson Hyperlegible Next", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index + 1), 56, 44);
  return canvas;
}

// ------------------------------------------------------------------ building shapes

/**
 * Triangles gathered for one material: each wound to face the way it is
 * meant to, with flat normals unless they are given.
 */
class Builder {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
  }

  tri(a, b, c, facing, ua = [0, 0], ub = [0, 0], uc = [0, 0]) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-14) return;
    nx /= l;
    ny /= l;
    nz /= l;
    if (facing && nx * facing[0] + ny * facing[1] + nz * facing[2] < 0) {
      [b, c] = [c, b];
      [ub, uc] = [uc, ub];
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k += 1) this.n.push(nx, ny, nz);
    this.uv.push(...ua, ...ub, ...uc);
  }

  quad(a, b, c, d, facing, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    this.tri(a, b, c, facing, uvs[0], uvs[1], uvs[2]);
    this.tri(a, c, d, facing, uvs[0], uvs[2], uvs[3]);
  }

  /** A triangle with a normal at each corner, wound as given. */
  smooth(a, b, c, na, nb, nc, ua = [0, 0], ub = [0, 0], uc = [0, 0]) {
    this.p.push(...a, ...b, ...c);
    this.n.push(...na, ...nb, ...nc);
    this.uv.push(...ua, ...ub, ...uc);
  }

  /** A box between two corners, its faces facing out. */
  box(x0, y0, z0, x1, y1, z1, uvScale = 4) {
    const s = uvScale;
    const P = (x, y, z) => [x, y, z];
    this.quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), [0, 1, 0], [[x0 * s, z0 * s], [x1 * s, z0 * s], [x1 * s, z1 * s], [x0 * s, z1 * s]]);
    this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), [0, -1, 0]);
    this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), [0, 0, 1], [[x0 * s, y0 * s], [x1 * s, y0 * s], [x1 * s, y1 * s], [x0 * s, y1 * s]]);
    this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), [0, 0, -1], [[x0 * s, y0 * s], [x1 * s, y0 * s], [x1 * s, y1 * s], [x0 * s, y1 * s]]);
    this.quad(P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), [1, 0, 0], [[z0 * s, y0 * s], [z1 * s, y0 * s], [z1 * s, y1 * s], [z0 * s, y1 * s]]);
    this.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), [-1, 0, 0], [[z0 * s, y0 * s], [z1 * s, y0 * s], [z1 * s, y1 * s], [z0 * s, y1 * s]]);
  }

  get empty() {
    return this.p.length === 0;
  }

  geometry(THREE) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** The way out of a polygon across its edge a-b: the side a test point finds no ground of the piece. */
function outwardOf(polygon, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  let nx = dz / l;
  let nz = -dx / l;
  const mx = (a[0] + b[0]) / 2;
  const mz = (a[1] + b[1]) / 2;
  if (insidePolygon(mx + nx * 0.004, mz + nz * 0.004, polygon)) {
    nx = -nx;
    nz = -nz;
  }
  return [nx, nz];
}

function heightOfPiece(piece, x, z) {
  if (!piece.ramp) return piece.y;
  const { from, to, y0, y1 } = piece.ramp;
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const t = Math.max(0, Math.min(1, ((x - from[0]) * dx + (z - from[1]) * dz) / (dx * dx + dz * dz)));
  return y0 + (y1 - y0) * t;
}

/** A piece's top, triangulated, with holes cut (the cup), raised to its height. */
function topOf(THREE, builder, piece, holes = [], { lift = 0, uvScale = 4 } = {}) {
  const contour = piece.polygon.map(([x, z]) => new THREE.Vector2(x, z));
  const cut = holes.map((hole) => hole.map(([x, z]) => new THREE.Vector2(x, z)));
  const faces = THREE.ShapeUtils.triangulateShape(contour, cut);
  const all = [...contour, ...cut.flat()];
  const point = (v) => [v.x, heightOfPiece(piece, v.x, v.y) + lift, v.y];
  for (const [i, j, k] of faces) {
    const a = all[i];
    const b = all[j];
    const c = all[k];
    builder.tri(point(a), point(b), point(c), [0, 1, 0], [a.x * uvScale, -a.y * uvScale], [b.x * uvScale, -b.y * uvScale], [c.x * uvScale, -c.y * uvScale]);
  }
}

/** The sides of a piece from the floor up to its top, facing out. */
function sidesOf(builder, piece, { bottom = 0, uvScale = 4 } = {}) {
  const polygon = piece.polygon;
  let along = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const [nx, nz] = outwardOf(polygon, a, b);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ta = heightOfPiece(piece, a[0], a[1]);
    const tb = heightOfPiece(piece, b[0], b[1]);
    builder.quad([a[0], bottom, a[1]], [b[0], bottom, b[1]], [b[0], tb, b[1]], [a[0], ta, a[1]], [nx, 0, nz],
      [[along * uvScale, bottom * uvScale], [(along + l) * uvScale, bottom * uvScale], [(along + l) * uvScale, tb * uvScale], [along * uvScale, ta * uvScale]]);
    along += l;
  }
}

function circle(cx, cz, r, steps = 32) {
  const points = [];
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    points.push([cx + Math.cos(a) * r, cz - Math.sin(a) * r]);
  }
  return points;
}

/**
 * A rail along a polyline, standing on the felt's edge on the side away
 * from the felt: from the floor to its top, with its inner top edge
 * chamfered, carried round convex corners.
 */
function railOf(builder, hole, rail) {
  const points = rail.closed ? [...rail.points, rail.points[0]] : rail.points;
  const W = RAIL_WIDTH;
  const C = 0.006;
  const segments = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    let nx = dz / l;
    let nz = -dx / l;
    // Out is where the hole has no felt.
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    if (groundAt(hole, mx + nx * 0.01, mz + nz * 0.01).surface !== 'floor' && groundAt(hole, mx - nx * 0.01, mz - nz * 0.01).surface === 'floor') {
      nx = -nx;
      nz = -nz;
    }
    segments.push({ a, b, d: [dx / l, dz / l], n: [nx, nz], l });
  }
  const convexAt = (s1, s2) => s2.d[0] * s1.n[0] + s2.d[1] * s1.n[1] < 0;
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    const before = i > 0 ? segments[i - 1] : rail.closed ? segments[segments.length - 1] : null;
    const after = i + 1 < segments.length ? segments[i + 1] : rail.closed ? segments[0] : null;
    const start = before && convexAt(before, s) ? -W : 0;
    const end = s.l + (after && convexAt(s, after) ? W : 0);
    const pieces = Math.max(1, Math.ceil((end - start) / 0.05));
    const sections = [];
    for (let k = 0; k <= pieces; k += 1) {
      const t = start + ((end - start) * k) / pieces;
      const x = s.a[0] + s.d[0] * t;
      const z = s.a[1] + s.d[1] * t;
      const inside = Math.max(0, Math.min(s.l, t));
      const gx = s.a[0] + s.d[0] * inside - s.n[0] * 0.015;
      const gz = s.a[1] + s.d[1] * inside - s.n[1] * 0.015;
      const ground = groundAt(hole, gx, gz);
      const top = (ground.surface === 'floor' ? FELT : ground.y) + RAIL_HEIGHT;
      const at = (offset, y) => [x + s.n[0] * offset, y, z + s.n[1] * offset];
      sections.push({ t, top, pts: [at(0, 0), at(0, top - C), at(C, top), at(W, top), at(W, 0)] });
    }
    const faces = [[0, 1, [-s.n[0], 0, -s.n[1]]], [1, 2, [-s.n[0], 1, -s.n[1]]], [2, 3, [0, 1, 0]], [3, 4, [s.n[0], 0, s.n[1]]]];
    for (let k = 0; k < pieces; k += 1) {
      const p = sections[k];
      const q = sections[k + 1];
      for (const [i0, i1, facing] of faces) {
        const v0 = i0 === 2 ? 0 : i0 * 0.25;
        const v1 = i1 === 3 ? 1 : i1 * 0.25;
        builder.quad(p.pts[i0], q.pts[i0], q.pts[i1], p.pts[i1], facing, [[p.t * 2, v0], [q.t * 2, v0], [q.t * 2, v1], [p.t * 2, v1]]);
      }
    }
    // The ends.
    for (const [section, facing] of [[sections[0], [-s.d[0], 0, -s.d[1]]], [sections[pieces], [s.d[0], 0, s.d[1]]]]) {
      const [p0, p1, p2, p3, p4] = section.pts;
      builder.tri(p0, p1, p4, facing, [0, 0], [0, 0.6], [1, 0]);
      builder.tri(p1, p2, p4, facing, [0, 0.6], [0.2, 1], [1, 0]);
      builder.tri(p2, p3, p4, facing, [0.2, 1], [1, 1], [1, 0]);
    }
  }
}

/** A prism standing on its base: a block of wood. */
function blockOf(THREE, builder, polygon, base, height) {
  const piece = { polygon, y: base + height };
  topOf(THREE, builder, piece);
  sidesOf(builder, piece, { bottom: base - 0.001 });
}

// ------------------------------------------------------------------ the course

/**
 * The nine holes, drawn: one shown at a time (`show`), rising out of the
 * floor as it is put down and sinking into it when it is done (`next`).
 * `update` moves the ball, the gates, the windmill's sails, the water and
 * the pin as the rules have them, and draws the aim.
 */
export class Course {
  constructor(THREE) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.name = 'mini golf';
    this.time = 0;
    this.makeMaterials();

    this.holes = HOLES.map((hole) => this.buildHole(hole));
    for (const built of this.holes) {
      built.group.visible = false;
      this.root.add(built.group);
    }

    // The ball.
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL, 32, 20), this.materials.ball);
    this.ball.name = 'ball';
    this.ball.castShadow = true;
    this.root.add(this.ball);
    this.ballWas = null;

    // The pin and its flag, moved to each hole's cup.
    this.pin = this.makePin();
    this.root.add(this.pin.group);

    // The aim: a dotted line ahead of the ball, and a band behind it as it is pulled back.
    this.aim = this.makeAim();
    this.root.add(this.aim.group);

    // Its own light: the sky's from above, the sun's at a slant, casting.
    this.sky = new THREE.HemisphereLight(0xf2f4ff, 0x4a4640, 0.95);
    this.root.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.root.add(this.sun, this.sun.target);

    // Its shadow on the real floor.
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: 0x0c1014, opacity: 0.32, depthWrite: false }),
    );
    this.floor.name = 'shadow on the floor';
    this.floor.receiveShadow = true;
    this.floor.renderOrder = -1;
    this.floor.position.y = 0.0005;
    this.root.add(this.floor);

    this.current = 0;
    this.rising = null;
    this.sinking = null;
    this.pinLift = 0;
    this.show(0, { rise: false });
  }

  makeMaterials() {
    const { THREE } = this;
    const felt = texture(THREE, feltPicture());
    const wood = texture(THREE, woodPicture());
    const pebbles = texture(THREE, pebblePicture());
    const ripples = texture(THREE, ripplePicture(), { colour: false });
    const dimples = texture(THREE, dimplePicture(), { repeat: false, colour: false });
    const stripes = texture(THREE, stripePicture());
    this.ripples = ripples;
    const paint = (colour, roughness = 0.55) => new THREE.MeshStandardMaterial({ color: colour, roughness, metalness: 0 });
    this.materials = {
      felt: new THREE.MeshStandardMaterial({ map: felt, roughness: 0.96, metalness: 0 }),
      base: paint(PAINT.base, 0.6),
      wood: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.42, metalness: 0 }),
      wall: paint(PAINT.wall, 0.45),
      bank: paint(PAINT.bank, 0.45),
      funnel: paint(PAINT.funnel, 0.45),
      gate: new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.45 }),
      plaster: paint(PAINT.plaster, 0.85),
      roof: paint(PAINT.roof, 0.7),
      trim: paint(PAINT.trim, 0.6),
      dark: paint('#2a2622', 0.8),
      cloth: new THREE.MeshStandardMaterial({ color: '#f4ecd8', roughness: 0.9, side: THREE.DoubleSide }),
      metal: new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.28, metalness: 1 }),
      rubber: paint('#d63c3c', 0.65),
      band: paint('#f5f2ec', 0.6),
      mat: paint('#24302a', 0.9),
      liner: new THREE.MeshStandardMaterial({ color: '#f2f2f0', roughness: 0.4, side: THREE.DoubleSide }),
      cupFloor: paint('#3a3632', 0.9),
      bed: new THREE.MeshStandardMaterial({ map: pebbles, roughness: 0.9 }),
      water: new THREE.MeshStandardMaterial({
        color: '#2b84b8', roughness: 0.12, metalness: 0, normalMap: ripples, transparent: true, opacity: 0.72, depthWrite: false,
      }),
      ball: new THREE.MeshStandardMaterial({ color: '#fbfbf8', roughness: 0.32, bumpMap: dimples, bumpScale: 0.6 }),
      pin: paint('#f2f0ea', 0.4),
      aim: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, depthWrite: false, vertexColors: false }),
      band2: new THREE.MeshBasicMaterial({ color: '#c9a3ff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }),
    };
    this.materials.water.normalScale.set(0.35, 0.35);
  }

  /** A mesh of a builder's triangles, casting and taking shadows. */
  mesh(builder, material, name) {
    const mesh = new this.THREE.Mesh(builder.geometry(this.THREE), material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  buildHole(hole) {
    const { THREE } = this;
    const group = new THREE.Group();
    group.name = `hole ${hole.index + 1}`;
    const built = { hole, group, gates: [], sails: null, water: [] };
    const felt = new Builder();
    const base = new Builder();
    const wood = new Builder();
    const paints = { wall: new Builder(), bank: new Builder(), funnel: new Builder() };
    const cupPiece = groundAt(hole, hole.cup[0], hole.cup[1]).piece;

    for (const piece of hole.ground) {
      if (piece.surface === 'felt') {
        topOf(THREE, felt, piece, piece === cupPiece ? [circle(hole.cup[0], hole.cup[1], CUP, 40)] : []);
        sidesOf(base, piece);
      } else if (piece.surface === 'water') {
        const bed = new Builder();
        topOf(THREE, bed, { polygon: piece.polygon, y: 0.0015 });
        group.add(this.mesh(bed, this.materials.bed, 'stream bed'));
        const water = new Builder();
        topOf(THREE, water, piece, [], { uvScale: 3 });
        const surface = this.mesh(water, this.materials.water, 'water');
        surface.castShadow = false;
        surface.renderOrder = 2;
        group.add(surface);
        built.water.push(surface);
      } else if (piece.surface === 'wood') {
        this.planks(wood, piece);
      }
    }
    for (const rail of hole.rails) railOf(wood, hole, rail);
    for (const block of hole.blocks) {
      if (block.kind === 'mill') continue;
      blockOf(THREE, paints[block.kind] ?? paints.wall, block.polygon, block.base, block.height);
    }

    group.add(this.mesh(felt, this.materials.felt, 'felt'));
    group.add(this.mesh(base, this.materials.base, 'boards'));
    group.add(this.mesh(wood, this.materials.wood, 'rails'));
    for (const [kind, builder] of Object.entries(paints)) {
      if (!builder.empty) group.add(this.mesh(builder, this.materials[kind], `${kind}s`));
    }

    // The cup: a white liner, a floor, a thin rim.
    const cupY = groundAt(hole, hole.cup[0], hole.cup[1]).y;
    const liner = new THREE.Mesh(new THREE.CylinderGeometry(CUP, CUP, CUP_DEPTH, 40, 1, true), this.materials.liner);
    liner.position.set(hole.cup[0], cupY - CUP_DEPTH / 2, hole.cup[1]);
    liner.receiveShadow = true;
    liner.name = 'cup';
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(CUP, 40).rotateX(-Math.PI / 2), this.materials.cupFloor);
    bottom.position.set(hole.cup[0], cupY - CUP_DEPTH + 0.001, hole.cup[1]);
    const rim = new THREE.Mesh(new THREE.RingGeometry(CUP, CUP + 0.005, 40).rotateX(-Math.PI / 2), this.materials.liner);
    rim.position.set(hole.cup[0], cupY + 0.0006, hole.cup[1]);
    rim.receiveShadow = true;
    group.add(liner, bottom, rim);

    // The tee: a rubber mat with a white spot.
    const teeY = groundAt(hole, hole.tee[0], hole.tee[1]).y;
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1).rotateX(-Math.PI / 2), this.materials.mat);
    mat.position.set(hole.tee[0], teeY + 0.0006, hole.tee[1]);
    mat.receiveShadow = true;
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.008, 16).rotateX(-Math.PI / 2), this.materials.band);
    spot.position.set(hole.tee[0], teeY + 0.0008, hole.tee[1]);
    group.add(mat, spot);

    // Rubber posts.
    for (const post of hole.posts) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(post.radius, post.radius * 1.05, 0.05, 24), this.materials.rubber);
      body.position.set(post.at[0], post.base + 0.025, post.at[1]);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(post.radius * 1.02, post.radius * 1.02, 0.012, 24), this.materials.band);
      band.position.set(post.at[0], post.base + 0.03, post.at[1]);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(post.radius, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.materials.rubber);
      cap.scale.y = 0.35;
      cap.position.set(post.at[0], post.base + 0.05, post.at[1]);
      for (const part of [body, band, cap]) {
        part.castShadow = true;
        part.receiveShadow = true;
        group.add(part);
      }
    }

    // Sliding gates, each over a slot in the felt.
    for (const gate of hole.gates) {
      const block = new Builder();
      blockOf(THREE, block, gate.shape, gate.base, gate.height);
      const mesh = this.mesh(block, this.materials.gate, 'gate');
      group.add(mesh);
      const half = Math.max(...gate.shape.map(([x]) => Math.abs(x)));
      const slot = new THREE.Mesh(new THREE.PlaneGeometry(2 * (gate.reach + half), 0.008).rotateX(-Math.PI / 2), this.materials.dark);
      slot.position.set(gate.at[0], gate.base + 0.0005, gate.at[1]);
      slot.rotation.y = -Math.atan2(gate.along[1], gate.along[0]);
      slot.receiveShadow = true;
      group.add(slot);
      built.gates.push(mesh);
    }

    if (hole.windmill) built.sails = this.windmill(group, hole);
    if (hole.loop) this.loopTrack(group, hole);

    // The sign at the tee, on the floor beside the course.
    const sign = this.sign(hole);
    sign.position.set(hole.box.x0 - 0.09, 0, Math.min(0.12, hole.box.z1 - 0.04));
    sign.rotation.y = 0.35;
    group.add(sign);

    // Where the course stands, for its shadow and its outline.
    const { x0, x1, z0, z1 } = hole.box;
    built.middle = [(x0 + x1) / 2, (z0 + z1) / 2];
    built.size = [x1 - x0, z1 - z0];
    return built;
  }

  /** A bridge's planks across the stream, following its hump. */
  planks(builder, piece) {
    const xs = piece.polygon.map(([x]) => x);
    const zs = piece.polygon.map(([, z]) => z);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const zTop = Math.max(...zs);
    const zBottom = Math.min(...zs);
    const step = 0.02;
    for (let z = zTop; z > zBottom + 1e-6; z -= step) {
      const za = z;
      const zb = Math.max(zBottom, z - step + 0.003);
      const y = heightOfPiece(piece, x0, (za + zb) / 2);
      builder.box(x0, y - 0.006, zb, x1, y, za);
    }
    // Two beams under it, along its length.
    const yMid = heightOfPiece(piece, x0, (zTop + zBottom) / 2);
    builder.box(x0 + 0.005, yMid - 0.016, zBottom, x0 + 0.017, yMid - 0.006, zTop);
    builder.box(x1 - 0.017, yMid - 0.016, zBottom, x1 - 0.005, yMid - 0.006, zTop);
  }

  /** The windmill: a plastered house over the tunnel, its roof, and its sails, which turn. */
  windmill(group, hole) {
    const { THREE } = this;
    const mill = hole.windmill;
    const base = groundAt(hole, mill.at[0], mill.at[1]).y;
    const front = mill.at[1];
    const back = front - mill.depth;
    const tall = 0.32;
    const tunnel = mill.tunnel;
    const walls = new Builder();
    walls.box(-0.25, base, back, -tunnel, base + tall, front);
    walls.box(tunnel, base, back, 0.25, base + tall, front);
    walls.box(-tunnel, base + 0.078, back, tunnel, base + tall, front);
    group.add(this.mesh(walls, this.materials.plaster, 'windmill'));
    // Timber: the corners, the doorway's frame, a band under the roof.
    const timber = new Builder();
    for (const x of [-0.25, 0.235]) timber.box(x, base, front, x + 0.015, base + tall, front + 0.006);
    timber.box(-tunnel - 0.012, base, front, -tunnel, base + 0.09, front + 0.008);
    timber.box(tunnel, base, front, tunnel + 0.012, base + 0.09, front + 0.008);
    timber.box(-tunnel - 0.012, base + 0.078, front, tunnel + 0.012, base + 0.09, front + 0.008);
    timber.box(-0.255, base + tall - 0.016, back - 0.005, 0.255, base + tall, front + 0.008);
    // Two little windows either side of the hub.
    for (const x of [-0.16, 0.13]) timber.box(x, base + 0.17, front, x + 0.035, base + 0.215, front + 0.004);
    group.add(this.mesh(timber, this.materials.trim, 'windmill timber'));
    // The roof: its gable facing the tee.
    const shape = new THREE.Shape();
    shape.moveTo(-0.29, 0);
    shape.lineTo(0.29, 0);
    shape.lineTo(0, 0.2);
    shape.closePath();
    const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: mill.depth + 0.04, bevelEnabled: false }), this.materials.roof);
    roof.position.set(0, base + tall, back - 0.02);
    roof.castShadow = true;
    roof.receiveShadow = true;
    roof.name = 'windmill roof';
    group.add(roof);
    // The hub.
    const hubY = base + mill.sails.hub;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.03, 20).rotateX(Math.PI / 2), this.materials.dark);
    hub.position.set(mill.at[0], hubY, mill.sails.plane - 0.004);
    hub.castShadow = true;
    group.add(hub);
    // The sails: each a spar with a lattice frame and its cloth, built
    // pointing down and turned about the hub.
    const sails = new THREE.Group();
    sails.name = 'sails';
    sails.position.set(mill.at[0], hubY, mill.sails.plane);
    const s = mill.sails;
    const frame = new Builder();
    const cloth = new Builder();
    for (let k = 0; k < s.count; k += 1) {
      const angle = (k * Math.PI * 2) / s.count;
      const c = Math.cos(angle);
      const si = Math.sin(angle);
      // Points in the sail's own axes (u across, r out along it) turned about z.
      const at = (u, r, z) => [u * c + r * si, u * si - r * c, z];
      const bar = (u0, r0, u1, r1, z0, z1) => {
        const corners = [at(u0, r0, z0), at(u1, r0, z0), at(u1, r1, z0), at(u0, r1, z0), at(u0, r0, z1), at(u1, r0, z1), at(u1, r1, z1), at(u0, r1, z1)];
        const [a, b, cc, d, e, f, g, h] = corners;
        frame.quad(e, f, g, h, [0, 0, 1]);
        frame.quad(a, b, cc, d, [0, 0, -1]);
        frame.quad(a, b, f, e, [-si, c, 0]);
        frame.quad(d, cc, g, h, [si, -c, 0]);
        frame.quad(a, d, h, e, [-c, -si, 0]);
        frame.quad(b, cc, g, f, [c, si, 0]);
      };
      bar(-0.004, 0, 0.004, s.to + 0.008, -0.004, 0.004);
      bar(-s.width / 2, s.from, -s.width / 2 + 0.004, s.to, -0.002, 0.003);
      bar(s.width / 2 - 0.004, s.from, s.width / 2, s.to, -0.002, 0.003);
      for (let r = s.from; r <= s.to + 1e-6; r += (s.to - s.from) / 5) bar(-s.width / 2, r - 0.002, s.width / 2, r + 0.002, -0.002, 0.003);
      cloth.quad(at(-s.width / 2 + 0.004, s.from + 0.01, -0.001), at(s.width / 2 - 0.004, s.from + 0.01, -0.001), at(s.width / 2 - 0.004, s.to - 0.004, -0.001), at(-s.width / 2 + 0.004, s.to - 0.004, -0.001), [0, 0, 1]);
    }
    const frames = this.mesh(frame, this.materials.trim, 'sail frames');
    const cloths = this.mesh(cloth, this.materials.cloth, 'sail cloth');
    sails.add(frames, cloths);
    group.add(sails);
    return sails;
  }

  /** The loop: a band of steel the ball runs round inside, its sides, and its stands. */
  loopTrack(group, hole) {
    const { THREE } = this;
    const loop = hole.loop;
    const base = groundAt(hole, loop.at[0], loop.at[1]).y;
    const [dx, dz] = loop.along;
    const [lx, lz] = [-dz, dx];
    const R = loop.radius + BALL;
    const cy = base + BALL + loop.radius;
    const band = new Builder();
    const edges = new Builder();
    const steps = 96;
    const half = loop.half + 0.004;
    const point = (phi, side) => {
      const along = R * Math.sin(phi);
      const across = loop.shift * Math.max(0, Math.min(1, phi / (Math.PI * 2))) + side;
      return [loop.at[0] + dx * along + lx * across, cy - R * Math.cos(phi), loop.at[1] + dz * along + lz * across];
    };
    const inward = (phi) => [-dx * Math.sin(phi), Math.cos(phi), -dz * Math.sin(phi)];
    for (let i = 0; i < steps; i += 1) {
      const p0 = (i / steps) * Math.PI * 2;
      const p1 = ((i + 1) / steps) * Math.PI * 2;
      const a = point(p0, -half);
      const b = point(p1, -half);
      const c = point(p1, half);
      const d = point(p0, half);
      const n0 = inward(p0);
      const n1 = inward(p1);
      band.smooth(a, b, c, n0, n1, n1);
      band.smooth(a, c, d, n0, n1, n0);
      // The same from outside.
      const o0 = n0.map((v) => -v);
      const o1 = n1.map((v) => -v);
      band.smooth(a, c, b, o0, o1, o1);
      band.smooth(a, d, c, o0, o0, o1);
      // A lip on each side, standing in towards the middle.
      for (const side of [-half, half]) {
        const e0 = point(p0, side);
        const e1 = point(p1, side);
        const f0 = e0.map((v, k) => v + n0[k] * 0.012);
        const f1 = e1.map((v, k) => v + n1[k] * 0.012);
        const facing = [lx * Math.sign(side), 0, lz * Math.sign(side)];
        edges.quad(e0, e1, f1, f0, facing);
        edges.quad(e0, e1, f1, f0, facing.map((v) => -v));
      }
    }
    const steel = this.mesh(band, this.materials.metal, 'loop');
    group.add(steel, this.mesh(edges, this.materials.metal, 'loop edges'));
    // Two stands from the floor to its sides at its middle height.
    for (const side of [-half - 0.01, loop.shift + half + 0.01]) {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, cy - base), this.materials.metal);
      stand.position.set(loop.at[0] + lx * side, base + (cy - base) / 2, loop.at[1]);
      stand.castShadow = true;
      group.add(stand);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.004, 16), this.materials.dark);
      foot.position.set(loop.at[0] + lx * side, base + 0.002, loop.at[1]);
      group.add(foot);
    }
  }

  sign(hole) {
    const { THREE } = this;
    const sign = new THREE.Group();
    sign.name = 'sign';
    const map = texture(THREE, signPicture(hole), { repeat: false });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.008), [
      this.materials.trim, this.materials.trim, this.materials.trim, this.materials.trim,
      new THREE.MeshStandardMaterial({ map, roughness: 0.7 }), this.materials.trim,
    ]);
    board.position.set(0, 0.14, 0);
    board.rotation.x = -0.35;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.12, 0.012), this.materials.trim);
    post.position.y = 0.06;
    for (const part of [board, post]) {
      part.castShadow = true;
      part.receiveShadow = true;
      sign.add(part);
    }
    return sign;
  }

  makePin() {
    const { THREE } = this;
    const group = new THREE.Group();
    group.name = 'pin';
    const holder = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.3, 10), this.materials.pin);
    stick.position.y = 0.15 - 0.05;
    stick.castShadow = true;
    const flags = HOLES.map((_, index) => new THREE.MeshStandardMaterial({
      map: texture(THREE, flagPicture(index), { repeat: false }), roughness: 0.8, side: THREE.DoubleSide,
    }));
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.053, 8, 1), flags[0]);
    flag.position.set(0.0445, 0.225, 0);
    flag.castShadow = true;
    holder.add(stick, flag);
    group.add(holder);
    return { group, holder, flag, flags };
  }

  makeAim() {
    const { THREE } = this;
    const group = new THREE.Group();
    group.name = 'aim';
    const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0055, 12).rotateX(-Math.PI / 2), this.materials.aim, AIM_DOTS);
    dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    dots.count = 0;
    dots.frustumCulled = false;
    dots.renderOrder = 6;
    const ring = new THREE.Mesh(new THREE.RingGeometry(BALL * 1.35, BALL * 1.6, 32).rotateX(-Math.PI / 2), this.materials.band2);
    ring.renderOrder = 6;
    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), this.materials.band2);
    band.renderOrder = 6;
    group.add(dots, ring, band);
    group.visible = false;
    return { group, dots, ring, band, matrix: new THREE.Matrix4() };
  }

  /** Shows hole `index`; rising out of the floor unless `rise` is false. */
  show(index, { rise = true } = {}) {
    for (const [i, built] of this.holes.entries()) {
      built.group.visible = i === index;
      built.group.scale.set(1, 1, 1);
    }
    this.current = index;
    this.rising = rise ? { t: 0 } : null;
    this.sinking = null;
    this.pinLift = 0;
    this.ballWas = null;
    this.pin.flag.material = this.pin.flags[index];
    const hole = HOLES[index];
    this.pin.group.position.set(hole.cup[0], groundAt(hole, hole.cup[0], hole.cup[1]).y, hole.cup[1]);
    const built = this.holes[index];
    const [w, d] = built.size;
    this.floor.scale.set(w + 0.9, 1, d + 0.9);
    this.floor.position.x = built.middle[0];
    this.floor.position.z = built.middle[1];
    this.fitShadow();
  }

  /** The hole done sinks into the floor, and hole `index` rises in its place. */
  next(index) {
    this.sinking = { from: this.current, to: index, t: 0 };
  }

  /** Whether a hole is coming or going, so that nothing is played meanwhile. */
  get changing() {
    return Boolean(this.rising || this.sinking);
  }

  /** The middle of a hole's footprint, in its axes: where the page puts the place aimed at. */
  middleOf(index = this.current) {
    return this.holes[index].middle;
  }

  /** The shadow's box, as large as the hole at the size it is drawn. */
  fitShadow() {
    const { THREE } = this;
    const scale = this.root.getWorldScale(new THREE.Vector3()).x || 1;
    const built = this.holes[this.current];
    const [mx, mz] = built.middle;
    const reach = (Math.max(...built.size) / 2 + 0.35) * scale;
    this.sun.position.set(mx + 0.7, 2.4, mz + 1.1);
    this.sun.target.position.set(mx, 0, mz);
    const camera = this.sun.shadow.camera;
    camera.left = -reach;
    camera.right = reach;
    camera.top = reach;
    camera.bottom = -reach;
    camera.near = 0.3 * scale;
    camera.far = 6 * scale;
    camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.006 * scale;
  }

  /**
   * Each frame: the hole rising or sinking, the ball where the rules have
   * it (turned as far as it rolled), the gates, the sails, the water, the
   * pin lifted out as a moving ball comes near, and the aim (`aim`:
   * `{ direction: [x, z], strength, pulling }` or null).
   */
  update(dt, { game = null, aim = null } = {}) {
    const { THREE } = this;
    this.time += dt;
    const built = this.holes[this.current];

    if (this.sinking) {
      this.sinking.t += dt;
      const t = Math.min(1, this.sinking.t / SINK_S);
      built.group.scale.y = Math.max(0.001, 1 - t * t);
      this.ball.visible = false;
      this.pin.group.visible = false;
      this.aim.group.visible = false;
      if (t >= 1) this.show(this.sinking.to);
      return;
    }
    if (this.rising) {
      this.rising.t += dt;
      const t = Math.min(1, this.rising.t / RISE_S);
      const eased = 1 - (1 - t) ** 3;
      built.group.scale.y = Math.max(0.001, eased);
      this.ball.visible = false;
      this.pin.group.visible = t > 0.6;
      this.pin.group.scale.y = Math.max(0.001, (t - 0.6) / 0.4);
      this.aim.group.visible = false;
      if (t >= 1) {
        this.rising = null;
        built.group.scale.y = 1;
        this.pin.group.scale.y = 1;
      } else {
        return;
      }
    }
    this.pin.group.visible = true;

    if (!game) return;
    const state = game.state();
    const b = state.ball;
    this.ball.visible = true;
    this.ball.position.set(b.x, b.y, b.z);
    if (this.ballWas) {
      const mx = b.x - this.ballWas[0];
      const mz = b.z - this.ballWas[2];
      const moved = Math.hypot(mx, mz);
      if (moved > 1e-7 && moved < 0.5) {
        const axis = new THREE.Vector3(-mz, 0, mx).normalize();
        this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, -moved / BALL));
      }
    }
    this.ballWas = [b.x, b.y, b.z];

    // The gates and the sails, where the rules have them.
    const hole = HOLES[this.current];
    hole.gates.forEach((gate, i) => {
      const at = state.gates[i];
      built.gates[i].position.set(at.x, 0, at.z);
    });
    if (built.sails) built.sails.rotation.z = state.sails;
    // The water ripples along.
    this.ripples.offset.set(this.time * 0.05, this.time * 0.08);

    // The pin, lifted out of the cup as a moving ball comes near, and kept out once it is in.
    const near = Math.hypot(b.x - hole.cup[0], b.z - hole.cup[1]);
    const wanted = state.holed || state.done || (b.speed > 0.05 && near < LIFT_NEAR) ? 1 : (state.resting ? 0 : this.pinLift > 0 ? 1 : 0);
    this.pinLift += Math.max(-dt * 2, Math.min(dt * 3, wanted - this.pinLift));
    const lift = this.pinLift * this.pinLift * (3 - 2 * this.pinLift);
    this.pin.holder.position.set(lift * -0.06, lift * 0.16, lift * 0.03);
    this.pin.holder.rotation.z = lift * 0.45;
    this.pin.flag.rotation.y = Math.sin(this.time * 2.3) * 0.12;

    this.drawAim(game, aim);
  }

  /** The dotted line ahead of the ball, as long as the putt is strong, stopping where the ball would meet something. */
  drawAim(game, aim) {
    const shown = Boolean(aim && game.resting && !this.changing);
    this.aim.group.visible = shown;
    if (!shown) return;
    const { dots, ring, band, matrix } = this.aim;
    const b = game.state().ball;
    const [dx, dz] = aim.direction;
    const length = 0.12 + aim.strength * AIM_LONGEST;
    const clear = game.clearAlong([dx, dz], length);
    const spacing = 0.03;
    const count = Math.min(AIM_DOTS, Math.floor(clear / spacing));
    const hole = HOLES[this.current];
    for (let i = 0; i < count; i += 1) {
      const t = (i + 1) * spacing;
      const x = b.x + dx * t;
      const z = b.z + dz * t;
      const y = groundAt(hole, x, z).y + 0.0012;
      const size = 1 - (i / AIM_DOTS) * 0.5;
      matrix.makeScale(size, 1, size).setPosition(x, y, z);
      dots.setMatrixAt(i, matrix);
    }
    dots.count = count;
    dots.instanceMatrix.needsUpdate = true;
    const ground = groundAt(hole, b.x, b.z).y + 0.0012;
    ring.position.set(b.x, ground, b.z);
    // The band behind the ball, stretched as far as it is pulled.
    const back = 0.02 + aim.strength * 0.22;
    band.visible = aim.pulling;
    band.position.set(b.x, ground + 0.0004, b.z);
    band.rotation.y = Math.atan2(-dx, -dz);
    band.scale.set(0.012 + aim.strength * 0.01, 1, back);
  }

  /** Where the ball is in the world. */
  ballInWorld() {
    return this.ball.getWorldPosition(new this.THREE.Vector3());
  }

  /** A point in the hole's axes, in the world. */
  toWorld(x, y, z) {
    this.root.updateMatrixWorld();
    return new this.THREE.Vector3(x, y, z).applyMatrix4(this.root.matrixWorld);
  }

  /**
   * Everything it draws made ready before it is first shown: every hole's
   * materials compiled with the course's own sky and sun among the scene's
   * lights, their shapes and pictures sent to the graphics chip, and the
   * shadow map drawn, by drawing all nine holes once in front of `camera`
   * and taking them away again. Pages do this behind their start screen,
   * and again after a lost context is given back.
   */
  warmUp(renderer, scene, camera) {
    const { THREE } = this;
    const groups = this.holes.map((built) => built.group);
    const parts = [this.root, ...groups, this.ball, this.pin.group, this.aim.group];
    const shown = parts.map((part) => part.visible);
    const place = [this.root.position.clone(), this.root.quaternion.clone(), this.root.scale.clone()];
    for (const part of parts) part.visible = true;
    this.aim.dots.count = 3;
    camera.updateMatrixWorld();
    const ahead = new THREE.Vector3(0, -0.8, -1.6).applyMatrix4(camera.matrixWorld);
    this.root.position.copy(ahead);
    this.root.quaternion.identity();
    this.root.scale.setScalar(1);
    this.root.updateMatrixWorld(true);
    try {
      renderer.compile(scene, camera);
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    } finally {
      parts.forEach((part, i) => {
        part.visible = shown[i];
      });
      this.aim.dots.count = 0;
      this.root.position.copy(place[0]);
      this.root.quaternion.copy(place[1]);
      this.root.scale.copy(place[2]);
      this.root.updateMatrixWorld(true);
      renderer.clear();
    }
  }

  state() {
    return {
      hole: this.current,
      changing: this.changing,
      pinLifted: this.pinLift > 0.5,
      ball: this.ball.visible ? this.ball.position.toArray() : null,
      aimShown: this.aim.group.visible,
      aimDots: this.aim.dots.count,
      sails: this.holes[this.current].sails ? this.holes[this.current].sails.rotation.z : null,
      gates: this.holes[this.current].gates.map((gate) => gate.position.toArray()),
    };
  }
}

// ------------------------------------------------------------------ the outline before it is put down

/**
 * A hole's footprint on the floor, drawn round the place it would go: its
 * origin is the middle of the footprint. A spot marks the tee, and an
 * arrow the way it is played.
 */
export function holeOutline(THREE, index, { dashed = false, colour = 0xf4f0ff } = {}) {
  const hole = HOLES[index];
  const { x0, x1, z0, z1 } = hole.box;
  const mx = (x0 + x1) / 2;
  const mz = (z0 + z1) / 2;
  const group = new THREE.Group();
  group.name = dashed ? 'outline, dashed' : 'outline';
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const position = [];
  const index3 = [];
  const width = 0.014;
  const points = [...hole.outline, hole.outline[0]].map(([x, z]) => [x - mx, z - mz]);
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const total = lengths[lengths.length - 1];
  const at = (s) => {
    let i = 1;
    while (i < lengths.length - 1 && lengths[i] < s) i += 1;
    const t = (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: bx - ax, dz: bz - az };
  };
  const strip = (from, to) => {
    const steps = Math.max(1, Math.ceil((to - from) / 0.02));
    const first = position.length / 3;
    for (let k = 0; k <= steps; k += 1) {
      const p = at(from + ((to - from) * k) / steps);
      const l = Math.hypot(p.dx, p.dz) || 1;
      const nx = -p.dz / l;
      const nz = p.dx / l;
      position.push(p.x - (nx * width) / 2, 0, p.z - (nz * width) / 2, p.x + (nx * width) / 2, 0, p.z + (nz * width) / 2);
      if (k) {
        const j = first + 2 * (k - 1);
        index3.push(j, j + 1, j + 3, j, j + 3, j + 2);
      }
    }
  };
  if (dashed) {
    const count = Math.max(4, Math.round(total / 0.08));
    const step = total / count;
    for (let i = 0; i < count; i += 1) strip(i * step, i * step + step * 0.55);
  } else {
    strip(0, total);
  }
  const band = new THREE.BufferGeometry();
  band.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  band.setIndex(index3);
  group.add(new THREE.Mesh(band, material));
  // The tee, and an arrow the way the hole is played.
  const tee = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24).rotateX(-Math.PI / 2), material);
  tee.position.set(hole.tee[0] - mx, 0, hole.tee[1] - mz);
  const arrow = new THREE.Shape();
  arrow.moveTo(0, -0.09);
  arrow.lineTo(0.05, -0.02);
  arrow.lineTo(0.018, -0.02);
  arrow.lineTo(0.018, 0.05);
  arrow.lineTo(-0.018, 0.05);
  arrow.lineTo(-0.018, -0.02);
  arrow.lineTo(-0.05, -0.02);
  arrow.closePath();
  const pointer = new THREE.Mesh(new THREE.ShapeGeometry(arrow).rotateX(Math.PI / 2), material);
  pointer.position.set(hole.tee[0] - mx, 0, hole.tee[1] - mz - 0.2);
  group.add(tee, pointer);
  if (!dashed) {
    const fill = new THREE.Mesh(
      new THREE.ShapeGeometry(new THREE.Shape(points.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.1, depthWrite: false }),
    );
    group.add(fill);
  }
  for (const part of group.children) part.renderOrder = 5;
  return group;
}

// ------------------------------------------------------------------ the sounds

/**
 * The course's sounds, made as they are played (Web Audio), nothing
 * recorded: the putter's tock, the ball rolling (on felt, wood, steel or
 * the real floor, as loud as it is fast), knocks on rails, blocks, posts,
 * gates, sails, walls and furniture, the cup's rattle and plunk, a lip out,
 * a splash in the stream, a whoosh round the loop, a ball dropping, and a
 * tune for each score. The live context is made and resumed from a tap
 * (`wake`); `new GolfSounds(context)` plays into another, such as an
 * `OfflineAudioContext`.
 */
export class GolfSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    this.roll = null;
    if (context) this.attach(context);
  }

  attach(context) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = seeded(7);
    let low = 0;
    for (let i = 0; i < length; i += 1) {
      const white = random() * 2 - 1;
      low = 0.96 * low + 0.04 * white;
      data[i] = 0.6 * white + 2 * low;
    }
    this.out = context.createGain();
    this.out.gain.value = 0.8;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -14;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.003;
    squeeze.release.value = 0.2;
    this.out.connect(squeeze).connect(context.destination);
    this.random = seeded(19);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() {
    return Boolean(this.on && this.context && (!this.live || this.context.state === 'running'));
  }

  /** A sound for `kind`, as loud as `strength` (0 to 1), at `when` on the context's clock. */
  play(kind, strength = 1, when = null) {
    if (!this.ready) return;
    const ctx = this.context;
    const now = when ?? ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = Math.min(1, Math.max(0.05, strength));
    out.connect(this.out);
    const make = SOUNDS[kind];
    if (make) make({ ctx, now, out, noise: this.noise, random: this.random });
  }

  /** What has just happened on the hole, heard. */
  hear(events) {
    for (const event of events) {
      const by = (speed, full) => Math.min(1, 0.25 + speed / full);
      switch (event.type) {
        case 'putt': this.play('putt', 0.45 + 0.55 * event.strength); break;
        case 'knock': {
          const kind = { rail: 'rail', block: 'block', mill: 'block', base: 'block', post: 'post', gate: 'gate', sail: 'sail', wall: 'wall', furniture: 'wall' }[event.what] || 'block';
          this.play(kind, by(event.speed, 1.6));
          break;
        }
        case 'lip': this.play('lip', by(event.speed, 1.2)); break;
        case 'holed': this.play('cup', 1); break;
        case 'splash': this.play('splash', 1); break;
        case 'drop': this.play('drop', by(event.speed, 1.5)); break;
        case 'off': this.play('off', 0.8); break;
        case 'loopIn': this.play('loop', by(event.speed, 2)); break;
        case 'loopDone': if (event.made) this.play('ding', 0.7); break;
        case 'again': this.play('again', 0.7, this.context ? this.context.currentTime + 0.3 : null); break;
        default: break;
      }
    }
  }

  /** The tune for a score on a hole. */
  score(score, par) {
    if (!this.ready) return;
    const later = this.context.currentTime + 0.55;
    if (score === 1) this.play('ace', 1, later);
    else if (score < par) this.play('birdie', 0.9, later);
    else if (score === par) this.play('par', 0.8, later);
    else this.play('bogey', 0.6, later);
  }

  /** Each frame: the ball's roll, as loud as it is fast, and as its surface sounds. */
  update(state) {
    if (!this.ready) {
      if (this.roll) this.stopRoll();
      return;
    }
    const b = state && state.ball;
    const rolling = b && (b.mode === 'rolling' || b.mode === 'loop') && b.speed > 0.03;
    if (!rolling) {
      if (this.roll) this.stopRoll();
      return;
    }
    if (!this.roll) this.startRoll();
    const ctx = this.context;
    const speed = b.mode === 'loop' && b.loop ? Math.abs(b.loop.v) : b.speed;
    const surface = b.mode === 'loop' ? 'metal' : b.surface;
    const tone = { felt: 260, wood: 650, metal: 1500, floor: 420 }[surface] || 260;
    const level = Math.min(1, speed / 1.8) * ({ felt: 0.09, wood: 0.18, metal: 0.16, floor: 0.12 }[surface] || 0.09);
    this.roll.band.frequency.setTargetAtTime(tone * (0.8 + speed * 0.3), ctx.currentTime, 0.05);
    this.roll.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.04);
  }

  startRoll() {
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 300;
    band.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    source.connect(band).connect(gain).connect(this.out);
    source.start();
    this.roll = { source, band, gain };
  }

  stopRoll() {
    const { source, gain } = this.roll;
    const ctx = this.context;
    if (ctx) {
      gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
      source.stop(ctx.currentTime + 0.3);
    }
    this.roll = null;
  }
}

function tone({ ctx, now, out }, frequency, to, length, level, type = 'sine', at = 0) {
  const start = now + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (to !== frequency) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

function hiss({ ctx, now, out, noise, random }, low, high, length, level, { rise = 0.003, q = 0.8, at = 0 } = {}) {
  const start = now + at;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(low, start);
  if (high !== low) band.frequency.exponentialRampToValueAtTime(high, start + length);
  band.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band).connect(gain).connect(out);
  source.start(start, random() * 1.2);
  source.stop(start + length + 0.02);
}

/** A struck bell: partials at their own ratios, each dying at its own rate. */
function bell(sound, frequency, level, at = 0, length = 1.2) {
  for (const [ratio, share, die] of [[1, 1, 1], [2.76, 0.4, 0.5], [5.4, 0.18, 0.3]]) {
    tone(sound, frequency * ratio, frequency * ratio, length * die, level * share, 'sine', at);
  }
}

/** A knock of wood or plastic: a short resonant body and a click. */
function knock(sound, body, level, click = 2400) {
  tone(sound, body, body * 0.92, 0.07, level);
  tone(sound, body * 2.3, body * 2.2, 0.035, level * 0.35);
  hiss(sound, click, click, 0.025, level * 0.4, { q: 1.6 });
}

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);

const SOUNDS = {
  // The putter: a firm tock of a metal face on the ball.
  putt: (s) => {
    tone(s, 1420, 1300, 0.06, 0.45);
    tone(s, 3100, 2900, 0.03, 0.18);
    hiss(s, 5000, 3000, 0.03, 0.25, { q: 1.2 });
    tone(s, 220, 180, 0.05, 0.2);
  },
  rail: (s) => knock(s, 520, 0.5, 2000),
  block: (s) => knock(s, 380, 0.55, 1600),
  gate: (s) => knock(s, 330, 0.55, 1400),
  sail: (s) => knock(s, 290, 0.5, 1300),
  wall: (s) => {
    tone(s, 140, 110, 0.09, 0.55);
    hiss(s, 900, 500, 0.05, 0.3, { q: 0.8 });
  },
  // A rubber post: a springy boing.
  post: (s) => {
    tone(s, 620, 380, 0.16, 0.4, 'triangle');
    tone(s, 180, 150, 0.06, 0.3);
  },
  // The cup: a rattle on the rim, then the plunk at the bottom.
  cup: (s) => {
    tone(s, 2100, 1900, 0.04, 0.25);
    tone(s, 1800, 1650, 0.04, 0.22, 'sine', 0.06);
    tone(s, 2300, 2100, 0.03, 0.15, 'sine', 0.11);
    tone(s, 170, 120, 0.16, 0.7, 'sine', 0.2);
    hiss(s, 700, 300, 0.12, 0.3, { at: 0.2 });
  },
  lip: (s) => {
    tone(s, 1900, 1700, 0.05, 0.3);
    tone(s, 900, 800, 0.05, 0.15, 'sine', 0.02);
  },
  splash: (s) => {
    hiss(s, 2400, 600, 0.5, 0.45, { rise: 0.01, q: 0.6 });
    tone(s, 520, 160, 0.2, 0.4, 'sine', 0.02);
    tone(s, 1200, 700, 0.06, 0.15, 'sine', 0.15);
  },
  drop: (s) => {
    tone(s, 160, 120, 0.08, 0.5);
    hiss(s, 1100, 700, 0.04, 0.2);
  },
  // Off the course: a little bounce, and a falling "oh no".
  off: (s) => {
    tone(s, 520, 300, 0.18, 0.3, 'triangle', 0.05);
    tone(s, 390, 220, 0.25, 0.28, 'triangle', 0.25);
  },
  loop: (s) => {
    hiss(s, 600, 2600, 0.45, 0.3, { rise: 0.15, q: 2 });
    tone(s, 300, 900, 0.45, 0.12, 'sine');
  },
  ding: (s) => bell(s, NOTE(84), 0.35),
  again: (s) => {
    tone(s, NOTE(67), NOTE(67), 0.2, 0.25, 'triangle');
    tone(s, NOTE(62), NOTE(62), 0.3, 0.25, 'triangle', 0.18);
  },
  par: (s) => {
    bell(s, NOTE(72), 0.35);
    bell(s, NOTE(79), 0.35, 0.16);
  },
  birdie: (s) => {
    bell(s, NOTE(76), 0.35);
    bell(s, NOTE(79), 0.35, 0.12);
    bell(s, NOTE(84), 0.4, 0.24, 1.6);
  },
  bogey: (s) => {
    tone(s, NOTE(60), NOTE(60), 0.25, 0.25, 'triangle');
    tone(s, NOTE(55), NOTE(55), 0.4, 0.22, 'triangle', 0.2);
  },
  // A hole in one: bells running up, and a sparkle.
  ace: (s) => {
    [72, 76, 79, 84, 88, 91].forEach((n, i) => bell(s, NOTE(n), 0.32, i * 0.085, 1.4));
    for (let i = 0; i < 10; i += 1) tone(s, 3000 + s.random() * 3000, 2500, 0.08, 0.05, 'sine', 0.55 + i * 0.05);
    bell(s, NOTE(96), 0.3, 0.55, 2);
  },
  // The round done: a fanfare.
  round: (s) => {
    [[67, 0], [72, 0.15], [76, 0.3], [79, 0.45], [76, 0.66], [79, 0.78]].forEach(([n, at]) => {
      tone(s, NOTE(n), NOTE(n), 0.3, 0.2, 'sawtooth', at);
      bell(s, NOTE(n), 0.2, at);
    });
    bell(s, NOTE(84), 0.35, 0.95, 2.2);
  },
  // A hole rising out of the floor.
  rise: (s) => hiss(s, 300, 1400, 0.5, 0.12, { rise: 0.2, q: 1.2 }),
};
