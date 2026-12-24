/**
 * Lacelight's steps: what each pair leaves on the floor where a foot comes
 * down, and what is heard. The runner leaves a print of light and a note, each
 * step the next one of a tune; the high-top chalk and a squeak; the boots dust
 * and a knock; the rockets a scorch, sparks and a thud. Drawn on the floor
 * (y up, the print's toe along +z), in metres; the page's Three.js is handed in.
 */
import { seeded } from './quar-shared.js?v=66e4bd7ac0';
import { MadeSounds, hissWith, toneWith } from './quar-sound.js?v=ad696cbbb7';

/** The kinds, in the order of the prints' columns. */
export const KINDS = ['runner', 'hightop', 'boots', 'rocket'];
/** How long each print lasts, in seconds. */
const LASTS = { runner: 3.2, hightop: 4.5, boots: 4.5, rocket: 3.6 };
/** So many prints at once: the oldest gives way to the next. */
const AT_ONCE = 8;
/** What a print's picture covers, in metres: across and along. */
const [WIDE, LONG] = [0.128, 0.34];
const [ACROSS, ALONG] = [96, 256];
/** Half of what is drawn round a step, in metres. */
const REACH = 0.42;
const BITS = 22;

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/** How far inside a right shoe's sole a place is, in metres: x to its inner side, z to the toe. */
function insideSole(x, z) {
  const long = 0.15;
  const middle = mix(0, 0.008, smooth(0.02, 0.15, z));
  const ball = smooth(-0.045, 0.075, z);
  // The inner side is cut in at the waist, the outer one hardly.
  const inner = mix(0.031, 0.045, ball) - 0.017 * Math.exp(-(((z + 0.025) / 0.035) ** 2));
  const outer = mix(0.031, 0.044, ball) - 0.003 * Math.exp(-(((z + 0.025) / 0.035) ** 2));
  const end = z > 0 ? 0.062 : 0.036;
  const over = clamp((Math.abs(z) - (long - end)) / end);
  const round = Math.sqrt(Math.max(0, 1 - over * over));
  const side = x > middle ? inner : outer;
  return Math.min(side * round - Math.abs(x - middle), long - Math.abs(z));
}

/** Of a tread's lines, one long and so many metres apart: 1 on a bar, 0 between two. */
const bars = (at, apart, share) => { const t = Math.abs((((at / apart) % 1) + 1) % 1 - 0.5) * 2; return smooth(1 - share - 0.12, 1 - share + 0.12, t); };

const TREADS = {
  // Waves across, a channel down the middle.
  runner: (x, z) => bars(z + Math.abs(x) * 0.55, 0.0165, 0.62) * smooth(0.0022, 0.0038, Math.abs(x - 0.003)),
  // Rows of zigzag, and a turning circle under the ball.
  hightop: (x, z) => {
    const ball = Math.hypot(x - 0.004, z - 0.07);
    if (ball < 0.031) return bars(ball, 0.0078, 0.6);
    const zigzag = Math.abs((((x / 0.018) % 1) + 1) % 1 - 0.5) * 0.013;
    return bars(z + zigzag, 0.0088, 0.6);
  },
  // A heel with its nails, and a plain sole with its seam.
  boots: (x, z) => {
    if (z > -0.082 && z < -0.052) return 0;
    if (z <= -0.082) return [[0, -0.138], [-0.018, -0.128], [0.018, -0.128], [-0.022, -0.104], [0.022, -0.104]].some(([a, b]) => Math.hypot(x - a, z - b) < 0.0032) ? 0 : 1;
    const seam = insideSole(x, z);
    return seam > 0.006 && seam < 0.0085 ? 0.25 : 1;
  },
  // Where its engines are.
  rocket: (x, z) => {
    const [heel, ball] = [Math.hypot(x, z + 0.105), Math.hypot(x - 0.002, z - 0.055)];
    return Math.max(heel < 0.029 ? bars(heel, 0.0098, 0.55) : 0, ball < 0.039 ? bars(ball, 0.0098, 0.55) : 0, insideSole(x, z) < 0.005 ? 0.8 : 0);
  },
};

/** The four prints side by side: red the tread, green the whole sole, blue its light round about. A right foot's. */
export function drawPrints() {
  const data = new Uint8Array(ACROSS * KINDS.length * ALONG * 4);
  const some = 3;
  KINDS.forEach((kind, column) => {
    for (let j = 0; j < ALONG; j += 1) for (let i = 0; i < ACROSS; i += 1) {
      let tread = 0;
      let sole = 0;
      for (let b = 0; b < some; b += 1) for (let a = 0; a < some; a += 1) {
        const x = ((i + (a + 0.5) / some) / ACROSS - 0.5) * WIDE;
        const z = ((j + (b + 0.5) / some) / ALONG - 0.5) * LONG;
        const deep = insideSole(x, z);
        if (deep <= 0) continue;
        sole += 1;
        tread += TREADS[kind](x, z);
      }
      const far = insideSole(((i + 0.5) / ACROSS - 0.5) * WIDE, ((j + 0.5) / ALONG - 0.5) * LONG);
      data.set([(tread / some ** 2) * 255, (sole / some ** 2) * 255, smooth(-0.019, 0.012, far) * 255, 255], (j * ACROSS * KINDS.length + column * ACROSS + i) * 4);
    }
  });
  return { data, width: ACROSS * KINDS.length, height: ALONG };
}

/**
 * Both light and dust in one way of drawing: the colour as it is added, the
 * alpha as it covers. Light alone has an alpha of nothing, and leaves the
 * canvas's as it is.
 */
const onThePicture = (THREE) => ({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
});

const PRINT = {
  vertex: `varying vec2 at; void main() { at = vec2(position.x, position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragment: `uniform sampler2D prints; uniform float kind; uniform float age; uniform float lasts; uniform float hard; uniform vec3 glow; uniform vec3 hot; varying vec2 at;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      vec2 uv = at / vec2(${WIDE.toFixed(4)}, ${LONG.toFixed(4)}) + 0.5;
      vec2 on = step(abs(uv - 0.5), vec2(0.49));
      vec3 print = texture2D(prints, vec2((clamp(uv.x, 0.01, 0.99) + kind) / ${KINDS.length.toFixed(1)}, uv.y)).rgb * on.x * on.y;
      float oval = length(at * vec2(1.0, 0.58));
      float come = smoothstep(0.0, 0.05, age);
      float left = come * pow(clamp(1.0 - age / lasts, 0.0, 1.0), 1.5);
      float edge = smoothstep(${(REACH * 0.62).toFixed(3)}, ${(REACH * 0.45).toFixed(3)}, oval);
      vec3 light = vec3(0.0);
      vec4 dust = vec4(0.0);
      if (kind < 0.5) {
        // A print of light, and a ring of it that runs out over the floor.
        float ring = 0.055 + 0.19 * (1.0 - exp(-age * 3.6));
        float wave = exp(-pow((oval - ring) / (0.006 + 0.012 * age), 2.0)) * exp(-age * 3.2);
        float inside = exp(-pow((oval - ring * 0.72) / 0.02, 2.0)) * exp(-age * 5.0) * 0.4;
        light = glow * (print.r * 1.1 + print.b * 0.22) * left + mix(glow, vec3(1.0), 0.45) * (wave + inside) * edge * hard;
        dust = vec4(0.03, 0.01, 0.07, (print.b * 0.42 * left));
      } else if (kind < 1.5) {
        // Chalk, and a little of it blown out from under the sole.
        float worn = 0.62 + 0.38 * noise(at * 260.0);
        float out_ = 0.06 + 0.10 * (1.0 - exp(-age * 5.0));
        float cloud = exp(-pow((oval - out_) / 0.03, 2.0)) * exp(-age * 2.4) * (0.4 + 0.6 * noise(at * 46.0 + age));
        float a = clamp(print.r * worn * 0.85 * left + cloud * 0.35 * hard * edge, 0.0, 0.9);
        dust = vec4(vec3(0.97, 0.955, 0.93), a);
        dust.rgb = mix(vec3(0.2, 0.17, 0.2), dust.rgb, clamp(a * 6.0, 0.0, 1.0));
        dust.a = max(a, (print.b - print.g) * 0.16 * left);
      } else if (kind < 2.5) {
        // Dust pressed flat, and dust thrown up.
        float worn = 0.7 + 0.3 * noise(at * 190.0);
        float out_ = 0.06 + 0.14 * (1.0 - exp(-age * 4.0));
        float cloud = exp(-pow((oval - out_) / 0.04, 2.0)) * exp(-age * 2.0) * (0.3 + 0.7 * noise(at * 34.0 - age));
        float a = print.r * worn * 0.5 * left;
        float b = cloud * 0.4 * hard * edge;
        dust = vec4(mix(vec3(0.20, 0.13, 0.08), vec3(0.74, 0.62, 0.47), b / (a + b + 1e-4)), clamp(a + b, 0.0, 0.85));
      } else {
        // The floor scorched, its edges glowing as they cool.
        float burn = clamp(print.b * 0.75 + 0.5 * exp(-oval * oval * 180.0) * edge, 0.0, 1.0) * (0.75 + 0.25 * noise(at * 120.0));
        float cools = exp(-age * 1.9);
        float ring = 0.05 + 0.24 * (1.0 - exp(-age * 5.0));
        float blast = exp(-pow((oval - ring) / 0.022, 2.0)) * exp(-age * 5.0) * hard;
        float embers = print.r * (0.55 + 0.45 * noise(at * 90.0 + age * 0.7));
        light = mix(glow, hot, clamp(cools * 1.4 - 0.4, 0.0, 1.0)) * (embers * cools * 1.3 + blast * edge) * come;
        dust = vec4(0.035, 0.025, 0.04, burn * 0.62 * left);
      }
      gl_FragColor = vec4(dust.rgb * dust.a + light, dust.a);
    }`,
};

const BIT = {
  vertex: `uniform float kind; uniform float age; uniform float hard; uniform float size; uniform float tall; attribute vec4 way; varying float left; varying float which; varying vec2 turned;
    void main() {
      which = way.w;
      float live = kind < 0.5 ? 0.75 : kind < 2.5 ? 1.5 : 1.25;
      float t = age / (live * (0.6 + 0.4 * which));
      left = clamp(1.0 - t, 0.0, 1.0) * step(0.0001, age);
      // Light is thrown and falls; dust is blown out, slows and hangs.
      bool sparks = kind < 0.5 || (kind > 2.5 && which > 0.45);
      float out_ = sparks ? 0.34 * age * (0.5 + way.z) : 0.17 * (1.0 - exp(-age * 5.0)) * (0.5 + way.z);
      float up = sparks ? max(0.004, (0.55 + 0.6 * way.z) * age - 1.9 * age * age) : 0.012 + 0.075 * (1.0 - exp(-age * 1.8)) * way.z;
      vec3 p = vec3(way.x * (0.034 + out_), up * hard, way.y * (0.10 + out_));
      vec4 seen = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * seen;
      float wide = sparks ? 0.017 * (0.45 + 0.55 * left) : (0.035 + 0.075 * (1.0 - exp(-age * 3.0))) * (0.6 + 0.6 * way.z);
      gl_PointSize = left > 0.0 ? min(220.0, tall * projectionMatrix[1][1] * wide * size * 0.5 / -seen.z) : 0.0;
      float a = way.z * 6.28 + age * (way.x > 0.0 ? 0.7 : -0.7);
      turned = vec2(cos(a), sin(a));
    }`,
  fragment: `uniform float kind; uniform vec3 glow; uniform vec3 hot; varying float left; varying float which; varying vec2 turned;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float d = length(p);
      if (d > 1.0 || left <= 0.0) discard;
      if (kind < 0.5 || (kind > 2.5 && which > 0.45)) {
        float l = (pow(1.0 - d, 2.0) + smoothstep(0.35, 0.0, d)) * left;
        gl_FragColor = vec4(mix(glow, kind < 0.5 ? vec3(1.0) : hot, 0.35 + 0.4 * left) * l, 0.0);
        return;
      }
      p = vec2(p.x * turned.x - p.y * turned.y, p.x * turned.y + p.y * turned.x);
      float puff = smoothstep(1.0, 0.1, d + (noise(p * 2.6 + which * 40.0) - 0.5) * 0.75);
      vec3 colour = kind < 1.5 ? vec3(0.965, 0.955, 0.94) : kind < 2.5 ? vec3(0.75, 0.64, 0.50) : vec3(0.42, 0.40, 0.46);
      colour *= 0.86 + 0.14 * (1.0 - gl_PointCoord.y);
      float a = puff * left * left * (kind < 1.5 ? 0.34 : kind < 2.5 ? 0.34 : 0.26);
      gl_FragColor = vec4(colour * a, a);
    }`,
};

/** The steps' prints and what is thrown up, on the floor of the scene: add `root` to the scene itself. */
export class StepMarks {
  constructor(THREE, { less = false } = {}) {
    this.root = new THREE.Group();
    this.root.name = 'lacelight-steps';
    /** Less motion: the print stays, nothing flies or runs out from it. */
    this.less = less;
    const { data, width, height } = drawPrints();
    const prints = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
    Object.assign(prints, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4, needsUpdate: true });
    const floor = new THREE.PlaneGeometry(REACH * 2, REACH * 2).rotateX(-Math.PI / 2);
    const random = seeded(20261224);
    const ways = Float32Array.from({ length: BITS * 4 }, () => random());
    for (let i = 0; i < BITS; i += 1) {
      const a = ((i + random()) / BITS) * Math.PI * 2;
      ways[i * 4] = Math.cos(a);
      ways[i * 4 + 1] = Math.sin(a);
    }
    const bits = new THREE.BufferGeometry();
    bits.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BITS * 3), 3));
    bits.setAttribute('way', new THREE.BufferAttribute(ways, 4));
    this.marks = Array.from({ length: AT_ONCE }, (_, at) => {
      const look = {
        prints: { value: prints }, kind: { value: 0 }, age: { value: 0 }, lasts: { value: 3 }, hard: { value: 1 }, size: { value: 1 }, tall: { value: 800 },
        glow: { value: new THREE.Color() }, hot: { value: new THREE.Color() },
      };
      const print = new THREE.Mesh(floor, new THREE.ShaderMaterial({ ...onThePicture(THREE), uniforms: look, vertexShader: PRINT.vertex, fragmentShader: PRINT.fragment, side: THREE.DoubleSide }));
      const thrown = new THREE.Points(bits, new THREE.ShaderMaterial({ ...onThePicture(THREE), uniforms: look, vertexShader: BIT.vertex, fragmentShader: BIT.fragment }));
      print.renderOrder = 10 + at / 100;
      thrown.renderOrder = 11 + at / 100;
      const group = new THREE.Group();
      group.add(print, thrown);
      group.visible = false;
      thrown.frustumCulled = false;
      this.root.add(group);
      return { group, thrown, look, at: -Infinity };
    });
    this.next = 0;
  }

  /**
   * A foot comes down: `position` the middle of its sole, `toe` the way it
   * points (both THREE.Vector3), `side`, `kind` the pair's, `size` how many
   * units a metre is, `hard` 0 to 1, `glow` and `hot` its colours.
   */
  land({ position, toe, side, kind, size = 1, hard = 0.6, glow = '#c8ff3d', hot = '#ffffff' }, seconds) {
    const mark = this.marks[this.next];
    this.next = (this.next + 1) % this.marks.length;
    const { group, look } = mark;
    group.position.copy(position);
    // (A hair above the floor, each above the one before it.)
    group.position.y += (0.0012 + 0.0002 * this.marks.indexOf(mark)) * size;
    group.rotation.set(0, Math.atan2(toe.x, toe.z), 0);
    // The prints are a right foot's: +x is its inner side.
    group.scale.set(side === 'left' ? -size : size, size, size);
    look.kind.value = Math.max(0, KINDS.indexOf(kind));
    look.lasts.value = LASTS[kind] ?? 3;
    look.hard.value = this.less ? 0 : 0.45 + 0.55 * clamp(hard);
    look.size.value = size;
    look.glow.value.set(glow);
    look.hot.value.set(hot);
    look.age.value = 0;
    mark.at = seconds;
    mark.thrown.visible = !this.less;
    group.visible = true;
  }

  /** Before each frame is drawn: `seconds` on the clock `land` was given, `tall` the canvas's height in pixels. */
  update(seconds, tall) {
    for (const { group, look, at } of this.marks) {
      if (!group.visible) continue;
      const age = seconds - at;
      if (age > look.lasts.value) group.visible = false;
      look.age.value = Math.max(0.0002, age);
      look.tall.value = tall;
    }
  }

  /** How many prints are on the floor now. */
  get shown() {
    return this.marks.filter(({ group }) => group.visible).length;
  }

  /** The world was made larger or smaller about its origin. */
  rescale(factor) {
    for (const { group, look } of this.marks) {
      group.position.multiplyScalar(factor);
      group.scale.multiplyScalar(factor);
      look.size.value *= factor;
    }
  }

  clear() {
    for (const { group } of this.marks) group.visible = false;
  }
}

// ------------------------------------------------------------------ sounds

const tone = toneWith(0.003);
const hiss = hissWith({ rise: 0.003, q: 0.9 });
/** The runner's tune, a step at a time: up and down five notes and their octave. */
const TUNE = [392, 440, 523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 440];

/** What the steps sound like, each pair its own way; `step(kind, hard, side)`. */
export class StepSounds extends MadeSounds {
  constructor(context) {
    super(context);
    this.random = seeded(7);
    this.steps = 0;
    if (context) this.attach(context);
  }

  attach(context) {
    this.begin(context, { random: seeded(11), volume: 0.85, soft: [0.9, 0.55, 2.2] });
  }

  /** `now` and where it goes to, for the makers of notes and noises: a foot to its own side. */
  toward(side) {
    const { context } = this;
    let { out } = this;
    if (context.createStereoPanner) {
      out = context.createStereoPanner();
      out.pan.value = side === 'left' ? -0.35 : 0.35;
      out.connect(this.out);
    }
    return { ctx: context, now: context.currentTime + 0.005, out, noise: this.noise, random: this.random };
  }

  step(kind, hard = 0.6, side = 'right') {
    if (!this.ready) return;
    const s = this.toward(side);
    const loud = 0.4 + 0.6 * clamp(hard);
    const vary = 0.94 + this.random() * 0.12;
    this.steps += 1;
    if (kind === 'runner') {
      // Foam that gives, and a note.
      const note = TUNE[(this.steps - 1) % TUNE.length];
      tone(s, 150 * vary, 62, 0.13, 0.32 * loud);
      hiss(s, 900, 380, 0.09, 0.10 * loud);
      hiss(s, 2600, 5200, 0.12, 0.035 * loud, { at: 0.03, rise: 0.03 });
      tone(s, note, note, 0.9, 0.13 * loud, 'sine', 0.02);
      tone(s, note * 2, note * 2, 0.5, 0.05 * loud, 'sine', 0.02);
      tone(s, note * 3.01, note * 3.01, 0.16, 0.025 * loud, 'sine', 0.02);
    } else if (kind === 'hightop') {
      // A flat slap on a wooden floor, and the rubber's squeak.
      tone(s, 118 * vary, 70, 0.16, 0.36 * loud);
      hiss(s, 1500, 700, 0.05, 0.22 * loud);
      hiss(s, 330, 240, 0.12, 0.12 * loud, { q: 3 });
      const high = 1750 * vary + 350 * this.random();
      tone(s, high, high * 1.32, 0.085, 0.045 * loud, 'triangle', 0.03, 0.02);
      tone(s, high * 1.9, high * 2.35, 0.07, 0.018 * loud, 'sawtooth', 0.035, 0.02);
    } else if (kind === 'boots') {
      // The heel, then the sole.
      for (const [at, pitch, level] of [[0, 1, 1], [0.075, 0.8, 0.5]]) {
        tone(s, 205 * vary * pitch, 88 * pitch, 0.12, 0.42 * loud * level, 'sine', at);
        tone(s, 640 * vary * pitch, 520 * pitch, 0.045, 0.16 * loud * level, 'triangle', at);
        hiss(s, 2100 * pitch, 1200 * pitch, 0.03, 0.26 * loud * level, { at });
      }
      hiss(s, 700, 300, 0.22, 0.045 * loud, { at: 0.05, rise: 0.04 });
    } else {
      // Its engines catch the weight: a blast that dies away.
      tone(s, 96 * vary, 38, 0.32, 0.5 * loud);
      hiss(s, 260, 120, 0.5, 0.30 * loud, { peak: 1300, rise: 0.02 });
      hiss(s, 3400, 1400, 0.32, 0.07 * loud, { rise: 0.012 });
      tone(s, 520 * vary, 1180, 0.22, 0.03 * loud, 'sawtooth', 0.02, 0.05);
    }
  }

  /** The line of light over the feet: a shimmer that opens as a pair comes (`on`), and closes as it goes. */
  light(on) {
    if (!this.ready) return;
    const s = this.toward(null);
    const [low, high] = on ? [700, 5600] : [4800, 600];
    hiss(s, low, high, 0.95, 0.05, { rise: 0.3, q: 1.6 });
    hiss(s, low * 1.5, high * 1.3, 0.8, 0.02, { at: 0.06, rise: 0.3, q: 5 });
    const notes = on ? [587.33, 880, 1174.66] : [880, 587.33];
    notes.forEach((note, i) => {
      tone(s, note, note, 0.9, 0.045, 'sine', 0.12 + i * 0.2, 0.05);
      tone(s, note * 2.005, note * 2.005, 0.6, 0.014, 'sine', 0.12 + i * 0.2, 0.05);
    });
  }

  /** The stand comes: three soft notes going up. */
  stand() {
    if (!this.ready) return;
    const s = this.toward(null);
    [392, 523.25, 783.99].forEach((note, i) => {
      tone(s, note, note, 1.3 - i * 0.2, 0.10, 'sine', i * 0.085, 0.012);
      tone(s, note * 2, note * 2, 0.6, 0.03, 'sine', i * 0.085, 0.008);
    });
    hiss(s, 900, 4200, 0.5, 0.025, { rise: 0.25 });
  }
}
