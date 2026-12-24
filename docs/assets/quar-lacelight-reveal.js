/**
 * How a pair comes onto a foot in Lacelight: a line of light runs over the
 * foot from the toe to the heel, the person's own shoe ahead of it, the new one
 * behind it. Run the other way, it takes the new one off again.
 *
 * The shoe is not drawn again for it. Boxes a few triangles large say, through
 * the stencil buffer, which of what is drawn lies in them: a box over all that
 * the line has not reached yet takes the shoe out of the page's canvas there, so
 * that the camera's picture shows, and thin ones at the line lay its light along
 * the shoe's own shape. In metres, in the shoe's own space (the middle of the sole at the
 * origin, y up, the toe along +z); the page's Three.js is handed in. The
 * renderer needs a stencil buffer.
 */
import { seeded } from './quar-shared.js?v=66e4bd7ac0';

/** Where the line begins and ends, along the shoe: a little past the toe and the heel. */
const [TOE, HEEL] = [0.178, -0.186];
/** What is taken out ahead of the line: no wider than a shoe, since the other foot may stand beside it, and above any boot. */
const [WIDE, UNDER, ABOVE] = [0.132, 0.012, 0.34];
/** How long the line takes, and how long the last of its sparks live, in seconds. */
export const SECONDS = 0.85;
const AFTER = 0.75;
const SPARKS = 34;
/** The light on the shoe begins so high: the floor has a line of its own, and is not to be lit twice. */
const OFF_THE_FLOOR = 0.007;
/** The line's light on the shoe: from so far ahead of it to so far behind, its colour and how strong. */
const LAID = [
  [-0.0016, 0.0026, [1, 1, 1], 0.95],
  [-0.0035, 0.007, [0.84, 0.66, 1], 0.36],
  [-0.005, 0.013, [0.7, 0.46, 1], 0.2],
  [-0.006, 0.021, [0.62, 0.36, 1], 0.14],
  [-0.007, 0.031, [0.56, 0.3, 1], 0.1],
  [-0.008, 0.043, [0.52, 0.26, 1], 0.075],
  [-0.009, 0.057, [0.49, 0.24, 1], 0.055],
  [-0.01, 0.073, [0.47, 0.22, 1], 0.04],
  [-0.011, 0.092, [0.45, 0.21, 1], 0.03],
];

const mix = (a, b, t) => a + (b - a) * t;
const eased = (t) => t * t * (3 - 2 * t);
/** When, as a share of its time, an eased movement has gone so far. */
const uneased = (far) => 0.5 - Math.sin(Math.asin(1 - 2 * far) / 3);

const BOX = 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const PLAIN = 'uniform vec4 colour; void main() { gl_FragColor = colour; }';

/** A band of light along the line that faces the phone: softer behind the line than ahead of it. */
const BAND = {
  vertex: `varying vec2 at;
    void main() {
      at = position.xy;
      vec3 middle = (modelViewMatrix * vec4(0.0, 0.045, 0.0, 1.0)).xyz;
      vec3 along = mat3(modelViewMatrix) * vec3(1.0, 0.0, 0.0);
      float unit = length(along);
      vec3 behind = normalize(cross(normalize(middle), along));
      if (dot(behind, mat3(modelViewMatrix) * vec3(0.0, 0.0, 1.0)) < 0.0) behind = -behind;
      gl_Position = projectionMatrix * vec4(middle + along * position.x * 0.17 + behind * unit * position.y * 0.12, 1.0);
    }`,
  fragment: `uniform float power; varying vec2 at;
    void main() {
      float ends = pow(max(0.0, 1.0 - at.x * at.x), 1.6);
      float soft = at.y > 0.0 ? 0.42 : 0.13;
      float wide = exp(-pow(at.y / soft, 2.0)) * (1.0 - smoothstep(0.8, 1.0, abs(at.y)));
      float core = exp(-pow(at.y / 0.045, 2.0));
      vec3 light = vec3(0.34, 0.16, 0.72) * wide * 0.5 + vec3(0.62, 0.44, 0.95) * core * 0.5;
      gl_FragColor = vec4(light * ends * power, 0.0);
    }`,
};

/** The line on the floor, to both sides of the shoe. */
const FLOOR = {
  vertex: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position * vec3(0.23, 1.0, 0.09), 1.0); }',
  fragment: `uniform float power; varying vec2 at;
    void main() {
      float ends = pow(max(0.0, 1.0 - at.x * at.x), 2.0);
      float soft = at.y > 0.0 ? 0.4 : 0.1;
      float wide = exp(-pow(at.y / soft, 2.0)) * (1.0 - smoothstep(0.8, 1.0, abs(at.y)));
      float core = exp(-pow(at.y / 0.028, 2.0));
      gl_FragColor = vec4((vec3(0.42, 0.18, 0.85) * wide * 0.55 + vec3(0.95, 0.88, 1.0) * core * 0.9) * ends * power, 0.0);
    }`,
};

/** Sparks that the line strikes off as it passes them, in the pair's own colour. */
const SPARK = {
  vertex: `uniform float age, seconds, back, tall; attribute vec4 way; attribute float born; varying float left;
    void main() {
      float t = age - (back > 0.5 ? 1.0 - born : born) * seconds;
      left = t < 0.0 ? 0.0 : clamp(1.0 - t / (${(AFTER * 0.55).toFixed(3)} + ${(AFTER * 0.45).toFixed(3)} * way.w), 0.0, 1.0);
      vec3 p = position + vec3(way.x * t, way.y * t - 0.16 * t * t, way.z * t * (back > 0.5 ? -1.0 : 1.0));
      vec4 seen = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * seen;
      float unit = length(mat3(modelViewMatrix) * vec3(1.0, 0.0, 0.0));
      gl_PointSize = left > 0.0 ? min(120.0, tall * projectionMatrix[1][1] * 0.5 * unit * (0.007 + 0.011 * way.w) * (0.4 + 0.6 * left) / -seen.z) : 0.0;
    }`,
  fragment: `uniform vec3 glow; varying float left;
    void main() {
      float d = length(gl_PointCoord * 2.0 - 1.0);
      if (d > 1.0 || left <= 0.0) discard;
      gl_FragColor = vec4(mix(glow, vec3(1.0), smoothstep(0.5, 0.0, d)) * (pow(1.0 - d, 2.0) + smoothstep(0.3, 0.0, d)) * left, 0.0);
    }`,
};

export class Reveal {
  /** `less`: less motion was asked for, and a pair comes and goes softly, without the line. Add `root` to what is moved with the shoe. */
  constructor(THREE, { less = false } = {}) {
    this.less = less;
    this.root = new THREE.Group();
    this.root.name = 'lacelight-reveal';
    this.root.visible = false;
    this.power = { value: 0 };
    this.keep = { value: new THREE.Vector4() };
    this.spark = { age: { value: 0 }, seconds: { value: SECONDS }, back: { value: 0 }, tall: { value: 800 }, glow: { value: new THREE.Color() } };
    // Light is added and leaves the canvas's alpha as it is.
    const light = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
    const add = (thing, order) => {
      thing.renderOrder = order;
      thing.frustumCulled = false;
      this.root.add(thing);
      return thing;
    };

    /**
     * Of what is drawn already, that which lies in a box is changed: the box's far
     * sides mark where something stands before them, its near sides then draw where
     * it stands behind them, and wipe the marks away again.
     */
    const box = new THREE.BoxGeometry(1, 1, 1);
    const mark = new THREE.ShaderMaterial({
      uniforms: { colour: { value: new THREE.Vector4() } }, vertexShader: BOX, fragmentShader: PLAIN, side: THREE.BackSide,
      transparent: true, depthWrite: false, colorWrite: false, depthFunc: THREE.GreaterDepth,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
    });
    const within = (blending, colour, order) => {
      const near = new THREE.ShaderMaterial({
        ...blending, uniforms: { colour }, vertexShader: BOX, fragmentShader: PLAIN, side: THREE.FrontSide, transparent: true, depthWrite: false,
        stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.ZeroStencilOp, stencilZFail: THREE.ZeroStencilOp,
      });
      const pair = new THREE.Group();
      this.root.add(pair);
      for (const [material, after] of [[mark, 0], [near, 0.1]]) {
        const side = new THREE.Mesh(box, material);
        side.renderOrder = order + after;
        side.frustumCulled = false;
        pair.add(side);
      }
      return pair;
    };
    // (After the shoe with all its lights, before the leg that is taken out over it.)
    this.taken = within({ blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor }, this.keep, 880);
    this.laid = LAID.map(([ahead, behind, colour, strong], i) => {
      const value = new THREE.Vector4();
      const pair = within(light, { value }, 881 + i);
      pair.scale.set(WIDE, ABOVE - OFF_THE_FLOOR, behind - ahead);
      return { pair, middle: (ahead + behind) / 2, value, colour, strong };
    });

    // What moves with the line.
    this.line = new THREE.Group();
    this.root.add(this.line);
    this.floor = add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      ...light, uniforms: { power: this.power }, vertexShader: FLOOR.vertex, fragmentShader: FLOOR.fragment, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })), 895);
    this.floor.position.y = 0.003;
    this.band = add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...light, uniforms: { power: this.power }, vertexShader: BAND.vertex, fragmentShader: BAND.fragment, side: THREE.DoubleSide, depthTest: false })), 905);
    this.line.add(this.floor, this.band);

    const random = seeded(20261225);
    const [places, ways, born] = [[], [], []];
    for (let i = 0; i < SPARKS; i += 1) {
      const far = (i + random()) / SPARKS;
      const x = (random() * 2 - 1) * 0.05;
      places.push(x, 0.015 + 0.07 * random() * (1 - far * 0.2), mix(TOE - 0.02, HEEL + 0.03, far));
      ways.push(x * (2 + 3 * random()), 0.05 + 0.16 * random(), 0.02 + 0.06 * random(), random());
      born.push(uneased((TOE - places.at(-1)) / (TOE - HEEL)));
    }
    const sparks = new THREE.BufferGeometry();
    sparks.setAttribute('position', new THREE.Float32BufferAttribute(places, 3));
    sparks.setAttribute('way', new THREE.Float32BufferAttribute(ways, 4));
    sparks.setAttribute('born', new THREE.Float32BufferAttribute(born, 1));
    add(new THREE.Points(sparks, new THREE.ShaderMaterial({ ...light, uniforms: this.spark, vertexShader: SPARK.vertex, fragmentShader: SPARK.fragment, depthTest: false })), 906);

    this.playing = null;
    this.late = [];
  }

  /**
   * The line sets off at `at` (seconds, on `update`'s clock): `on`, the new shoe
   * comes; not `on`, it goes. `shoe` is the model, whose own lights (its parts
   * that write no depth) come when the line is through; `done` is called then.
   */
  play({ on, shoe, glow, at, done = () => {} }) {
    this.stop();
    this.playing = { on, at, done };
    this.late = shoe.children.filter((part) => part.material?.depthWrite === false);
    this.spark.glow.value.set(glow);
    this.spark.back.value = on ? 0 : 1;
    this.update(at);
  }

  /** As if it had never been played. */
  stop() {
    this.playing = null;
    this.root.visible = false;
    for (const part of this.late) part.visible = true;
    this.late = [];
  }

  /** How much of the shoe is there now, 0 to 1, while it comes or goes; null at any other time. */
  get share() {
    return this.playing?.share ?? null;
  }

  /** Before each frame is drawn; `tall`: the canvas's height in pixels. */
  update(now, tall = this.spark.tall.value) {
    const { playing } = this;
    if (!playing) return;
    const age = now - playing.at;
    const t = Math.max(0, Math.min(1, age / SECONDS));
    const there = playing.on ? eased(t) : 1 - eased(t);
    playing.share = t < 1 ? there : null;
    const through = t >= 1;
    this.root.visible = true;
    this.taken.visible = !through;
    for (const part of this.late) part.visible = through ? true : there > 0.9;
    // (With less motion, all of it at once, softly.)
    const line = this.less ? TOE : mix(TOE, HEEL, there);
    this.keep.value.setScalar(this.less ? there : 0);
    this.taken.scale.set(WIDE, ABOVE + UNDER, Math.max(1e-4, line - (HEEL - 0.03)));
    this.taken.position.set(0, (ABOVE - UNDER) / 2, (line + HEEL - 0.03) / 2);
    const power = this.less || through || age < 0 ? 0 : Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 0.4;
    this.power.value = power;
    this.line.visible = power > 0;
    this.line.position.z = line;
    for (const { pair, middle, value, colour, strong } of this.laid) {
      pair.visible = power > 0;
      pair.position.set(0, (ABOVE + OFF_THE_FLOOR) / 2, line + middle);
      value.set(...colour.map((part) => part * strong * power), 0);
    }
    this.spark.age.value = this.less ? -1 : age;
    this.spark.tall.value = tall;
    if (through && !playing.told) {
      playing.told = true;
      playing.done();
    }
    if (age > SECONDS + (this.less ? 0 : AFTER) && this.playing === playing) this.stop();
  }
}
