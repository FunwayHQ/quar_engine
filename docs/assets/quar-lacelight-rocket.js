/**
 * The impossible pair: shell boots that hover on their own light. Plates of
 * gloss over a soft dark bootee, a line of light all round the sole, four
 * small engines at the heels and QUAR's mark lit from behind. `tick(seconds,
 * power)` runs the engines and lets the light breathe.
 */

import { Tall, add, along, clamp, lerp, raised, MARK, sewn, smooth } from './quar-lacelight-shoemaker.js?v=305bae433d';
import { beside, collar, colour, common, drawShoe, markOn, material, under, wall } from './quar-lacelight-parts.js?v=fa596b5b56';

const ROUND = [
  [0.000, 0.002], [0.0190, 0.0070], [0.0315, 0.028], [0.0335, 0.064], [0.0300, 0.104], [0.0310, 0.144], [0.0405, 0.184], [0.0450, 0.215], [0.0420, 0.247], [0.0310, 0.2735], [0.0170, 0.2885],
  [0.0030, 0.2930], [-0.0110, 0.2880], [-0.0250, 0.2705], [-0.0375, 0.244], [-0.0438, 0.213], [-0.0425, 0.181], [-0.0385, 0.144], [-0.0350, 0.104], [-0.0337, 0.064], [-0.0310, 0.028], [-0.0190, 0.0070],
].map(([x, z]) => [x, z, x, 0.1, z]);
const N = ROUND.length;
const TOE = 11;

const SHAPE = {
  round: ROUND,
  top: [[-0.02, 0.050], [0.03, 0.044], [0.10, 0.036], [0.18, 0.031], [0.24, 0.031], [0.27, 0.036], [0.30, 0.045]],
  bottom: [[-0.02, 0.022], [0.03, 0.014], [0.08, 0.0125], [0.14, 0.015], [0.20, 0.0095], [0.24, 0.0115], [0.27, 0.0185], [0.30, 0.0310]],
  foot: 0.002,
  rings: [
    { in: -0.0010, y: along([[-0.02, 0.066], [0.06, 0.058], [0.12, 0.052], [0.19, 0.046], [0.24, 0.0455], [0.27, 0.0480], [0.30, 0.0545]]) },
    { in: along([[-0.02, 0.0010], [0.06, 0.0025], [0.13, 0.0045], [0.20, 0.0085], [0.25, 0.0105], [0.275, 0.0130], [0.30, 0.0190]]), y: along([[-0.02, 0.082], [0.06, 0.077], [0.13, 0.076], [0.19, 0.069], [0.24, 0.0600], [0.27, 0.0580], [0.30, 0.0600]]) },
    { z: 0.0960, long: 0.0970, wide: 0.0290, back: 0.1000, front: 0.0800, side: 0.0960 },
    { z: 0.0690, long: 0.0710, wide: 0.0325, back: 0.1180, front: 0.1130, side: 0.1130 },
    { z: 0.0560, long: 0.0610, wide: 0.0365, back: 0.1420, front: 0.1500, side: 0.1330 },
  ],
};

/** Where the leg comes out: how high its rim stands, how wide it is, and from where to where along the shoe. */
export const OPENING = { high: 0.138, wide: 0.074, back: -0.005, front: 0.117 };

export const WAYS = [
  { id: 'comet', name: 'Comet', shell: '#f3f0fa', plate: '#d9d1ee', soft: '#1b1230', glow: '#a35cff', hot: '#f3e6ff', metal: '#c9c4d8' },
  { id: 'reactor', name: 'Reactor', shell: '#17141f', plate: '#262035', soft: '#0c0a12', glow: '#b6ff2e', hot: '#f6ffdc', metal: '#4d4860' },
  { id: 'solar', name: 'Solar', shell: '#ff5a1f', plate: '#ffb02e', soft: '#1f0d08', glow: '#ffa21f', hot: '#fff4cf', metal: '#d9a441' },
  { id: 'ion', name: 'Ion', shell: '#c4cbd8', plate: '#8d97ab', soft: '#0f1520', glow: '#2fd4ff', hot: '#e4fbff', metal: '#e8edf5' },
];

/** The engines: two on either side of the heel, turned back and down. Each: where it is, which way it blows, how wide it is. */
const ENGINES = [
  { at: [0.0305, 0.0560, 0.0130], way: [0.30, -0.62, -0.72], wide: 0.0105 },
  { at: [-0.0305, 0.0560, 0.0130], way: [-0.30, -0.62, -0.72], wide: 0.0105 },
].map((one) => { const l = Math.hypot(...one.way); return { ...one, way: one.way.map((v) => v / l) }; });

function pieces(p, shape) {
  p('soft').sheet(N * 8, 34, (a, b) => shape.upper(b, a * N), { flip: true, pattern: (a, b) => [shape.run(a * N), b * shape.height(a * N)], shade: (a, b) => 0.6 + 0.4 * smooth(0, 0.1, b) });
  p('lining').sheet(N * 5, 12, (a, b) => shape.upper(0.55 + 0.45 * b, a * N, -0.0045), { pattern: (a, b) => [shape.run(a * N), b * 0.1], shade: (a, b) => 0.15 + 0.85 * b ** 1.5 });
  collar(p('collar'), shape, () => 0.0056);
  const near = (s) => Math.abs(s - TOE);
  const back = (s) => Math.min(s, N - s);
  // The plates: the toe's, one along each side, the heel's, two over the instep and the cuff's.
  sewn(p('shell'), shape, { s0: 6.15, s1: N - 6.15, low: () => 0, high: (s) => lerp(0.54, 0.22, smooth(0.2, 4.6, near(s)) ** 1.2), thick: 0.0042, cells: 72, rows: 14 });
  for (const side of [1, -1]) {
    const [from, to] = side > 0 ? [2.15, 7.4] : [N - 7.4, N - 2.15];
    const t = (s) => (back(s) - 2.15) / 5.25;
    sewn(p('plate'), shape, { s0: from, s1: to, low: () => 0, high: (s) => lerp(0.60, 0.17, smooth(0, 1, t(s))) + 0.05 * Math.sin(Math.PI * t(s)), thick: 0.0032, cells: 60, rows: 14 });
  }
  sewn(p('shell'), shape, { s0: N - 2.55, s1: N + 2.55, low: () => 0, high: (s) => lerp(0.93, 0.48, smooth(0.3, 2.5, back(((s % N) + N) % N))), thick: 0.0052, cells: 56, rows: 16 });
  // Straps over the instep, like a visor's.
  for (const [low, high, half] of [[0.600, 0.665, 3.9], [0.690, 0.755, 4.5], [0.780, 0.845, 5.1]]) sewn(p('shell'), shape, { s0: TOE - half, s1: TOE + half, low: (s) => low - 0.07 * smooth(0, half, near(s)) ** 1.5, high: (s) => high - 0.07 * smooth(0, half, near(s)) ** 1.5, thick: 0.0036, cells: 64, rows: 5 });
  // Lines of light between the plates, and QUAR's mark lit on the sides.
  for (const [u, half, wide] of [[0.6775, 4.0, 0.0016], [0.7675, 4.6, 0.0016]]) {
    const s = (k) => lerp(TOE - half, TOE + half, k / 60);
    const list = Array.from({ length: 61 }, (_, k) => shape.upper(u - 0.07 * smooth(0, half, near(s(k))) ** 1.5, s(k), 0.0008));
    p('light').band(list, list.map((q, k) => { const r = shape.upper(u - 0.07 * smooth(0, half, near(s(k))) ** 1.5, s(k), 0.004); return r.map((v, i) => (v - q[i]) / 0.0032); }), wide, 0.0014, { sides: 6 });
  }
  markOn(p('light'), shape, { z: 0.110, size: 0.0300, lift: 0.0250, lean: 0.26, thick: 0.0011, base: 0.0031 });
  for (const way of [-1]) {
    const scale = 0.017 / 204;
    raised(p('light'), MARK, (x, y, off) => shape.upper(0.60 + (y * scale) / shape.height(0), (way * x * scale) / 0.0190, off + 0.0050), { thick: 0.0008, flip: false, edge: 7 });
  }
  sole(p, shape);
  engines(p);
}

function sole(p, shape) {
  const lip = (t, e) => Math.sqrt(1 - (1 - clamp(Math.min(t, 1 - t) / e)) ** 2);
  const at = (z, t) => lerp(shape.bottom(z), shape.top(z), t);
  const out = (z) => 0.0075 + 0.0040 * (1 - smooth(0.01, 0.09, z)) - 0.0025 * Math.exp(-(((z - 0.13) / 0.035) ** 2)) - 0.002 * smooth(0.27, 0.292, z);
  const vs = Array.from({ length: 15 }, (_, k) => (1 - Math.cos((k / 14) * Math.PI)) / 2);
  wall(p('shell'), shape, { low: (z) => at(z, 0.52), high: (z) => at(z, 1) + 0.0025, vs, out: (z, t) => -0.002 + (out(z) + 0.002) * lip(t, 0.32) });
  // The light all round, set back between the two halves of the sole.
  wall(p('light'), shape, { low: (z) => at(z, 0.36), high: (z) => at(z, 0.58), vs: [0, 0.5, 1], out: (z) => out(z) - 0.0030 });
  wall(p('metal'), shape, { low: (z) => at(z, 0), high: (z) => at(z, 0.42), vs, out: (z, t) => -0.006 + (out(z) + 0.0045) * lip(t, 0.45) });
  under(p('metal'), shape, { rim: (z) => out(z) - 0.0085, y: (x, z) => shape.bottom(z) + 0.0002, cells: 7, rows: 8 });
  // What it stands on: rings of light under the ball and the heel.
  for (const [x, z, r] of [[0.001, 0.212, 0.030], [0, 0.046, 0.021]]) for (const [k, wide] of [[1, 0.0036], [0.66, 0.0026], [0.34, 0.0026]]) {
    const ring = Array.from({ length: 41 }, (_, i) => { const q = (i / 40) * Math.PI * 2; const w = z + Math.sin(q) * r * k; return [x + Math.cos(q) * r * k, shape.bottom(w) - 0.0006, w]; });
    p('light').band(ring, ring.map(() => [0, -1, 0]), wide, 0.0014, { sides: 6, closed: true });
  }
  under(p('insole'), shape, { rim: () => -0.0006, y: (x, z, b) => shape.top(z) - 0.002 + 0.004 * b ** 3, cells: 5, rows: 8, up: true, shade: (b) => 0.6 - 0.35 * b });
  void beside; void add;
}

/** Two directions across `way`. */
function across([x, y, z]) {
  const a = Math.abs(y) < 0.9 ? [z, 0, -x] : [0, -z, y];
  const l = Math.hypot(...a);
  const e = a.map((v) => v / l);
  return [e, [y * e[2] - z * e[1], z * e[0] - x * e[2], x * e[1] - y * e[0]]];
}

function engines(p) {
  // An engine is turned on a lathe: how far along it, how far out.
  const outside = [[-0.030, 0.10], [-0.0285, 0.42], [-0.024, 0.72], [-0.016, 0.93], [-0.007, 1.0], [0.000, 0.97], [0.0015, 0.90], [0.003, 0.97], [0.009, 1.12], [0.0155, 1.20], [0.0165, 1.17], [0.0160, 1.10]];
  const inside = [[0.0160, 1.10], [0.010, 1.0], [0.003, 0.84], [-0.002, 0.60]];
  for (const { at, way, wide } of ENGINES) {
    const [e, f] = across(way);
    const turn = (piece, line, flip, shade) => piece.sheet(28, line.length - 1, (a, b) => {
      const [d, r] = line[Math.round(b * (line.length - 1))];
      const q = a * Math.PI * 2;
      return at.map((v, i) => v + way[i] * d + (e[i] * Math.cos(q) + f[i] * Math.sin(q)) * r * wide);
    }, { flip, shade: (a, b) => shade(b) });
    turn(p('shell'), outside.slice(0, 6), true, () => 1);
    turn(p('metal'), outside.slice(5), true, () => 1);
    turn(p('metal'), inside, true, (b) => lerp(1, 0.25, b));
    turn(p('light'), [[-0.0018, 0.62], [-0.0022, 0.0001]], true, () => 1);
  }
}

const FLAME = {
  vertex: `varying vec2 vAt; varying float vEdge;
    void main() { vAt = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); vEdge = abs(dot(n, normalize(-p.xyz))); gl_Position = projectionMatrix * p; }`,
  fragment: `uniform vec3 glow; uniform vec3 hot; uniform float seconds; uniform float power; varying vec2 vAt; varying float vEdge;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      float along = vAt.y;
      float n = noise(vec2(vAt.x * 9.0, along * 5.0 - seconds * 9.0)) * 0.6 + noise(vec2(vAt.x * 21.0, along * 11.0 - seconds * 17.0)) * 0.4;
      float body = pow(vEdge, 1.6) * (1.0 - smoothstep(0.25, 1.0, along + (n - 0.5) * 0.45));
      float rings = 0.75 + 0.25 * cos(along * 42.0 - seconds * 2.0) * (1.0 - along);
      float light = body * rings * power;
      gl_FragColor = vec4(mix(glow, hot, clamp(body * 1.5 - along * 0.8, 0.0, 1.0)) * light * 1.7, light);
    }`,
};

/** The flames, the light on the floor and the breathing of what glows. */
function after(THREE, root, side, shape, m) {
  const look = { glow: { value: new THREE.Color() }, hot: { value: new THREE.Color() }, seconds: { value: 0 }, power: { value: 1 } };
  const flame = new THREE.ShaderMaterial({ uniforms: look, vertexShader: FLAME.vertex, fragmentShader: FLAME.fragment, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide });
  const flames = ENGINES.map(({ at, way, wide }) => {
    const line = Array.from({ length: 21 }, (_, k) => { const t = k / 20; return new THREE.Vector2(wide * 0.86 * (1 + 0.35 * Math.sin(t * 2.6)) * (1 - t ** 2.2) + 0.0002, t * 0.070); });
    const one = new THREE.Mesh(new THREE.LatheGeometry(line, 22), flame);
    const flip = side === 'left' ? -1 : 1;
    one.position.set((at[0] + way[0] * 0.004) * flip, at[1] + way[1] * 0.004, at[2] + way[2] * 0.004);
    one.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(way[0] * flip, way[1], way[2]));
    one.renderOrder = 6;
    one.name = 'flame';
    root.add(one);
    return one;
  });
  // Its light on whatever it hovers over: added to the picture, brightest under the middle.
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.52).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: look, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 glow; uniform float seconds; uniform float power; varying vec2 vAt;
      void main() { float d = length(vAt * vec2(1.0, 1.0)); float l = pow(max(0.0, 1.0 - d), 2.2) * (0.42 + 0.05 * sin(seconds * 3.0)) * power; gl_FragColor = vec4(glow * l, l); }`,
  }));
  spill.position.set(0, 0.0012, 0.135);
  spill.renderOrder = 5;
  spill.name = 'spill';
  root.add(spill);
  for (const one of root.children) if (one.name === 'light' || one.name === 'flame' || one.name === 'spill') one.castShadow = false;
  const tick = (seconds, power = 1) => {
    look.seconds.value = seconds;
    look.power.value = power;
    m.light.emissiveIntensity = (1.9 + 0.35 * Math.sin(seconds * 2.4)) * (0.35 + 0.65 * power);
    for (const [i, one] of flames.entries()) one.scale.set(1, (0.86 + 0.10 * Math.sin(seconds * 31 + i * 2) + 0.06 * Math.sin(seconds * 53 + i)) * (0.25 + 0.75 * power), 1);
  };
  m.flame = { color: look.glow.value };
  m.hot = { color: look.hot.value };
  return { tick, hover: 0.012 };
}

const model = {
  id: 'rocket',
  ways: WAYS,
  shape: () => new Tall(SHAPE),
  pieces,
  after,
  materials: (THREE) => {
    const gloss = (more = {}) => material(THREE, null, { roughness: 0.20, clearcoat: 1, clearcoatRoughness: 0.05, ...more });
    const { collar: edge, lining, insole } = common(THREE);
    return {
      collar: edge, lining, insole,
      soft: material(THREE, 'knit', { roughness: 0.85, sheen: 0.3 }, 0.9),
      shell: gloss({ iridescence: 0.35, iridescenceIOR: 1.5 }), plate: gloss({ roughness: 0.26, metalness: 0.25 }),
      metal: material(THREE, null, { roughness: 0.28, metalness: 0.95 }),
      light: new THREE.MeshStandardMaterial({ color: '#000000', roughness: 1, emissiveIntensity: 2 }),
    };
  },
  dress: (THREE, m, w) => {
    colour(THREE, m, { soft: w.soft, collar: w.soft, lining: w.soft, insole: w.soft, shell: w.shell, plate: w.plate, metal: w.metal, flame: w.glow, hot: w.hot }, { soft: w.glow, collar: w.glow });
    m.light.emissive.set(w.glow);
  },
};

export const draw = (THREE, options) => drawShoe(THREE, model, options);
