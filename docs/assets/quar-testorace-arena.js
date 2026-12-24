/**
 * TestoRace's arena: the earth with its ramps, mud and ice, the wall with its
 * boards of light, the stands (`quar-testorace-crowd.js` fills them), the
 * arch over the line, the masts, the big screen, the old cars to drive over
 * and what is picked up. A page hands its Three.js in.
 *
 * Everything is in the arena's own metres (`quar-testorace-course.js`).
 */
import { pictureTexture, repainted, seeded } from './quar-shared.js?v=66e4bd7ac0';
import { geometryOf, paint } from './quar-testorace-paint.js?v=bada7d695f';
import { CAR, CELL, FIELD, smooth } from './quar-testorace-course.js?v=fb23723d5e';
import { gloss, lamp, matt, metal, packedAs, GLASS } from './quar-testorace-bodies.js?v=3f004a88f0';
import { Cover, Hull, along, ball, block, cut, gridOf, lathe, mirrored, placed, plate, ring, steps, tube } from './quar-testorace-shapes.js?v=3ee6a8cb18';

export const FONT = '"Atkinson Hyperlegible Next", system-ui, sans-serif';

// ------------------------------------------------------------------ round the field

/** How far under its own zero the ground goes in places: the arena stands so much higher than what it is put on. */
export const SUNK = 0.012;

/** The wall round the field, and the rows of the stands behind it. */
export const WALL = { high: 0.034, thick: 0.012 };
export const ROW = { deep: 0.0165, high: 0.0118, first: 0.037 };
/**
 * Stands round a field `{ x, z, corner }`. `split` how many parts each
 * straight and each corner has, `rows` how many rows a part has by how far it
 * lies to the front (1) or the back (-1), `wall` and `row` their measures.
 * Bangerdome's stand round its dome's floor by it too.
 */
export function roundOf({ field, split, rows, wall = WALL, row = ROW }) {
  const sections = 2 * split.x + 2 * split.z + 4 * split.corner;
  /**
   * A place round the field: `u` counted in sections from the front's left end
   * (the side of the one who watches), `out` how far outside the wall's foot.
   * `{ x, z, nx, nz }`, n outwards.
   */
  const at = (u, out) => {
    const [ax, az, r] = [field.x - field.corner, field.z - field.corner, field.corner + out];
    let v = ((u % sections) + sections) % sections;
    const sides = [
      [split.x, (t) => [-ax + 2 * ax * t, az, 0, 1]], [split.corner, (t) => [ax, az, Math.sin((t * Math.PI) / 2), Math.cos((t * Math.PI) / 2)]],
      [split.z, (t) => [ax, az - 2 * az * t, 1, 0]], [split.corner, (t) => [ax, -az, Math.cos((t * Math.PI) / 2), -Math.sin((t * Math.PI) / 2)]],
      [split.x, (t) => [ax - 2 * ax * t, -az, 0, -1]], [split.corner, (t) => [-ax, -az, -Math.sin((t * Math.PI) / 2), -Math.cos((t * Math.PI) / 2)]],
      [split.z, (t) => [-ax, -az + 2 * az * t, -1, 0]], [split.corner, (t) => [-ax, az, -Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)]],
    ];
    for (const [n, place] of sides) {
      if (v <= n) { const [x, z, nx, nz] = place(v / n); return { x: x + nx * r, z: z + nz * r, nx, nz }; }
      v -= n;
    }
    return at(0, out);
  };
  const rowsAt = (section) => rows(at(section + 0.5, 0).nz);
  const rowPlace = (k) => ({ y: row.first + k * row.high, out: wall.thick + (k + 0.5) * row.deep });
  const outerOf = (section) => wall.thick + rowsAt(section) * row.deep + 0.004;
  return { field, split, sections, at, rowsAt, rowPlace, outerOf, wall, row };
}
/** TestoRace's own: few rows before the one who watches, many behind the field. */
export const ROUND = roundOf({ field: FIELD, split: { x: 8, z: 4, corner: 4 }, rows: (nz) => (nz > 0.99 ? 2 : nz > 0.8 ? 3 : nz > 0.45 ? 4 : nz > -0.3 ? 5 : 6) });
const { outerOf } = ROUND;
/** Half how wide and deep the whole of it is. */
export const REACH = { x: FIELD.x + WALL.thick + 6 * ROW.deep + 0.01, z: FIELD.z + WALL.thick + 6 * ROW.deep + 0.03 };

// ------------------------------------------------------------------ the earth

/** What each ground is painted with: the way, the loose earth beside it, its dark, its light, chalk. As the eye sees them (0 to 255). */
const EARTH = {
  dust: { way: [196, 142, 92], loose: [160, 104, 62], dark: [112, 68, 40], light: [222, 176, 124], chalk: [252, 244, 230], seen: [0.62, 0.42, 0.29] },
  ember: { way: [122, 78, 74], loose: [84, 50, 54], dark: [46, 26, 34], light: [186, 112, 82], chalk: [255, 196, 110], seen: [0.36, 0.2, 0.19] },
  mud: { way: [134, 96, 62], loose: [100, 74, 46], dark: [54, 36, 24], light: [168, 128, 84], chalk: [240, 232, 214], seen: [0.4, 0.27, 0.18] },
  snow: { way: [142, 164, 198], loose: [182, 198, 220], dark: [104, 128, 170], light: [212, 224, 242], chalk: [112, 60, 206], seen: [0.7, 0.77, 0.88] },
};
/** How fine the ground's picture is along its longer side, and drawn lighter. */
const WIDE = [2048, 1024];
const ARROWS = 14;

/**
 * The ground's picture, painted on the graphics chip from the course's grid:
 * colours as the eye sees them, and in its last number how wet or icy it is.
 */
const PAINT = /* glsl */ `
  uniform sampler2D grid;      // from the middle of the way, mud, ice; the corners of the grid in the middles of its pixels
  uniform sampler2D far;       // how far along the way
  uniform vec2 many;           // places in the grid
  uniform vec4 field;          // its first corner, and its size
  uniform float waySide;
  uniform vec3 way; uniform vec3 loose; uniform vec3 dark; uniform vec3 pale; uniform vec3 chalk;
  uniform vec4 start;          // the line: where, and which way on
  uniform vec4 arrows[${ARROWS}];
  uniform vec3 walls;          // half the field's width and depth, its corners' radius
  uniform float icy;
  varying vec2 at;
  float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float rolling(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return 2.0 * mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + vec2(1.0, 1.0)), f.x), f.y) - 1.0; }
  float heaped(vec2 p) { return 0.55 * rolling(p) + 0.3 * rolling(p * 2.03 + 7.1) + 0.15 * rolling(p * 4.1 + 3.7); }
  void main() {
    vec2 p = field.xy + at * field.zw;
    vec4 here = texture2D(grid, (at * (many - 1.0) + 0.5) / many);
    float away = here.r, s = texture2D(far, (at * (many - 1.0) + 0.5) / many).r;
    vec2 q = p + 20.0;
    float big = heaped(q * 15.0), fine = heaped(q * 105.0), grit = rolling(q * 420.0);
    float onWay = 1.0 - smoothstep(waySide - 0.005, waySide + 0.007, away + 0.005 * fine);
    vec3 c = mix(loose, way, onWay);
    c = mix(c, dark, 0.3 * smoothstep(0.0, 0.8, big) + 0.34 * smoothstep(0.1, 0.7, fine) * (1.0 - 0.75 * onWay));
    c = mix(c, pale, 0.28 * smoothstep(0.0, 0.8, -big) + 0.22 * smoothstep(0.35, 1.0, grit));
    // Little stones, off the way.
    vec2 cell = floor(q * 260.0), in1 = fract(q * 260.0) - 0.5;
    float stone = step(0.955, speck(cell)) * (1.0 - onWay);
    vec2 off1 = (vec2(speck(cell + 3.1), speck(cell + 8.7)) - 0.5) * 0.4;
    float r1 = length(in1 - off1);
    c = mix(c, dark, stone * (1.0 - smoothstep(0.24, 0.4, length(in1 - off1 - vec2(0.1, 0.1)))) * 0.8);
    c = mix(c, mix(pale, vec3(0.8), 0.35), stone * (1.0 - smoothstep(0.16, 0.26, r1)));
    // Where they have driven: ruts, worn darker in the middle of the way; and what they threw out, heaped at its side.
    float wander = 0.004 * rolling(vec2(s * 9.0, 2.5)) + 0.0015 * fine;
    float rut = exp(-pow((away - 0.0145 + wander) / 0.0038, 2.0)) + 0.7 * exp(-pow((away - 0.031 + wander) / 0.003, 2.0));
    c = mix(c, dark, onWay * min(0.55, 0.36 * rut * (0.75 + 0.35 * grit)));
    c = mix(c, pale, 0.3 * exp(-pow((away - waySide + 0.001 + wander) / 0.004, 2.0)));
    // The line, in squares, and arrows of chalk.
    vec2 d = p - start.xy;
    float ds = dot(d, start.zw), dl = d.x * start.w - d.y * start.z;
    float line = step(abs(dl), waySide) * step(abs(ds), 0.0086);
    float dark1 = mod(floor(ds / 0.0057 + 9.5) + floor(dl / 0.0057 + 40.0), 2.0);
    c = mix(c, dark1 > 0.5 ? vec3(0.965, 0.957, 0.98) : vec3(0.086, 0.07, 0.11), line * (0.92 - 0.3 * max(0.0, fine)));
    for (int k = 0; k < ${ARROWS}; k += 1) {
      vec2 e = p - arrows[k].xy;
      float on = dot(e, arrows[k].zw), aside = abs(e.x * arrows[k].w - e.y * arrows[k].z), tip = on + aside * 0.8;
      if (aside < 0.019 && abs(tip) < 0.0042) c = mix(c, chalk, 0.72 * smoothstep(-0.55, 0.3, fine));
    }
    float wet = smoothstep(0.25, 0.75, here.g + here.b + 0.2 * fine);
    if (icy > 0.5) {
      c = mix(c, vec3(0.6, 0.79, 0.92), 0.8 * wet);
      float crack = min(abs(heaped(q * 46.0)), abs(heaped(q * 27.0 + 3.0)));
      c = mix(c, vec3(0.94, 0.98, 1.0), 0.8 * wet * (1.0 - smoothstep(0.01, 0.035, crack)));
    } else c = mix(c, vec3(0.22, 0.145, 0.09) * (1.0 + 0.25 * fine), 0.88 * wet);
    // Darker at the foot of the wall.
    vec2 w = abs(p) - walls.xy + walls.z;
    float wall = length(max(w, 0.0)) + min(max(w.x, w.y), 0.0) - walls.z;
    c *= mix(1.0, 0.45, smoothstep(-0.02, 0.0, wall));
    gl_FragColor = vec4(c * (1.0 + 0.06 * grit), wet);
  }
`;

/** `run`, drawing into `target`; the renderer as it was afterwards, in a headset's view too. */
export function drawnInto(renderer, target, run) {
  const was = { target: renderer.getRenderTarget(), xr: renderer.xr.enabled, clear: renderer.autoClear, shadows: [renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate] };
  renderer.xr.enabled = false;
  renderer.autoClear = false;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = false;
  renderer.setRenderTarget(target);
  try { run(); } finally {
    renderer.setRenderTarget(was.target);
    renderer.xr.enabled = was.xr;
    renderer.autoClear = was.clear;
    [renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate] = was.shadows;
  }
}

/** How many spots of light may lie on the ground at once. */
export const SPOTS = 4;

/** The ground: painted on the graphics chip (`glsl`, `more` what it reads besides) and raised from a course's grid of heights. */
export class Earth {
  constructor(THREE, { lite = false, field = FIELD, glsl = PAINT, more = {} } = {}) {
    this.THREE = THREE;
    this.group = new THREE.Group();
    this.group.name = 'earth';
    const wide = WIDE[lite ? 1 : 0], high = Math.round((wide * field.z) / field.x / 4) * 4;
    /** The ground's picture. */
    this.picture = new THREE.WebGLRenderTarget(wide, high, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
    /** Where wheels have been: drawn into, never wiped but by `clean`. */
    this.marks = new THREE.WebGLRenderTarget(1024, Math.round((1024 * field.z) / field.x), { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.uniforms = {
      picture: { value: this.picture.texture }, marks: { value: this.marks.texture }, spots: { value: Array.from({ length: SPOTS }, () => new THREE.Vector4(0, 0, 0.05, 0)) },
      spotTint: { value: Array.from({ length: SPOTS }, () => new THREE.Color(1, 1, 1)) }, snowy: { value: 0 },
    };
    this.material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEarth;\nvarying vec2 vEarthAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEarth = position; vEarthAt = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vEarth;
          varying vec2 vEarthAt;
          uniform sampler2D picture;
          uniform sampler2D marks;
          uniform vec4 spots[${SPOTS}];
          uniform vec3 spotTint[${SPOTS}];
          uniform float snowy;
          float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
          float grains(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + vec2(1.0, 1.0)), f.x), f.y); }`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec4 earth = texture2D(picture, vEarthAt);
          float wet = earth.a;
          float near = clamp(1.0 - fwidth(vEarth.x) * 900.0, 0.0, 1.0);
          float grain = mix(0.5, grains(vEarth.xz * 760.0 + 900.0) * 0.6 + grains(vEarth.xz * 1700.0 + 2000.0) * 0.4, near);
          vec3 ground = pow(earth.rgb, vec3(2.2)) * (0.84 + 0.32 * grain * (1.0 - wet) + 0.16 * wet);
          float mark = texture2D(marks, vEarthAt).r;
          ground *= 1.0 - mark * mix(0.5, 0.3, snowy) * (1.0 - 0.5 * wet);
          diffuseColor.rgb = ground;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.97 - 0.1 * grain, 0.12 + 0.2 * mark, wet);')
        .replace('#include <emissivemap_fragment>', /* glsl */ `
          for (int k = 0; k < ${SPOTS}; k += 1) {
            float far = length(vEarth.xz - spots[k].xy) / spots[k].z;
            totalEmissiveRadiance += diffuseColor.rgb * spotTint[k] * spots[k].w * (1.0 - smoothstep(0.7, 1.0, far)) * (1.1 - 0.4 * far);
          }`);
    };
    this.material.customProgramCacheKey = () => "TestoRace's earth";
    this.meshes = [];
    // What paints the ground's picture.
    const v = (n) => ({ value: new THREE[`Vector${n}`]() }), c = () => ({ value: new THREE.Vector3() });
    this.brush = new THREE.ShaderMaterial({
      uniforms: { grid: { value: null }, far: { value: null }, many: v(2), field: v(4), waySide: { value: 0.05 }, way: c(), loose: c(), dark: c(), pale: c(), chalk: c(), start: v(4), arrows: { value: Array.from({ length: ARROWS }, () => new THREE.Vector4(9, 9, 1, 0)) }, walls: { value: new THREE.Vector3(field.x, field.z, field.corner) }, icy: { value: 0 }, ...more },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }', fragmentShader: glsl,
      blending: THREE.NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.easel = new THREE.Scene();
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.brush);
    sheet.frustumCulled = false;
    this.easel.add(sheet);
    this.eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.stale = false;
  }

  /** What `lay` has asked for, painted: on the graphics chip, before the scene is drawn. Again once lost graphics are back (`stale`). */
  paint(renderer) {
    if (!this.stale) return;
    this.stale = false;
    drawnInto(renderer, this.picture, () => renderer.render(this.easel, this.eye));
    this.clean(renderer);
  }

  /** No wheel has been here yet. */
  clean(renderer) {
    drawnInto(renderer, this.marks, () => {
      const alpha = renderer.getClearAlpha();
      renderer.getClearColor(this.was ??= new this.THREE.Color());
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.setClearColor(this.was, alpha);
    });
  }

  /** Laid out for a track. `every` how many of the grid's places are passed over. */
  lay(course, every = 1) {
    const { THREE } = this;
    const { wide, deep } = course;
    const earth = EARTH[course.track.ground];
    const u = this.brush.uniforms;
    const half = THREE.DataUtils.toHalfFloat;
    const cells = new Uint16Array(wide * deep * 4), along = new Float32Array(wide * deep);
    for (let k = 0; k < wide * deep; k += 1) {
      cells[k * 4] = half(Math.min(1, course.off[k]));
      cells[k * 4 + 1] = course.kind[k] === 2 ? 15360 : 0;
      cells[k * 4 + 2] = course.kind[k] === 3 ? 15360 : 0;
      along[k] = course.along[k];
    }
    u.grid.value?.dispose();
    u.far.value?.dispose();
    u.grid.value = Object.assign(new THREE.DataTexture(cells, wide, deep, THREE.RGBAFormat, THREE.HalfFloatType), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true });
    u.far.value = Object.assign(new THREE.DataTexture(along, wide, deep, THREE.RedFormat, THREE.FloatType), { needsUpdate: true });
    u.many.value.set(wide, deep);
    u.field.value.set(course.x0, course.z0, (wide - 1) * CELL, (deep - 1) * CELL);
    u.waySide.value = course.half;
    for (const [name, key] of [['way', 'way'], ['loose', 'loose'], ['dark', 'dark'], ['pale', 'light'], ['chalk', 'chalk']]) u[name].value.fromArray(earth[key]).divideScalar(255);
    const start = course.at(0);
    u.start.value.set(start.x, start.z, start.tx, start.tz);
    u.icy.value = course.track.ground === 'snow' ? 1 : 0;
    const signs = course.samples.filter((q, i) => i % Math.round(0.21 / course.step) === 20 && Math.abs(q.bend) < 1.5 && q.s > 0.05 && !course.jumps.some((one) => { const a = course.apart(one.from, q.s); return a > -0.03 && a < one.gap + 2 * one.run + 0.03; }));
    u.arrows.value.forEach((one, k) => { const q = signs[k]; if (q) one.set(q.x, q.z, q.tx, q.tz); else one.set(9, 9, 1, 0); });
    this.stale = true;
    this.uniforms.snowy.value = u.icy.value;
    this.seen = earth.seen;
    this.raise(course, every);
  }

  /** The course's grid of heights as meshes, in strips of at most 16,384 points; `keep(x, z)` which of its places are drawn. */
  raise(course, every = 1, keep = null) {
    const { THREE } = this;
    const apart = course.cell ?? CELL;
    const nx = Math.floor((course.wide - 1) / every), nz = Math.floor((course.deep - 1) / every);
    const most = Math.floor(16000 / (nz + 1)) - 1;
    const many = Math.ceil(nx / most);
    while (this.meshes.length > many) { const mesh = this.meshes.pop(); mesh.geometry.dispose(); this.group.remove(mesh); }
    for (let m = 0; m < many; m += 1) {
      const from = Math.floor((m * nx) / many), to = Math.floor(((m + 1) * nx) / many);
      const w = to - from + 1, h = nz + 1;
      const position = new Float32Array(w * h * 3), normal = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2), index = new Uint16Array((w - 1) * nz * 6);
      let at = 0;
      for (let j = 0; j < h; j += 1) {
        for (let i = 0; i < w; i += 1, at += 1) {
          const [a, b] = [(from + i) * every, j * every];
          const [x, z] = [course.x0 + a * apart, course.z0 + b * apart];
          position.set([x, course.height[b * course.wide + a], z], at * 3);
          normal.set(course.facing(x, z, 0.003), at * 3);
          uv.set([a / (course.wide - 1), b / (course.deep - 1)], at * 2);
        }
      }
      at = 0;
      for (let j = 0; j < nz; j += 1) for (let i = 0; i < w - 1; i += 1) {
        const k = j * w + i;
        if (keep && ![k, k + 1, k + w, k + w + 1].some((one) => keep(position[one * 3], position[one * 3 + 2]))) continue;
        index.set([k, k + w, k + 1, k + 1, k + w, k + w + 1], at);
        at += 6;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setIndex(new THREE.BufferAttribute(keep ? index.slice(0, at) : index, 1));
      if (this.meshes[m]) { this.meshes[m].geometry.dispose(); this.meshes[m].geometry = geometry; } else {
        const mesh = new THREE.Mesh(geometry, this.material);
        mesh.receiveShadow = true;
        this.meshes.push(mesh);
        this.group.add(mesh);
      }
    }
  }

  dispose() {
    for (const mesh of this.meshes) mesh.geometry.dispose();
    for (const name of ['grid', 'far']) this.brush.uniforms[name].value?.dispose();
    for (const one of [this.material, this.brush, this.picture, this.marks]) one.dispose();
  }
}

// ------------------------------------------------------------------ what is built round it

const DARK = matt(0x16131f, 0.9), CONCRETE = matt(0x8d8a99, 0.85), STEP = matt(0x4b4560, 0.88), STAIR = matt(0xb9b4c9, 0.8);
const VIOLET = gloss(0x6d35d6), PEARL = gloss(0xf2effa), CHROME = metal(0xd9dbe4, 0.16);

/** Four corners as two triangles, with the clock as seen from its face (as `roundAt` goes round). */
export function quads(list) {
  const position = [], normal = [], index = [];
  for (const [a, d, c, b] of list) {
    // (Where its first two corners are one, by the way across.)
    const u = b.map((v, k) => v - a[k]), w = (d.some((v, k) => Math.abs(v - a[k]) > 1e-7) ? d : c).map((v, k) => v - a[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1;
    const first = position.length / 3;
    for (const p of [a, b, c, d]) { position.push(...p); normal.push(n[0] / l, n[1] / l, n[2] / l); }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return { position, normal, index };
}

/** The stands: a step for each row, stairs between the blocks, the wall behind. */
export function stands({ at: roundAt, rowsAt, outerOf, sections: SECTIONS, wall: WALL, row: ROW } = ROUND, { step = STEP, front = DARK, stair = STAIR, back: behind = VIOLET, post = PEARL, shines = lamp(0x8f6bff, 1.6), top = CONCRETE } = {}) {
  const parts = [];
  const [treads, risers, stairs, backs, posts, glow, ends, tops] = [[], [], [], [], [], [], [], []];
  const at = (u, out, y) => { const p = roundAt(u, out); return [p.x, y, p.z]; };
  // Finer than its sections, for the corners to be round.
  const fine = 3;
  for (let s = 0; s < SECTIONS; s += 1) {
    const n = rowsAt(s), outer = outerOf(s);
    const back = ROW.first + n * ROW.high + 0.008;
    for (let k = 0; k < fine; k += 1) {
      const [a, b] = [s + k / fine, s + (k + 1) / fine];
      const face = (list, o0, y0, o1, y1) => list.push([at(a, o0, y0), at(b, o0, y0), at(b, o1, y1), at(a, o1, y1)]);
      // The wall's inner side, its top; each row's front and its step.
      face(risers, 0, -SUNK, 0, WALL.high);
      face(tops, 0, WALL.high, WALL.thick * 0.55, WALL.high);
      face(risers, WALL.thick * 0.55, WALL.high, WALL.thick * 0.55, ROW.first - 0.002);
      face(treads, WALL.thick * 0.55, ROW.first - 0.002, WALL.thick, ROW.first - 0.002);
      for (let row = 0; row < n; row += 1) {
        const y = ROW.first + row * ROW.high, o = WALL.thick + row * ROW.deep;
        if (row) face(risers, o, y - ROW.high, o, y);
        face(treads, o, y, o + ROW.deep, y);
        if (s % 2 || k) continue;
        // Stairs up between the blocks.
        const [a, b, y1, o1] = [s, s + 0.17, y + 0.0004, o + ROW.deep * 0.5];
        stairs.push(
          [at(a, o, y1), at(b, o, y1), at(b, o + ROW.deep, y1), at(a, o + ROW.deep, y1)],
          [at(a, o1, y), at(b, o1, y), at(b, o1, y + ROW.high / 2), at(a, o1, y + ROW.high / 2)],
          [at(a, o1, y + ROW.high / 2), at(b, o1, y + ROW.high / 2), at(b, o + ROW.deep, y + ROW.high / 2), at(a, o + ROW.deep, y + ROW.high / 2)],
        );
      }
      const last = WALL.thick + n * ROW.deep, y = ROW.first + (n - 1) * ROW.high;
      face(risers, last, y, last, back);
      face(tops, last, back, outer, back);
      // Its outside: seen from the other way.
      backs.push([at(b, outer, -SUNK), at(a, outer, -SUNK), at(a, outer, back), at(b, outer, back)]);
      glow.push([at(b, outer + 0.0006, back - 0.011), at(a, outer + 0.0006, back - 0.011), at(a, outer + 0.0006, back - 0.0075), at(b, outer + 0.0006, back - 0.0075)]);
    }
    posts.push([at(s + 0.035, outer + 0.002, -SUNK), at(s - 0.035, outer + 0.002, -SUNK), at(s - 0.035, outer + 0.002, back), at(s + 0.035, outer + 0.002, back)]);
    // Where the next has fewer rows, the end of this one's.
    for (const [next, u, way] of [[(s + 1) % SECTIONS, s + 1, 1], [(s + SECTIONS - 1) % SECTIONS, s, -1]]) {
      const m = rowsAt(next);
      for (let row = m; row < n; row += 1) {
        const y = ROW.first + row * ROW.high, o = WALL.thick + row * ROW.deep;
        const q = [at(u, o, -SUNK), at(u, o + ROW.deep, -SUNK), at(u, o + ROW.deep, y), at(u, o, y)];
        ends.push(way > 0 ? q : [q[1], q[0], q[3], q[2]]);
      }
      if (m < n) {
        const o = WALL.thick + n * ROW.deep;
        const q = [at(u, o, -SUNK), at(u, outer, -SUNK), at(u, outer, back), at(u, o, back)];
        ends.push(way > 0 ? q : [q[1], q[0], q[3], q[2]]);
      }
    }
  }
  parts.push([quads(treads), step], [quads(risers), front], [quads(stairs), stair], [quads(backs), behind], [quads(posts), post], [quads(glow), shines], [quads(ends), behind], [quads(tops), top]);
  // A rail on the wall.
  parts.push([tube(Array.from({ length: SECTIONS * 2 }, (_, k) => { const p = roundAt(k / 2, WALL.thick * 0.3); return [p.x, WALL.high + 0.0045, p.z]; }), 0.0009, { sides: 5, closed: true }), CHROME]);
  return parts;
}

/** Four masts of lamps, and the frame of the big screen. */
export const SCREEN = { wide: 0.27, high: 0.118, y: 0.2, z: -(FIELD.z + WALL.thick + 6 * ROW.deep + 0.012) };
export const mastsOf = ({ split, at, outerOf }, y = 0.31) => [split.x + split.corner / 2, split.x + split.corner * 1.5 + split.z, 2 * split.x + split.corner * 2.5 + split.z, 2 * split.x + split.corner * 3.5 + 2 * split.z].map((u) => {
  const p = at(u, outerOf(Math.floor(u)) + 0.014);
  return { x: p.x, z: p.z, nx: p.nx, nz: p.nz, y };
});
export const MASTS = mastsOf(ROUND);
export function masts(places = MASTS, SCREEN_AT = SCREEN) {
  const parts = [], lamps = [];
  for (const { x, z, nx, nz, y } of places) {
    const w = 0.008;
    const foot = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [[x + a * w, -SUNK, z + b * w], [x + a * w * 0.6, y, z + b * w * 0.6]]);
    for (const [a, b] of foot) parts.push([tube([a, b], 0.0012, { sides: 5 }), CHROME]);
    for (let k = 0; k < 9; k += 1) {
      const [t, q] = [k / 9, (k + 1) / 9];
      const mix = ([a, b], s) => a.map((v, i) => v + (b[i] - v) * s);
      parts.push([tube([mix(foot[k % 2 ? 0 : 1], t), mix(foot[k % 2 ? 1 : 0], q)], 0.0008, { sides: 4, ends: false }), CHROME]);
      parts.push([tube([mix(foot[k % 2 ? 2 : 3], t), mix(foot[k % 2 ? 3 : 2], q)], 0.0008, { sides: 4, ends: false }), CHROME]);
    }
    // The lamps lean over the field.
    const inward = [-nx, 0, -nz], aside = [nz, 0, -nx], face = [inward[0] * 0.8, -0.6, inward[2] * 0.8], up = [inward[0] * 0.6, 0.8, inward[2] * 0.6];
    const middle = [x, y + 0.012, z];
    parts.push([placed(block(0.075, 0.042, 0.006, 0.001), { at: middle, x: aside, y: up, z: face }), DARK]);
    for (const a of [-0.027, -0.009, 0.009, 0.027]) for (const b of [-0.012, 0.0, 0.012]) {
      lamps.push(placed(lathe([[0.0058, 0], [0.0052, 0.0016], [0, 0.0022]], { sides: 10 }), { at: middle.map((v, k) => v + aside[k] * a + up[k] * b + face[k] * 0.003), x: aside, y: face, z: aside.map((_, k) => [up[0], up[1], up[2]][k]) }));
    }
  }
  parts.push(...lamps.map((one) => [one, lamp(0xfff6e2, 2.6)]));
  const { wide, high, y, z } = SCREEN_AT;
  parts.push([placed(block(wide + 0.014, high + 0.014, 0.012, 0.002), { at: [0, y, z - 0.007] }), DARK]);
  for (const x of [-0.1, 0.1]) parts.push([tube([[x, -SUNK, z - 0.012], [x, y, z - 0.012]], 0.004, { sides: 8 }), CHROME]);
  return parts;
}

/** The arch over the line, `half` the way's half width. */
const ARCH = { high: 0.112, deep: 0.02, tall: 0.024 };
function arch(half) {
  const parts = [];
  const x = half + 0.014;
  for (const s of [1, -1]) {
    for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) parts.push([tube([[s * x + a * 0.006, -0.004, b * 0.006], [s * x + a * 0.006, ARCH.high, b * 0.006]], 0.0013, { sides: 5 }), CHROME]);
    for (let k = 0; k < 6; k += 1) for (const b of [-1, 1]) parts.push([tube([[s * x + (k % 2 ? 1 : -1) * 0.006, (k * ARCH.high) / 6, b * 0.006], [s * x - (k % 2 ? 1 : -1) * 0.006, ((k + 1) * ARCH.high) / 6, b * 0.006]], 0.0009, { sides: 4, ends: false }), CHROME]);
    parts.push([placed(block(0.022, 0.012, 0.022, 0.002), { at: [s * x, 0.002, 0] }), VIOLET]);
  }
  parts.push([placed(block(2 * x + 0.024, ARCH.tall, 0.014, 0.002), { at: [0, ARCH.high + ARCH.tall / 2, 0] }), DARK]);
  return parts;
}

/** An old car to drive over, as large as the real thing, its front +z (small of its kind). */
export function wreck() {
  const long = 1.745, half = 0.787, tall = 1.077;
  const shoulder = new Cover((x, z) => 0.66 + 0.02 * Math.cos((z / long) * 1.4) - 0.05 * Math.abs(x) ** 2.2);
  const body = new Hull({
    plan: { half: 0.76, front: [1.2, long, 3], rear: [1.25, long, 3.4] },
    rails: [
      { half: 0.7, front: [1.15, 1.66], rear: [1.2, 1.68], high: 0.2 },
      { half: half, front: [1.2, long], rear: [1.25, long], high: 0.36 },
      { half: half * 0.99, front: [1.2, long * 0.99], rear: [1.25, long * 0.99], high: 0.55, sharp: 0.6 },
      { half: 0.68, front: [1.1, 1.62], rear: [1.15, 1.66], on: shoulder.high },
    ],
  });
  shoulder.round(body);
  const roof = new Cover((x, z) => tall - 0.05 * (x / 0.5) ** 2 - 0.03 * ((z + 0.22) / 0.5) ** 2);
  const cabin = new Hull({
    plan: { half: 0.64, front: [0.2, 0.72, 3], rear: [0.7, 1.12, 3] },
    rails: [
      { half: 0.67, front: [0.2, 0.78], rear: [0.7, 1.2], on: (x, z) => shoulder.high(x, z) - 0.02 },
      { half: 0.56, front: [0.0, 0.3], rear: [0.55, 0.88], high: 0.99 },
      { half: 0.48, front: [-0.05, 0.2], rear: [0.5, 0.78], on: roof.high },
    ],
  });
  roof.round(cabin);
  const paintOf = gloss(0xffffff);
  const both = (part) => [part, mirrored(part)];
  const wheels = [[0.72, 1.08], [0.72, -1.1]].flatMap(([x, z]) => both(placed(lathe([[0.1, 0.1], [0.24, 0.1], [0.26, 0.06], [0.26, -0.08]].reverse(), { sides: 12 }), { at: [x, 0.25, z], ...along([1, 0, 0]) })));
  const glass = gridOf(cabin, cabin.columns(0.22), [0.12, 0.5, 0.95]);
  const frames = gridOf(cabin, cabin.columns(0.22), [0, 0.12, 0.95, 1, 1.5, 2]);
  return packedAs([
    ...both(cut(gridOf(body, body.columns(0.2, 0.34), [0, 0.5, 1, 1.5, 2, 2.5, 3]), null)).map((p) => [p, paintOf]),
    [cut(gridOf(shoulder, steps(-long, long, 0.24), steps(-0.8, 0.8, 0.2)), (p) => shoulder.outside(p)), paintOf],
    ...both(cut(glass, null)).map((p) => [p, GLASS]),
    ...both(cut(frames, (p) => (p[1] > shoulder.high(p[0], p[2]) + 0.03 && p[1] < 0.955 ? 1 : -1))).map((p) => [p, paintOf]),
    [cut(gridOf(roof, steps(-0.9, 0.3, 0.2), steps(-0.6, 0.6, 0.2)), (p) => roof.outside(p)), paintOf],
    ...wheels.map((p) => [p, matt(0x18181c)]),
    ...both(placed(ball(0.1, { sides: 8, rings: 5 }), { at: [0.5, 0.5, 1.68], size: [1, 1, 0.5] })).map((p) => [p, gloss(0xfff6dc)]),
    ...both(placed(block(0.24, 0.09, 0.05, 0), { at: [0.48, 0.52, -1.72] })).map((p) => [p, gloss(0xd22a34)]),
  ]);
}

/** What is picked up: a bottle of nitro, a spanner; about their own middles, in the arena's metres. */
export function finds() {
  const bottle = lathe([[0, -0.012], [0.0052, -0.0115], [0.0062, -0.009], [0.0062, 0.004], [0.004, 0.0082], [0.0022, 0.0092], [0.0022, 0.0125], [0, 0.0125]], { sides: 16 });
  const flame = plate([[0, -0.0052], [0.0028, -0.002], [0.0022, 0.0015], [0.0006, 0.0052], [-0.0006, 0.002], [-0.0028, -0.0005], [-0.0024, -0.0032]], 0.0005);
  const jaw = plate([[-0.0028, 0.004], [0.0028, 0.004], [0.0062, 0.0086], [0.0058, 0.0148], [0.0026, 0.0152], [0.0026, 0.0108], [-0.0026, 0.0108], [-0.0026, 0.0152], [-0.0058, 0.0148], [-0.0062, 0.0086]], 0.003, 0.0006);
  const shaft = placed(block(0.0048, 0.019, 0.003, 0.0006), { at: [0, -0.0045, 0.0015] });
  const eye = placed(ring(0.0044, 0.0017, { sides: 14, tubes: 6 }), { at: [0, -0.0148, 0.0015], y: [0, 0, 1], x: [1, 0, 0] });
  const gold = metal(0xffc845, 0.14);
  return {
    nitro: packedAs([[bottle, lamp(0x19e8cf, 0.45)], [placed(flame, { at: [0, -0.002, 0.006] }), lamp(0xffffff, 1.4)], [placed(flame, { at: [0, -0.002, -0.006], x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] }), lamp(0xffffff, 1.4)], [placed(lathe([[0.0064, 0], [0.0067, 0.0006], [0.0067, 0.0014], [0.0064, 0.002]], { sides: 16 }), { at: [0, 0.0035, 0] }), CHROME]]),
    repair: packedAs([jaw, shaft, eye].map((part) => [placed(part, { at: [0, 0, -0.0015] }), gold])),
  };
}

/** A strip of light round the wall, from `low` to `high`. */
export function boardsOf(THREE, round, { low = 0.0095, high = 0.0325, out = -0.0012 } = {}) {
  const position = [], uv = [], index = [];
  const n = round.sections * 3;
  let far = 0;
  let last = null;
  for (let k = 0; k <= n; k += 1) {
    const p = round.at(k / 3, out);
    if (last) far += Math.hypot(p.x - last.x, p.z - last.z);
    last = p;
    position.push(p.x, low, p.z, p.x, high, p.z);
    uv.push(far, 0, far, 1);
    if (k) { const i = k * 2; index.push(i - 2, i, i - 1, i - 1, i, i + 1); }
  }
  // A whole number of times round, read from inside.
  const times = Math.max(1, Math.round(far / ((high - low) * 32)));
  for (let k = 0; k < uv.length; k += 2) uv[k] = (1 - uv[k] / far) * times;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const uniforms = { picture: { value: null }, shift: { value: 0 }, bright: { value: 1 }, flash: { value: 0 } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D picture; uniform float shift; uniform float bright; uniform float flash;
      varying vec2 at;
      void main() {
        vec3 light = texture2D(picture, vec2(at.x + shift, at.y)).rgb;
        vec2 cell = fract(vec2(at.x * 1024.0, at.y * 32.0)) - 0.5;
        float near = clamp(1.0 - fwidth(at.y) * 26.0, 0.0, 1.0);
        light *= mix(1.0, 1.35 * (1.0 - smoothstep(0.26, 0.5, length(cell))) + 0.25, near);
        light = mix(light, vec3(1.0, 0.9, 1.0), flash * (0.5 + 0.5 * sin(at.x * 40.0 + shift * 400.0)));
        gl_FragColor = vec4(light * bright, 1.0);
        #include <colorspace_fragment>
      }`,
    toneMapped: false, side: THREE.DoubleSide,
  }));
  mesh.name = 'boards';
  return { mesh, uniforms };
}

/** A name in lit letters. */
export function signOf(THREE, words, glow = '#ff7ad0') {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 96;
  const g = canvas.getContext('2d');
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.font = `800 92px ${FONT}`;
  g.save();
  g.translate(512, 52);
  g.transform(1, 0, -0.18, 1, 0, 0);
  g.shadowColor = glow;
  g.shadowBlur = 16;
  g.fillStyle = '#ffffff';
  g.fillText(words, 0, 0);
  g.shadowBlur = 0;
  g.fillText(words, 0, 0);
  g.restore();
  const texture = pictureTexture(THREE, canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.0375), material);
  sheet.name = 'sign';
  return sheet;
}

/** The boards round the wall: one long picture, run round and round. `list` words with their colours, or null for the mark. */
export function boardPicture(THREE, list) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#0b0716';
  g.fillRect(0, 0, 2048, 64);
  g.textBaseline = 'middle';
  // Everything on it, then as far apart as fills it exactly: it runs round without a seam.
  const mark = (x) => { g.fillStyle = '#8f4bff'; g.beginPath(); g.roundRect(x, 8, 48, 48, 7); g.fill(); g.fillStyle = '#fff'; g.fillRect(x + 12, 15, 8, 34); g.fillRect(x + 28, 15, 8, 34); g.fillRect(x + 12, 41, 24, 8); };
  const font = (size) => { g.font = `800 ${size}px ${FONT}`; };
  let size = 50;
  const widths = () => { font(size); return list.map((one) => (one ? g.measureText(one[0]).width : 48)); };
  while (widths().reduce((sum, w) => sum + w, 0) > 2048 - list.length * 22) size -= 1;
  const wide = widths();
  const gap = (2048 - wide.reduce((sum, w) => sum + w, 0)) / list.length;
  let x = gap / 2;
  list.forEach((one, k) => {
    if (one) { g.fillStyle = one[1]; g.fillText(one[0], x, 34); } else mark(x);
    x += wide[k] + gap;
  });
  return canvas;
}

export class Arena {
  /** `shared` what the paint reads (`seen`), `lite` for slower chips. */
  constructor(THREE, { shared, lite = false }) {
    this.THREE = THREE;
    this.lite = lite;
    this.shared = shared;
    this.group = new THREE.Group();
    this.group.name = 'arena';
    this.earth = new Earth(THREE, { lite });
    this.group.add(this.earth.group);
    this.plain = paint(THREE, shared);
    const still = (parts, name, { receive = true, cast = false } = {}) => {
      // As many meshes as its points ask for.
      let list = [], points = 0;
      const done = () => {
        if (!list.length) return;
        const mesh = new THREE.Mesh(geometryOf(THREE, packedAs(list)), this.plain);
        Object.assign(mesh, { name, receiveShadow: receive, castShadow: cast });
        this.group.add(mesh);
        list = [];
        points = 0;
      };
      for (const one of parts) {
        const n = one[0].position.length / 3;
        if (points + n > 16000) done();
        list.push(one);
        points += n;
      }
      done();
    };
    still(stands(), 'stands');
    still(masts(), 'masts', { receive: false });
    this.boards();
    this.sign();
    this.screenOf();
    this.cars = this.many(wreck(), 12, 'old cars', { crushed: true, cast: true });
    this.crush = new THREE.InstancedBufferAttribute(new Float32Array(12), 1);
    this.cars.geometry.setAttribute('crush', this.crush);
    const things = finds();
    this.finds = { nitro: this.many(things.nitro, 6, 'nitro'), repair: this.many(things.repair, 3, 'repair') };
    this.archGroup = new THREE.Group();
    this.archGroup.name = 'arch';
    this.group.add(this.archGroup);
    this.lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0042, 12, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), 6);
    this.lights.frustumCulled = false;
    this.scratch = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), up: new THREE.Vector3(0, 1, 0), colour: new THREE.Color() };
    this.time = 0;
  }

  many(piece, count, name, { crushed = false, cast = false } = {}) {
    const { THREE } = this;
    const mesh = new THREE.InstancedMesh(geometryOf(THREE, piece), crushed ? paint(THREE, this.shared, { crushed }) : this.plain, count);
    Object.assign(mesh, { name, castShadow: cast, receiveShadow: true, frustumCulled: false });
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < count; i += 1) mesh.setColorAt(i, white);
    mesh.count = 0;
    this.group.add(mesh);
    return mesh;
  }

  /** The strip of light on the wall. */
  boards() {
    const { mesh, uniforms } = boardsOf(this.THREE, ROUND);
    this.boardUniforms = uniforms;
    this.board = mesh;
    this.group.add(mesh);
  }

  /** Its name on its front, towards the one who watches. */
  sign() {
    const sheet = signOf(this.THREE, 'TESTORACE');
    sheet.position.set(0, 0.024, FIELD.z + outerOf(3) + 0.003);
    this.group.add(sheet);
    this.signMaterial = sheet.material;
  }

  /** The big screen: painted again when what it shows changes. */
  screenOf() {
    const { THREE } = this;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 224;
    this.picture = pictureTexture(THREE, this.canvas);
    this.picture.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.wide, SCREEN.high), new THREE.MeshBasicMaterial({ map: this.picture, toneMapped: false }));
    screen.position.set(0, SCREEN.y, SCREEN.z);
    screen.name = 'screen';
    this.group.add(screen);
    this.show({ title: 'TESTORACE', words: 'Four trucks. Four tracks.' });
  }

  /** `title` and `words`, or `rows` of `{ name, colour, words }` in order. */
  show({ title = null, words = '', rows = null, colour = '#ffffff' }) {
    const g = this.canvas.getContext('2d');
    const back = g.createLinearGradient(0, 0, 512, 224);
    back.addColorStop(0, '#2a1160');
    back.addColorStop(1, '#0d0822');
    g.fillStyle = back;
    g.fillRect(0, 0, 512, 224);
    g.textBaseline = 'middle';
    const fit = (text, size, most) => { g.font = `800 ${size}px ${FONT}`; const w = g.measureText(text).width; if (w > most) g.font = `800 ${(size * most) / w}px ${FONT}`; };
    if (rows) {
      g.textAlign = 'left';
      rows.forEach((row, k) => {
        const y = 30 + k * 54;
        g.fillStyle = k === 0 ? '#ffffff22' : '#ffffff0d';
        g.fillRect(8, y - 23, 496, 48);
        g.fillStyle = row.colour;
        g.fillRect(8, y - 23, 10, 48);
        fit(row.name, 34, 300);
        g.fillStyle = '#ffffff';
        g.fillText(`${k + 1}  ${row.name}`, 32, y + 2);
        g.textAlign = 'right';
        fit(row.words, 28, 140);
        g.fillStyle = '#ffd24a';
        g.fillText(row.words, 494, y + 2);
        g.textAlign = 'left';
      });
    } else {
      g.textAlign = 'center';
      fit(title, 84, 470);
      g.fillStyle = colour;
      g.fillText(title, 256, words ? 96 : 116);
      if (words) { fit(words, 32, 460); g.fillStyle = '#d9c9ff'; g.fillText(words, 256, 168); }
    }
    repainted(this.picture, this.canvas);
  }

  /** Set out for a track. */
  lay(course) {
    const { THREE } = this;
    this.course = course;
    this.earth.lay(course, this.lite ? 2 : 1);
    this.shared.dirt.value.setRGB(...this.earth.seen);
    const canvas = boardPicture(THREE, [['TESTORACE', '#ffffff'], null, ['QUAR ENGINE', '#c9a8ff'], [course.track.name.toUpperCase(), '#ffd24a'], ['CRUSH IT', '#ff5a7a'], null, ['FLIP IT', '#35e0d0'], ['AR IN YOUR BROWSER', '#ffffff']]);
    const picture = pictureTexture(THREE, canvas);
    Object.assign(picture, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, anisotropy: 4 });
    this.boardUniforms.picture.value?.dispose();
    this.boardUniforms.picture.value = picture;
    // The arch, across the line.
    this.archGroup.clear();
    this.archMesh?.geometry.dispose();
    this.archMesh = new THREE.Mesh(geometryOf(THREE, packedAs(arch(course.half))), this.plain);
    this.archMesh.castShadow = true;
    this.archGroup.add(this.archMesh, this.lights);
    this.banner(course.half);
    const start = course.at(0);
    this.archGroup.position.set(start.x, 0, start.z);
    this.archGroup.rotation.y = Math.atan2(start.tx, start.tz);
    const { m, colour } = this.scratch;
    for (let k = 0; k < 6; k += 1) this.lights.setMatrixAt(k, m.makeTranslation(((k % 3) - 1) * 0.016, ARCH.high - 0.0065, k < 3 ? -0.0075 : 0.0075));
    this.lamps(0, false);
    // The cars: bright old paint.
    const bright = [0xe5473c, 0x2f8fd8, 0xf2b632, 0x4bae5a, 0xe9e4d8, 0xd66bb0, 0x5c6bd8, 0xee7f33];
    const random = seeded(7);
    const small = CAR.long / 1.745;
    this.cars.count = course.cars.length;
    course.cars.forEach((car, i) => {
      const { q, p, s, up } = this.scratch;
      q.setFromAxisAngle(up, car.heading + Math.PI / 2);
      this.cars.setMatrixAt(i, m.compose(p.set(car.x, car.floor, car.z), q, s.setScalar(small)));
      s.setScalar(1);
      this.cars.setColorAt(i, colour.set(bright[(car.look + Math.floor(random() * 3)) % bright.length]));
      this.crush.array[i] = car.crush;
    });
    this.cars.instanceMatrix.needsUpdate = true;
    this.cars.instanceColor.needsUpdate = true;
    this.crush.needsUpdate = true;
  }

  banner(half) {
    const { THREE } = this;
    if (!this.bannerMaterial) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 88;
      const g = canvas.getContext('2d');
      const back = g.createLinearGradient(0, 0, 512, 0);
      back.addColorStop(0, '#8f4bff');
      back.addColorStop(1, '#4b1fb8');
      g.fillStyle = back;
      g.fillRect(0, 0, 512, 88);
      for (let k = 0; k < 4; k += 1) for (const x of [0, 512 - 44]) { for (let i = 0; i < 2; i += 1) { g.fillStyle = (k + i) % 2 ? '#ffffff' : '#120a24'; g.fillRect(x + i * 22, k * 22, 22, 22); } }
      g.font = `800 62px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#ffffff';
      g.fillText('TESTORACE', 256, 48, 400);
      const texture = pictureTexture(THREE, canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      this.bannerMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    }
    const geometry = new THREE.PlaneGeometry(2 * (half + 0.014) + 0.018, ARCH.tall - 0.004);
    for (const turn of [0, Math.PI]) {
      const sheet = new THREE.Mesh(geometry, this.bannerMaterial);
      sheet.position.set(0, ARCH.high + ARCH.tall / 2, turn ? -0.0074 : 0.0074);
      sheet.rotation.y = turn;
      this.archGroup.add(sheet);
    }
  }

  /** The three lamps under the arch: how many are red, or all green. */
  lamps(red, green) {
    const { colour } = this.scratch;
    for (let k = 0; k < 6; k += 1) this.lights.setColorAt(k, green ? colour.setRGB(0.1, 2.2, 0.5) : (k % 3) < red ? colour.setRGB(2.4, 0.12, 0.1) : colour.setRGB(0.09, 0.07, 0.1));
    this.lights.instanceMatrix.needsUpdate = true;
    this.lights.instanceColor.needsUpdate = true;
  }

  /** In every frame. */
  update(dt) {
    this.time += dt;
    this.boardUniforms.shift.value = (this.time * 0.035) % 1;
    this.boardUniforms.flash.value = Math.max(0, this.boardUniforms.flash.value - dt * 1.4);
    const { course } = this;
    if (!course) return;
    let changed = false;
    course.cars.forEach((car, i) => { if (Math.abs(this.crush.array[i] - car.crush) > 1e-4) { this.crush.array[i] = car.crush; changed = true; } });
    if (changed) this.crush.needsUpdate = true;
    const { m, q, p, s, up } = this.scratch;
    const count = { nitro: 0, repair: 0 };
    for (const find of course.finds) {
      const mesh = this.finds[find.what];
      // Gone and coming back: it grows out of nothing.
      const there = find.gone > 0 ? smooth(0.5, 0, find.gone) : 1;
      if (there <= 0) continue;
      const t = this.time * 2.1 + find.id * 1.7;
      q.setFromAxisAngle(up, t);
      m.compose(p.set(find.x, find.y + 0.0215 + 0.0025 * Math.sin(t * 1.3), find.z), q, s.setScalar(1.15 * there));
      mesh.setMatrixAt(count[find.what], m);
      count[find.what] += 1;
    }
    s.setScalar(1);
    for (const [what, mesh] of Object.entries(this.finds)) { mesh.count = count[what]; mesh.instanceMatrix.needsUpdate = true; }
  }

  dispose() {
    this.earth.dispose();
    this.group.traverse((one) => { if (one.isMesh) { one.geometry.dispose(); one.material.map?.dispose(); one.material.dispose(); one.dispose?.(); } });
    this.boardUniforms.picture.value?.dispose();
  }
}
