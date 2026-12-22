/** The Red Mill drawn: its materials, weather on its walls, old glass with dim rooms behind it. Handed the page's Three.js. */
import { buildMill, makeSoups, shaper, MILL } from './quar-mill-build.js?v=338eaa1a1f';
import { buildInside, CUT, FLOORS } from './quar-mill-inside.js?v=338eaa1a1f';
import { paintSkins, skinBrushes } from './quar-mill-skins.js?v=338eaa1a1f';
import { MARKS } from './quar-mill-place.js?v=338eaa1a1f';

/** No more corners than this in one mesh: some AMD chips draw larger buffers wrongly (the heart, 2026-12-14). */
const PIECE_MOST = 16384;

/** A soup of one material as meshes, each small enough. */
function meshesOf(THREE, s, material, name, { shadow = true } = {}) {
  const out = []; const total = s.index.length; let i = 0;
  while (i < total) {
    const seen = new Map(); const from = []; const index = [];
    while (i < total && from.length + 3 <= PIECE_MOST) { for (let k = 0; k < 3; k += 1) { const v = s.index[i + k]; let at = seen.get(v); if (at === undefined) { at = from.length; seen.set(v, at); from.push(v); } index.push(at); } i += 3; }
    const pick = (list, n, make) => { const a = make(from.length * n); for (let k = 0; k < from.length; k += 1) for (let c = 0; c < n; c += 1) a[k * n + c] = list[from[k] * n + c]; return a; };
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pick(s.position, 3, (n) => new Float32Array(n)), 3)); g.setAttribute('normal', new THREE.BufferAttribute(pick(s.normal, 3, (n) => new Float32Array(n)), 3)); g.setAttribute('uv', new THREE.BufferAttribute(pick(s.uv, 2, (n) => new Float32Array(n)), 2)); g.setAttribute('color', new THREE.BufferAttribute(pick(s.color, 3, (n) => new Float32Array(n)), 3)); if (s.rate) g.setAttribute('aRate', new THREE.BufferAttribute(new Float32Array(from.length).fill(s.rate), 1)); g.setIndex(index);
    const m = new THREE.Mesh(g, material); m.name = name; m.receiveShadow = true; m.castShadow = shadow; out.push(m);
  }
  return out;
}

const NOISE = `
float mHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.17, 0.13)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mNoise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mHash(i), mHash(i + vec3(1, 0, 0)), f.x), mix(mHash(i + vec3(0, 1, 0)), mHash(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(mHash(i + vec3(0, 0, 1)), mHash(i + vec3(1, 0, 1)), f.x), mix(mHash(i + vec3(0, 1, 1)), mHash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float mFbm(vec3 p) { return 0.5 * mNoise(p) + 0.25 * mNoise(p * 2.03 + 7.1) + 0.125 * mNoise(p * 4.1 + 3.7) + 0.0625 * mNoise(p * 8.3); }
`;

/** What the ruin's walls show that the new ones do not: soot run down from the open top, plaster gone in sheets, the colours under it. */
const NOW = {
  brick: `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.06, 0.97, 0.90), 0.30);
    { float black = smoothstep(-1.7, -2.6, q.x) * smoothstep(-8.3, -6.4, q.x) * step(5.0, q.z); black = max(black, 0.5 * step(q.z, -5.0)); float r2 = mFbm(vec3((q.x + q.z) * 1.6, q.y * 0.13, 2.0)); diffuseColor.rgb *= 1.0 - (0.25 + 0.65 * black) * smoothstep(0.34, 0.60, r2) * smoothstep(6.4, 9.5, q.y + 3.0 * black); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.44, 0.37), 0.35 * smoothstep(0.52, 0.66, mFbm(q * 0.8 + 40.0))); }`,
  lime: `{ float h = texture2D(normalMap, vNormalMapUv).a; float gone = smoothstep(0.455, 0.475, 0.72 * mFbm(q * vec3(0.55, 0.7, 0.55) + 31.0) + 0.28 * mFbm(q * 3.1) + 0.045 * smoothstep(3.6, 0.4, q.y)); float rim = gone * (1.0 - smoothstep(0.475, 0.50, 0.72 * mFbm(q * vec3(0.55, 0.7, 0.55) + 31.0) + 0.28 * mFbm(q * 3.1) + 0.045 * smoothstep(3.6, 0.4, q.y)));
    float tint = smoothstep(4.6, 6.3, q.y + 1.6 * (mFbm(q * 0.7 + 9.0) - 0.5)); vec3 coat = mix(vec3(0.72, 0.70, 0.64), vec3(0.50, 0.66, 0.60), 0.75 * tint); coat = mix(coat, vec3(0.70, 0.44, 0.34), 0.8 * smoothstep(0.50, 0.56, mFbm(q * 1.1 + 55.0)) * (0.35 + 0.65 * tint)); coat *= 0.78 + 0.34 * mFbm(q * 1.9);
    vec3 bare = mix(vec3(0.27, 0.235, 0.18), vec3(0.50, 0.45, 0.35), smoothstep(0.12, 0.62, h)) * (0.62 + 0.62 * mNoise(q * 7.0)); diffuseColor.rgb = mix(coat, bare, gone); diffuseColor.rgb *= 1.0 - 0.45 * rim; float r2 = mFbm(vec3((q.x + q.z) * 1.9, q.y * 0.16, 7.0)); diffuseColor.rgb *= 1.0 - 0.42 * smoothstep(0.38, 0.62, r2); diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(1.6, 0.0, q.y); }`,
  stone: 'diffuseColor.rgb *= 0.92; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.165, 0.13), 0.55 * smoothstep(0.40, 0.62, mFbm(vec3((q.x + q.z) * 1.6, q.y * 0.3, 3.0))));',
};

export class MillModel {
  /** `skins`: what paintSkins() gave. `ruin`: the mill as it stands now. */
  constructor(THREE, skins, { ruin = false } = {}) {
    this.THREE = THREE; this.ruin = ruin; this.root = new THREE.Group(); this.root.name = ruin ? 'red-mill-now' : 'red-mill'; this.skins = skins; this.day = { value: 1 }; this.lamps = { value: 0 }; this.eye = { value: new THREE.Vector3() };
    const v = (p) => p.map(([x, y]) => new THREE.Vector2(x, y)); const soups = buildMill((o, h) => THREE.ShapeUtils.triangulateShape(v(o), h.map(v)), { ruin });
    const make = (props) => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.92, ...props }); const worn = (tone) => ({ normalMap: skins.wood.normalMap, color: tone, roughness: ruin ? 0.85 : 0.62 });
    this.materials = {
      brick: this.weather(make(skins.brick), 'brick'), clay: this.weather(make({ ...skins.stone, color: 0xa9705a }), 'stone'), lime: this.weather(make(skins.lime), 'lime'), stone: this.weather(make(skins.stone), 'stone'),
      roof: this.weather(make({ ...skins.roof, roughness: 0.58, metalness: 0.15 }), 'roof'), timber: make({ ...skins.wood, color: ruin ? 0x6a5a4c : 0x8a6d52 }), paint: make(worn(ruin ? 0x8ba39d : 0x8fa79f)), lattice: make(worn(0x6e3a2b)),
      door: make({ ...skins.wood, color: ruin ? 0x5d4335 : 0x74553f, roughness: 0.8 }), iron: make({ color: ruin ? 0x2a2420 : 0x4a4844, roughness: 0.7, metalness: ruin ? 0.1 : 0.35 }), glass: ruin ? null : this.glass(),
      rubble: this.weather(make({ ...skins.stone, color: 0xcfc6b8 }), 'stone'), sheet: this.weather(make({ normalMap: skins.roof.normalMap, color: 0x8d8b86, roughness: 0.72, metalness: 0.25 }), 'sheet'), plaster: make({ ...skins.lime, color: 0xd8cdb8 }), vine: make({ side: THREE.DoubleSide, roughness: 0.75 }),
    };
    for (const [id, one] of Object.entries(soups)) this.root.add(...meshesOf(THREE, one, this.materials[id], id, { shadow: id !== 'glass' }));
  }

  /** What a hundred summers do to a wall, laid on by where a place is: broad changes of tone, soot under the eaves, damp at the foot, runs below each sill. */
  weather(material, kind) {
    const { ruin } = this;
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec3 vFacing;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position; vFacing = normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPlace; varying vec3 vFacing;\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 q = vPlace; float broad = mFbm(q * vec3(0.32, 0.4, 0.32)); float mid = mFbm(q * 1.7 + 11.0); float upright = 1.0 - abs(vFacing.y);
          float runs = mFbm(vec3((q.x + q.z) * 3.4, q.y * 0.22, (q.x - q.z) * 3.4));
          ${ruin && NOW[kind] ? NOW[kind] : ''}
          ${kind === 'brick' ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), 0.14); diffuseColor.rgb *= 0.82 + 0.42 * broad; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.13, 0.93, 0.86), smoothstep(0.40, 0.62, mid) * 0.5);
          diffuseColor.rgb *= 1.0 - 0.34 * smoothstep(12.9, 14.9, q.y) * smoothstep(0.34, 0.62, runs) * step(q.y, 15.2);` : ''}
          ${kind === 'sheet' ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.17, 0.10) * (0.6 + 0.7 * mid), 0.75 * smoothstep(0.40, 0.58, mFbm(q * vec3(2.2, 0.9, 2.2) + 5.0)));' : ''}
          ${kind === 'lime' && !ruin ? `{ // Where the wash has gone, the stone itself: warmer, darker in its joints.
            float gone = smoothstep(0.50, 0.60, 0.7 * mFbm(q * 0.9 + 20.0) + 0.3 * mFbm(q * 6.0) + 0.10 * (texture2D(normalMap, vNormalMapUv).a - 0.5)); float h = texture2D(normalMap, vNormalMapUv).a;
            vec3 bare = mix(vec3(0.30, 0.25, 0.17), vec3(0.62, 0.55, 0.40), smoothstep(0.15, 0.6, h)) * (0.8 + 0.4 * mNoise(q * 14.0)); diffuseColor.rgb = mix(diffuseColor.rgb, bare, 0.8 * gone); }
          diffuseColor.rgb *= 0.86 + 0.25 * broad; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.37, 0.28), 0.45 * smoothstep(1.3, 0.0, q.y + 1.1 * (mid - 0.45)));
          diffuseColor.rgb *= 1.0 - 0.22 * smoothstep(4.4, 6.6, q.y) * smoothstep(0.36, 0.60, runs);` : ''}
          ${kind === 'stone' ? 'diffuseColor.rgb *= 0.84 + 0.28 * mid; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.70, 0.64), 0.6 * smoothstep(0.42, 0.62, runs) * upright);' : ''}
          ${kind === 'roof' ? 'diffuseColor.rgb *= 0.78 + 0.42 * mid;' : ''}
        }`);
    };
    material.customProgramCacheKey = () => `mill-${kind}${ruin && NOW[kind] ? '-now' : ''}`; return material;
  }

  /** Old drawn glass: it bends what it reflects, and through it one sees a dim mill floor, its joists and posts. */
  glass() {
    const { THREE } = this; const m = new THREE.MeshStandardMaterial({ color: 0x0b0d0e, roughness: 0.06, metalness: 0, envMapIntensity: 1, vertexColors: true, side: THREE.DoubleSide });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uEye = this.eye;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec3 vOwn; varying vec3 vFacing;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position; vOwn = color; vFacing = normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPlace; varying vec3 vOwn; varying vec3 vFacing; uniform vec3 uEye;\n${NOISE}`)
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vec3(0.012, 0.014, 0.015);')
        .replace('#include <normal_fragment_maps>', `{ vec3 q = vPlace; vec3 bend = vec3(mNoise(q * vec3(5.0, 3.0, 5.0) + vOwn * 40.0), mNoise(q * vec3(6.0, 3.5, 6.0) + vOwn * 70.0 + 5.0), mNoise(q * vec3(5.0, 3.0, 5.0) + vOwn * 90.0 + 9.0)) - 0.5; normal = normalize(normal + 0.055 * (viewMatrix * vec4(bend, 0.0)).xyz); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { // The room behind: a floor, a ceiling with its joists, a far wall, posts; dimmer the deeper.
            vec3 d = normalize(vPlace - uEye); vec3 n = normalize(vFacing); if (dot(d, n) < -0.02) {
              vec3 f = round(n); vec3 side = vec3(f.z, 0.0, -f.x); vec3 r = vec3(dot(d, side), d.y, -dot(d, f)); vec3 p = vec3(dot(vPlace, side), vPlace.y, 0.0);
              float lo = p.y < 3.2 ? 0.2 : p.y < 6.8 ? 3.3 : p.y < 10.4 ? 7.0 : p.y < 14.4 ? 10.9 : 14.7; float hi = p.y < 3.2 ? 3.1 : p.y < 6.8 ? 6.5 : p.y < 10.4 ? 10.6 : p.y < 14.4 ? 14.4 : 17.2; float deep = 5.2;
              float tf = r.y < 0.0 ? (lo - p.y) / r.y : 1e5; float tc = r.y > 0.0 ? (hi - p.y) / r.y : 1e5; float tb = deep / max(r.z, 1e-3); float t = min(tf, min(tc, tb)); vec3 h = p + r * t; vec3 c;
              if (t == tb) { c = vec3(0.30, 0.25, 0.19) * (0.7 + 0.5 * mFbm(h * 2.0)); c *= 0.75 + 0.25 * step(0.06, fract(h.x / 2.9)); } else if (t == tf) c = vec3(0.26, 0.19, 0.12) * (0.7 + 0.45 * mNoise(vec3(h.x * 6.0, 1.0, h.z * 0.8))); else c = vec3(0.20, 0.15, 0.10) * (0.45 + 0.6 * smoothstep(0.10, 0.18, abs(fract(h.x / 0.62) - 0.5)));
              float post = 1e5; { float z = 2.4; float tp = z / max(r.z, 1e-3); float x = p.x + r.x * tp; if (tp < t && abs(fract(x / 2.9 + 0.5) - 0.5) * 2.9 < 0.11) { c = vec3(0.24, 0.17, 0.11) * 0.8; h.z = z; } }
              float light = exp(-h.z * 0.42) * 0.5 + 0.05; float dust = 0.75 + 0.35 * vOwn.r; float lit = step(0.24, mHash(floor(vec3((p.x + 40.0) / 1.7, p.y / 3.6, dot(vPlace, f) * 0.5)))); vec3 lamp = vec3(1.0, 0.56, 0.22) * (1.25 - 0.10 * length(h.xy - p.xy)) * (0.35 + 0.9 * smoothstep(4.6, 0.6, h.z)); totalEmissiveRadiance += c * light * 0.55 * dust * uDay + (c * 6.0 + 0.10) * lamp * lit * uLamps; } else totalEmissiveRadiance += mix(vec3(0.03, 0.045, 0.08), vec3(0.62, 0.72, 0.84), uDay) * (0.85 - 0.4 * vOwn.r * 0.5);
            // Dust in the corners of each pane.
            vec2 e = min(vMapUv2, 1.0 - vMapUv2); float grime = smoothstep(0.16, 0.0, min(e.x, e.y)) * 0.6 + 0.25 * mFbm(vPlace * 9.0); diffuseColor.rgb += vec3(0.16, 0.15, 0.13) * grime * 0.35; roughnessFactor += 0.12 * grime; }`)
        .replace('uniform vec3 uEye;', 'uniform vec3 uEye; uniform float uDay; uniform float uLamps; varying vec2 vMapUv2;');
      shader.uniforms.uDay = this.day; shader.uniforms.uLamps = this.lamps;
      shader.vertexShader = shader.vertexShader.replace('varying vec3 vOwn;', 'varying vec3 vOwn; varying vec2 vMapUv2;').replace('vOwn = color;', 'vOwn = color; vMapUv2 = uv;');
    };
    m.customProgramCacheKey = () => 'mill-glass'; return m;
  }

  /** Where the eye is, for what is seen through the glass. */
  update(camera) { this.root.worldToLocal(this.eye.value.setFromMatrixPosition(camera.matrixWorld)); }
}

/** The floors behind the front wall and everything that turns on them. */
class MillInside {
  constructor(THREE, skins) {
    this.THREE = THREE; this.root = new THREE.Group(); this.root.name = 'red-mill-inside'; this.root.visible = false; const v = (p) => p.map(([x, y]) => new THREE.Vector2(x, y)); const built = buildInside((o, h) => THREE.ShapeUtils.triangulateShape(v(o), h.map(v))); this.rate = built.rate;
    this.glow = { value: 0 }; this.day = { value: 1 }; this.time = { value: 0 }; this.at = { value: built.lamps.map((p) => new THREE.Vector3(...p)) }; const make = (props) => this.indoors(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, ...props }));
    this.materials = {
      timber: make({ ...skins.wood, color: 0x9a7650 }), boards: make({ ...skins.wood, color: 0xc49a68 }), iron: make({ color: 0x8a8a88, roughness: 0.42, metalness: 0.75 }), black: make({ color: 0x2c312f, roughness: 0.5, metalness: 0.4 }), brass: make({ color: 0xc79a4a, roughness: 0.32, metalness: 0.85 }),
      plaster: make({ ...skins.lime, color: 0xe6dcc8 }), brick: make({ ...skins.brick }), lime: make({ ...skins.lime, color: 0xcfc2a6 }), stone: make({ ...skins.stone, color: 0xd8cfbb }), sack: make({ normalMap: skins.wood.normalMap, color: 0xcdb58c, roughness: 0.95 }), cloth: make({ color: 0xf0e8d6, roughness: 0.8 }), belt: make({ color: 0x6b4226, roughness: 0.6 }),
      fire: new THREE.MeshBasicMaterial({ color: 0xff7a22, toneMapped: false }), lamp: make({ color: 0xfff0d0, roughness: 0.3 }), glassy: make({}),
    };
    this.materials.lamp.emissive = new THREE.Color(0xffb45a); this.materials.lamp.emissiveIntensity = 0; const add = (parent, soups) => { for (const [id, one] of Object.entries(soups)) { parent.add(...meshesOf(THREE, one, this.materials[id], id, { shadow: !['fire', 'lamp'].includes(id) })); } };
    add(this.root, built.still); this.parts = built.moving.map((m) => { const g = new THREE.Group(); g.position.set(...m.at); add(g, m.soups); this.root.add(g); return { ...m, group: g }; });
    for (const b of built.belts) this.root.add(...meshesOf(THREE, { ...b.soups.belt, rate: b.rate }, this.materials.belt, 'belt'));
    // Each lamp's glow, added to what is behind it.
    this.edge = { value: 99 }; const glow = new THREE.BufferGeometry(); glow.setAttribute('position', new THREE.Float32BufferAttribute(built.lamps.flat(), 3)); this.halo = new THREE.Points(glow, new THREE.ShaderMaterial({ uniforms: { uGlow: this.glow, uEdge: this.edge, uWide: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, vertexShader: 'uniform float uWide; uniform float uEdge; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); p.z += 0.25 * length(modelMatrix[0].xyz); gl_Position = projectionMatrix * p; if (position.x > uEdge) gl_Position = vec4(9.0, 9.0, 9.0, 1.0); gl_PointSize = min(260.0, uWide * 1.9 * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / max(-p.z, 0.001)); }', fragmentShader: 'uniform float uGlow; void main() { float d = 2.0 * length(gl_PointCoord - 0.5); float a = pow(max(0.0, 1.0 - d), 2.6); gl_FragColor = vec4(vec3(1.0, 0.62, 0.27) * a * (0.10 + 0.95 * uGlow), 0.0); }' })); this.halo.renderOrder = 4; this.halo.frustumCulled = false; this.root.add(this.halo);
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xa58a5c, roughness: 0.9 })); this.rope = rope; this.root.add(rope); this.materials.rope = rope.material; this.turn(0);
  }

  /** Light indoors: less of the day the further from the opened front, and the lamps' own when they are lit. */
  indoors(material) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uGlow: this.glow, uDayIn: this.day, uAt: this.at, uTime: this.time }); const belt = material === this.materials?.belt;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vRoom; varying vec2 vRun; ${belt ? 'attribute float aRate; uniform float uTime;' : ''}`).replace('#include <project_vertex>', `#include <project_vertex>\nvRoom = (uRootInverse * modelMatrix * vec4(transformed, 1.0)).xyz; vRun = ${belt ? 'vec2(uv.x - aRate * uTime, uv.y)' : 'uv'};`).replace('void main() {', 'uniform mat4 uRootInverse;\nvoid main() {');
      shader.uniforms.uRootInverse = this.inverse ??= { value: new this.THREE.Matrix4() };
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoom; varying vec2 vRun; uniform float uGlow; uniform float uDayIn; uniform vec3 uAt[12];').replace('#include <color_fragment>', `#include <color_fragment>\n${belt ? 'diffuseColor.rgb *= 1.0 - 0.55 * step(0.93, fract(vRun.x / 0.9)) - 0.25 * step(0.42, abs(vRun.y - 0.5));' : ''}`)
        .replace('#include <opaque_fragment>', `{ float deep = clamp((5.0 - vRoom.z) / 10.2, 0.0, 1.0); float dim = mix(1.0, 0.34, smoothstep(0.0, 1.0, deep)); outgoingLight *= mix(1.0, dim, 0.9); vec3 warm = vec3(0.0); for (int i = 0; i < 12; i += 1) { vec3 d = uAt[i] - vRoom; float same = 1.0 - smoothstep(1.4, 2.4, abs(d.y - 0.6)); warm += vec3(1.0, 0.60, 0.27) * same * 3.4 / (1.0 + 0.5 * dot(d, d)); }
          float hearth = 1.0 / (1.0 + 1.2 * dot(vRoom - vec3(-10.75, 0.9, 4.2), vRoom - vec3(-10.75, 0.9, 4.2))); outgoingLight += diffuseColor.rgb * (warm * (1.7 * uGlow + 0.10) + vec3(1.0, 0.36, 0.10) * hearth * 1.1 * step(vRoom.y, 3.2)); }\n#include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => (material === this.materials?.belt ? 'mill-belt' : 'mill-indoors');
    return material;
  }

  /** Everything as it stands `t` seconds on. */
  turn(t) {
    this.time.value = t; let lifted = 0;
    for (const p of this.parts) {
      const g = p.group; const a = (p.rate ?? 0) * t; if (p.slide || p.swing) { const { crank, reach, at } = p.slide ?? p.swing; const y = Math.sin(a) * crank; const x = at + Math.cos(a) * crank - Math.sqrt(reach * reach - y * y); g.position.x = x; if (p.swing) g.rotation.z = Math.asin(y / reach); } else if (p.lift) { const { from, to, top, seconds } = p.lift; const k = (t % seconds) / seconds; const up = k < 0.62 ? k / 0.62 : k < 0.72 ? 1 : 1 - (k - 0.72) / 0.28; const e = up * up * (3 - 2 * up); lifted = from + (to - from) * e; g.position.y = lifted; this.rope.position.set(g.position.x, lifted + 1.1, g.position.z); this.rope.scale.y = top - lifted - 1.1; } else if (p.axis && !p.hoist) g.rotation[p.axis] = a;
    }
    for (const p of this.parts) if (p.hoist) p.group.rotation.z = -lifted / p.hoist;
    this.materials.fire.color.setRGB(2.2 + 0.5 * Math.sin(t * 9.1) * Math.sin(t * 5.3), 0.62 + 0.14 * Math.sin(t * 7.7), 0.09);
  }

  update() { this.root.updateWorldMatrix(true, false); (this.inverse ??= { value: new this.THREE.Matrix4() }).value.copy(this.root.matrixWorld).invert(); }
}

/** What there is to ask about: a box in the mill's own axes, and which card it opens. `inside` ones only once the front is open. */
export const SPOTS = [
  { id: 'tower', from: [-2.6, 6.7, 5.8], to: [2.6, 17.8, 6.9] }, { id: 'roof', from: [-8.2, 14.9, -6.4], to: [8.2, 17.7, 6.4] }, { id: 'wing', from: [-13.8, 0, -4.9], to: [-8.15, 12.4, 5.6] }, { id: 'stone', from: [-8.2, 0, -5.9], to: [8.2, 6.67, 6.15] }, { id: 'brick', from: [-8.2, 6.67, -5.9], to: [8.2, 14.9, 5.95] },
  { id: 'engine', inside: true, from: [-3.8, 0, 1.4], to: [3.9, 3.3, 3.4] }, { id: 'stones', inside: true, from: [-7.2, 3.3, -0.3], to: [-1.9, 5.8, 1.6] }, { id: 'rollers', inside: true, from: [2.7, 3.3, 0.8], to: [6.0, 5.2, 2.6] }, { id: 'bins', inside: true, from: [-7.3, 6.96, -1], to: [6.1, 9.2, 1.5] }, { id: 'reels', inside: true, from: [-5.4, 10.86, -0.4], to: [5.2, 13.4, 3.6] }, { id: 'hoist', inside: true, from: [0.3, 0, 3.5], to: [1.6, 16.6, 4.7] }, { id: 'boiler', inside: true, from: [-12.2, 0, -2.7], to: [-9.3, 2.7, 3.5] }, { id: 'belts', inside: true, from: [-2.2, 5.0, 2.2], to: [2.6, 14.4, 3.4] },
];

const clamp01 = (v) => Math.min(1, Math.max(0, v)); const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

const EVERY_THIRD = 3;

/** Every program of a scene begun at once, and waited for while the page goes on: `told(done, all)` as they come. */
async function compiled(renderer, begin, told = () => {}) {
  const pause = (ms) => new Promise((go) => { setTimeout(go, ms); }); begin(); const programs = renderer.info.programs.filter((one) => !one.isReady()); const all = 2 * programs.length; const from = performance.now();
  const gl = renderer.getContext(); for (;;) { if (gl.isContextLost()) return; const left = programs.filter((one) => !one.isReady()).length; told(programs.length - left, all); if (left === 0 || performance.now() - from > 90000) break; await pause(50); }
  // Some drivers finish the work only when a program is first asked about: one at a time, so that the page stays alive.
  for (const [k, one] of programs.entries()) { if (gl.isContextLost()) return; one.getUniforms(); told(programs.length + k + 1, all); await pause(0); }
}

/** The mill today, in 1902 and within, as one thing to stand somewhere: `root`, in metres, and `world`, the dusk over the view. */
export class MillShow {
  /** `step(words)`, where given, is awaited between the parts of the work (`MillShow.make`). */
  constructor(THREE, renderer, { scale = 1, anisotropy = 8, detail = 'full' } = {}) {
    this.THREE = THREE; this.renderer = renderer; this.scale = scale; this.anisotropy = anisotropy; this.detail = detail; this.root = new THREE.Group(); this.root.name = 'moara-rosie'; this.world = new THREE.Group(); this.world.name = 'moara-rosie-dusk';
    renderer.localClippingEnabled = true; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.toneMapping = THREE.NeutralToneMapping;
    // Two moving edges: where today gives way to 1902, and how far back the front is cut.
    this.edges = { then: new THREE.Plane(), now: new THREE.Plane(), front: new THREE.Plane(), none: new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6) };
    this.share = 1; this.open = 0; this.dusk = 0; this.daylight = 1; this.real = false; this.clock = 0; this.running = true; this.turns = 0; this.was = new THREE.Matrix4(); this.shadowFor = 0;
  }

  /** The whole of it, a part at a time: `step(id)` is awaited before each ('stone', 'then', 'now', 'inside'). */
  static async make(THREE, renderer, options = {}, step = async () => {}) {
    const show = new MillShow(THREE, renderer, options);
    await step('stone'); const brushes = skinBrushes(THREE, options); await compiled(renderer, () => renderer.compile(brushes, new THREE.Camera())); show.skins = paintSkins(THREE, renderer, { ...options, brushes }); show.makeLight();
    await step('then'); show.then = new MillModel(THREE, show.skins); await step('now'); show.now = new MillModel(THREE, show.skins, { ruin: true }); await step('inside'); show.inside = new MillInside(THREE, show.skins);
    show.root.add(show.then.root, show.now.root, show.inside.root); const { edges } = show; const cut = (m, planes) => { for (const one of Object.values(m.materials)) if (one) { one.clippingPlanes = planes; one.clipShadows = true; } };
    cut(show.then, [edges.then, edges.front]); cut(show.now, [edges.now, edges.none]); cut(show.inside, [edges.then, edges.none]); show.edgeLine = show.makeEdge(); show.outline = show.makeOutline(); show.pin = show.makePin(); show.root.add(show.edgeLine, show.outline, show.pin); show.setDetail(show.detail); show.setSun(80, 38); return show;
  }

  /** The sun, the sky's light round everything, the shade on the ground, and the dusk drawn over the view. */
  makeLight() {
    const { THREE, root, world } = this; this.sun = new THREE.DirectionalLight(0xffffff, 3.4); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0005; this.sun.target.position.set(-2.5, 7, 0); this.sky = new THREE.HemisphereLight(0xcfe0ff, 0x6b6052, 0.5); root.add(this.sun, this.sun.target, this.sky);
    const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2); this.floor = new THREE.Mesh(flat(74, 66), new THREE.ShadowMaterial({ opacity: 0.42, depthWrite: false })); this.floor.position.set(-2.5, 0.012, 0); this.floor.receiveShadow = true; this.floor.renderOrder = -3;
    this.under = new THREE.Mesh(flat(30, 20), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 vAt; void main() { vec2 p = vAt - vec2(2.6, 0.0); vec2 a = abs(p) - vec2(8.0, 5.7); vec2 b = abs(p - vec2(-10.7, 0.32)) - vec2(2.6, 5.0); float d = min(length(max(a, 0.0)), length(max(b, 0.0))); gl_FragColor = vec4(0.0, 0.0, 0.0, (0.34 * exp(-d * 0.9) + 0.34 * exp(-d * 4.0)) * smoothstep(3.6, 1.6, d)); }' })); this.under.position.set(-2.6, 0.006, 0); this.under.renderOrder = -4; root.add(this.floor, this.under);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); /* Drawn among what is solid, and first of all: over the camera's picture, never over the mill. */ this.veil = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false, uniforms: { uDark: { value: 0 } }, vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform float uDark; varying vec2 vAt; void main() { gl_FragColor = vec4(0.012, 0.024, 0.075, uDark * (0.50 + 0.24 * smoothstep(0.35, 1.5, length(vAt)))); }' })); this.veil.frustumCulled = false; this.veil.renderOrder = -1000; this.veil.visible = false; world.add(this.veil); this.makeSky();
  }

  /** What the panes and the iron reflect: blue above, haze and roofs at the horizon, a street below. */
  makeSky() {
    const { THREE, renderer } = this; const scene = new THREE.Scene(); const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `varying vec3 d; ${NOISE} void main() { vec3 v = normalize(d); float y = max(v.y, 0.0); vec3 c = mix(vec3(0.80, 0.86, 0.93), vec3(0.22, 0.40, 0.72), pow(y, 0.55)); float cloud = smoothstep(0.42, 0.62, mFbm(vec3(v.xz / (y + 0.14) * 1.5, 3.0))); c = mix(c, vec3(1.0), 0.7 * cloud * smoothstep(0.03, 0.22, y)); float roofs = 0.10 + 0.07 * mNoise(vec3(floor(atan(v.x, v.z) * 9.0), 1.0, 2.0)); if (v.y < roofs) c = mix(vec3(0.30, 0.27, 0.24), vec3(0.46, 0.42, 0.38), mNoise(v * 14.0)); if (v.y < 0.0) c = vec3(0.34, 0.32, 0.29) * (0.8 + 0.3 * mNoise(v * 8.0)); gl_FragColor = vec4(c, 1.0); }` })); scene.add(dome);
    const pm = new THREE.PMREMGenerator(renderer); const xr = renderer.xr.enabled; renderer.xr.enabled = false; const made = pm.fromScene(scene, 0, 0.1, 100); renderer.xr.enabled = xr; pm.dispose(); dome.geometry.dispose(); dome.material.dispose(); this.air?.dispose(); this.air = made; return made.texture;
  }

  /** After the graphics were lost and came back: every picture painted again. */
  repaint(scene) {
    const { THREE, renderer } = this; const old = this.skins; this.skins = paintSkins(THREE, renderer, this); const swap = new Map(); for (const id of Object.keys(old)) for (const k of ['map', 'normalMap']) swap.set(old[id][k], this.skins[id][k]);
    for (const part of [this.then, this.now, this.inside]) for (const m of Object.values(part.materials)) if (m) for (const k of ['map', 'normalMap']) if (swap.has(m[k])) m[k] = swap.get(m[k]);
    this.makeSky(); if (scene) scene.environment = this.air.texture; this.dirty = true;
  }

  /** A thin bright line down the moving edge, so that one sees where the years change. */
  makeEdge() {
    const { THREE } = this; const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uOn: { value: 0.9 } }, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 vAt; uniform float uOn; void main() { vec2 e = min(vAt, 1.0 - vAt); vec2 w = fwidth(vAt) * 1.6; float line = max(1.0 - smoothstep(0.0, w.x, e.x), 1.0 - smoothstep(0.0, w.y, e.y)); gl_FragColor = vec4(1.0, 0.86, 0.62, (0.05 + 0.8 * line) * uOn); }' })); m.rotation.y = Math.PI / 2; m.scale.set(13.4, 18.4, 1); m.position.set(0, 9.1, 0.1); m.renderOrder = 5; m.name = 'edge'; return m;
  }

  /** The mill in lines, to lay over the real one: seen through everything, with a ball at each point to aim at. */
  makeOutline() {
    const { THREE } = this; const soups = makeSoups(['line']); const { beam } = shaper(soups, null); const M = MILL; const X = M.half; const Z = M.deep; const wx = -X - M.wing; const [za, zb] = [M.wingBack, M.wingFront]; const E = M.eave; const t = 1.8; const tz = Z + 0.25; const line = (...points) => { for (let i = 0; i + 1 < points.length; i += 1) { const [a, b] = [points[i], points[i + 1]]; const upright = Math.hypot(a[0] - b[0], a[2] - b[2]) < 1e-6; beam('line', a, b, 0.09, 0.09, upright ? { up: [1, 0, 0] } : {}); } };
    for (const s of [-1, 1]) { line([s * X, 0, Z], [s * X, 0, -Z]); line([s * X, E, Z], [s * X, M.ridge + 0.2, 0], [s * X, E, -Z]); for (const z of [Z, -Z]) line([s * X, 0, z], [s * X, 16.05, z]); line([s * t, 0, tz], [s * t, 16.3, tz], [0, 17.7, tz]); }
    for (const y of [0, M.ledge, E]) line([-X, y, -Z], [X, y, -Z]); for (const s of [-1, 1]) for (const y of [0, M.ledge, E]) line([s * X, y, Z], [s * t, y, Z], [s * t, y, tz]); line([-t, M.ledge, tz], [t, M.ledge, tz]); line([-X, M.ridge, 0], [X, M.ridge, 0]); line([X, M.ledge, Z], [X, M.ledge, -Z]);
    const mid = (za + zb) / 2; line([-X, 0, zb], [wx, 0, zb], [wx, 0, za], [-X, 0, za]); line([-X, M.wingEave, zb], [wx, M.wingEave, zb], [wx, M.wingRidge, mid], [wx, M.wingEave, za], [-X, M.wingEave, za]); for (const z of [za, zb]) line([wx, 0, z], [wx, M.wingEave, z]); line([wx, M.wingRidge, mid], [-X, M.wingRidge, mid]); line([-X, M.ledge, zb], [wx, M.ledge, zb], [wx, M.ledge, za]);
    const g = new THREE.Group(); g.name = 'outline'; g.visible = false; const paint = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false }); for (const m of meshesOf(THREE, soups.line, paint(0xffc46b, 0.92), 'lines', { shadow: false })) { m.receiveShadow = false; m.renderOrder = 20; g.add(m); }
    this.balls = {}; const ball = new THREE.SphereGeometry(0.34, 16, 12); for (const [side, marks] of Object.entries(MARKS)) for (const { id, at } of marks) { const m = new THREE.Mesh(ball, paint(0xc9b3ff, 0.95)); m.position.set(...at); m.renderOrder = 21; m.visible = false; m.name = `mark-${side}-${id}`; this.balls[`${side}-${id}`] = m; g.add(m); } return g;
  }

  /** The one point to aim at shown on the outline, or none. */
  showMark(side, id) { for (const [key, ball] of Object.entries(this.balls)) ball.visible = key === `${side}-${id}`; }

  makePin() {
    const { THREE } = this; const m = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 40), new THREE.MeshBasicMaterial({ color: 0xc9b3ff, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })); m.renderOrder = 22; m.visible = false; m.name = 'pin'; return m;
  }

  /** A ring round a point of the mill (its own metres), or none. */
  pinAt(point) { this.pin.visible = Boolean(point); if (point) this.pin.position.set(...point); }

  /** Fewer leaves, and a coarser shadow, where a phone is slow; no program is compiled for it. */
  setDetail(detail) {
    this.detail = detail; const lite = detail === 'lite'; for (const m of this.now.root.children) if (m.name === 'vine') m.geometry.setDrawRange(0, lite ? Math.floor(m.geometry.index.count / 9) * 3 : Infinity);
    const size = lite ? 1024 : 2048; if (this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; } this.dirty = true;
  }

  /** 0 is today, 1 is 1902. At the mill itself today is the real one, and nothing of it is drawn (`real`). */
  setShare(share) { const next = clamp01(share); if (next !== this.share) { this.share = next; this.dirty = true; } }

  setOpen(open) { const next = clamp01(open); if (next !== this.open) { this.open = next; this.dirty = true; } }

  /** The sun: its bearing from north and its height, in degrees; the evening comes on as it sinks. */
  setSun(azimuth, height) {
    const a = ((azimuth - MILL.front) * Math.PI) / 180; const h = (Math.max(height, 2.5) * Math.PI) / 180; const d = 50; const to = this.sun.target.position; this.sun.position.set(to.x + Math.sin(a) * -1 * Math.cos(h) * d, to.y + Math.sin(h) * d, to.z + Math.cos(a) * Math.cos(h) * d); this.sunAt = { azimuth, height };
    const low = smooth(14, 1, height); const gone = smooth(1.5, -6, height); this.dusk = smooth(5, -5, height); this.sun.color.setRGB(1, 1 - 0.36 * low, 1 - 0.7 * low); this.sun.intensity = 3.4 * (1 - 0.45 * low) * (1 - gone); this.daylight = 1 - smooth(6, -8, height); /* (A sky just after sunset still lights the walls, blue.) */ this.sky.intensity = 0.62 + 0.04 * this.daylight; this.sky.color.setRGB(0.4 + 0.41 * this.daylight, 0.55 + 0.33 * this.daylight, 1);
    const lamps = this.dusk; this.then.lamps.value = lamps; this.then.day.value = this.daylight; this.inside.glow.value = lamps; this.inside.day.value = this.daylight; this.inside.materials.lamp.emissiveIntensity = 0.35 + 3.4 * lamps; this.veil.material.uniforms.uDark.value = this.dusk; this.floor.material.opacity = 0.42 * (1 - gone); this.dirty = true;
  }

  /** How strongly the sky lights things: for the scene's `environmentIntensity`. */
  get skylight() { return 0.14 + 0.68 * this.daylight; }

  /** The card a line of sight opens, in the page's world: `{ id, point, at }` (`at` in the mill's own metres) or null. */
  spotAlong(origin, direction) {
    const { THREE } = this; this.root.updateWorldMatrix(true, false); const inv = this.root.matrixWorld.clone().invert(); const o = new THREE.Vector3(...origin).applyMatrix4(inv); const d = new THREE.Vector3(...direction).transformDirection(inv); const ray = new THREE.Ray(o, d); const hit = new THREE.Vector3(); let best = null; const opened = this.open > 0.6; const edge = this.edgeX();
    for (const s of SPOTS) { if (s.inside && !opened) continue; if (opened && !s.inside && ['stone', 'brick', 'tower', 'wing'].includes(s.id) && o.z > CUT) continue; const box = new THREE.Box3(new THREE.Vector3(...s.from), new THREE.Vector3(...s.to)); if (!ray.intersectBox(box, hit)) continue; if (s.inside && hit.x > edge) continue; const far = hit.distanceTo(o); if (!best || far < best.far - 0.02) best = { id: !s.inside && hit.x > edge ? 'ruin' : s.id, far, at: hit.clone() }; }
    return best && { id: best.id, at: best.at.toArray(), point: best.at.applyMatrix4(this.root.matrixWorld).toArray() };
  }

  /** The middle of what a card is about, on its near side, in the mill's own metres. */
  middleOf(id) { const s = SPOTS.find((one) => one.id === (id === 'ruin' ? 'brick' : id)); return s && [(s.from[0] + s.to[0]) / 2, (s.from[1] + s.to[1]) / 2, s.inside ? (s.from[2] + s.to[2]) / 2 : s.to[2]]; }

  /** Where the edge stands along the mill, in its own metres. */
  edgeX() { return -14.3 + this.share * (8.9 + 14.3); }

  toWorld(at) { this.root.updateWorldMatrix(true, false); return new this.THREE.Vector3(...at).applyMatrix4(this.root.matrixWorld); }

  /** The shadow's box, as large as the mill now stands. */
  fitShadow(size) {
    if (Math.abs(size - this.shadowFor) < 1e-4 * size) return; this.shadowFor = size; const { shadow } = this.sun; Object.assign(shadow.camera, { left: -20 * size, right: 20 * size, top: 17 * size, bottom: -17 * size, near: 5 * size, far: 95 * size }); shadow.camera.updateProjectionMatrix(); shadow.normalBias = 0.04 * size; this.dirty = true;
  }

  /** Everything as it is now. `outlined`: only the lines, for laying it over the real one. */
  update(delta, camera, { outlined = false } = {}) {
    if (this.running) this.clock += Math.min(delta, 0.1); const { edges, root: m } = this; m.updateWorldMatrix(true, false); const x = this.edgeX(); const V = this.THREE.Vector3; const [n, at] = [this.n ??= new V(), this.a ??= new V()]; const plane = (p, normal, point) => p.setFromNormalAndCoplanarPoint(n.set(...normal).normalize(), at.set(...point)).applyMatrix4(m.matrixWorld);
    plane(edges.then, [-1, 0, 0], [x, 0, 0]); plane(edges.now, [1, 0, 0], [x, 0, 0]); /* The front goes from left to right: a cut at a slant that moves along it, and lies flat at its end. */ const o = this.open; const slant = 0.12 * (1 - smooth(0.55, 1, o)); if (o > 0) plane(edges.front, [slant, 0, -1], [-26.5 + 35 * (1 - (1 - Math.min(1, o / 0.85)) ** 1.5), 0, CUT]); else plane(edges.front, [0, 0, -1], [0, 0, 99]);
    this.then.root.visible = !outlined && this.share > 0.001; this.now.root.visible = !outlined && !this.real && this.share < 0.999; this.inside.root.visible = !outlined && this.open > 0.001 && this.share > 0.001; this.edgeLine.visible = !outlined && this.share > 0.001 && this.share < 0.999; this.edgeLine.position.x = x; this.outline.visible = outlined; this.floor.visible = this.under.visible = !outlined && !this.real; this.veil.visible = m.visible && !outlined && this.dusk > 0.004;
    this.then.update(camera); const turning = this.inside.root.visible && this.running; if (this.inside.root.visible) { this.inside.turn(this.clock); this.inside.update(); this.inside.edge.value = x; this.inside.halo.material.uniforms.uWide.value = this.renderer.getDrawingBufferSize(this.pixels ??= new this.THREE.Vector2()).y / 2; }
    if (this.pin.visible) { const eye = this.e ??= new V(); m.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld)); const far = eye.distanceTo(this.pin.position); this.pin.scale.setScalar(0.024 * far * (1 + 0.1 * Math.sin(this.clock * 3.2))); this.pin.lookAt(this.at2 ??= new V().setFromMatrixPosition(camera.matrixWorld)); this.at2.setFromMatrixPosition(camera.matrixWorld); this.pin.lookAt(this.at2); }
    // The shadows are drawn again only when something has moved.
    const size = Math.hypot(...m.matrixWorld.elements.slice(0, 3)); this.fitShadow(size); let moved = 0; for (let i = 0; i < 16; i += 1) moved = Math.max(moved, Math.abs(m.matrixWorld.elements[i] - this.was.elements[i])); this.turns += 1; if (!outlined && (this.dirty || moved > 0.02 * size || (turning && this.turns % EVERY_THIRD === 0))) { this.was.copy(m.matrixWorld); this.renderer.shadowMap.needsUpdate = true; this.dirty = false; }
  }

  /** Stood on its own before a camera of its own, whatever it does now; `draw` draws, and all is as it was. */
  alone(scene, { share, open, sun }, draw) {
    const { root, world } = this; const kept = { parent: root.parent, over: world.parent, visible: root.visible, position: root.position.clone(), turn: root.quaternion.clone(), size: root.scale.clone(), share: this.share, open: this.open, sun: this.sunAt, real: this.real, pin: this.pin.visible, others: scene.children.filter((one) => one !== root && one !== world && one.visible), light: scene.environmentIntensity };
    try { scene.environment = this.air.texture; for (const one of kept.others) one.visible = false; scene.add(root, world); root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.setScalar(1); root.visible = true; this.real = false; this.pin.visible = false; this.setShare(share); this.setOpen(open); this.setSun(...sun); scene.environmentIntensity = this.skylight; draw(); } finally { for (const one of kept.others) one.visible = true; root.position.copy(kept.position); root.quaternion.copy(kept.turn); root.scale.copy(kept.size); root.visible = kept.visible; this.real = kept.real; this.pin.visible = kept.pin; this.setShare(kept.share); this.setOpen(kept.open); this.setSun(kept.sun.azimuth, kept.sun.height); scene.environmentIntensity = kept.light; if (kept.parent) kept.parent.add(root); else root.removeFromParent(); if (kept.over) kept.over.add(world); else world.removeFromParent(); this.veil.visible = false; this.dirty = true; }
  }

  /** Every program compiled and every picture on the graphics chip, on the start screen: `told(done, all)` as the programs come. */
  async warmUp(scene, told) {
    const { THREE, renderer } = this; const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 200); camera.position.set(4, 9, 32); camera.lookAt(-2, 8, 0); camera.updateMatrixWorld(); const how = { share: 0.55, open: 1, sun: [60, 1] };
    await compiled(renderer, () => this.alone(scene, how, () => { this.update(0, camera); renderer.compile(scene, camera); }), told);
    this.alone(scene, how, () => { for (const outlined of [false, true]) { this.update(0, camera, { outlined }); this.pin.visible = this.veil.visible = this.floor.visible = true; for (const ball of Object.values(this.balls)) ball.visible = true; renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); } this.showMark(); }); renderer.clear();
  }

  /** The mill as it looks, drawn into a 2D canvas: half as today and half as in 1902, unless told. */
  portrait(canvas, scene, { share = 0.5, open = 0, sun = [86, 34], from = [12.5, 6.2, 31], to = [-1.7, 8.5, 0], across = 50 } = {}) {
    const { THREE, renderer } = this; const size = renderer.getDrawingBufferSize(new THREE.Vector2()); const wide = Math.min(size.x, (size.y * canvas.width) / canvas.height); const high = (wide * canvas.height) / canvas.width; const half = Math.tan((across * Math.PI) / 360); const camera = new THREE.PerspectiveCamera((2 * Math.atan((half * size.y) / wide) * 180) / Math.PI, size.x / size.y, 0.5, 200); camera.position.set(...from); camera.lookAt(...to); camera.updateMatrixWorld();
    this.alone(scene, { share, open, sun }, () => { this.update(0, camera); this.veil.visible = false; this.edgeLine.visible = false; renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); renderer.render(scene, camera); const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(renderer.domElement, (size.x - wide) / 2, (size.y - high) / 2, wide, high, 0, 0, canvas.width, canvas.height); }); renderer.clear();
  }

  state() { return { share: this.share, open: this.open, dusk: this.dusk, daylight: this.daylight, sun: this.sunAt, edge: this.edgeX(), then: this.then.root.visible, now: this.now.root.visible, inside: this.inside.root.visible, outline: this.outline.visible, veil: this.veil.visible, pin: this.pin.visible ? this.pin.position.toArray() : null, detail: this.detail, clock: this.clock }; }
}

/** The mill's footprint on the ground with an arrow at its front: where it would stand. In its own metres. */
export function millMark(THREE, { dashed = false, colour = 0xeef0ff } = {}) {
  const position = []; const index = []; const ribbon = (line, wide) => { let far = 0; for (let i = 0; i + 1 < line.length; i += 1) { const [a, b] = [line[i], line[i + 1]]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); const parts = dashed ? Math.max(1, Math.round(l / 0.5)) : 1; for (let k = 0; k < parts; k += 1) { far += 1; if (dashed && far % 2) continue; const p = [k / parts, (k + 1) / parts].map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); const n = [(-(b[1] - a[1]) / l) * wide, ((b[0] - a[0]) / l) * wide]; const at = position.length / 3; position.push(p[0][0] - n[0], 0, p[0][1] - n[1], p[1][0] - n[0], 0, p[1][1] - n[1], p[1][0] + n[0], 0, p[1][1] + n[1], p[0][0] + n[0], 0, p[0][1] + n[1]); index.push(at, at + 2, at + 1, at, at + 3, at + 2); } } };
  const M = MILL; const X = M.half; const Z = M.deep; const wx = -X - M.wing; ribbon([[-1.8, Z + 0.25], [1.8, Z + 0.25], [1.8, Z], [X, Z], [X, -Z], [-X, -Z], [-X, M.wingBack], [wx, M.wingBack], [wx, M.wingFront], [-X, M.wingFront], [-X, Z], [-1.8, Z], [-1.8, Z + 0.25]], 0.13); ribbon([[-X, M.wingFront], [-X, M.wingBack]], 0.06); ribbon([[-1.3, Z + 1.3], [0, Z + 2.6], [1.3, Z + 1.3]], 0.16);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setIndex(index); const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); mesh.renderOrder = 3; return mesh;
}
export { MILL, CUT, FLOORS };
