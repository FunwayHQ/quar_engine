/**
 * Speleorex AR drawn: one of the cave's sixteen animals, or its bacterium, standing on a table
 * or the floor, some forty centimetres long, walking about its spot; brought
 * to its real size beside a ruler; its parts marked, to be asked about by a
 * tap; what it eats and what eats it stood round it; and the lights turned
 * down, until the phone is the only lamp. Their shapes are in
 * quar-speleorex-shapes.js, how they move in quar-speleorex-moves.js, and what
 * is said of them in quar-speleorex-facts.js. The page hands its Three.js in.
 */
import { pictureTexture, repainted } from './quar-shared.js?v=66e4bd7ac0';
import { SHAPES } from './quar-speleorex-shapes.js?v=8ff0fcfc05';
import { MOVES, wakeMoves } from './quar-speleorex-moves.js?v=a1b6b0bc05';
import { ANIMALS, eatenBy } from './quar-speleorex-facts.js?v=8e374f816f';

/** The most points in one mesh: some graphics chips draw larger ones torn. */
const MOST_POINTS = 16384;
/** How far round its spot an animal may get, in metres: the ring it is placed by. */
export const REACH = 0.3;
/** How dark it gets: the share of the camera's picture taken away outside the torch's light. */
const DARK = 0.93;
const MIN = Math.min;
const MAX = Math.max;
const clamp = (x) => MIN(1, MAX(0, x));
const smooth = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const between = (a, b, t) => a + (b - a) * t;

/**
 * How each is shown. `unit`: how many metres one unit of its shape is, large;
 * `long`: its body's length in units, to which its real length belongs;
 * `middle`: how far behind its head the middle of it is; `pace`: how fast it
 * walks, in units a second; `round`: how far from the middle of its ring its
 * head goes (at least as far as its middle is behind it); `walks`, `rests`:
 * for how many seconds, about; `up`: how high a swimmer is held above the
 * table.
 */
const SHOWN = {
  bacterium: { unit: 0.2, long: 1.94, middle: 0.9, pace: 0.05, round: 0.2, walks: 9, rests: 4, up: 0.5 },
  nematode: { unit: 0.42, long: 1, middle: 0.45, pace: 0.14, round: 0.3, walks: 8, rests: 3 },
  rotifer: { unit: 0.36, long: 0.95, middle: 0, pace: 0, round: 0, walks: 1, rests: 9 },
  copepod: { unit: 0.32, long: 0.92, middle: 0.1, pace: 0.04, round: 0.35, walks: 6, rests: 3 },
  springtail: { unit: 0.34, long: 0.9, middle: 0, pace: 0.16, round: 0.3, walks: 3, rests: 4 },
  snail: { unit: 0.3, long: 1, middle: 0.4, pace: 0.05, round: 0.25, walks: 10, rests: 5 },
  pseudoscorpion: { unit: 0.27, long: 1, middle: 0.1, pace: 0.13, round: 0.3, walks: 5, rests: 5 },
  beetle: { unit: 0.34, long: 1.07, middle: 0.3, pace: 0.3, round: 0.35, walks: 4, rests: 4 },
  dipluran: { unit: 0.17, long: 0.88, middle: 1, pace: 0.3, round: 0.4, walks: 4, rests: 4 },
  amphipod: { unit: 0.4, long: 0.71, middle: 0.1, pace: 0.14, round: 0.28, walks: 7, rests: 2, up: 0.3 },
  flatworm: { unit: 0.38, long: 1, middle: 0.5, pace: 0.07, round: 0.25, walks: 9, rests: 3 },
  woodlouse: { unit: 0.33, long: 1.1, middle: 0.5, pace: 0.2, round: 0.3, walks: 6, rests: 4 },
  spider: { unit: 0.27, long: 1.07, middle: 0.2, pace: 0.3, round: 0.35, walks: 4, rests: 6 },
  millipede: { unit: 0.4, long: 1.02, middle: 0.5, pace: 0.09, round: 0.24, walks: 10, rests: 4 },
  waterScorpion: { unit: 0.33, long: 0.84, middle: 0.2, pace: 0.03, round: 0.1, walks: 4, rests: 8, up: 0.3 },
  leech: { unit: 0.4, long: 1, middle: 0.5, pace: 0.16, round: 0.3, walks: 9, rests: 1, up: 0.2 },
  speleorex: { unit: 0.38, long: 1.04, middle: 0.5, pace: 0.2, round: 0.27, walks: 7, rests: 4 },
};

/**
 * What each does now and then, and when it is touched: for how many seconds,
 * and what of it moves at a share of that time (0 to 1).
 */
const wave = (s) => Math.sin(clamp(s) * Math.PI);
const held = (s, edge = 0.15) => smooth(s / edge) * smooth((1 - s) / edge);
const ACTS = {
  rotifer: [3.4, (c, s) => { c.open = 1 - 0.95 * held(s, 0.12); }],
  copepod: [0.7, (c, s) => { c.dart = wave(s); }, 1.6],
  springtail: [0.75, (c, s) => {
    // Once over, head over heels: its fork has thrown it.
    c.hop = s < 1 ? MAX(0.0001, s * (2 * Math.PI) / 9) : 0;
    c.pos.y = 1.1 * 4 * s * (1 - s);
  }, 0.9],
  snail: [5, (c, s) => { c.shut = held(s); }, 0],
  pseudoscorpion: [2.6, (c, s) => { c.guard = held(s, 0.2); if (s > 0.35 && s < 0.4) c.bite = 1; }, 0],
  beetle: [3, (c, s) => { c.alarm = held(s, 0.2); }, 0.3],
  dipluran: [1.6, () => {}, 0.9],
  amphipod: [1.4, () => {}, 0.6],
  nematode: [2.4, () => {}, 0.3],
  flatworm: [2.2, () => {}, 0.22],
  woodlouse: [1.8, () => {}, 0.5],
  spider: [1.6, (c, s) => { c.bite = held(s, 0.2); }, 0],
  millipede: [6, (c, s) => { c.coil = held(s, 0.18); }, 0],
  waterScorpion: [0.9, (c, s) => { c.strike = s < 0.25 ? smooth(s / 0.25) : 1 - smooth((s - 0.25) / 0.75); }, 0],
  leech: [2, () => {}, 0.5],
  speleorex: [2.8, (c, s) => { c.lift = held(s, 0.2); c.antW = 1 + 1.2 * wave(s); c.bite = held(s, 0.25) * 0.9; }, 0],
};

/** Their colours: the darker, the lighter, and what shines through from inside. */
const COLOURS = {
  bacterium: { dark: '#e9e0c8', light: '#d8cdea', gut: '#ffd95a', rim: '#f3ead6' },
  nematode: { dark: '#cdb39b', light: '#f6dcc4', gut: '#c98a45', rim: '#ffe6d6' },
  rotifer: { dark: '#d9b98a', light: '#fff0d2', gut: '#d98c34', rim: '#e6f2ff' },
  copepod: { dark: '#cf9a70', light: '#ffe3c0', gut: '#c9692e', grain: 3, pits: 0.4 },
  springtail: { dark: '#eceef0', light: '#ffffff', gut: '#f0d6ac', grain: 0.5 },
  snail: { dark: '#cdb89c', light: '#f2e6cf', gut: '#d69566', grain: 0.8 },
  pseudoscorpion: { dark: '#a8623a', light: '#e9b98a', gut: '#b4682f', grain: 3, pits: 0.6 },
  beetle: { dark: '#8c4a26', light: '#d99a5c', gut: '#9c5226', grain: 4, wet: 1, pits: 1 },
  dipluran: { dark: '#c9bba4', light: '#efe5d3', gut: '#c79a68', grain: 1.8 },
  amphipod: { dark: '#cdc2b2', light: '#efe8dc', gut: '#c58a58', grain: 3.4, wet: 1 },
  flatworm: { dark: '#b9988c', light: '#eadfd6', gut: '#8a4a34', grain: 2.2, wet: 1 },
  woodlouse: { dark: '#c4b8a5', light: '#efe3cd', gut: '#c08850' },
  spider: { dark: '#b98e6c', light: '#e9cda8', gut: '#b0683c', grain: 0.7 },
  millipede: { dark: '#c79c70', light: '#f6dfc0', gut: '#a8622e', grain: 7, wet: 0.6, pits: 0.3 },
  waterScorpion: { dark: '#7d6040', light: '#c0a078', gut: '#8c5a30', grain: 2, pits: 0.8 },
  leech: { dark: '#6b483a', light: '#c08a6a', gut: '#8a3a28', wet: 1 },
  speleorex: { dark: '#b27434', light: '#f3c46c', gut: '#b3561f', grain: 6, wet: 0.8, pits: 0.7 },
};

/**
 * Every point is carried by one joint of the body, or between two: the joints
 * come as a picture of three columns, a row of a matrix each.
 */
const CARRIED = /* glsl */ `
attribute vec4 skin;
attribute vec4 made;
uniform highp sampler2D joints;
uniform vec2 feet;
varying vec3 vDrawn;
varying vec4 vMade;
vec3 byJoint(int i, vec4 p) {
  return vec3(dot(texelFetch(joints, ivec2(0, i), 0), p), dot(texelFetch(joints, ivec2(1, i), 0), p), dot(texelFetch(joints, ivec2(2, i), 0), p));
}
vec3 carriedNormal() {
  vec4 n = vec4(normal, 0.0);
  return normalize(mix(byJoint(int(skin.x + 0.5), n), byJoint(int(skin.y + 0.5), n), skin.z));
}
vec3 carriedPlace() {
  vec3 p = position;
  // A millipede's hundreds of feet, walking in waves.
  if (feet.x > 0.0 && made.z > 3.9 && made.z < 4.6) {
    float w = made.x * 88.0 - feet.y;
    p.z += sin(w) * feet.x * made.y;
    p.y += max(0.0, cos(w)) * feet.x * 0.7 * made.y;
  }
  return mix(byJoint(int(skin.x + 0.5), vec4(p, 1.0)), byJoint(int(skin.y + 0.5), vec4(p.xy, p.z + skin.w, 1.0)), skin.z);
}
`;

const PLACED = /* glsl */ `
vec3 transformed = carriedPlace();
vDrawn = position + vec3(skin.x * 0.37, 0.0, 0.0);
vMade = made;
`;

const SURFACE = /* glsl */ `
uniform vec3 darker;
uniform vec3 lighter;
uniform vec3 gutColour;
uniform float grain;
uniform float wet;
uniform float pitted;
uniform float fine;
uniform float unit;
varying vec3 vDrawn;
varying vec4 vMade;
float dice(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float cloud(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dice(i), dice(i + vec3(1, 0, 0)), f.x), mix(dice(i + vec3(0, 1, 0)), dice(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(dice(i + vec3(0, 0, 1)), dice(i + vec3(1, 0, 1)), f.x), mix(dice(i + vec3(0, 1, 1)), dice(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** A relief of a height, seen in how the light falls. */
vec3 raised(vec3 at, vec3 n, float height, float side) {
  vec3 dx = dFdx(at), dy = dFdy(at);
  vec3 a = cross(dy, n), b = cross(n, dx);
  float det = dot(dx, a) * side;
  vec3 slope = sign(det) * (dFdx(height) * a + dFdy(height) * b);
  return normalize(abs(det) * n - slope);
}
`;

/** What each surface is made of: its colour, how rough it is, its relief and how much light its hollows get. */
const COLOURED = /* glsl */ `
float what = floor(vMade.z + 0.03);
float open = 1.0 - 0.85 * clamp((vMade.z - what) / 0.44, 0.0, 1.0);
vec3 q = vDrawn * grain;
float across = length(fwidth(q));
float near = fine * (1.0 - smoothstep(0.25, 0.9, across));
float relief = 0.0, rough = 0.42, along = vMade.x;
vec3 own = mix(darker, lighter, clamp(vMade.w, 0.0, 1.0));
if (what < 0.5) {
  float rings = along * 760.0, seen = 1.0 - smoothstep(0.3, 1.6, fwidth(rings));
  relief = sin(rings) * 0.0016 * seen;
  open *= 0.9 + 0.1 * sin(rings) * seen;
} else if (what < 1.5) {
  if (fine > 0.5) {
    // Small round pits, one to a cell of a grid and not in every one; a cuticle as smooth as a woodlouse's has none.
    vec3 cell = floor(q * 30.0), in_it = fract(q * 30.0) - 0.5 - 0.25 * (vec3(dice(cell), dice(cell + 3.1), dice(cell + 7.7)) - 0.5);
    float pit = pitted * step(0.35, dice(cell + 11.3)) * smoothstep(0.24, 0.1, length(in_it));
    relief = (cloud(q * 150.0) * 0.0006 * (0.3 + pitted) - pit * 0.0026) * near / grain;
    open *= 1.0 - 0.45 * pit * near;
    own *= 0.78 + 0.4 * cloud(q * 7.0) * (0.6 + 0.8 * cloud(q * 21.0));
  }
  rough = 0.36;
} else if (what < 2.5) {
  rough = 0.6;
} else if (what < 3.5) {
  float lines = along * 430.0 + cloud(q * 3.0) * 5.0;
  relief = sin(lines) * 0.0022 * (1.0 - smoothstep(0.3, 1.5, fwidth(lines)));
  own *= 0.74 + 0.12 * sin(along * 92.0 + cloud(q * 4.0) * 3.0) + 0.34 * cloud(q * 6.0);
  rough = 0.24;
} else if (what < 4.5) {
  if (fine > 0.5) {
    relief = cloud(q * vec3(120.0, 120.0, 26.0)) * 0.0014 * near / grain;
    own *= 0.8 + 0.32 * cloud(q * vec3(14.0, 14.0, 5.0));
  }
  rough = 0.36;
} else if (what < 5.5) {
  if (fine > 0.5) {
    relief = (cloud(q * 60.0) * 0.0022 * near + cloud(q * 19.0) * 0.002) / grain;
    own *= 0.82 + 0.3 * cloud(q * 11.0);
  }
  rough = 0.34;
} else if (what < 6.5) {
  own = gutColour;
  rough = 0.12;
} else if (what < 7.5) {
  own = gutColour * (0.7 + 0.5 * smoothstep(0.35, 0.7, cloud(q * 70.0)));
} else {
  if (fine > 0.5) {
    relief = cloud(q * vec3(95.0, 95.0, 30.0)) * 0.0032 * near / grain;
    own *= 0.7 + 0.5 * cloud(q * 13.0) * (0.6 + 0.7 * cloud(q * 37.0));
  }
  rough = 0.7;
}
// What it has eaten shows through where the skin is thin.
if (what < 3.5 || what > 4.5) own = mix(own, own * gutColour * 1.5, clamp(vMade.y, 0.0, 1.0) * 0.55 * (0.8 + 0.2 * sin(along * 34.0)));
diffuseColor.rgb = own * mix(0.45, 1.0, open);
rough = mix(rough, rough * 0.55, wet);
`;

/** Give a material of Three.js the body of an animal: carried by its joints, and made of what it is made of. */
function dressed(material, uniforms, glassy) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CARRIED}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = carriedNormal();')
      .replace('#include <begin_vertex>', PLACED);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SURFACE}`)
      .replace('#include <color_fragment>', glassy ? '' : COLOURED)
      .replace('#include <roughnessmap_fragment>', glassy ? 'float roughnessFactor = 0.12;' : 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', glassy
        ? 'float rings = vMade.x * 1500.0; if (vMade.z < 0.5) normal = raised(-vViewPosition, normal, sin(rings) * 0.0012 * unit * (1.0 - smoothstep(0.2, 1.4, fwidth(rings))), faceDirection);'
        : 'normal = raised(-vViewPosition, normal, relief * unit, faceDirection);')
      .replace('#include <aomap_fragment>', glassy
        ? 'float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2); diffuseColor.a = vMade.z > 1.5 && vMade.z < 2.5 ? 0.35 : 0.07 + 0.55 * rim;'
        : 'reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= open; reflectedLight.directSpecular *= open;');
  };
  material.customProgramCacheKey = () => (glassy ? 'speleorex glass' : 'speleorex');
  return material;
}

/** A shape in pieces no graphics chip tears, ready for Three.js. */
function inPieces(THREE, { position, normal, skin, made, index }, joints) {
  const pieces = [];
  let piece = null;
  const begin = () => { piece = { from: [], place: new Map(), index: [] }; pieces.push(piece); };
  begin();
  /**
   * Whether a triangle turns its front the way its points face: the shapes
   * were not made with care for it. Seen in the body as it stands, since the
   * points of one triangle may be carried by two joints.
   */
  const placed = new Float32Array(position.length);
  const facing = new Float32Array(position.length);
  for (let i = 0; i < position.length / 3; i++) {
    const [first, second, share, off] = skin.slice(i * 4, i * 4 + 4);
    const [x, y, z] = position.slice(i * 3, i * 3 + 3);
    const [nx, ny, nz] = normal.slice(i * 3, i * 3 + 3);
    for (let k = 0; k < 3; k++) {
      const a = first * 12 + k * 4;
      const b = second * 12 + k * 4;
      placed[i * 3 + k] = between(joints[a] * x + joints[a + 1] * y + joints[a + 2] * z + joints[a + 3], joints[b] * x + joints[b + 1] * y + joints[b + 2] * (z + off) + joints[b + 3], share);
      facing[i * 3 + k] = between(joints[a] * nx + joints[a + 1] * ny + joints[a + 2] * nz, joints[b] * nx + joints[b + 1] * ny + joints[b + 2] * nz, share);
    }
  }
  const facesOut = (a, b, c) => {
    const u = [0, 1, 2].map((k) => placed[b * 3 + k] - placed[a * 3 + k]);
    const w = [0, 1, 2].map((k) => placed[c * 3 + k] - placed[a * 3 + k]);
    const along = [0, 1, 2].map((k) => facing[a * 3 + k] + facing[b * 3 + k] + facing[c * 3 + k]);
    return (u[1] * w[2] - u[2] * w[1]) * along[0] + (u[2] * w[0] - u[0] * w[2]) * along[1] + (u[0] * w[1] - u[1] * w[0]) * along[2] >= 0;
  };
  for (let i = 0; i < index.length; i += 3) {
    if (piece.from.length > MOST_POINTS - 3) begin();
    const out = facesOut(index[i], index[i + 1], index[i + 2]);
    for (let j = 0; j < 3; j++) {
      const point = index[i + (out ? j : 2 - j)];
      let at = piece.place.get(point);
      if (at === undefined) {
        at = piece.from.length;
        piece.place.set(point, at);
        piece.from.push(point);
      }
      piece.index.push(at);
    }
  }
  const taken = (all, size, from) => {
    const some = new Float32Array(from.length * size);
    from.forEach((point, i) => { for (let j = 0; j < size; j++) some[i * size + j] = all[point * size + j]; });
    return new THREE.BufferAttribute(some, size);
  };
  return pieces.map(({ from, index: triangles }) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', taken(position, 3, from));
    geometry.setAttribute('normal', taken(normal, 3, from));
    geometry.setAttribute('skin', taken(skin, 4, from));
    geometry.setAttribute('made', taken(made, 4, from));
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(triangles), 1));
    return geometry;
  });
}

/** One animal: its body, and what it is up to. Its own room is one unit to its shape's unit. */
export class Animal {
  constructor(THREE, facts, shared) {
    Object.assign(this, { THREE, facts, kind: facts.id, shown: SHOWN[facts.id] });
    const shape = SHAPES[this.kind]();
    this.creature = MOVES[this.kind]();
    if (this.shown.up !== undefined) this.creature.depth = this.creature.clear = this.shown.up;
    // It turns within a third of its ring, however slowly it goes.
    const { creature, shown } = this;
    creature.pivot = MAX(creature.pivot, shown.pace / (creature.turn * 0.33 * MAX(shown.round, shown.middle, 0.1)));
    creature.place(0, 0, 0);
    creature.move(0, null, 0);
    const { joints } = this.creature.rig;
    this.texture = new THREE.DataTexture(joints, 3, shape.joints, THREE.RGBAFormat, THREE.FloatType);
    this.creature.rig.commit = () => { this.texture.needsUpdate = true; };
    const look = COLOURS[this.kind];
    this.uniforms = {
      joints: { value: this.texture },
      feet: { value: new THREE.Vector2() },
      darker: { value: new THREE.Color(look.dark) },
      lighter: { value: new THREE.Color(look.light) },
      gutColour: { value: new THREE.Color(look.gut) },
      grain: { value: look.grain ?? 1 },
      wet: { value: look.wet ?? 0 },
      pitted: { value: look.pits ?? 0 },
      unit: { value: 1 },
      fine: shared.fine,
    };
    this.group = new THREE.Group();
    this.group.name = this.kind;
    this.group.visible = false;
    const body = dressed(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), this.uniforms, false);
    const shade = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    shade.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${CARRIED}`).replace('#include <begin_vertex>', PLACED);
    };
    shade.customProgramCacheKey = () => 'speleorex shade';
    this.materials = [body, shade];
    for (const geometry of inPieces(THREE, shape.solid, joints)) {
      const mesh = new THREE.Mesh(geometry, body);
      mesh.customDepthMaterial = shade;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.add(mesh);
    }
    if (shape.skin) {
      const glass = dressed(new THREE.MeshStandardMaterial({ color: look.rim, side: THREE.DoubleSide, transparent: true, depthWrite: false }), this.uniforms, true);
      this.materials.push(glass);
      for (const geometry of inPieces(THREE, shape.skin, joints)) {
        const mesh = new THREE.Mesh(geometry, glass);
        mesh.renderOrder = 2;
        this.add(mesh);
      }
    }
    this.doing = 'rests';
    this.left = 1.5;
    this.act = null;
    this.still = false;
    this.place();
  }

  add(mesh) {
    // Where it is drawn is known to its joints alone.
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  /** On its spot, its body's middle over the middle of its ring, turned as it is seen best. */
  place(yaw = -1.05) {
    const { middle } = this.shown;
    this.creature.place(Math.sin(yaw) * middle, Math.cos(yaw) * middle, yaw);
    this.doing = 'rests';
    this.left = 1.5;
    this.act = null;
    this.update(0);
  }

  /** It was touched, or does it by itself. */
  startle() {
    if (!this.act && ACTS[this.kind]) this.act = { since: 0 };
  }

  /** One frame on. */
  update(dt, calm = false) {
    const { creature, shown } = this;
    const [length, moved, pace = 0] = ACTS[this.kind] ?? [0, null];
    let speed = 0;
    let yaw = null;
    if (this.act) {
      this.act.since += dt;
      const s = clamp(this.act.since / length);
      moved(creature, s);
      speed = s < 1 ? pace : 0;
      if (s >= 1) this.act = null;
    } else if (!this.still && !calm) {
      this.left -= dt;
      if (this.left <= 0) {
        // What it does besides walking comes in place of a rest, now and then.
        if (this.doing === 'walks' && ACTS[this.kind] && Math.random() < 0.3) this.startle();
        this.doing = this.doing === 'walks' ? 'rests' : 'walks';
        this.left = shown[this.doing] * (0.7 + 0.6 * Math.random());
        this.wish = (Math.random() - 0.5) * 1.2;
      }
      if (this.doing === 'walks') speed = shown.pace;
    }
    if (speed > 0) yaw = this.heading();
    creature.move(dt, yaw, speed);
    if (this.act && this.kind === 'springtail') creature.pose(0);
    this.uniforms.feet.value.set(creature.feet.wave, creature.feet.step);
  }

  /** Round and round inside its ring: its head goes about in the middle, and along the edge once it comes there. */
  heading() {
    const { creature, shown } = this;
    const { x, z } = creature.pos;
    const edge = MAX(shown.round, shown.middle);
    const far = Math.hypot(x, z);
    if (far < edge * 0.7) return creature.yaw + (this.wish ?? 0.4);
    // The way it is already going round, and inwards by how far out it is.
    const out = Math.atan2(x, z);
    const way = Math.sin(creature.yaw - out) >= 0 ? 1 : -1;
    return out + way * (Math.PI / 2 + clamp((far / edge - 0.8) * 2) * 1.2);
  }

  /** Where a point of its body is now, given in the room of the joint that carries it. */
  point(joint, [x, y, z], out) {
    const d = this.creature.rig.joints;
    const i = joint * 12;
    return out.set(
      d[i] * x + d[i + 1] * y + d[i + 2] * z + d[i + 3],
      d[i + 4] * x + d[i + 5] * y + d[i + 6] * z + d[i + 7],
      d[i + 8] * x + d[i + 9] * y + d[i + 10] * z + d[i + 11],
    );
  }

  /** How many metres long its body is, really. */
  get real() {
    return this.facts.mm / 1000;
  }
}

/** A small sign that always faces the phone, written on by `write`. */
class Sign {
  constructor(THREE, wide) {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 160;
    this.canvas = canvas;
    this.texture = pictureTexture(THREE, canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
    this.sprite.renderOrder = 9;
    this.wide = wide;
    this.sized(1);
    this.words = null;
  }

  /** So many times its size. */
  sized(times) {
    const { sprite, wide, canvas } = this;
    sprite.scale.set(wide * times, (wide * times * canvas.height) / canvas.width, 1);
  }

  write(words, colour = '#ffffff') {
    if (this.words === words) return;
    this.words = words;
    this.colour = colour;
    this.draw();
  }

  draw() {
    const { canvas, words } = this;
    const pen = canvas.getContext('2d');
    pen.clearRect(0, 0, canvas.width, canvas.height);
    if (!words) return;
    pen.font = '600 70px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    const wide = MIN(canvas.width - 8, pen.measureText(words).width + 72);
    pen.fillStyle = 'rgba(19, 12, 34, 0.82)';
    pen.beginPath();
    const left = (canvas.width - wide) / 2;
    if (pen.roundRect) pen.roundRect(left, 22, wide, 116, 58);
    else pen.rect(left, 22, wide, 116);
    pen.fill();
    pen.fillStyle = this.colour;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(words, canvas.width / 2, 83, canvas.width - 72);
    repainted(this.texture, canvas);
  }
}

/** Six centimetres of a ruler, its millimetres drawn. */
function rulerPicture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 384;
  const pen = canvas.getContext('2d');
  const mm = canvas.width / 64;
  pen.fillStyle = '#f3e7c9';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#2a2118';
  pen.font = '600 110px "Atkinson Hyperlegible Next", system-ui, sans-serif';
  pen.textAlign = 'center';
  for (let i = 0; i <= 60; i++) {
    const long = i % 10 === 0 ? 190 : i % 5 === 0 ? 140 : 96;
    pen.fillRect((i + 2) * mm - 3.5, 0, 7, long);
    if (i % 10 === 0) pen.fillText(String(i / 10), (i + 2) * mm, 318);
  }
  return canvas;
}

/** A round light mark, for a part that has something to say. */
function markPicture(chosen) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d');
  pen.lineWidth = 9;
  pen.fillStyle = chosen ? '#ffb84d' : 'rgba(19, 12, 34, 0.55)';
  pen.strokeStyle = chosen ? '#130c22' : '#eef0ff';
  pen.beginPath();
  pen.arc(64, 64, 42, 0, 2 * Math.PI);
  pen.fill();
  pen.stroke();
  pen.fillStyle = chosen ? '#130c22' : '#eef0ff';
  pen.beginPath();
  pen.arc(64, 64, 13, 0, 2 * Math.PI);
  pen.fill();
  return canvas;
}

const VEIL = /* glsl */ `
uniform float dark;
uniform vec2 shape;
varying vec2 at;
void main() {
  float torch = 1.0 - smoothstep(0.35, 0.95, length(at * shape));
  float a = dark * (${DARK} - 0.5 * torch);
  gl_FragColor = vec4(vec3(0.010, 0.008, 0.016) * a, a);
}
`;

/** Where what it eats stands, and what eats it, round the one shown: across, and towards the phone, in metres. */
const TABLE = {
  eats: [[-0.33, 0.02], [-0.27, 0.22], [-0.29, -0.18], [-0.1, 0.3]],
  eaten: [[0.33, 0.02], [0.27, -0.19], [0.27, 0.21], [0.08, -0.32]],
};
/** How large those round it are, and it itself among them, against how it is shown alone. */
const SMALL = 0.3;
const AMONG = 0.62;
const DOTS = 9;

/** All seventeen, one of them shown. `root` is what the page puts down; `world` goes into the scene beside it. */
export class Menagerie {
  constructor(THREE) {
    wakeMoves(THREE);
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.name = 'speleorex';
    this.root.visible = false;
    this.world = new THREE.Group();
    this.shared = { fine: { value: 1 } };
    this.animals = new Map();
    this.current = null;
    this.next = null;
    /** From nothing (0) to its size (1), as one gives way to the other. */
    this.grown = 0;
    this.trueSize = false;
    /** How far on the way from large (0) to its real size (1). */
    this.toTrue = 0;
    this.web = false;
    this.toWeb = 0;
    this.lightsDown = false;
    this.darkness = 0;
    this.part = null;
    this.calm = false;
    this.lite = false;
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.makeLights();
    this.makeGround();
    this.makeMarks();
    this.makeRuler();
    this.makeWeb();
    this.makeVeil();
  }

  makeLights() {
    const { THREE } = this;
    this.sky = new THREE.HemisphereLight(0xffffff, 0x8f7c70, 0.7);
    this.sun = new THREE.DirectionalLight(0xfff3e6, 2.1);
    this.sun.position.set(-0.35, 0.95, 0.45);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0004;
    this.rim = new THREE.DirectionalLight(0xdfe8ff, 0.9);
    this.rim.position.set(0.5, 0.45, -0.75);
    // The phone's lamp, once the lights are down: always there, so that turning it on compiles nothing.
    this.torch = new THREE.SpotLight(0xffeed8, 0, 0, 0.42, 0.7, 0);
    this.root.add(this.sky, this.sun, this.sun.target, this.rim, this.rim.target, this.torch, this.torch.target);
  }

  makeGround() {
    const { THREE } = this;
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.62, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32, depthWrite: false }));
    this.shadow.position.y = 0.0008;
    this.shadow.receiveShadow = true;
    this.shadow.renderOrder = -1;
    this.root.add(this.shadow);
    /** What the one shown stands in: its own unit is a metre here. */
    this.stand = new THREE.Group();
    this.root.add(this.stand);
  }

  makeMarks() {
    const { THREE } = this;
    const picture = (chosen) => {
      const texture = pictureTexture(THREE, markPicture(chosen));
      texture.colorSpace = THREE.SRGBColorSpace;
      return new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, toneMapped: false });
    };
    this.markLook = { plain: picture(false), chosen: picture(true) };
    this.marks = Array.from({ length: 4 }, () => {
      const mark = new THREE.Sprite(this.markLook.plain);
      mark.renderOrder = 8;
      mark.visible = false;
      this.root.add(mark);
      return mark;
    });
    this.partSign = new Sign(THREE, 0.2);
    this.partSign.sprite.center.set(0.5, -0.35);
    this.partSign.sprite.visible = false;
    this.root.add(this.partSign.sprite);
  }

  makeRuler() {
    const { THREE } = this;
    this.ruler = new THREE.Group();
    const texture = pictureTexture(THREE, rulerPicture());
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const sides = new THREE.MeshStandardMaterial({ color: 0xd8c69c, roughness: 0.6 });
    const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.0012, 0.012), [sides, sides, face, sides, sides, sides]);
    bar.position.set(0, 0.0006, 0);
    bar.castShadow = true;
    bar.receiveShadow = true;
    this.ruler.add(bar);
    this.ruler.position.set(0, 0, 0.034);
    this.ruler.visible = false;
    this.sizeSign = new Sign(THREE, 0.09);
    this.sizeSign.sprite.position.set(0, 0.045, 0);
    this.sizeSign.sprite.visible = false;
    this.halo = new THREE.Mesh(new THREE.RingGeometry(0.0118, 0.0126, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, depthWrite: false, toneMapped: false }));
    this.halo.position.y = 0.0014;
    this.halo.visible = false;
    this.root.add(this.ruler, this.sizeSign.sprite, this.halo);
  }

  makeWeb() {
    const { THREE } = this;
    const disc = new THREE.CircleGeometry(0.062, 40).rotateX(-Math.PI / 2);
    const edge = new THREE.RingGeometry(0.0605, 0.064, 48).rotateX(-Math.PI / 2);
    const under = new THREE.MeshBasicMaterial({ color: 0x1d1433, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false });
    const looks = { eats: 0xffb84d, eaten: 0xff7a7a };
    const pads = (side) => TABLE[side].map(([x, z]) => {
      const pad = new THREE.Group();
      const round = new THREE.Mesh(edge, new THREE.MeshBasicMaterial({ color: looks[side], transparent: true, depthWrite: false, toneMapped: false }));
      round.position.y = 0.0018;
      const base = new THREE.Mesh(disc, under);
      base.position.y = 0.0012;
      const holder = new THREE.Group();
      holder.scale.setScalar(SMALL);
      const sign = new Sign(THREE, 0.17);
      sign.sprite.position.set(0, 0.012, 0.075);
      pad.add(base, round, holder, sign.sprite);
      pad.position.set(x, 0, z);
      pad.visible = false;
      this.root.add(pad);
      return { pad, holder, sign, side, x, z, animal: null, words: null };
    });
    this.pads = [...pads('eats'), ...pads('eaten')];
    const most = this.pads.length * DOTS;
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0032, 10, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), most);
    this.dots.setColorAt(0, new THREE.Color(1, 1, 1));
    this.dots.frustumCulled = false;
    this.dots.visible = false;
    this.root.add(this.dots);
    this.flow = 0;
    this.matrix = new THREE.Matrix4();
    this.tints = { eats: new THREE.Color(looks.eats), eaten: new THREE.Color(looks.eaten) };
  }

  makeVeil() {
    const { THREE } = this;
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.veilLook = { dark: { value: 0 }, shape: { value: new THREE.Vector2(1, 1) } };
    this.veil = new THREE.Mesh(triangle, new THREE.ShaderMaterial({
      uniforms: this.veilLook,
      vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: VEIL,
      // Among the solid things and first: a see-through veil would be drawn over the animal.
      transparent: false,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.veil.frustumCulled = false;
    this.veil.renderOrder = -1000;
    this.veil.visible = false;
    this.world.add(this.veil);
  }

  /** Make one of them: a few hundredths of a second each, so one at a time. */
  make(id) {
    if (this.animals.has(id)) return this.animals.get(id);
    const animal = new Animal(this.THREE, ANIMALS.find((one) => one.id === id), this.shared);
    animal.group.scale.setScalar(animal.shown.unit);
    this.animals.set(id, animal);
    return animal;
  }

  /** Which one is shown: at once, or once the one before has gone. */
  show(id, { now = false } = {}) {
    if (!this.animals.has(id)) this.make(id);
    this.part = null;
    this.next = id;
    if (now || !this.current) this.take();
  }

  take() {
    const animal = this.animals.get(this.next);
    if (this.current) this.current.group.visible = false;
    // It may be standing among those round the one before.
    for (const pad of this.pads) if (pad.animal === animal) this.clearPad(pad);
    this.current = animal;
    this.next = null;
    this.stand.add(animal.group);
    animal.group.visible = true;
    animal.still = false;
    animal.place();
    this.grown = 0;
    if (this.web || this.toWeb > 0) this.layWeb();
    this.sayRealSize();
  }

  sayRealSize() {
    if (this.current) this.sizeSign.write(this.current.facts.length, '#ffd48a');
  }

  /** Its real size beside a ruler, or large. */
  setTrueSize(on) {
    this.trueSize = on;
    if (on) { this.setWeb(false); this.choose(null); }
  }

  /** The lights of the room turned down: the phone is the lamp. */
  setLightsDown(on) {
    this.lightsDown = on;
  }

  /** What it eats, and what eats it, round it. */
  setWeb(on) {
    if (on === this.web) return;
    this.web = on;
    if (on) { this.trueSize = false; this.choose(null); this.layWeb(); }
  }

  clearPad(pad) {
    if (pad.animal && pad.animal !== this.current) pad.animal.group.visible = false;
    pad.animal = null;
    pad.words = null;
    pad.pad.visible = false;
  }

  layWeb() {
    const { facts } = this.current;
    for (const pad of this.pads) this.clearPad(pad);
    const lay = (side, list) => {
      const pads = this.pads.filter((pad) => pad.side === side);
      list.slice(0, pads.length).forEach((what, i) => {
        const pad = pads[i];
        const animal = this.animals.get(what);
        pad.words = animal ? animal.facts.name : what;
        pad.sign.write(pad.words[0].toUpperCase() + pad.words.slice(1));
        pad.pad.visible = true;
        if (!animal) return;
        pad.animal = animal;
        pad.holder.add(animal.group);
        animal.group.visible = true;
        animal.still = true;
        animal.place(side === 'eats' ? 1.2 : -1.2);
      });
    };
    lay('eats', facts.eats);
    lay('eaten', eatenBy(facts.id).map((one) => one.id));
  }

  /** One of its parts, by its number, or none (null). */
  choose(part) {
    this.part = part;
    if (this.current) this.current.still = part !== null;
    const facts = this.current?.facts.parts[part];
    if (facts) this.partSign.write(facts.title);
  }

  /** What a line of sight meets: one of its parts, the animal itself, or one of those round it. */
  meets(origin, direction) {
    const { THREE, v, w } = this;
    if (!this.current || !this.root.visible) return null;
    const from = this.root.worldToLocal(new THREE.Vector3().fromArray(origin));
    const way = this.root.worldToLocal(new THREE.Vector3().fromArray(origin).add(new THREE.Vector3().fromArray(direction))).sub(from).normalize();
    // How far off the line, against how far away: an angle.
    const off = (at) => { const along = w.copy(at).sub(from).dot(way); return along <= 0 ? Infinity : w.copy(from).addScaledVector(way, along).distanceTo(at) / along; };
    let best = null;
    const offer = (score, what) => { if (score < (best?.score ?? Infinity)) best = { score, ...what }; };
    if (this.web && this.toWeb > 0.5) {
      for (const pad of this.pads) {
        if (!pad.pad.visible) continue;
        v.set(pad.x, 0.03, pad.z);
        const o = off(v);
        if (o < 0.09) offer(o, { animal: pad.animal?.kind ?? null });
      }
    }
    if (this.marks[0].visible) {
      this.marks.forEach((mark, i) => { if (mark.visible) { const o = off(mark.position); if (o < 0.06) offer(o, { part: i }); } });
    }
    if (best) return best;
    // The animal: near its head, or along its body.
    const { creature, group } = this.current;
    const k = group.scale.x * this.stand.scale.x;
    for (let i = 0; i <= 6; i++) {
      creature.trail.at((i / 6) * this.current.shown.middle * 2, v);
      v.y = this.current.shown.up ?? creature.clear;
      v.multiplyScalar(k);
      if (off(v) < 0.1 + 0.05 * k) return { touched: true };
    }
    return null;
  }

  /** One frame on. `camera` lights it once the lights are down; `scale` is what the page has set the root to. */
  update(dt, camera, stage) {
    const { current, root } = this;
    const step = MIN(dt, 0.1);
    const toward = (now, goal, seconds) => (now < goal ? MIN(goal, now + step / seconds) : MAX(goal, now - step / seconds));
    this.darkness = toward(this.darkness, this.lightsDown ? 1 : 0, 1.4);
    this.toTrue = toward(this.toTrue, this.trueSize ? 1 : 0, 1.5);
    this.toWeb = toward(this.toWeb, this.web ? 1 : 0, 0.7);
    if (this.next) {
      this.grown = toward(this.grown, 0, 0.22);
      if (this.grown === 0) this.take();
    } else {
      this.grown = toward(this.grown, 1, 0.7);
    }
    if (!current) return;
    this.lightUp(camera, stage);
    this.size();
    this.current.update(step, this.calm);
    // Words in the room are read from arm's length; from further off they are written larger.
    this.far = camera ? root.worldToLocal(this.v.setFromMatrixPosition(camera.matrixWorld)).length() : 0;
    this.partSign.sized(MAX(1, this.far / 0.6));
    this.sizeSign.sized(MAX(1, this.far / 0.35));
    this.drawMarks();
    this.drawRuler();
    this.drawWeb(step);
  }

  lightUp(camera, stage) {
    const { sky, sun, rim, torch, shadow, root, v } = this;
    const dark = smooth(this.darkness);
    sky.intensity = 0.7 * (1 - 0.97 * dark);
    sun.intensity = 2.1 * (1 - dark);
    rim.intensity = 0.9 * (1 - dark);
    torch.intensity = 3.4 * dark;
    shadow.material.opacity = 0.32 * (1 - 0.8 * dark);
    /** How much of the soft room's light is left: the page sets it on the scene. */
    this.roomLight = 1 - 0.96 * dark;
    if (camera && dark > 0) {
      // Held in the hand, a little beside the camera.
      root.worldToLocal(v.set(0.035, 0.05, 0).applyMatrix4(camera.matrixWorld));
      torch.position.copy(v);
      root.worldToLocal(v.set(0, 0, -1).applyMatrix4(camera.matrixWorld));
      torch.target.position.copy(v);
    }
    this.veil.visible = dark > 0 && root.visible;
    this.veilLook.dark.value = dark;
    if (stage) {
      const short = MIN(stage.width, stage.height) || 1;
      this.veilLook.shape.value.set(stage.width / short, stage.height / short);
    }
    // The shadow's reach follows how large all of it stands in the room.
    const scale = root.getWorldScale(v).x;
    if (this.lit !== scale) {
      this.lit = scale;
      const lamp = sun.shadow.camera;
      lamp.left = -0.45 * scale;
      lamp.right = 0.45 * scale;
      lamp.top = 0.45 * scale;
      lamp.bottom = -0.45 * scale;
      lamp.near = 0.3 * scale;
      lamp.far = 1.8 * scale;
      lamp.updateProjectionMatrix();
      sun.shadow.normalBias = 0.0012 * scale;
    }
  }

  /** How large the one shown is now: growing, on its way to its real size, or among others. */
  size() {
    const { current, stand } = this;
    const large = current.shown.unit;
    const real = current.real / current.shown.long;
    const t = smooth(this.toTrue);
    const unit = Math.exp(between(Math.log(large), Math.log(real), t));
    const s = this.grown;
    const pop = this.next ? s : 1 + 2.1 * (s - 1) ** 3 + 1.1 * (s - 1) ** 2;
    stand.scale.setScalar(MAX(0.0001, pop) * between(1, AMONG, smooth(this.toWeb)));
    current.group.scale.setScalar(unit);
    const world = this.lit ?? 1;
    current.uniforms.unit.value = unit * stand.scale.x * world;
    for (const pad of this.pads) if (pad.animal) pad.animal.uniforms.unit.value = pad.animal.shown.unit * SMALL * world;
    /** How many times as large as life it is drawn. */
    this.times = unit / real;
  }

  drawMarks() {
    const { current, marks, partSign, v } = this;
    const away = smooth(this.grown * 2 - 1) * (1 - smooth(this.toTrue * 4)) * (1 - smooth(this.toWeb * 4));
    marks.forEach((mark, i) => {
      const part = current.facts.parts[i];
      mark.visible = Boolean(part) && away > 0.02 && !this.next;
      if (!mark.visible) return;
      const chosen = this.part === i;
      mark.material = chosen ? this.markLook.chosen : this.markLook.plain;
      current.point(part.joint, part.at, v).multiplyScalar(current.group.scale.x * this.stand.scale.x);
      mark.position.copy(v);
      mark.scale.setScalar((chosen ? 0.044 : 0.036) * away);
    });
    partSign.sprite.visible = this.part !== null && marks[this.part]?.visible;
    if (partSign.sprite.visible) partSign.sprite.position.copy(marks[this.part].position);
  }

  drawRuler() {
    const seen = smooth((this.toTrue - 0.55) / 0.4);
    const { ruler, sizeSign, halo } = this;
    ruler.visible = halo.visible = sizeSign.sprite.visible = seen > 0;
    if (!seen) return;
    ruler.scale.setScalar(MAX(0.001, seen));
    sizeSign.sprite.material.opacity = seen;
    // Round one too small to find; the larger ones need none.
    halo.visible = this.current.real < 0.012;
    halo.material.opacity = seen;
  }

  drawWeb(dt) {
    const t = smooth(this.toWeb);
    const { dots, matrix, v } = this;
    dots.visible = t > 0.6;
    let k = 0;
    this.flow = (this.flow + dt * (this.calm ? 0.12 : 0.3)) % 1;
    for (const pad of this.pads) {
      if (!pad.words) continue;
      pad.pad.visible = t > 0;
      pad.pad.scale.setScalar(MAX(0.001, t));
      if (!this.web && t === 0) { this.clearPad(pad); continue; }
      if (pad.animal && t > 0) pad.animal.update(dt, true);
      if (!dots.visible) continue;
      // What is eaten goes into what eats it: from the left into the middle, and from there to the right.
      const [from, to] = pad.side === 'eats' ? [[pad.x, pad.z], [0, 0]] : [[0, 0], [pad.x, pad.z]];
      for (let i = 0; i < DOTS; i++) {
        const s = (i + this.flow) / DOTS;
        // Neither under the one shown nor on the other's disc.
        const at = pad.side === 'eats' ? between(0.22, 0.72, s) : between(0.28, 0.8, s);
        v.set(between(from[0], to[0], at), 0.016 + 0.07 * 4 * at * (1 - at) * 0.5, between(from[1], to[1], at));
        const large = wave(s);
        matrix.makeScale(large, large, large).setPosition(v);
        dots.setMatrixAt(k, matrix);
        dots.setColorAt(k, this.tints[pad.side]);
        k += 1;
      }
    }
    dots.count = k;
    dots.instanceMatrix.needsUpdate = true;
    dots.instanceColor.needsUpdate = true;
  }

  /** Lighter drawing for a slow phone: no fine relief, no shadow. (The lamp goes on casting none: without it every surface would be compiled anew.) */
  setDetail(detail) {
    this.lite = detail === 'lite';
    this.shared.fine.value = this.lite ? 0 : 1;
    this.shadow.visible = !this.lite;
    this.sun.shadow.intensity = this.lite ? 0 : 1;
    this.sun.shadow.autoUpdate = !this.lite;
  }

  /**
   * One of them alone in the dark, by the light of the phone, drawn onto a
   * canvas of the page (its start screen). Before anything is placed: all is
   * left as it was.
   */
  portrait(canvas, { renderer, scene }, id) {
    const { THREE, root } = this;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const wide = MIN(size.x, (size.y * canvas.width) / canvas.height);
    const high = (wide * canvas.height) / canvas.width;
    const camera = new THREE.PerspectiveCamera((2 * Math.atan((0.3 * size.y) / wide) * 180) / Math.PI, size.x / size.y, 0.01, 20);
    camera.position.set(-0.3, 0.22, 0.5);
    camera.lookAt(-0.035, 0, 0.035);
    camera.updateMatrixWorld();
    const were = { visible: root.visible, calm: this.calm, light: scene.environmentIntensity };
    const others = scene.children.filter((one) => one !== root && one.visible);
    for (const one of others) one.visible = false;
    root.visible = this.calm = true;
    this.show(id, { now: true });
    Object.assign(this, { darkness: 1, grown: 1, lightsDown: true });
    this.update(0, camera);
    this.veil.visible = false;
    for (const mark of this.marks) mark.visible = false;
    scene.environmentIntensity = were.light * this.roomLight;
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    const pen = canvas.getContext('2d');
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(renderer.domElement, (size.x - wide) / 2, (size.y - high) / 2, wide, high, 0, 0, canvas.width, canvas.height);
    renderer.clear();
    Object.assign(this, { darkness: 0, grown: 0, lightsDown: false, calm: were.calm });
    root.visible = were.visible;
    scene.environmentIntensity = were.light;
    for (const one of others) one.visible = true;
    this.update(0, camera);
  }

  /** Everything it can come to show, shown at once, to be made ready before it is placed: gives back what hides it again. */
  readyAll() {
    const were = [this.ruler, this.halo, this.sizeSign.sprite, this.partSign.sprite, this.dots, this.veil, ...this.marks, ...this.pads.map((pad) => pad.pad)].map((thing) => [thing, thing.visible]);
    for (const [thing] of were) thing.visible = true;
    const { count } = this.dots;
    this.dots.count = 1;
    return () => { for (const [thing, was] of were) thing.visible = was; this.dots.count = count; };
  }
}
