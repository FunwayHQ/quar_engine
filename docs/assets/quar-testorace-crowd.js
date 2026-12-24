/**
 * TestoRace's viewers: chibi people with big heads in every seat round the
 * arena. They turn their heads after the race, jump up when something
 * happens, throw their arms up for the truck they came for, make a wave, and
 * hold up lights at night. All of them are one drawing: each is moved in the
 * shader, from a few numbers of its own and what the race tells them all. A
 * page hands its Three.js in.
 */
import { pictureTexture, seeded } from './quar-shared.js?v=66e4bd7ac0';
import { FONT, ROUND } from './quar-testorace-arena.js?v=a1a6c7a5b3';
import { along, ball, lathe, placed, tube } from './quar-testorace-shapes.js?v=3ee6a8cb18';

/** The colours of each truck's own people (`TRUCKS`' order): what they wear and what they wave. */
export const FANS = [0x8f4bff, 0x43b92f, 0xff5f9e, 0xf07a2c];
/** How far apart they sit, and how tall they are. */
const SEAT = 0.0142;
const TALL = 0.0176;

/** What each part of a person is: which it is tells the shader how to move and colour it. */
const PART = { body: 0, head: 1, hair: 2, left: 3, right: 4, brim: 5, buns: 6 };

/** One person, one high, facing +z: `{ position, normal, part, index }`. */
function person() {
  const parts = [];
  const add = (shape, part) => parts.push([shape, part]);
  add(lathe([[0.17, 0], [0.21, 0.08], [0.18, 0.3], [0.06, 0.46]], { sides: 7 }), PART.body);
  add(placed(ball(0.3, { sides: 11, rings: 7 }), { at: [0, 0.69, 0], size: [1.04, 0.96, 1] }), PART.head);
  // Its hair, or its cap: a shell over the back and the top of the head, leaning back from the face.
  const shell = lathe([[0.335, -0.02], [0.32, 0.11], [0.21, 0.255], [0, 0.325]], { sides: 10 });
  add(placed(shell, { at: [0, 0.7, -0.015], x: [1, 0, 0], y: [0, 0.86, -0.51], z: [0, 0.51, 0.86] }), PART.hair);
  for (const [s, part] of [[1, PART.left], [-1, PART.right]]) add(tube([[s * 0.13, 0.36, 0], [s * 0.13, 0.2, 0.0], [s * 0.13, 0.06, 0.0]], [0.05, 0.05, 0.062], { sides: 4 }), part);
  add(placed(lathe([[0.3, 0], [0.31, 0.012], [0.12, 0.03]], { sides: 8 }), { at: [0, 0.79, 0.2], ...along([0, 1, 0.12]), size: [0.8, 1, 0.9] }), PART.brim);
  for (const s of [1, -1]) add(placed(ball(0.115, { sides: 5, rings: 3 }), { at: [s * 0.24, 0.96, -0.1] }), PART.buns);
  const points = parts.reduce((n, [shape]) => n + shape.position.length / 3, 0);
  const out = { position: new Float32Array(points * 3), normal: new Float32Array(points * 3), part: new Float32Array(points), index: [] };
  let at = 0;
  for (const [shape, part] of parts) {
    out.position.set(shape.position, at * 3);
    out.normal.set(shape.normal, at * 3);
    out.part.fill(part, at, at + shape.position.length / 3);
    for (const k of shape.index) out.index.push(k + at);
    at += shape.position.length / 3;
  }
  return out;
}

const VERTEX = /* glsl */ `
  attribute float part;
  attribute vec4 seat;
  attribute vec4 who;
  attribute vec3 mood;
  uniform float time;
  uniform float hype;
  uniform vec2 watch;
  uniform float cheer[4];
  uniform float wave;
  uniform float tall;
  uniform vec3 fans[4];
  varying vec3 vColour;
  varying vec3 vNormalAt;
  varying vec3 vFace;
  varying float vPart;
  varying float vJoy;
  varying float vBlink;
  varying float vGlow;
  const vec3 SKIN[5] = vec3[5](vec3(1.0, 0.78, 0.62), vec3(0.93, 0.66, 0.47), vec3(0.76, 0.49, 0.32), vec3(0.53, 0.32, 0.2), vec3(1.0, 0.85, 0.74));
  const vec3 HAIR[8] = vec3[8](vec3(0.09, 0.06, 0.06), vec3(0.24, 0.12, 0.06), vec3(0.45, 0.23, 0.09), vec3(0.92, 0.68, 0.3), vec3(0.75, 0.24, 0.1), vec3(0.62, 0.6, 0.64), vec3(0.24, 0.5, 0.9), vec3(0.95, 0.42, 0.66));
  const vec3 WEAR[6] = vec3[6](vec3(0.95, 0.94, 0.98), vec3(0.16, 0.2, 0.36), vec3(0.95, 0.78, 0.25), vec3(0.22, 0.62, 0.66), vec3(0.88, 0.3, 0.26), vec3(0.55, 0.56, 0.62));
  mat2 turned(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  void main() {
    vec3 p = position, n = normal;
    float rnd = mood.x, beat = mood.x * 6.2831;
    int fan = int(mood.y + 0.5);
    // How taken by it this one is: by the race, by its own truck, by the wave going round.
    float passing = exp(-pow((fract(mood.z - wave + 0.5) - 0.5) * 16.0, 2.0)) * step(0.0, wave);
    float joy = clamp(smoothstep(rnd * 0.8, rnd * 0.8 + 0.35, hype) * 0.85 + cheer[fan] + passing, 0.0, 1.0);
    float hop = abs(sin(time * (5.2 + 1.6 * rnd) + beat)) * joy;
    float breath = sin(time * 1.7 + beat);
    // Where it looks: after what everybody watches.
    vec2 to = watch - seat.xz;
    float face = atan(to.x, to.y) - seat.w;
    face = mod(face + 3.14159, 6.28318) - 3.14159;
    face = clamp(face, -1.25, 1.25);
    float headTurn = face * 0.72, bodyTurn = face * 0.28;
    if (part > 0.5 && (part < 2.5 || part > 4.5)) {
      // The head: leans a little, turns, sways to the beat.
      if (part > 4.5 && part < 5.5 && who.w != 1.0) p = vec3(0.0, 0.7, 0.0);
      if (part > 5.5 && who.w != 2.0) p = vec3(0.0, 0.7, 0.0);
      if (part > 1.5 && part < 2.5 && who.w == 3.0) { float down = smoothstep(0.75, 0.55, p.y); p.y -= 0.26 * down; p.xz *= 1.0 + 0.04 * down; }
      vec3 q = p - vec3(0.0, 0.42, 0.0);
      vFace = (position - vec3(0.0, 0.69, 0.0)) / vec3(0.312, 0.288, 0.3);
      float nod = 0.12 * joy * sin(time * 9.0 + beat) - 0.05, sway = 0.1 * sin(time * 2.3 + beat) * (0.3 + joy);
      q.yz = turned(nod) * q.yz; n.yz = turned(nod) * n.yz;
      q.xy = turned(sway) * q.xy; n.xy = turned(sway) * n.xy;
      q.xz = turned(headTurn) * q.xz; n.xz = turned(headTurn) * n.xz;
      p = q + vec3(0.0, 0.42, 0.0);
    } else {
      vFace = vec3(0.0);
      if (part > 2.5) {
        // An arm about its shoulder: down at rest, up and waving.
        float side = part < 3.5 ? 1.0 : -1.0;
        vec3 q = p - vec3(side * 0.13, 0.36, 0.0);
        float up = mix(0.35 + 0.08 * breath, 2.75 + 0.35 * sin(time * 8.0 + beat + side), smoothstep(0.25, 0.75, joy + (rnd > 0.93 ? 0.4 : 0.0)));
        float a = -side * up;
        q.y *= 1.35;
        q.xy = turned(a) * q.xy; n.xy = turned(a) * n.xy;
        q.z += 0.05;
        p = q + vec3(side * 0.13, 0.36, 0.0);
      }
      p.xz = turned(bodyTurn) * p.xz; n.xz = turned(bodyTurn) * n.xz;
    }
    // Sitting low when it is quiet, up when it is not.
    p.y = p.y * (1.0 + 0.02 * breath) - 0.13 * (1.0 - joy) * smoothstep(0.0, 0.4, position.y) + 0.24 * hop;
    p *= tall * (0.88 + 0.24 * fract(rnd * 7.31)) * (rnd > 0.86 ? 0.78 : 1.0);
    float c = cos(seat.w), s = sin(seat.w);
    p.xz = mat2(c, -s, s, c) * p.xz; n.xz = mat2(c, -s, s, c) * n.xz;
    vPart = part;
    vJoy = joy;
    vBlink = step(0.965, fract(time * 0.21 + rnd * 9.0));
    vec3 skin = SKIN[int(who.x + 0.5)], hair = HAIR[int(who.y + 0.5)];
    vec3 wear = who.z < 5.5 ? WEAR[int(who.z + 0.5)] : fans[fan];
    float hand = part > 2.5 && part < 4.5 ? smoothstep(0.16, 0.1, position.y) : 0.0;
    vColour = part < 0.5 ? wear : part < 1.5 ? skin : part < 2.5 || part > 5.5 ? (who.w == 1.0 ? fans[fan] : hair) : part < 4.5 ? mix(wear, skin, hand) : fans[fan] * 0.8;
    vGlow = hand * step(0.45, fract(rnd * 3.7));
    if (vGlow > 0.0) vColour = mix(vColour, fans[fan], 0.0);
    vNormalAt = normalize(mat3(modelMatrix) * n);
    vec4 world = modelMatrix * vec4(p + seat.xyz, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const FRAGMENT = /* glsl */ `
  uniform vec3 sun;
  uniform vec3 sunTint;
  uniform vec3 sky;
  uniform vec3 under;
  uniform float night;
  uniform vec3 fans[4];
  varying vec3 vColour;
  varying vec3 vNormalAt;
  varying vec3 vFace;
  varying float vPart;
  varying float vJoy;
  varying float vBlink;
  varying float vGlow;
  float spot(vec2 p, vec2 at, vec2 size, float soft) { float d = length((p - at) / size); return 1.0 - smoothstep(1.0 - soft, 1.0 + soft, d); }
  void main() {
    vec3 colour = vColour;
    if (vPart > 0.5 && vPart < 1.5 && vFace.z > 0.0) {
      // Its face, drawn on the front of its head.
      vec2 at = vFace.xy;
      float soft = clamp(fwidth(at.x) * 5.0, 0.08, 0.9);
      float cheeks = spot(at, vec2(0.56, -0.24), vec2(0.17, 0.11), 0.9) + spot(at, vec2(-0.56, -0.24), vec2(0.17, 0.11), 0.9);
      colour = mix(colour, colour * vec3(1.05, 0.62, 0.6), 0.65 * cheeks);
      vec2 open = vec2(0.135, mix(0.2, 0.025, vBlink));
      float eyes = spot(at, vec2(0.34, -0.03), open, soft) + spot(at, vec2(-0.34, -0.03), open, soft);
      colour = mix(colour, vec3(0.045, 0.03, 0.06), clamp(eyes, 0.0, 1.0));
      float shine = spot(at, vec2(0.385, 0.05), vec2(0.045), soft) + spot(at, vec2(-0.295, 0.05), vec2(0.045), soft);
      colour = mix(colour, vec3(1.0), clamp(shine, 0.0, 1.0) * (1.0 - vBlink));
      // Its mouth: a small curve, or wide open.
      float curve = at.y + 0.36 - 0.5 * at.x * at.x;
      float smile = (1.0 - smoothstep(0.02, 0.02 + 0.05 * soft + 0.01, abs(curve))) * (1.0 - smoothstep(0.13, 0.17, abs(at.x)));
      float shout = spot(at, vec2(0.0, -0.36), vec2(0.13, 0.03 + 0.13 * vJoy), soft);
      colour = mix(colour, vec3(0.32, 0.06, 0.08), mix(smile, shout, smoothstep(0.35, 0.6, vJoy)));
    }
    vec3 n = normalize(vNormalAt);
    float day = max(0.0, dot(n, sun) * 0.65 + 0.35);
    vec3 light = mix(under, sky, 0.5 + 0.5 * n.y) + sunTint * day;
    vec3 lit = colour * light;
    // Lights in their hands at night.
    lit += vGlow * night * colour * 2.2;
    gl_FragColor = vec4(lit, 1.0);
    #include <colorspace_fragment>
  }
`;

const SIGNS = [['GO QUAR!', 0], ['BIG DILL', 1], ['SMASH!', 2], ['TEA TIME', 3], ['FLIP IT', 0], ['DILL WITH IT', 1], ['GRANNY!', 2], ['ON THE BOIL', 3]];

export class Crowd {
  /** `share` how many of the seats are taken, `round` the stands they sit in, `boards` what those they hold up say, for whom. */
  constructor(THREE, { share = 0.97, round = ROUND, boards = SIGNS, fans = FANS } = {}) {
    this.fans = fans;
    this.THREE = THREE;
    this.group = new THREE.Group();
    this.group.name = 'crowd';
    this.uniforms = {
      time: { value: 0 }, hype: { value: 0.2 }, watch: { value: new THREE.Vector2() }, cheer: { value: [0, 0, 0, 0] }, wave: { value: -1 }, tall: { value: TALL },
      fans: { value: fans.map((hex) => new THREE.Color(hex)) }, night: { value: 0 },
      sun: { value: new THREE.Vector3(0.35, 0.85, 0.4).normalize() }, sunTint: { value: new THREE.Color(0.75, 0.72, 0.66) }, sky: { value: new THREE.Color(0.62, 0.62, 0.72) }, under: { value: new THREE.Color(0.3, 0.24, 0.24) },
    };
    this.seats(share, round);
    this.signs(boards);
  }

  seats(share, { sections, at: roundAt, rowsAt, rowPlace }) {
    const { THREE } = this;
    const random = seeded(2026);
    const seat = [], who = [], mood = [];
    this.held = [];
    for (let s = 0; s < sections; s += 1) {
      const own = Math.floor(s / 5) % 4;
      for (let row = 0; row < rowsAt(s); row += 1) {
        const { y, out } = rowPlace(row);
        const [a, b] = [roundAt(s, out), roundAt(s + 1, out)];
        // Not on the stairs.
        const from = s % 2 === 0 ? 0.2 : 0.02;
        const long = Math.hypot(a.x - b.x, a.z - b.z) * (0.98 - from);
        const many = Math.max(1, Math.floor(long / SEAT));
        for (let k = 0; k < many; k += 1) {
          if (random() > share) continue;
          const u = s + from + ((k + 0.5 + (random() - 0.5) * 0.22) / many) * (0.98 - from);
          const p = roundAt(u, out + (random() - 0.5) * 0.002);
          const fan = random() < 0.6 ? own : Math.floor(random() * 4);
          seat.push(p.x, y, p.z, Math.atan2(-p.nx, -p.nz));
          who.push(Math.floor(random() * 5), Math.floor(random() ** 1.4 * 8), random() < 0.52 ? 6 : Math.floor(random() * 6), Math.floor(random() * 4));
          mood.push(random(), fan, u / sections);
          if (row > 0 && random() < 0.055 && p.nz < 0.5) this.held.push({ x: p.x, y, z: p.z, turn: Math.atan2(-p.nx, -p.nz), fan });
        }
      }
    }
    // In no order, so that the first so many are spread over all the stands.
    for (let k = mood.length / 3 - 1; k > 0; k -= 1) { const j = Math.floor(random() * (k + 1)); for (const [list, n] of [[seat, 4], [who, 4], [mood, 3]]) for (let i = 0; i < n; i += 1) [list[k * n + i], list[j * n + i]] = [list[j * n + i], list[k * n + i]]; }
    const one = person();
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(one.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(one.normal, 3));
    geometry.setAttribute('part', new THREE.BufferAttribute(one.part, 1));
    geometry.setIndex(one.index);
    geometry.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(seat), 4));
    geometry.setAttribute('who', new THREE.InstancedBufferAttribute(new Float32Array(who), 4));
    geometry.setAttribute('mood', new THREE.InstancedBufferAttribute(new Float32Array(mood), 3));
    this.many = seat.length / 4;
    geometry.instanceCount = this.many;
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, toneMapped: false });
    this.people = new THREE.Mesh(geometry, this.material);
    this.people.frustumCulled = false;
    this.people.name = 'viewers';
    this.group.add(this.people);
  }

  /** The boards some of them hold up. */
  signs(boards) {
    const { THREE } = this;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const g = canvas.getContext('2d');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    boards.forEach(([text, fan], k) => {
      const [x, y] = [(k % 4) * 256, Math.floor(k / 4) * 128];
      const hex = `#${this.fans[fan].toString(16).padStart(6, '0')}`;
      const light = k >= 4;
      g.fillStyle = light ? '#fffdf6' : hex;
      g.fillRect(x, y, 256, 128);
      g.strokeStyle = light ? hex : '#ffffff';
      g.lineWidth = 10;
      g.strokeRect(x + 9, y + 9, 238, 110);
      let size = 64;
      do { g.font = `800 ${size}px ${FONT}`; size -= 3; } while (g.measureText(text).width > 214);
      g.fillStyle = light ? hex : '#ffffff';
      g.fillText(text, x + 128, y + 69);
    });
    this.signPicture = pictureTexture(THREE, canvas);
    this.signPicture.colorSpace = THREE.SRGBColorSpace;
    this.signPicture.anisotropy = 4;
    const geometry = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 0.5);
    geometry.setAttribute('position', plane.attributes.position);
    geometry.setAttribute('uv', plane.attributes.uv);
    geometry.setIndex(plane.index);
    const place = [], which = [];
    this.held.forEach(({ x, y, z, turn, fan }, k) => { place.push(x, y, z, turn); which.push(fan + (k % 2) * 4, fan, (k * 0.377) % 1); });
    geometry.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(place), 4));
    geometry.setAttribute('which', new THREE.InstancedBufferAttribute(new Float32Array(which), 3));
    geometry.instanceCount = this.held.length;
    const material = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, picture: { value: this.signPicture } }, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: /* glsl */ `
        attribute vec4 seat; attribute vec3 which;
        uniform float time; uniform float hype; uniform float cheer[4];
        varying vec2 at;
        void main() {
          float up = clamp(0.35 + hype * 0.6 + cheer[int(which.y + 0.5)], 0.0, 1.0);
          float sway = 0.16 * sin(time * 3.1 + which.z * 6.28) * (0.4 + up);
          vec2 p = position.xy * 0.031;
          p = mat2(cos(sway), sin(sway), -sin(sway), cos(sway)) * p;
          float y = 0.0215 + 0.0065 * up + 0.0018 * sin(time * 6.0 + which.z * 9.0) * up;
          vec3 q = vec3(p.x, y + p.y, 0.004);
          float c = cos(seat.w), s = sin(seat.w);
          q.xz = mat2(c, -s, s, c) * q.xz;
          at = (uv + vec2(mod(which.x, 4.0), 1.0 - floor(which.x / 4.0))) / vec2(4.0, 2.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(q + seat.xyz, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D picture; uniform vec3 sky; uniform vec3 sunTint; uniform float night;
        varying vec2 at;
        void main() {
          vec3 c = gl_FrontFacing ? texture2D(picture, at).rgb : vec3(0.78, 0.72, 0.62);
          gl_FragColor = vec4(c * (sky + sunTint * 0.55 + 0.3 * night), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const held = new THREE.Mesh(geometry, material);
    held.frustumCulled = false;
    held.name = 'signs';
    this.group.add(held);
  }

  /** One goes round. */
  startWave() { if (this.uniforms.wave.value < 0) this.uniforms.wave.value = 0; }

  /** The people of truck `id` are beside themselves. */
  delight(id, much = 0.8) { const { cheer } = this.uniforms; cheer.value[id] = Math.min(1, cheer.value[id] + much); }

  /** In every frame: `hype` how taken they all are, `watch` where everybody looks, `[x, z]`. */
  update(dt, { hype, watch }) {
    const u = this.uniforms;
    u.time.value = (u.time.value + dt) % 3600;
    u.hype.value += (hype - u.hype.value) * Math.min(1, dt * 3);
    const ease = Math.min(1, dt * 2.4);
    u.watch.value.x += (watch[0] - u.watch.value.x) * ease;
    u.watch.value.y += (watch[1] - u.watch.value.y) * ease;
    for (let k = 0; k < 4; k += 1) u.cheer.value[k] = Math.max(0, u.cheer.value[k] - dt * 0.42);
    if (u.wave.value >= 0) { u.wave.value += dt / 4.2; if (u.wave.value > 1.5) u.wave.value = -1; }
  }

  dispose() { this.group.traverse((one) => { if (one.isMesh) { one.geometry.dispose(); one.material.dispose(); } }); this.signPicture.dispose(); }
}
