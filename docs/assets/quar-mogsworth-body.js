/* Mogsworth's body: his skeleton at rest, and the skin made round it.
 *
 * No Three.js here: plain numbers, so that Node can build him and a worker can.
 * Metres; +z the way he faces, +y up, +x his left. At rest he stands square,
 * his tail straight out behind him. Sizes are a middling domestic cat's
 * (25 cm at the shoulder, 45 cm from chest to rump), not measured from one. */

const L = (x, y, z) => [x, y, z];
/** The joints at rest. Paired ones are the left's (+x); the right's are mirrored. */
export const REST = {
  pelvis: L(0, 0.226, -0.112), lumbar: L(0, 0.234, -0.055), thorax: L(0, 0.232, 0.015), chest: L(0, 0.232, 0.08),
  neck: L(0, 0.236, 0.118), neck2: L(0, 0.256, 0.146), head: L(0, 0.274, 0.172), jaw: L(0, 0.274, 0.198),
  ear: null, lidU: null, lidD: null,
  scap: L(0.022, 0.248, 0.082), hum: L(0.036, 0.178, 0.119), rad: L(0.036, 0.121, 0.062), paw: L(0.031, 0.036, 0.074), toe: L(0.031, 0.013, 0.09), toeEnd: L(0.031, 0.008, 0.112),
  haunch: L(0.026, 0.212, -0.112), fem: L(0.026, 0.212, -0.112), tib: L(0.044, 0.153, -0.034), met: L(0.036, 0.088, -0.129), toeH: L(0.036, 0.033, -0.101), toeHEnd: L(0.036, 0.028, -0.077),
};
/** Where his feet stand when he stands square (he is made with his hind legs half folded: neither standing nor sitting then bends them far). */
export const STANDS = { toe: [0.031, 0.013, 0.09], toeH: [0.032, 0.013, -0.112] };
export const HEAD_AT = [0, 0.282, 0.203];
/** His head's measures below are for a small cat's: made this much larger. */
export const HEAD_SIZE = 1.16;
/** His eyes: where, how large, how far each looks outward (radians), and how the corners slant. */
export const EYE = { at: [0.0172, 0.0035, 0.0205].map((v) => v * HEAD_SIZE), r: 0.0108 * HEAD_SIZE, out: 0.25, slant: 0.3 };
REST.lidU = REST.lidD = [HEAD_AT[0] + EYE.at[0], HEAD_AT[1] + EYE.at[1], HEAD_AT[2] + EYE.at[2]];
REST.ear = [0.0232 * HEAD_SIZE, HEAD_AT[1] + 0.0215 * HEAD_SIZE, HEAD_AT[2] - 0.006 * HEAD_SIZE];
export const TAIL = { bones: 9, from: [0, 0.226, -0.146], step: 0.0315 };
const PAIRED = ['lidU', 'lidD', 'ear', 'scap', 'hum', 'rad', 'paw', 'toe', 'haunch', 'fem', 'tib', 'met', 'toeH'];
export const BONES = ['pelvis', 'lumbar', 'thorax', 'chest', 'neck', 'neck2', 'head', 'jaw',
  ...Array.from({ length: TAIL.bones }, (_, i) => `tail${i}`), ...PAIRED.flatMap((n) => [`${n}L`, `${n}R`])];
export const BONE = Object.fromEntries(BONES.map((n, i) => [n, i]));
export function restOf(name) {
  if (name.startsWith('tail')) return [0, TAIL.from[1], TAIL.from[2] - TAIL.step * Number(name.slice(4))];
  const side = name.slice(-1);
  const one = REST[name] ?? REST[name.slice(0, -1)];
  return side === 'R' && !REST[name] ? [-one[0], one[1], one[2]] : [...one];
}

/* The flesh: round cones between two points, squeezed sideways by `sx`, each
 * melting into what is there within `k`. `bone` is one bone or two (the
 * second taking over along it); `fur` its hair's length; `flow` which way the
 * hair lies (from a to b unless given). */
const P = [];
const cone = (bone, a, b, ra, rb, { sx = 1, k = 0.012, fur = 0.007, flow = null, pair = false, only = null } = {}) => {
  const add = (side) => {
    const m = (p) => [p[0] * side, p[1], p[2]];
    const names = (Array.isArray(bone) ? bone : [bone, bone]).map((n) => BONE[pair ? `${n}${side > 0 ? 'L' : 'R'}` : n] ?? BONE[n]);
    P.push({ bones: names, a: m(a), b: m(b), ra, rb, sx, k, fur, flow: flow ? m(flow) : null, only });
  };
  add(1);
  if (pair) add(-1);
};
const R = REST;
const plus = (a, b) => a.map((v, i) => v + b[i]);
const H = (x, y, z) => plus(HEAD_AT, [x * HEAD_SIZE, y * HEAD_SIZE, z * HEAD_SIZE]);
const headCone = (bone, a, b, ra, rb, more) => cone(bone, a, b, ra * HEAD_SIZE, rb * HEAD_SIZE, more);
const BACK = [0, -0.25, -1];

// The trunk: a deep, narrow chest, a tucked waist, the rump.
cone(['chest', 'thorax'], [0, 0.192, 0.092], [0, 0.19, 0.02], 0.05, 0.0575, { sx: 0.8, k: 0.02, flow: BACK, fur: 0.0085 });
cone(['thorax', 'lumbar'], [0, 0.192, 0.02], [0, 0.198, -0.06], 0.0575, 0.049, { sx: 0.86, k: 0.02, flow: BACK, fur: 0.009 });
cone(['lumbar', 'pelvis'], [0, 0.2, -0.06], [0, 0.205, -0.118], 0.049, 0.045, { sx: 0.96, k: 0.02, flow: BACK, fur: 0.009 });
cone('chest', [0, 0.2, 0.108], [0, 0.166, 0.092], 0.036, 0.03, { sx: 1.18, k: 0.03, flow: [0, -1, -0.15], fur: 0.012 });
cone('lumbar', [0, 0.156, -0.03], [0, 0.158, -0.072], 0.015, 0.018, { sx: 1.2, k: 0.022, flow: BACK, fur: 0.012 });
cone(['neck', 'neck2'], [0, 0.209, 0.1], [0, 0.257, 0.158], 0.053, 0.04, { sx: 0.9, k: 0.028, flow: [0, -0.6, -1], fur: 0.012 });
// Forelegs.
cone('scap', [0.03, 0.226, 0.085], R.hum, 0.02, 0.0205, { sx: 0.58, k: 0.026, flow: [0, -0.8, -0.6], fur: 0.0075, pair: true });
cone('hum', R.hum, R.rad, 0.0215, 0.0178, { sx: 0.72, k: 0.024, flow: [0, -1, -0.4], fur: 0.007, pair: true });
cone('rad', R.rad, R.paw, 0.0165, 0.0098, { sx: 0.86, k: 0.009, flow: [0, -1, -0.1], fur: 0.0045, pair: true });
cone('paw', R.paw, R.toe, 0.0102, 0.0112, { sx: 1.08, k: 0.007, flow: [0, -0.7, 0.7], fur: 0.0032, pair: true });
for (const [x, z, r] of [[-0.0098, -0.004, 0.0056], [-0.0036, 0.0015, 0.0062], [0.0036, 0.0015, 0.0062], [0.0098, -0.004, 0.0056]]) {
  cone('toe', plus(R.toe, [x * 0.8, 0.001, 0.002]), plus(R.toe, [x, -0.0046, 0.0145 + z]), r, r * 0.98, { k: 0.0026, flow: [0, -0.4, 1], fur: 0.0026, pair: true });
}
// Hind legs: the thigh's flat muscle, the ham behind it, the shank, the long foot.
cone(['haunch', 'fem'], [0.026, 0.203, -0.106], R.tib, 0.041, 0.0215, { sx: 0.62, k: 0.02, flow: [0, -1, -0.35], fur: 0.0085, pair: true });
cone(['haunch', 'fem'], [0.03, 0.19, -0.132], [0.04, 0.142, -0.068], 0.032, 0.021, { sx: 0.6, k: 0.02, flow: [0, -1, -0.35], fur: 0.0085, pair: true });
cone('tib', R.tib, R.met, 0.0205, 0.0088, { sx: 0.74, k: 0.012, flow: [0, -1, -0.6], fur: 0.006, pair: true });
cone('tib', [0.041, 0.139, -0.07], [0.036, 0.092, -0.134], 0.012, 0.0055, { sx: 0.7, k: 0.012, flow: [0, -1, -0.6], fur: 0.007, pair: true });
cone('met', plus(R.met, [0, 0.001, -0.003]), R.toeH, 0.0092, 0.0098, { sx: 0.98, k: 0.007, flow: [0, -1, 0.3], fur: 0.0035, pair: true });
for (const [x, z, r] of [[-0.0092, -0.004, 0.0053], [-0.0033, 0.0015, 0.0059], [0.0033, 0.0015, 0.0059], [0.0092, -0.004, 0.0053]]) {
  cone('toeH', plus(R.toeH, [x * 0.8, 0.001, 0.002]), plus(R.toeH, [x, -0.0046, 0.0145 + z]), r, r * 0.98, { k: 0.0026, flow: [0, -0.4, 1], fur: 0.0026, pair: true });
}
// The tail.
for (let i = 0; i < TAIL.bones; i += 1) {
  const r = (t) => 0.0128 - 0.0058 * t;
  const at = (n) => [0, TAIL.from[1], TAIL.from[2] - TAIL.step * n];
  cone(`tail${i}`, i ? at(i) : [0, 0.222, -0.13], at(i + 1), i ? r(i / TAIL.bones) : 0.019, r((i + 1) / TAIL.bones), { k: i ? 0.004 : 0.02, flow: [0, 0, -1], fur: 0.0095 });
}
// The head: skull, cheekbones, brows, the bridge of the nose, the two pads the whiskers grow from.
headCone('head', H(0, 0.0035, -0.012), H(0, 0.0025, 0.004), 0.0305, 0.0295, { sx: 1.12, k: 0.012, flow: [0, 0.2, -1], fur: 0.005 });
headCone('head', H(0.0215, -0.0085, -0.006), H(0.0255, -0.0105, 0.006), 0.0185, 0.0152, { k: 0.012, flow: [0.5, -0.25, -1], fur: 0.0095, pair: true });
// The root of each ear: muscle and thick fur that the ear rises out of, behind its opening and down its outer side.
headCone('head', H(0.0175, 0.007, -0.012), H(0.0245, 0.0205, -0.0135), 0.0145, 0.0085, { k: 0.02, flow: [0.35, 0.8, -0.45], fur: 0.007, pair: true });
headCone('head', H(0.0235, 0.001, -0.0085), H(0.0305, 0.0135, -0.008), 0.0135, 0.0072, { k: 0.018, flow: [0.35, 0.8, -0.45], fur: 0.007, pair: true });
// Round each eye: the brow over it, the cheekbone under it, and between it and the nose.
headCone('head', H(0.0195, 0.0142, 0.012), H(0.0105, 0.0128, 0.0195), 0.0104, 0.009, { k: 0.008, flow: [0.15, 0.7, -0.7], fur: 0.0034, pair: true });
headCone('head', H(0.0235, -0.0075, 0.0135), H(0.0122, -0.0102, 0.0235), 0.0098, 0.0082, { k: 0.008, flow: [0.7, -0.4, -0.6], fur: 0.0036, pair: true });
headCone('head', H(0, 0.0118, 0.0195), H(0, -0.0092, 0.0415), 0.0112, 0.0056, { k: 0.008, flow: [0, 0.6, -0.8], fur: 0.0019 });
headCone('head', H(0.006, -0.0182, 0.029), H(0.0056, -0.0172, 0.0415), 0.0092, 0.0074, { k: 0.0035, flow: [0.8, -0.25, -0.5], fur: 0.0026, pair: true });
// The lower jaw, a piece of its own so that he can yawn.
headCone('jaw', H(0.0135, -0.0205, 0.002), H(0.003, -0.0258, 0.0275), 0.0092, 0.0058, { k: 0.008, flow: [0.3, -0.4, -1], fur: 0.0055, pair: true, only: 'jaw' });
headCone('jaw', H(0, -0.0252, 0.024), H(0, -0.0248, 0.0345), 0.0066, 0.0056, { k: 0.006, flow: [0, -0.7, -0.6], fur: 0.0034, only: 'jaw' });
export const FLESH = P;

/** How far a point is from one round cone, and how far along it (0 to 1). */
function coneAt(o, x, y, z) {
  const cx = (o.a[0] + o.b[0]) / 2;
  const px = cx + (x - cx) / o.sx;
  const ax = cx + (o.a[0] - cx) / o.sx;
  const bx = cx + (o.b[0] - cx) / o.sx;
  const dx = bx - ax; const dy = o.b[1] - o.a[1]; const dz = o.b[2] - o.a[2];
  const qx = px - ax; const qy = y - o.a[1]; const qz = z - o.a[2];
  const l2 = dx * dx + dy * dy + dz * dz;
  // (The slope of the radius shifts the nearest point along the axis.)
  const len = Math.sqrt(l2);
  const slope = (o.ra - o.rb) / len;
  const along = (qx * dx + qy * dy + qz * dz) / len;
  const out = Math.sqrt(Math.max(0, qx * qx + qy * qy + qz * qz - along * along));
  const t = Math.max(0, Math.min(1, (along - out * slope / Math.sqrt(Math.max(0.05, 1 - slope * slope))) / len));
  const ex = qx - dx * t; const ey = qy - dy * t; const ez = qz - dz * t;
  coneAt.t = t;
  return (Math.sqrt(ex * ex + ey * ey + ez * ez) - (o.ra + (o.rb - o.ra) * t)) * Math.min(1, o.sx);
}
const smooth = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const EYES = [1, -1].map((s) => [HEAD_AT[0] + s * EYE.at[0], HEAD_AT[1] + EYE.at[1], HEAD_AT[2] + EYE.at[2]]);

/** The skin: negative inside. `list` the flesh to ask. */
export function field(x, y, z, list, jaw = false) {
  let d = 1;
  for (const o of list) d = smooth(d, coneAt(o, x, y, z), o.k);
  if (!jaw) {
    // The sockets his eyes sit in.
    for (const e of EYES) {
      const s = EYE.r * 1.02 - Math.hypot(x - e[0], y - e[1], z - e[2]);
      d = -smooth(-d, -s, 0.0022);
    }
  }
  return d;
}

/** Surface nets on a grid whose lines may be unevenly spaced: the skin as points and triangles. */
function nets(xs, ys, zs, value) {
  const [nx, ny, nz] = [xs.length, ys.length, zs.length];
  const v = value;
  const at = (i, j, k) => i + nx * (j + ny * k);
  const index = new Int32Array(nx * ny * nz).fill(-1);
  const points = [];
  const faces = [];
  for (let k = 0; k < nz - 1; k += 1) for (let j = 0; j < ny - 1; j += 1) for (let i = 0; i < nx - 1; i += 1) {
    let inside = 0;
    const c = at(i, j, k);
    for (let n = 0; n < 8; n += 1) if (v[c + (n & 1) + ((n >> 1) & 1) * nx + (n >> 2) * nx * ny] < 0) inside += 1;
    if (!inside || inside === 8) continue;
    let sx = 0; let sy = 0; let sz = 0; let count = 0;
    for (let e = 0; e < 12; e += 1) {
      const axis = e >> 2;
      const [p, q] = [e & 1, (e >> 1) & 1];
      const o = axis === 0 ? [0, p, q] : axis === 1 ? [p, 0, q] : [p, q, 0];
      const c0 = at(i + o[0], j + o[1], k + o[2]);
      const c1 = c0 + (axis === 0 ? 1 : axis === 1 ? nx : nx * ny);
      const [v0, v1] = [v[c0], v[c1]];
      if ((v0 < 0) === (v1 < 0)) continue;
      const t = v0 / (v0 - v1);
      const X = [xs[i + o[0]], ys[j + o[1]], zs[k + o[2]]];
      X[axis] += t * (axis === 0 ? xs[i + 1] - xs[i] : axis === 1 ? ys[j + 1] - ys[j] : zs[k + 1] - zs[k]);
      sx += X[0]; sy += X[1]; sz += X[2]; count += 1;
    }
    index[c] = points.length / 3;
    points.push(sx / count, sy / count, sz / count);
  }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) faces.push(a, c, b, a, d, c);
    else faces.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k += 1) for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) {
    const c = at(i, j, k);
    const s = v[c] < 0;
    if (s !== (v[c + 1] < 0)) quad(index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[c], index[at(i, j - 1, k)], !s);
    if (s !== (v[c + nx] < 0)) quad(index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[c], index[at(i, j, k - 1)], !s);
    if (s !== (v[c + nx * ny] < 0)) quad(index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[c], index[at(i - 1, j, k)], !s);
  }
  return { points, faces };
}
const lines = (...parts) => {
  const out = [];
  for (const [from, to, step] of parts) {
    const n = Math.max(1, Math.round((to - from) / step));
    for (let i = 0; i < n; i += 1) out.push(from + ((to - from) * i) / n);
  }
  out.push(parts[parts.length - 1][1]);
  return out;
};

function mesh(list, xs, ys, zs, jaw) {
  const [nx, ny, nz] = [xs.length, ys.length, zs.length];
  const v = new Float32Array(nx * ny * nz).fill(1);
  // Block by block, asking only the flesh near each.
  const B = 6;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const [i1, j1, k1] = [Math.min(nx, i0 + B) - 1, Math.min(ny, j0 + B) - 1, Math.min(nz, k0 + B) - 1];
    const c = [(xs[i0] + xs[i1]) / 2, (ys[j0] + ys[j1]) / 2, (zs[k0] + zs[k1]) / 2];
    const r = Math.hypot(xs[i1] - xs[i0], ys[j1] - ys[j0], zs[k1] - zs[k0]) / 2;
    const near = list.filter((o) => coneAt(o, ...c) < (r + 0.03) );
    if (!near.length) continue;
    const middle = field(...c, near, jaw);
    if (Math.abs(middle) > r * 1.8 + 0.012) {
      if (middle < 0) for (let k = k0; k <= k1; k += 1) for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) v[i + nx * (j + ny * k)] = -1;
      continue;
    }
    for (let k = k0; k <= k1; k += 1) for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) v[i + nx * (j + ny * k)] = field(xs[i], ys[j], zs[k], near, jaw);
  }
  return nets(xs, ys, zs, v);
}
const unit = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((one) => one / l);
};

/**
 * Him, at rest: `position`, `normal`, `comb` (which way the hair lies),
 * `about` (hair's length, how much light reaches there, how bare it is, what
 * it is made of: 0 coat, 1 nose leather, 2 inside of the ear, 3 pads, 4 the
 * mouth), `bones` and `weights` (four each), `index`. `fine` over 1 is coarser.
 */
export function buildBody({ fine = 1 } = {}) {
  const out = { position: [], normal: [], comb: [], about: [], bones: [], weights: [], index: [] };
  const add = (list, xs, ys, zs, jaw) => {
    const { points, faces } = mesh(list, xs, ys, zs, jaw);
    const base = out.position.length / 3;
    const e = 0.0006;
    for (let n = 0; n < points.length; n += 3) {
      const [x, y, z] = [points[n], points[n + 1], points[n + 2]];
      const near = list.filter((o) => coneAt(o, x, y, z) < 0.07);
      const f = (a, b, c) => field(a, b, c, near, jaw);
      const normal = unit([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]);
      // Which flesh it is on: its bones, its hair.
      let least = 1;
      const dist = near.map((o) => { const d = coneAt(o, x, y, z); least = Math.min(least, d); return [o, d, coneAt.t]; });
      const w = new Map();
      let fur = 0; let sum = 0;
      const flow = [0, 0, 0];
      for (const [o, d, t] of dist) {
        const one = Math.exp(-(d - least) / 0.0065);
        const s = t * t * (3 - 2 * t);
        if (one < 0.004) continue;
        w.set(o.bones[0], (w.get(o.bones[0]) ?? 0) + one * (1 - s));
        w.set(o.bones[1], (w.get(o.bones[1]) ?? 0) + one * s);
        fur += o.fur * one; sum += one;
        const way = o.flow ? unit(o.flow) : unit(o.b.map((v, i) => v - o.a[i]));
        // (A pair's sideways flow is its own side's.)
        for (let i = 0; i < 3; i += 1) flow[i] += way[i] * one;
      }
      const best = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = best.reduce((s, one) => s + one[1], 0);
      for (let i = 0; i < 4; i += 1) { out.bones.push(best[i]?.[0] ?? 0); out.weights.push((best[i]?.[1] ?? 0) / total); }
      const along = flow.reduce((s, v, i) => s + v * normal[i], 0);
      const comb = unit(flow.map((v, i) => v - along * normal[i]));
      // How open to the light: how much of the way out is clear.
      let open = 0;
      for (const h of [0.008, 0.02, 0.045]) open += Math.max(0, Math.min(1, f(x + normal[0] * h, y + normal[1] * h, z + normal[2] * h) / h)) / 3;
      let kind = 0; let bare = 0;
      if ((z > 0 ? y < 0.0105 : y < 0.0305 && z > -0.12) && normal[1] < -0.55) { kind = 3; bare = 1; }
      const [hx, hy, hz] = [(x - HEAD_AT[0]) / HEAD_SIZE, (y - HEAD_AT[1]) / HEAD_SIZE, (z - HEAD_AT[2]) / HEAD_SIZE];
      let length = fur / sum;
      if (z > 0.15 && y > 0.22) {
        // Bare round the eyes, and in their sockets.
        const eye = Math.min(...EYES.map((c) => Math.hypot(x - c[0], y - c[1], z - c[2])));
        if (eye < EYE.r * 1.06) { bare = 1; kind = 5; }
        length *= Math.max(0.12, Math.min(1, (eye - EYE.r * 1.0) / 0.009));
        // The roof of the mouth, and the jaw's top.
        if (jaw ? normal[1] > 0.55 && Math.abs(hx) < 0.0105 && hz < 0.0365 : normal[1] < -0.8 && Math.abs(hx) < 0.0092 && hz > 0.004 && hz < 0.0385 && hy < -0.016) { kind = 4; bare = 1; }
        if (!jaw && hz > 0.03) {
          // Short round the nose, so that none grows through it; and the crease from the nose down to the lip.
          length *= Math.max(0.02, Math.min(1, (Math.hypot(hx * 0.85, hy + 0.0118, (hz - 0.0463) * 0.8) - 0.0058) / 0.006));
          const crease = Math.max(0, 1 - Math.abs(hx) / 0.0022) * Math.max(0, Math.min(1, (-0.0135 - hy) / 0.002));
          length *= 1 - 0.85 * crease; open *= 1 - 0.8 * crease;
        }
      }
      out.position.push(x, y, z); out.normal.push(...normal); out.comb.push(...comb);
      out.about.push(bare ? 0 : length, 0.25 + 0.75 * open, bare, kind);
    }
    for (const n of faces) out.index.push(base + n);
  };
  const f = fine;
  const hz = HEAD_AT[2]; const hy = HEAD_AT[1];
  const X = lines([-0.08, -0.05, 0.0038 * f], [-0.05, 0.05, 0.0019 * f], [0.05, 0.08, 0.0038 * f]);
  add(P.filter((o) => o.only !== 'jaw'), X, lines([-0.003, 0.03, 0.0022 * f], [0.03, hy - 0.04, 0.0042 * f], [hy - 0.04, hy + 0.05, 0.0018 * f]),
    lines([-0.45, -0.15, 0.0052 * f], [-0.15, 0.12, 0.0036 * f], [0.12, hz - 0.03, 0.0032 * f], [hz - 0.03, hz + 0.064, 0.0018 * f]), false);
  add(P.filter((o) => o.only === 'jaw'), lines([-0.036, 0.036, 0.0017 * f]), lines([hy - 0.05, hy - 0.008, 0.0017 * f]), lines([hz - 0.016, hz + 0.056, 0.0017 * f]), true);
  lids(out);
  ears(out);
  nose(out);
  mouth(out);
  return {
    position: new Float32Array(out.position), normal: new Float32Array(out.normal), comb: new Float32Array(out.comb), about: new Float32Array(out.about),
    bones: new Uint8Array(out.bones), weights: new Float32Array(out.weights), index: new Uint32Array(out.index),
  };
}

function normalsOf(points, faces) {
  const n = new Array(points.length).fill(0);
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = [faces[i] * 3, faces[i + 1] * 3, faces[i + 2] * 3];
    const u = [0, 1, 2].map((k) => points[b + k] - points[a + k]);
    const v = [0, 1, 2].map((k) => points[c + k] - points[a + k]);
    const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const at of [a, b, c]) for (let k = 0; k < 3; k += 1) n[at + k] += w[k];
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; for (let k = 0; k < 3; k += 1) n[i + k] /= l; }
  return n;
}

/** An eye's own axes: the corners' (outward), up, and the way it looks. */
export function eyeAxes(side) {
  const look = unit([Math.sin(EYE.out) * side, 0.02, Math.cos(EYE.out)]);
  const flat = unit([look[2], 0, -look[0]]);
  const rise = [look[1] * flat[2] - look[2] * flat[1], look[2] * flat[0] - look[0] * flat[2], look[0] * flat[1] - look[1] * flat[0]];
  const [c, s] = [Math.cos(EYE.slant * side), Math.sin(EYE.slant * side)];
  return { across: flat.map((v, i) => v * c + rise[i] * s), up: rise.map((v, i) => v * c - flat[i] * s), look };
}

/** The eyelids: part of a ball a little larger than the eye each, turned about the eye's middle to blink. */
export const LIDS = { upper: 0.6, lower: 0.64, corner: 1.24 };
function lids(out) {
  const [U, V] = [20, 13];
  for (const side of [1, -1]) for (const upper of [true, false]) {
    const { across, up, look } = eyeAxes(side);
    const at = [HEAD_AT[0] + EYE.at[0] * side, HEAD_AT[1] + EYE.at[1], HEAD_AT[2] + EYE.at[2]];
    const base = out.position.length / 3;
    for (let j = 0; j <= V; j += 1) for (let i = 0; i <= U; i += 1) {
      const a = ((i / U) * 2 - 1) * 1.42;
      const edge = Math.max(0.02, Math.cos(Math.min(1.5707, (Math.abs(a) / LIDS.corner) * 1.5707)));
      const open = (upper ? LIDS.upper : LIDS.lower) * edge ** 0.8;
      const lift = Math.max(0, j - 1) / (V - 1);
      // (Long enough behind that no gap opens over it as it comes down.)
      const b = (open + lift * (upper ? 2.1 : 1.45)) * (upper ? 1 : -1);
      const dir = [0, 1, 2].map((k) => across[k] * Math.sin(a) + Math.cos(a) * (look[k] * Math.cos(b) + up[k] * Math.sin(b)));
      const r = EYE.r * (j === 0 ? 1.004 : 1.075 + 0.05 * Math.min(1, lift * 8) * (1 - 0.6 * lift) - (upper ? 0 : 0.012));
      for (let k = 0; k < 3; k += 1) out.position.push(at[k] + dir[k] * r);
      out.normal.push(...dir);
      out.comb.push(...up.map((v) => v * (upper ? 1 : -1)));
      const rim = j <= 1;
      out.about.push(rim ? 0 : 0.0011 * Math.min(1, lift * 3), upper ? 0.34 + 0.3 * Math.min(1, lift * 1.6) : 0.5 + 0.4 * Math.min(1, lift * 2), rim ? 1 : 0, rim ? 5 : 0);
      out.bones.push(BONE[`${upper ? 'lidU' : 'lidD'}${side > 0 ? 'L' : 'R'}`], 0, 0, 0); out.weights.push(1, 0, 0, 0);
    }
    for (let j = 0; j < V; j += 1) for (let i = 0; i < U; i += 1) {
      const a = base + j * (U + 1) + i;
      if (upper) out.index.push(a, a + 1, a + U + 2, a, a + U + 2, a + U + 1);
      else out.index.push(a, a + U + 2, a + 1, a, a + U + 1, a + U + 2);
    }
  }
}

/** An ear's own axes: across it (towards his left), up it, and out of its opening. */
export function earAxes(side) {
  const up = unit([0.4 * side, 1, 0.02]);
  const want = [0.5 * side, 0, 1];
  const d = want.reduce((s, v, i) => s + v * up[i], 0);
  const front = unit(want.map((v, i) => v - d * up[i]));
  const across = [up[1] * front[2] - up[2] * front[1], up[2] * front[0] - up[0] * front[2], up[0] * front[1] - up[1] * front[0]];
  return { up, front, across };
}
export const EAR = { high: 0.0465, wide: 0.0192, foot: 0.4 };
/** A place on an ear: `a` round it from the middle of its back (-1 to 1, its two edges), `t` up it (0 where it leaves the skull, 1 its tip). */
export function earAt(side, a, t, inside = 0) {
  const { up, front, across } = earAxes(side);
  // It wraps well round at its foot, and opens as it rises; the outer edge bows out, the inner one stands straighter.
  const round = 2.15 - 1.05 * Math.max(0, t) ** 0.7;
  const angle = a * round;
  const up1 = Math.max(0, t);
  const r = EAR.wide * Math.max(0, 1 - up1 ** 1.55) ** 0.86 + 0.0006 - inside;
  const outer = a * side > 0 ? 1.1 : 0.94;
  const x = Math.sin(angle) * r * outer;
  const z = -Math.cos(angle) * r * 0.86;
  // The tip leans a little out and forward.
  const lean = up1 ** 2;
  const root = [REST.ear[0] * side, REST.ear[1], REST.ear[2]];
  const at = [0, 1, 2].map((k) => root[k] + across[k] * (x + side * 0.0025 * lean) + front[k] * (z + 0.005 * lean) + up[k] * up1 * EAR.high);
  if (t >= 0) return at;
  // Below, its foot draws in all round to a place deep in the skull: no edge of it is left outside.
  const deep = [HEAD_AT[0] + 0.012 * HEAD_SIZE * side, HEAD_AT[1] + 0.004 * HEAD_SIZE, HEAD_AT[2] - 0.007 * HEAD_SIZE];
  const s = Math.min(1, -t / EAR.foot);
  // (Straight down first, then in: it flares out of the head as a trumpet does.)
  return at.map((v, k) => v + (deep[k] - v) * s * (0.55 + 0.45 * s) * 0.92 - up[k] * 0.006 * Math.sin(Math.PI * s));
}

/** The ears: rolled scoops rooted in the skull, furred behind and over their rims, thin skin inside with pale hair along its edges. */
function ears(out) {
  const [U, V] = [28, 26];
  const FOOT = -EAR.foot;
  for (const side of [1, -1]) {
    const { up, front, across } = earAxes(side);
    for (const inner of [false, true]) {
      const points = []; const faces = []; const about = []; const combs = [];
      for (let j = 0; j <= V; j += 1) for (let i = 0; i <= U; i += 1) {
        const t = FOOT + (1 - FOOT) * (j / V) ** 0.92;
        const a = (i / U) * 2 - 1;
        const rim = Math.min(1 - Math.abs(a), 1 - t);
        const thick = inner ? 0.0011 * Math.min(1, rim * 7) : 0;
        points.push(...earAt(side, a, t, thick));
        const edge = Math.max(0, 1 - rim * 4.5);
        if (inner) {
          // Thin skin in the hollow; pale hair from its edges and its foot.
          const hair = Math.max(edge ** 1.4, 1 - Math.max(0, t) * 3.4);
          about.push(0.0062 * hair, 0.5 + 0.45 * Math.max(0, t), 0, 6);
          const way = across.map((v, k) => -v * a * 0.9 + up[k] * 0.9 + front[k] * 0.5);
          combs.push(...unit(way));
        } else {
          about.push(0.0026 + 0.0046 * Math.max(0, 1 - Math.max(0, t) * 1.9) + 0.0012 * edge, 0.92, 0, 0);
          combs.push(...unit(up.map((v, k) => v + across[k] * a * 0.9 * edge + front[k] * edge * 0.5)));
        }
      }
      for (let j = 0; j < V; j += 1) for (let i = 0; i < U; i += 1) {
        const c = j * (U + 1) + i;
        faces.push(c, c + 1, c + U + 2, c, c + U + 2, c + U + 1);
      }
      let normals = normalsOf(points, faces);
      const mid = Math.floor(V * 0.5) * (U + 1) + U / 2;
      const facing = [0, 1, 2].reduce((s, k) => s + normals[mid * 3 + k] * front[k], 0);
      if ((facing > 0) !== inner) { normals = normals.map((v) => -v); for (let i = 0; i < faces.length; i += 3) [faces[i + 1], faces[i + 2]] = [faces[i + 2], faces[i + 1]]; }
      const base = out.position.length / 3;
      out.position.push(...points); out.normal.push(...normals); out.about.push(...about); out.comb.push(...combs);
      for (let j = 0; j <= V; j += 1) for (let i = 0; i <= U; i += 1) {
        const t = FOOT + (1 - FOOT) * (j / V) ** 0.92;
        const move = Math.max(0, Math.min(1, (t + 0.2) * 2.4));
        out.bones.push(BONE[side > 0 ? 'earL' : 'earR'], BONE.head, 0, 0); out.weights.push(move, 1 - move, 0, 0);
      }
      for (const n of faces) out.index.push(base + n);
    }
  }
}

/** A smooth rod through a few places, as thick as told at each: his teeth, and (`flat`) his tongue. */
function rod(out, path, thick, kind, bone, flat = 1, round = 8) {
  const base = out.position.length / 3; const steps = path.length;
  for (let i = 0; i < steps; i += 1) {
    const way = unit([0, 1, 2].map((k) => path[Math.min(steps - 1, i + 1)][k] - path[Math.max(0, i - 1)][k]));
    const across = unit([way[1] * 0 + way[2] * 0 + 1 - way[0] * way[0], -way[0] * way[1], -way[0] * way[2]]);
    const up = [way[1] * across[2] - way[2] * across[1], way[2] * across[0] - way[0] * across[2], way[0] * across[1] - way[1] * across[0]];
    for (let j = 0; j < round; j += 1) {
      const a = (j / round) * Math.PI * 2; const [c, d] = [Math.cos(a), Math.sin(a)];
      // A tongue has a groove down its middle.
      const dip = flat < 1 ? 1 - 0.45 * Math.max(0, Math.abs(d) - 0.6) : 1;
      out.position.push(...[0, 1, 2].map((k) => path[i][k] + (across[k] * c + up[k] * d * flat * dip) * thick[i]));
      out.normal.push(...unit([0, 1, 2].map((k) => across[k] * c * flat + up[k] * d)));
      out.comb.push(...way); out.about.push(0, 0.9, 1, kind);
      out.bones.push(BONE[bone], 0, 0, 0); out.weights.push(1, 0, 0, 0);
    }
  }
  for (let i = 0; i < steps - 1; i += 1) for (let j = 0; j < round; j += 1) {
    const [a, b] = [base + i * round + j, base + i * round + (j + 1) % round];
    out.index.push(a, b, b + round, a, b + round, a + round);
  }
}
/** Four fangs, and a tongue lying on his lower jaw. */
function mouth(out) {
  for (const s of [1, -1]) {
    rod(out, [H(0.0056 * s, -0.0205, 0.0345), H(0.0058 * s, -0.0248, 0.0352), H(0.0059 * s, -0.027, 0.0347), H(0.0059 * s, -0.0285, 0.0338)], [0.0012, 0.001, 0.0007, 0.0001], 7, 'head');
    rod(out, [H(0.0046 * s, -0.0235, 0.0345), H(0.0051 * s, -0.0185, 0.0352), H(0.0053 * s, -0.0158, 0.0346)], [0.0012, 0.0009, 0.0001], 7, 'jaw');
  }
  const N = 9;
  rod(out, Array.from({ length: N }, (_, i) => H(0, -0.0192 + 0.0016 * Math.sin((i / (N - 1)) * 3) - 0.0004 * (i / (N - 1)), 0.002 + 0.0325 * (i / (N - 1)))),
    Array.from({ length: N }, (_, i) => (i === N - 1 ? 0.0004 : 0.0068 * Math.sqrt(1 - Math.max(0, i / (N - 1) - 0.55) ** 2 * 4.2))), 8, 'jaw', 0.34, 14);
}

/** His nose: a small wedge of leather, two nostrils and the groove between them. */
const NOSE = 1.0;
function nose(out) {
  const at = H(0, -0.0115, 0.0463);
  const list = null; void list;
  const f = (x, y, z) => {
    const ax = Math.abs(x);
    // Wide at the top, narrow below.
    const wide = 0.0058 + y * 0.42;
    let d = Math.max(Math.hypot(Math.max(0, ax - wide * 0.55), y * 0.95, z * 0.95) - 0.0036, -1);
    d = smooth(d, Math.hypot(ax - 0.0042, y + 0.0002, z + 0.0014) - 0.0026, 0.002);
    const hole = 0.00125 - Math.hypot((ax - 0.0036) * 0.8, y + 0.0009 - (ax - 0.0036) * 0.5, (z - 0.0026) * 0.6);
    d = -smooth(-d, -hole, 0.0008);
    const groove = 0.0004 - Math.hypot(ax, (z - 0.0036) * 0.55);
    return -smooth(-d, -groove, 0.0007);
  };
  const g = lines([-0.0088, 0.0088, 0.00055]);
  const n = g.length;
  const v = new Float32Array(n * n * n);
  for (let k = 0; k < n; k += 1) for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) v[i + n * (j + n * k)] = f(g[i], g[j], g[k]);
  const { points, faces } = nets(g, g, g, v);
  const base = out.position.length / 3;
  const e = 0.0002;
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = [points[i], points[i + 1], points[i + 2]];
    out.position.push(x * NOSE + at[0], y * NOSE + at[1], z * NOSE + at[2]);
    out.normal.push(...unit([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]));
    out.comb.push(0, 1, 0);
    const hole = Math.max(0, 1 - Math.hypot(Math.abs(x) - 0.0036, y + 0.0009, z - 0.002) / 0.0017);
    out.about.push(0, 1 - 0.9 * Math.min(1, hole * 1.6), 1, 1);
    out.bones.push(BONE.head, 0, 0, 0); out.weights.push(1, 0, 0, 0);
  }
  for (const one of faces) out.index.push(base + one);
}
