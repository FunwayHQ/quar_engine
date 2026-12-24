/**
 * What happens in Bangerdome, as it is seen: rockets, mines, pickles and
 * corks, the net of knitting, the chain and its hook, steam and water, the
 * glove on its spring, what is spilt and burnt on the ground, smoke and fire,
 * words that jump up, and the lifters that carry the wrecks out. TestoRace's
 * effects are under it: dust, sparks, bits, flames, tyres' marks, parts torn
 * off. A page hands its Three.js in; places are the dome's own metres.
 *
 * `view` is what the bout has now, or what its tape had when it is shown
 * again: everything here is drawn from that and from the events.
 */
import { asLight, pictureTexture, seeded } from './quar-shared.js?v=66e4bd7ac0';
import { Effects } from './quar-testorace-effects.js?v=0d1151cc85';
import { FONT } from './quar-testorace-arena.js?v=a1a6c7a5b3';
import { matt, metal, packedAs } from './quar-testorace-bodies.js?v=3f004a88f0';
import { coil, ring, tube } from './quar-testorace-shapes.js?v=3ee6a8cb18';
import { HOIST_S, KINDS, SMALL, outside, smooth, turned } from './quar-bangerdome-bout.js?v=86260d01f4';
import { shotShapes } from './quar-bangerdome-props.js?v=a9ac7da1f6';
import { CRATER } from './quar-bangerdome-floor.js?v=855616b119';
import { lifter } from './quar-bangerdome-sets.js?v=e1d4562620';

const between = (a, b) => a + Math.random() * (b - a);
const light = (hex) => [16, 8, 0].map((shift) => { const s = ((hex >> shift) & 255) / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
const FALL = 0.7;

/** What each arena's wheels throw up. */
const THROWN = {
  heap: { dust: [0.6, 0.42, 0.3], clods: [0.34, 0.2, 0.12] }, deck: { dust: [0.62, 0.62, 0.66], clods: [0.3, 0.3, 0.33] },
  town: { dust: [0.7, 0.64, 0.58], clods: [0.4, 0.33, 0.28] }, volcano: { dust: [0.62, 0.5, 0.36], clods: [0.16, 0.11, 0.1] },
};
/** Where nitro burns out of each, left (its mirror image too), in its own metres as large as the real thing. */
const BURNERS = {
  quar: [[0.34, 1.62, -2.62], [0.62, 0.3, 1.5]], dill: [[0.42, 1.55, -2.62], [0.35, 1.25, 0.25]], granny: [[0.42, 1.5, -2.7], [1.5, 0.3, 0.75]], kettle: [[1.08, 1.44, -0.76], [1.6, 0.55, 0.12]],
  duke: [[0.62, 0.52, -3.0], [1.5, 1.2, 0.5]], tow: [[0.78, 0.62, -3.1], [0.2, 1.4, 1.4]], fire: [[0.8, 0.62, -3.7], [1.7, 0.45, 0.12]], plough: [[0.5, 1.1, -1.95], [0.6, 1.4, 0.25]], van: [[0.36, 0.5, -1.75], [0.3, 0.7, 1.6]],
};
/** Where a trick comes from: the kettle's mouth, the fire engine's cannon, the tow truck's jib, the mortar, the gun on a roof. */
const MOUNT = { spout: [0, 3.25, 2.24], cannon: [0, 3.15, 2.0], jib: [0, 2.75, -3.1], mortar: [0, 3.3, -0.8] };
/** What a broken thing goes to pieces as: colours, how many. */
const PIECES = {
  crate: [[0.42, 0.24, 0.11], [0.24, 0.12, 0.05]], stall: [[0.75, 0.05, 0.03], [0.9, 0.86, 0.78], [0.3, 0.15, 0.06]], table: [[0.02, 0.4, 0.38], [0.9, 0.86, 0.78], [0.85, 0.46, 0.05]], post: [[0.86, 0.06, 0.02], [0.92, 0.9, 0.86], [0.5, 0.52, 0.56]],
  fountain: [[0.6, 0.53, 0.4], [0.45, 0.39, 0.28]], tower: [[0.6, 0.53, 0.4], [0.45, 0.39, 0.28], [0.06, 0.32, 0.23]], lamp: [[1.6, 1.1, 0.5], [0.05, 0.08, 0.08]],
};
const FRUIT = [[1, 0.26, 0.01], [0.7, 0.03, 0.03], [0.17, 0.48, 0.05], [0.9, 0.62, 0.05]];
const BLAST = [[1.9, 0.75, 0.16], [1.8, 1.25, 0.45], [1.7, 0.35, 0.06]];

/** The words that jump up, and what they are painted in. */
const WORDS = [['CRUNCH!', '#ffd23a', '#d8261c'], ['BANG!', '#ffffff', '#f0441f'], ['BOOM!', '#ffd23a', '#7a1fb0'], ['POW!', '#ffffff', '#d8263e'], ['SPLAT!', '#f2ffd8', '#3f8a1e'], ['POP!', '#fff7e0', '#b07a1c'], ['KNITTED!', '#ffffff', '#e0488c'], ['HOOKED!', '#ffffff', '#0b8c92'], ['OUT!', '#ffffff', '#15101a'], ['TIMBER!', '#ffe9c0', '#7d4a1e'], ['SPLASH!', '#ffffff', '#1f78c8'], ['OUCH!', '#ffffff', '#e0592a']];
const WORD = Object.fromEntries(WORDS.map(([word], k) => [word.toLowerCase().replace('!', ''), k]));

/** Flat things on the ground, bent to it: puddles, burns, rings that run out. What each kind is in the shader. */
const FLAT = { oil: 0, vinegar: 1, water: 2, foam: 3, wave: 4, magnet: 5, whirl: 6, burn: 7, mark: 8 };
const FLATS = 64;

export class Havoc extends Effects {
  /** `cars` the vehicles (`Cars`), `dome` the dome they are in. */
  constructor(THREE, { cars, dome, lite = false }) {
    super(THREE, {
      trucks: { trucks: KINDS.map(({ id }) => cars.own[id]) }, lite, wheels: KINDS.length * 6, within: outside, most: lite ? [260, 420, 170, 48] : [620, 900, 380, 64],
      jets: [[-0.34, -0.33], [-0.15, -0.365], [0.15, -0.365], [0.34, -0.33]],
    });
    this.cars = cars;
    this.dome = dome;
    const solid = (piece, count, name) => { const mesh = dome.many(piece, count, name, { cast: true, into: this.group }); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); return mesh; };
    this.solids = Object.fromEntries(Object.entries(shotShapes()).map(([name, piece]) => [name, solid(piece, { rocket: 12, pickle: 12, cork: 3, mine: 16, glove: 4, hook: 2 }[name], `flying ${name}`)]));
    const CHROME = metal(0xd9dbe4, 0.18);
    this.solids.spring = solid(packedAs([[coil(0.0042, 0.0008, { turns: 9, each: 9, sides: 4 }), CHROME]]), 4, 'springs');
    this.solids.link = solid(packedAs([[ring(0.0019, 0.0006, { sides: 8, tubes: 4 }), CHROME]]), 60, 'links');
    this.solids.lifter = solid(packedAs(lifter()), 6, 'lifters');
    this.solids.rope = solid(packedAs([[tube([[0, 0, 0], [0, 1, 0]], 0.0007, { sides: 5, ends: false }), matt(0x20212a)]]), 6, 'ropes');
    this.knitting();
    this.flat();
    this.shields();
    this.called();
    this.bars();
    /** Burns on the ground, words in the air, shots from the gun. */
    Object.assign(this, { burns: [], words: [], tracers: [], time: 0 });
    this.w = { m: new THREE.Matrix4(), n: new THREE.Matrix4(), q: new THREE.Quaternion(), r: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), on: new THREE.Vector3(0, 0, 1) };
  }

  use(ground) {
    super.use(ground, THROWN[ground.id]);
    this.flats.material.uniforms.grid = this.dome.floor.brush.uniforms.grid;
  }

  rest() {
    super.rest();
    for (const list of [this.burns, this.words, this.tracers]) if (list) list.length = 0;
  }

  // -------------------------------------------------------------- what is made for it

  /** Granny's knitting: a net that flies, and one drawn over whoever it caught. */
  knitting() {
    const { THREE } = this;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const g = canvas.getContext('2d');
    // Stitches in rows, a stripe of another wool now and then, holes between.
    for (let j = 0; j < 8; j += 1) for (let i = 0; i < 8; i += 1) {
      const [x, y] = [i * 32 + 16, j * 32 + 16];
      for (const s of [-1, 1]) {
        g.save(); g.translate(x + s * 7, y); g.rotate(s * 0.5);
        g.fillStyle = j % 4 === 3 ? '#fff4e6' : '#ff6fae'; g.beginPath(); g.ellipse(0, 0, 6.6, 15.5, 0, 0, 7); g.fill();
        g.strokeStyle = j % 4 === 3 ? '#d9c4b0' : '#c43c7c'; g.lineWidth = 1.6; g.stroke(); g.restore();
      }
    }
    const picture = pictureTexture(THREE, canvas);
    Object.assign(picture, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    picture.repeat.set(9, 4);
    const geometry = new THREE.SphereGeometry(1, 20, 9, 0, Math.PI * 2, 0, Math.PI * 0.56);
    this.nets = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ map: picture, alphaTest: 0.5, side: THREE.DoubleSide }), 12);
    this.nets.name = 'nets';
    this.nets.frustumCulled = false;
    this.nets.count = 0;
    this.group.add(this.nets);
    this.wool = picture;
  }

  /** What lies on the ground and what runs over it. */
  flat() {
    const { THREE } = this;
    const plane = new THREE.PlaneGeometry(2, 2, 10, 10).rotateX(-Math.PI / 2);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', plane.attributes.position);
    geometry.setIndex(plane.index);
    const list = (name) => { const one = new THREE.InstancedBufferAttribute(new Float32Array(FLATS * 4), 4).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(name, one); return one; };
    [this.flatAt, this.flatHow] = [list('place'), list('how')];
    const { grid, field, many } = this.dome.floor.brush.uniforms;
    this.flats = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { grid, field, many, time: { value: 0 }, night: { value: 0 } }, toneMapped: false,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `
        uniform sampler2D grid; uniform vec4 field; uniform vec2 many;
        attribute vec4 place; // where, how wide, what it is
        attribute vec4 how;   // how far on (0 to 1), its own number, how strong, how high it lies at least
        varying vec2 at; varying vec4 vHow; varying float vKind;
        void main() {
          at = position.xz; vHow = how; vKind = place.w;
          vec2 p = place.xy + position.xz * place.z;
          float high = texture2D(grid, ((p - field.xy) / field.zw * (many - 1.0) + 0.5) / many).r * 0.1;
          gl_Position = how.z > 0.0 ? projectionMatrix * modelViewMatrix * vec4(p.x, max(high, how.w) + 0.0013, p.y, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float time; uniform float night;
        varying vec2 at; varying vec4 vHow; varying float vKind;
        float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float rolling(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() {
          float r = length(at), turn = atan(at.y, at.x), age = vHow.x, own = vHow.y * 40.0;
          vec3 c = vec3(0.0); float a = 0.0;
          float lit = 1.0 - 0.6 * night;
          if (vKind < 3.5) {
            // A puddle: its edge its own, a light from above in it.
            float edge = 0.8 + 0.09 * sin(turn * 3.0 + own) + 0.06 * sin(turn * 5.0 + own * 2.3) + 0.03 * sin(turn * 9.0 + own * 3.1);
            float in1 = 1.0 - smoothstep(edge - 0.07, edge, r / min(1.0, 0.35 + age * 9.0));
            float shine = smoothstep(0.62, 0.72, rolling(at * 3.0 + own + 0.15 * sin(time + own))) ;
            float rim = smoothstep(edge - 0.2, edge - 0.06, r) * in1;
            if (vKind < 0.5) { vec3 film = 0.5 + 0.5 * cos(6.283 * (r * 1.7 + rolling(at * 2.0 + own) + vec3(0.0, 0.33, 0.67))); c = mix(vec3(0.02, 0.018, 0.028), film * 0.32, 0.35 * smoothstep(0.35, 0.75, rolling(at * 2.6 + own + 5.0))) + 0.5 * shine; a = 0.93; }
            else if (vKind < 1.5) { c = mix(vec3(0.3, 0.5, 0.08), vec3(0.55, 0.75, 0.2), rolling(at * 5.0 + own)) + 0.35 * shine + 0.2 * rim; a = 0.72; }
            else if (vKind < 2.5) { c = mix(vec3(0.1, 0.3, 0.42), vec3(0.45, 0.72, 0.85), 0.35 + 0.65 * shine) + 0.35 * rim; a = 0.5 + 0.25 * shine; }
            else { vec2 cell = at * 9.0; float bubbles = 1.0 - smoothstep(0.2, 0.55, length(fract(cell) - 0.5 + 0.2 * (speck(floor(cell) + own) - 0.5))); c = mix(vec3(0.85, 0.8, 0.66), vec3(1.0, 0.98, 0.9), bubbles); a = 0.9; edge = 0.9; }
            c *= lit;
            a *= in1 * vHow.z;
            c *= a;
          } else if (vKind < 4.5) {
            // A ring that runs out.
            float ring = exp(-pow((r - age) / 0.07, 2.0)) + 0.35 * exp(-pow((r - age * 0.75) / 0.12, 2.0));
            c = vec3(0.8, 0.46, 0.2) * ring * (1.0 - age) * (1.0 - 0.45 * night) * vHow.z * step(r, 1.0);
          } else if (vKind < 5.5) {
            // Rings drawn in.
            float k = fract(r * 3.0 + time * 2.2);
            float ring = smoothstep(0.0, 0.25, k) * smoothstep(0.55, 0.3, k) * (1.0 - smoothstep(0.75, 1.0, r)) * smoothstep(0.1, 0.3, r);
            c = mix(vec3(1.5, 0.15, 0.12), vec3(0.2, 0.45, 1.6), step(0.0, sin(turn + time * 1.5))) * ring * 0.6 * vHow.z;
          } else if (vKind < 6.5) {
            float arms = smoothstep(0.55, 1.0, sin(turn * 3.0 - r * 7.0 + time * 22.0)) * smoothstep(1.0, 0.75, r) * smoothstep(0.3, 0.55, r);
            c = vec3(1.1, 1.2, 1.3) * arms * 0.75 * vHow.z;
          } else if (vKind < 7.5) {
            float edge = 0.75 + 0.2 * rolling(vec2(turn * 2.5, own)) ;
            float soot = (1.0 - smoothstep(0.1, edge, r)) * (0.75 + 0.25 * rolling(at * 9.0 + own));
            float hot = (1.0 - smoothstep(0.0, 0.14, age)) * smoothstep(0.62, 0.8, rolling(at * 7.0 + own));
            a = 0.8 * soot * vHow.z;
            c = vec3(0.012, 0.01, 0.01) * a + vec3(1.8, 0.5, 0.08) * hot * soot;
          } else {
            // Where something will come down.
            float ring = exp(-pow((r - 0.82) / 0.05, 2.0)) * step(0.0, sin(turn * 8.0 + time * 5.0)) + (1.0 - smoothstep(0.0, 0.03, min(abs(at.x), abs(at.y)))) * step(r, 0.34);
            c = vec3(1.7, 0.35, 0.12) * ring * vHow.z;
          }
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.flats.frustumCulled = false;
    this.flats.renderOrder = 2;
    this.flats.name = 'puddles';
    this.group.add(this.flats);
  }

  /** The light round whoever was just put down. */
  shields() {
    const { THREE } = this;
    this.bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 12), asLight(THREE, new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } }, toneMapped: false,
      vertexShader: 'varying vec3 n; varying vec3 v; varying float y; void main() { vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal); v = normalize(-p.xyz); y = position.y; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform float time; varying vec3 n; varying vec3 v; varying float y; void main() { float rim = pow(1.0 - abs(dot(normalize(n), normalize(v))), 2.5); float run = 0.5 + 0.5 * sin(y * 14.0 - time * 9.0); gl_FragColor = vec4(vec3(0.25, 0.9, 1.3) * (rim * 0.9 + 0.07 * run), 1.0); \n#include <colorspace_fragment>\n}',
    })), 8);
    this.bubbles.name = 'shields';
    this.bubbles.frustumCulled = false;
    this.bubbles.renderOrder = 6;
    this.bubbles.count = 0;
    this.group.add(this.bubbles);
  }

  /** Words over a hard knock, as in a comic. */
  called() {
    const { THREE } = this;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [1024, 768];
    const g = canvas.getContext('2d'), random = seeded(4);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    WORDS.forEach(([word, fill, back], k) => {
      const [x, y] = [(k % 4) * 256 + 128, Math.floor(k / 4) * 256 + 128];
      // A burst behind it.
      g.beginPath();
      for (let i = 0; i < 28; i += 1) { const a = (i / 28) * Math.PI * 2, r = i % 2 ? 0.66 + random() * 0.08 : 0.93 + random() * 0.07; g.lineTo(x + Math.cos(a) * 122 * r, y + Math.sin(a) * 92 * r); }
      g.closePath();
      g.fillStyle = back; g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 7; g.stroke();
      g.save(); g.translate(x, y + 4); g.rotate(-0.09);
      let size = 72;
      do { g.font = `800 ${size}px ${FONT}`; size -= 2; } while (g.measureText(word).width > 172);
      g.strokeStyle = '#15101a'; g.lineWidth = 11; g.strokeText(word, 0, 0);
      g.fillStyle = fill; g.fillText(word, 0, 0); g.restore();
    });
    const picture = pictureTexture(THREE, canvas);
    Object.assign(picture, { colorSpace: THREE.SRGBColorSpace, anisotropy: 4 });
    const geometry = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(1, 1);
    for (const name of ['position', 'uv']) geometry.setAttribute(name, plane.attributes[name]);
    geometry.setIndex(plane.index);
    this.wordAt = new THREE.InstancedBufferAttribute(new Float32Array(8 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.wordHow = new THREE.InstancedBufferAttribute(new Float32Array(8 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('place', this.wordAt);
    geometry.setAttribute('how', this.wordHow);
    this.called1 = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { picture: { value: picture } }, transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
      vertexShader: /* glsl */ `
        attribute vec4 place; attribute vec3 how; varying vec2 at; varying float shown;
        void main() {
          at = (vec2(mod(how.x, 4.0), 2.0 - floor(how.x / 4.0)) + uv) / vec2(4.0, 3.0); shown = how.y;
          vec4 p = modelViewMatrix * vec4(place.xyz, 1.0);
          float grown = length(modelViewMatrix[0].xyz), c = cos(how.z), s = sin(how.z);
          p.xy += mat2(c, s, -s, c) * position.xy * place.w * grown;
          gl_Position = how.y > 0.0 ? projectionMatrix * p : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: 'uniform sampler2D picture; varying vec2 at; varying float shown; void main() { vec4 c = texture2D(picture, at); gl_FragColor = vec4(c.rgb, c.a * shown); \n#include <colorspace_fragment>\n}',
    }));
    this.called1.frustumCulled = false;
    this.called1.renderOrder = 14;
    this.called1.name = 'words';
    this.group.add(this.called1);
    this.comic = picture;
  }

  /** How everybody is: a small bar over each. */
  bars() {
    const { THREE } = this;
    const geometry = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(1, 1);
    for (const name of ['position', 'uv']) geometry.setAttribute(name, plane.attributes[name]);
    geometry.setIndex(plane.index);
    this.barAt = new THREE.InstancedBufferAttribute(new Float32Array(8 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.barTint = new THREE.InstancedBufferAttribute(new Float32Array(8 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('place', this.barAt);
    geometry.setAttribute('tint', this.barTint);
    this.bar = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: /* glsl */ `
        attribute vec4 place; attribute vec4 tint; varying vec2 at; varying vec4 vTint; varying float left;
        void main() {
          at = uv; vTint = tint; left = place.w;
          vec4 p = modelViewMatrix * vec4(place.xyz, 1.0);
          p.xy += position.xy * vec2(0.036, 0.0066) * mix(1.0, 1.25, tint.w) * length(modelViewMatrix[0].xyz);
          gl_Position = left >= 0.0 ? projectionMatrix * p : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 at; varying vec4 vTint; varying float left;
        void main() {
          vec2 p = (at - 0.5) * vec2(5.45, 1.0);
          float box = length(max(abs(p) - vec2(2.3, 0.08), 0.0)) - 0.36;
          float soft = fwidth(p.y);
          if (box > soft) discard;
          float in1 = 1.0 - smoothstep(-0.12 - soft, -0.12, box);
          float full = step(at.x, 0.035 + 0.93 * left);
          vec3 c = mix(vec3(0.05, 0.04, 0.07), mix(vTint.rgb, vec3(1.0, 0.1, 0.05), step(left, 0.28) * 0.85), in1 * full);
          gl_FragColor = vec4(c, 0.92 * (1.0 - smoothstep(-soft, soft, box)));
          #include <colorspace_fragment>
        }`,
    }));
    this.bar.frustumCulled = false;
    this.bar.renderOrder = 12;
    this.bar.name = 'bars';
    this.group.add(this.bar);
  }

  // -------------------------------------------------------------- what happened

  /** A word jumps up at a place. */
  say(word, [x, y, z], size = 0.06) {
    if (this.words.length >= 5) this.words.shift();
    this.words.push({ k: WORD[word], x, y: y + 0.036 + size * 0.2, z, size: size * 0.68, for: 0, turn: between(-0.2, 0.2) });
  }

  sparks(at, many, colours, fast, size, lasts, more = {}) {
    const floor = this.course.heightAt(at[0], at[2]) + 0.002;
    for (let k = 0; k < (this.lite ? many * 0.6 : many); k += 1) { const a = Math.random() * 6.283, v = fast * between(0.3, 1); this.lights.emit(at[0], at[1], at[2], Math.cos(a) * v, fast * between(0.15, 1), Math.sin(a) * v, colours[k % colours.length], size, lasts * between(0.6, 1), { fall: FALL, floor, ...more }); }
  }

  puffs(at, many, colour, fast, size, { alpha = 0.55, up = 0.05, lasts = 0.9, grow = 2.4, round = 0.012, fall = 0 } = {}) {
    for (let k = 0; k < (this.lite ? many * 0.6 : many); k += 1) { const a = Math.random() * 6.283, v = fast * between(0.4, 1); this.dust.emit(at[0] + Math.cos(a) * round, at[1], at[2] + Math.sin(a) * round, Math.cos(a) * v, up * between(0.3, 1.3), Math.sin(a) * v, colour.map((c) => c * between(0.85, 1.1)), size * between(0.7, 1.2), lasts * between(0.6, 1.1), { grow: size * grow, alpha, drag: 2.6, fall }); }
  }

  pieces(at, many, colours, fast, size, { flat = 0.4, lasts = 2.2 } = {}) {
    const floor = (x, z) => this.course.heightAt(x, z);
    for (let k = 0; k < (this.lite ? many * 0.5 : many); k += 1) this.bits.throw(at[0], at[1], at[2], between(-fast, fast), between(fast * 0.4, fast * 1.5), between(-fast, fast), colours[k % colours.length], size * between(0.6, 1.4), lasts * between(0.6, 1.2), { flat, floor });
  }

  /** Something goes off: light, fire, smoke, a ring, a burn on the ground. */
  boom(at, big = 1, word = null) {
    const low = this.course.heightAt(at[0], at[2]);
    this.lights.emit(at[0], at[1] + 0.012, at[2], 0, 0, 0, [1.1, 0.8, 0.4], 0.13 * big, 0.1);
    this.lights.emit(at[0], at[1] + 0.012, at[2], 0, 0.02, 0, [0.8, 0.3, 0.07], 0.1 * big, 0.28);
    for (let k = 0; k < (this.lite ? 9 : 18) * big; k += 1) { const a = Math.random() * 6.283, v = between(0.04, 0.2) * big; this.lights.emit(at[0], at[1] + 0.006, at[2], Math.cos(a) * v, between(0.04, 0.22) * big, Math.sin(a) * v, BLAST[k % 3].map((c) => c * 0.5), between(0.016, 0.03) * big, between(0.22, 0.5), { drag: 4, flicker: true }); }
    this.sparks([at[0], at[1] + 0.008, at[2]], 22 * big, [[1.8, 1.1, 0.4], [1.7, 0.6, 0.12]], 0.42 * big, 0.0048, 0.7);
    this.puffs([at[0], at[1] + 0.012, at[2]], 10 * big, [0.13, 0.12, 0.13], 0.12 * big, 0.022 * big, { up: 0.13, lasts: 1.5, alpha: 0.6 });
    this.pieces([at[0], at[1] + 0.006, at[2]], 9 * big, [this.cloddy, [0.05, 0.05, 0.06]], 0.3 * big, 0.0034, { flat: 0.8 });
    this.flares.push({ p: [at[0], at[1] + 0.02, at[2]], for: 0, lasts: 0.28, power: big });
    this.rings.push({ x: at[0], z: at[2], y: Math.min(at[1], low), for: 0, lasts: 0.42, r: 0.09 * big });
    if (at[1] - low < 0.03) this.scorch(at[0], at[2], 0.034 * big);
    if (word) this.say(word, at, 0.075 * Math.min(1.3, big));
  }

  scorch(x, z, r) { if (this.burns.length >= 14) this.burns.shift(); this.burns.push({ x, z, r, for: 0, own: Math.random() }); }

  /** `view` as it was when it happened: whose is whose. */
  react(events, view) {
    this.flares ??= [];
    this.rings ??= [];
    const by = (id) => (id === null || id === undefined ? null : view.cars.find((car) => car.id === id) ?? null);
    for (const event of events) {
      const { type, at } = event;
      const car = by(event.id), own = car ? light(car.kind.colour) : [0.6, 0.6, 0.65];
      if (type === 'bang') {
        const { strength } = event;
        const other = by(event.other);
        this.sparks(at, Math.min(26, 5 + strength * 60), [[1.8, 1.15, 0.45], [1.6, 1.4, 1]], 0.34, 0.0044, 0.45);
        if (strength > 0.12) this.pieces(at, Math.min(14, 3 + strength * 26), [own, other ? light(other.kind.colour) : own, [0.5, 0.62, 0.7], [0.03, 0.03, 0.04]], 0.2 + strength * 0.4, 0.003);
        if (strength > 0.16) this.puffs(at, 5, this.dusty, 0.14, 0.016, { alpha: 0.35 });
        if (strength > 0.34) this.say(strength > 0.46 ? 'crunch' : 'bang', at, 0.052 + 0.03 * Math.min(1, strength));
      } else if (type === 'wall') this.sparks(at, Math.min(14, 4 + event.strength * 40), [[1.7, 1.1, 0.45]], 0.28, 0.004, 0.4);
      else if (type === 'crush') { this.sparks(at, 10, [[1.6, 1, 0.4]], 0.3, 0.0044, 0.5); this.pieces(at, 12, [[0.5, 0.75, 0.9], [0.04, 0.04, 0.05]], 0.26, 0.0026); this.puffs(at, 4, this.dusty, 0.16, 0.016, { alpha: 0.35 }); }
      else if (type === 'panel' && car) { this.fling(car, event.panel); this.sparks(at, 8, [[1.7, 1.1, 0.45]], 0.3, 0.004, 0.45); }
      else if (type === 'burst') this.bursts(event, by);
      else if (type === 'out') {
        this.boom([at[0], at[1], at[2]], 1.5);
        this.say('out', [at[0], at[1] + 0.012, at[2]], 0.09);
        if (car) { this.pieces([at[0], at[1] + 0.01, at[2]], 22, [own, own, [0.06, 0.06, 0.07]], 0.42, 0.0042); }
        this.flash(0.8);
      } else if (type === 'find') this.sparks([at[0], at[1] + 0.02, at[2]], 18, event.what === 'nitro' ? [[0.2, 1.5, 1.3], [0.7, 1.6, 1.5]] : event.what === 'repair' ? [[1.6, 1.2, 0.35], [1.6, 1.5, 1]] : [[1.7, 0.6, 0.25], [1.6, 1.3, 0.9]], 0.2, 0.0055, 0.6, { fall: -0.1, drag: 3 });
      else if (type === 'smashed') this.breaks(event);
      else if (type === 'knocked') { if (event.strength > 0.08) this.puffs(at, 2, this.dusty, 0.1, 0.012, { alpha: 0.3 }); }
      else if (type === 'fallen') {
        const [wx, wz] = event.way, tall = event.what === 'tower' ? 0.165 : 0.058;
        const many = event.what === 'tower' ? 12 : 3;
        for (let k = 0; k < many; k += 1) { const t = ((k + 0.5) / many) * tall, p = [at[0] + wx * t, at[1] + 0.006, at[2] + wz * t]; this.puffs(p, event.what === 'tower' ? 5 : 1, [0.72, 0.66, 0.56], 0.16, 0.022, { alpha: 0.55, lasts: 1.5 }); if (event.what === 'tower') this.pieces([p[0], p[1] + 0.01, p[2]], 8, PIECES.tower, 0.24, 0.0062, { flat: 0.8, lasts: 5 }); }
        if (event.what === 'lamp') this.sparks([at[0] + wx * tall, at[1] + 0.006, at[2] + wz * tall], 12, [PIECES.lamp[0]], 0.24, 0.0044, 0.5);
        if (event.what === 'tower') { this.say('timber', [at[0] + wx * 0.08, at[1] + 0.03, at[2] + wz * 0.08], 0.11); this.flash(1.4); }
      } else if (type === 'lands') { this.puffs([at[0], this.course.heightAt(at[0], at[2]) + 0.006, at[2]], 8, this.dusty, 0.2, 0.018); this.rings.push({ x: at[0], z: at[2], y: -1, for: 0, lasts: 0.4, r: 0.06 }); }
      else if (type === 'dropped') { this.puffs(at, 6, this.dusty, 0.18, 0.018); this.say('bang', at, 0.06); }
      else if (type === 'grabbed') { this.sparks([at[0], at[1] + 0.02, at[2]], 14, [[1.4, 1.5, 1.8]], 0.2, 0.0044, 0.4); }
      else if (type === 'fell') { this.puffs(at, 8, this.dusty, 0.2, 0.02); this.sparks(at, 14, [[1.7, 1.1, 0.45]], 0.3, 0.0044, 0.5); this.say('ouch', at, 0.07); }
      else if (type === 'lava') { this.sparks(at, 16, [[1.9, 0.7, 0.12], [1.9, 1.3, 0.4]], 0.3, 0.0062, 0.7); this.puffs(at, 3, [0.2, 0.17, 0.17], 0.06, 0.018, { up: 0.16 }); }
      else if (type === 'sinks') { this.sparks(at, 12, [[1.9, 0.7, 0.12]], 0.22, 0.006, 0.7); this.puffs(at, 4, [0.2, 0.17, 0.17], 0.05, 0.02, { up: 0.14 }); }
      else if (type === 'tangled') this.say('knitted', at, 0.075);
      else if (type === 'hooked') this.say('hooked', at, 0.07);
      else if (type === 'shot') this.tracers.push({ from: event.from, to: event.to, for: 0 });
      else if (type === 'use' || type === 'trick') this.begins(event, car);
      else if (type === 'go') { this.fire(0.9); this.flash(0.8); }
      else if (type === 'twice') this.fire(0.6);
      else if (type === 'won') {
        this.fire(1.8);
        this.flash(3);
        for (let k = 0; k < (this.lite ? 6 : 11); k += 1) this.rockets.push({ wait: 0.2 + k * 0.38, x: between(-0.42, 0.42), z: between(-0.46, -0.3), y: 0.1, vy: 0, colour: [[0.56, 0.29, 1], [1, 0.82, 0.29], [1, 0.35, 0.48], [0.2, 0.88, 0.82]][k % 4], fuse: between(0.65, 0.95) });
        for (const x of [-0.25, 0, 0.25]) this.party([x, 0.32, -0.08], this.lite ? 14 : 34);
      }
    }
  }

  /** Something thrown, laid or blown arrives. */
  bursts({ how, at, reach }, by) {
    void by;
    if (how === 'rocket') this.boom(at, 1, 'boom');
    else if (how === 'mine') this.boom(at, 1.15, 'boom');
    else if (how === 'pickle') {
      this.sparks([at[0], at[1] + 0.008, at[2]], 14, [[0.7, 1.4, 0.2], [1.2, 1.7, 0.6]], 0.3, 0.0055, 0.6);
      this.pieces([at[0], at[1] + 0.006, at[2]], 13, [[0.12, 0.33, 0.03], [0.4, 0.6, 0.12]], 0.28, 0.0044, { flat: 0.6 });
      this.puffs([at[0], at[1] + 0.008, at[2]], 7, [0.6, 0.78, 0.3], 0.15, 0.018, { alpha: 0.5 });
      this.rings.push({ x: at[0], z: at[2], y: -1, for: 0, lasts: 0.35, r: 0.07 });
      this.say('splat', at, 0.062);
    } else if (how === 'firework') {
      const tint = [[1.2, 0.6, 1.9], [1.9, 1.4, 0.5], [1.9, 0.6, 0.9], [0.4, 1.7, 1.6]][Math.floor(Math.random() * 4)];
      this.lights.emit(...at, 0, 0, 0, [1.6, 1.5, 1.7], 0.08, 0.14);
      const many = this.lite ? 16 : 30;
      for (let k = 0; k < many; k += 1) { const h = 1 - (2 * (k + 0.5)) / many, a = k * 2.39996, r = Math.sqrt(1 - h * h), fast = 0.24 * between(0.85, 1.05); this.lights.emit(...at, Math.cos(a) * r * fast, h * fast + 0.03, Math.sin(a) * r * fast, tint, 0.0075, between(0.4, 0.8), { fall: 0.24, drag: 2.4, flicker: k % 3 === 0 }); }
    } else if (how === 'bounce') {
      const floor = this.course.heightAt(at[0], at[2]);
      this.rings.push({ x: at[0], z: at[2], y: -1, for: 0, lasts: 0.55, r: reach * 1.15 }, { x: at[0], z: at[2], y: -1, for: -0.09, lasts: 0.55, r: reach });
      for (let k = 0; k < (this.lite ? 14 : 28); k += 1) { const a = (k / 28) * 6.283, v = between(0.3, 0.5); this.dust.emit(at[0] + Math.cos(a) * 0.03, floor + 0.006, at[2] + Math.sin(a) * 0.03, Math.cos(a) * v, between(0.02, 0.09), Math.sin(a) * v, this.dusty, 0.018, between(0.5, 0.9), { grow: 0.034, alpha: 0.55, drag: 3 }); }
      this.say('boom', at, 0.075);
    } else if (how === 'glove') { this.lights.emit(...at, 0, 0, 0, [2, 1.6, 1], 0.09, 0.12); this.sparks(at, 14, [[1.9, 1.3, 0.5]], 0.34, 0.005, 0.4); this.say('pow', at, 0.08); }
    else if (how === 'cork') { this.sparks(at, 10, [[1.7, 1.4, 0.7]], 0.24, 0.0045, 0.4); this.puffs(at, 4, [0.95, 0.9, 0.74], 0.1, 0.012, { alpha: 0.6 }); if (reach > 0.025) this.say('pow', at, 0.07); }
  }

  /** A weapon or a trick is let off. */
  begins({ what, at }, car) {
    if (!car) return;
    const f = turned(car.q, [1, 0, 0]);
    const nose = [at[0] + f[0] * 0.04, at[1] + 0.008, at[2] + f[2] * 0.04], tail = [at[0] - f[0] * 0.04, at[1], at[2] - f[2] * 0.04];
    if (what === 'rockets') { this.puffs(tail, 6, [0.8, 0.78, 0.78], 0.1, 0.012, { alpha: 0.6 }); this.lights.emit(...nose, 0, 0, 0, [1.9, 1.1, 0.4], 0.05, 0.12); }
    else if (what === 'fireworks') { this.sparks([at[0], at[1] + 0.03, at[2]], 26, [[1.2, 0.6, 1.9], [1.9, 1.4, 0.5], [1.9, 0.6, 0.9]], 0.36, 0.0055, 0.6); this.puffs([at[0], at[1] + 0.02, at[2]], 6, [0.8, 0.78, 0.8], 0.1, 0.014); }
    else if (what === 'cork') { this.say('pop', nose, 0.062); for (let k = 0; k < 22; k += 1) this.lights.emit(...nose, f[0] * between(0.1, 0.5) + between(-0.09, 0.09), between(0.05, 0.3), f[2] * between(0.1, 0.5) + between(-0.09, 0.09), [1.5, 1.3, 0.8], 0.0042, between(0.3, 0.7), { fall: FALL }); }
    else if (what === 'bounce') this.puffs([at[0], at[1] - 0.015, at[2]], 8, this.dusty, 0.2, 0.018);
    else if (what === 'magnet') this.rings.push({ x: at[0], z: at[2], y: -1, for: 0, lasts: 0.4, r: 0.1 });
  }

  /** A thing goes to pieces. */
  breaks({ what, at }) {
    const p = [at[0], at[1] + 0.012, at[2]];
    const wide = { fountain: 26, stall: 22, table: 14, post: 9, crate: 15 }[what] ?? 10;
    this.pieces(p, wide, PIECES[what] ?? PIECES.crate, 0.3, what === 'fountain' ? 0.0072 : 0.0052, { flat: what === 'fountain' ? 0.8 : 0.22, lasts: 3.4 });
    if (what === 'stall') this.pieces(p, 18, FRUIT, 0.26, 0.0032, { flat: 1, lasts: 4 });
    this.puffs(p, what === 'fountain' ? 10 : 4, [0.72, 0.66, 0.56], 0.15, 0.018, { alpha: 0.45 });
    if (what === 'fountain') this.say('splash', p, 0.1);
  }

  // -------------------------------------------------------------- in every frame

  /** `renderer` and `floor` leave them out and no marks are drawn. `bars` whether everybody's bar is shown. */
  update(dt, { view, renderer = null, floor = null, beams = [], rows = null, night = 0, bars = true }) {
    const { dust, lights, bits, tongues } = this;
    this.flares ??= [];
    this.rings ??= [];
    this.time = (this.time + dt) % 3600;
    if (dt > 0) {
      this.rolls(view, renderer, floor, dt);
      this.smokes(view, dt);
      this.trails(view, dt);
      this.places(view, dt);
      this.fly(dt);
      this.launch(dt);
      this.cameras(dt, rows);
    }
    dust.uniforms.lit.value = 1 - 0.62 * night;
    dust.update(dt);
    lights.update(dt);
    bits.update(dt);
    tongues.begin();
    this.flames(view, dt);
    this.shine(dt, beams);
    tongues.done(dt);
    this.solid(view, dt);
    this.lies(view, dt, night);
    this.over(view, dt, bars);
  }

  /** A vehicle's own drawing, and a place on it in the dome's metres. */
  on(car, place) { return this.inArena(this.trucks.trucks[car.id], place); }

  /** Nitro out of the back, fire out of what is broken, the gun's shots, the light of what went off. */
  flames(view, dt) {
    const { tongues } = this;
    this.lit ??= {};
    for (const car of view.cars) {
      if (car.mode === 'gone') continue;
      const lit = (this.lit[car.id] = Math.max(0, Math.min(1, (this.lit[car.id] ?? 0) + (car.burning ? 9 : -6) * dt)));
      if (lit > 0.01) {
        const [at, tint] = BURNERS[car.kind.id];
        for (const s of [1, -1]) {
          const from = this.on(car, [at[0] * s, at[1], at[2]]), to = this.on(car, [at[0] * s * 1.05, at[1] + 0.12, at[2] - 1]);
          const long = (0.028 + 0.012 * Math.random()) / Math.hypot(...to.map((v, k) => v - from[k]));
          tongues.add(from, to.map((v, k) => (v - from[k]) * long), lit * 1.15, 0.0046, 0.0076, tint);
        }
      }
      // On fire: out of the bonnet, or all over.
      const fire = car.out !== null ? (car.mode === 'hoisted' ? 0.5 : 1) : smooth(0.72, 0.95, car.harm) * 0.75;
      if (fire > 0.02) for (let k = 0; k < (car.out !== null ? 3 : 1); k += 1) {
        const from = this.on(car, [[0, car.kind.high * 0.62, car.kind.long * 0.3], [0.5, car.kind.high * 0.7, -0.4], [-0.5, car.kind.high * 0.55, -1.2]][k]);
        tongues.add(from, [Math.sin(this.time * 7 + k * 2) * 0.004, (0.03 + 0.012 * Math.random()) * (0.5 + 0.5 * fire), Math.cos(this.time * 6 + k) * 0.004], fire, 0.0085, 0.011, [1.7, 0.6, 0.12]);
      }
    }
    for (const one of view.shots) if (one.type === 'rocket') { const l = Math.hypot(...one.v) || 1; tongues.add(one.p.map((v, k) => v - (one.v[k] / l) * 0.009), one.v.map((v) => (-v / l) * (0.03 + 0.01 * Math.random())), 1.2, 0.004, 0.007, [1.8, 0.7, 0.15]); }
    for (const one of this.tracers) {
      one.for += dt;
      const t = one.for / 0.07;
      if (t < 1) { const d = one.to.map((v, k) => v - one.from[k]); tongues.add(one.from.map((v, k) => v + d[k] * t * 0.6), d.map((v) => v * 0.4), 1.6, 0.0014, 0.0014, [1.9, 1.5, 0.6], 1); }
      if (one.for <= dt) { this.lights.emit(...one.from, 0, 0, 0, [2, 1.5, 0.6], 0.026, 0.05); this.sparks(one.to, 3, [[1.8, 1.2, 0.5]], 0.2, 0.0036, 0.25); }
    }
    this.tracers = this.tracers.filter((one) => one.for < 0.07);
  }

  /** Dust, and the marks of up to six wheels each. */
  rolls(view, renderer, floor, dt) {
    const { dust, course } = this;
    const list = (this.pressed ??= Array.from({ length: KINDS.length * 6 }, () => ({ x: 0, z: 0, wide: 0.004, deep: 0 })));
    for (const one of list) one.deep = 0;
    const { a, q } = this.v;
    for (const car of view.cars) {
      if (car.mode !== 'drive' && car.mode !== 'air') continue;
      q.fromArray(car.q);
      const speed = Math.abs(car.speed);
      car.wheels.forEach((wheel, w) => {
        if (!wheel.on) return;
        const { x, z, r, front } = car.build.wheels[w];
        a.set(x, 0, z).applyQuaternion(q);
        const at = [car.p[0] + a.x, car.p[2] + a.z];
        const kind = course.kindAt(...at), wide = r * (r > 0.012 ? 0.52 : 0.36);
        Object.assign(list[car.id * 6 + w], { x: at[0], z: at[1], wide, deep: Math.min(0.42, (course.id === 'deck' || course.id === 'town' ? 0.02 : 0.1) + 0.32 * wheel.slip + (kind === 1 ? 0.08 : 0)) });
        const rate = (speed * (course.id === 'heap' || course.id === 'volcano' ? 15 : 3) * (kind === 1 ? 2 : 1) + wheel.slip * 26 + (car.burning ? 7 : 0)) * (front ? 0.4 : 1) * (this.lite ? 0.45 : 1) * (6 / (4 + car.wheels.length));
        if (Math.random() >= rate * dt) return;
        const y = course.heightAt(...at) + 0.004, size = between(0.008, 0.015) * (1 + wheel.slip) * (0.6 + r * 30);
        const smoke = wheel.slip > 0.5 && (course.id === 'deck' || course.id === 'town');
        dust.emit(at[0], y, at[1], car.v[0] * 0.25 + between(-0.03, 0.03), between(0.015, 0.05), car.v[2] * 0.25 + between(-0.03, 0.03), smoke ? [0.85, 0.85, 0.88] : this.dusty, size, between(0.45, 1), { grow: size * between(1.8, 3.2), alpha: 0.42 + 0.25 * wheel.slip, drag: 2.4 });
        if (kind === 1 && speed > 0.1 && Math.random() < 0.18) this.bits.throw(at[0], y, at[1], -car.v[0] * 0.3 + between(-0.08, 0.08), between(0.14, 0.36), -car.v[2] * 0.3 + between(-0.08, 0.08), this.cloddy, between(0.0014, 0.0032), between(0.5, 1), { floor: (p, s) => course.heightAt(p, s) });
      });
    }
    if (renderer && floor) this.marks.draw(renderer, floor.marks, course, list);
  }

  /** Smoke from who is hurt, steam from the kettle, water from the cannon. */
  smokes(view, dt) {
    const { dust, lights } = this;
    const some = (rate) => { const n = rate * dt * (this.lite ? 0.55 : 1); return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); };
    for (const car of view.cars) {
      if (car.mode === 'gone') continue;
      const { harm, kind } = car, out = car.out !== null;
      const dark = out ? 26 : smooth(0.45, 1, harm) * 20;
      for (let k = some(dark); k > 0; k -= 1) {
        const from = this.on(car, [between(-0.5, 0.5), kind.high * 0.66, out ? between(-1.4, 1.6) : kind.long * 0.32]), g = out ? 0.07 : 0.62 - 0.5 * smooth(0.5, 0.9, harm);
        dust.emit(...from, car.v[0] * 0.4 + between(-0.015, 0.015), between(0.06, 0.12), car.v[2] * 0.4 + between(-0.015, 0.015), [g, g, g * 1.04], between(0.008, 0.014), between(0.8, out ? 1.9 : 1.3), { grow: out ? 0.04 : 0.022, alpha: out ? 0.6 : 0.42, drag: 0.8, fall: -0.03 });
      }
      if (out && Math.random() < dt * 14) { const from = this.on(car, [between(-0.6, 0.6), kind.high * 0.6, between(-1.5, 1.5)]); lights.emit(...from, between(-0.03, 0.03), between(0.1, 0.24), between(-0.03, 0.03), BLAST[0], 0.0036, between(0.4, 0.9), { flicker: true }); }
      if (car.singed > 0) for (let k = some(24); k > 0; k -= 1) lights.emit(car.p[0] + between(-0.02, 0.02), car.p[1] - 0.012, car.p[2] + between(-0.02, 0.02), between(-0.04, 0.04), between(0.06, 0.2), between(-0.04, 0.04), BLAST[k % 3], 0.012, between(0.25, 0.5), { flicker: true });
      if (car.soaked > 0) for (let k = some(16); k > 0; k -= 1) dust.emit(car.p[0] + between(-0.02, 0.02), car.p[1] + 0.008, car.p[2] + between(-0.02, 0.02), between(-0.08, 0.08), between(0.04, 0.14), between(-0.08, 0.08), [0.78, 0.9, 1], 0.004, 0.4, { grow: 0.008, alpha: 0.6, fall: FALL });
      if (kind.id === 'kettle' && !out) {
        const from = this.on(car, MOUNT.spout);
        if (car.steam > 0) {
          for (let k = some(150); k > 0; k -= 1) { const a = Math.random() * 6.283, v = between(0.12, 0.3); dust.emit(car.p[0] + Math.cos(a) * 0.02, car.p[1] + between(-0.008, 0.02), car.p[2] + Math.sin(a) * 0.02, Math.cos(a) * v, between(0.01, 0.1), Math.sin(a) * v, [0.95, 0.96, 1], between(0.01, 0.018), between(0.35, 0.65), { grow: 0.042, alpha: 0.5, drag: 2.4, fall: -0.04 }); }
        } else if (Math.random() < dt * (6 + 20 * Math.abs(car.speed))) dust.emit(...from, car.v[0] * 0.5, 0.09, car.v[2] * 0.5, [0.92, 0.94, 0.98], 0.005, between(0.6, 1.1), { grow: 0.02, alpha: 0.36, drag: 2.2, fall: -0.05 });
      }
      if (car.hose > 0 && car.wets) {
        // Drops thrown so that they arrive.
        const from = this.on(car, MOUNT.cannon), time = 0.26;
        for (let k = some(300); k > 0; k -= 1) {
          const to = car.wets.map((v, i) => v + between(-0.012, 0.012) * (i === 1 ? 0.4 : 1)), t0 = Math.random() * dt;
          const v = [0, 1, 2].map((i) => (to[i] - from[i]) / time + (i === 1 ? 0.5 * 1.6 * time : 0));
          dust.emit(from[0] + v[0] * t0, from[1] + v[1] * t0, from[2] + v[2] * t0, ...v, [0.5 + 0.45 * Math.random(), 0.86, 1], 0.0078, time * 1.04, { grow: 0.008, alpha: 0.95, fall: 1.6 });
        }
        for (let k = some(46); k > 0; k -= 1) { const a = Math.random() * 6.283, v = between(0.08, 0.22); dust.emit(car.wets[0], car.wets[1], car.wets[2], Math.cos(a) * v, between(0.05, 0.2), Math.sin(a) * v, [0.85, 0.95, 1], 0.005, 0.35, { grow: 0.012, alpha: 0.6, fall: FALL }); }
      }
      if (car.plough > 0 && Math.abs(car.speed) > 0.08) for (let k = some(60); k > 0; k -= 1) { const from = this.on(car, [between(-1.4, 1.4), 0.1, 3.1]); this.bits.throw(...from, car.v[0] * 0.7 + between(-0.12, 0.12), between(0.15, 0.4), car.v[2] * 0.7 + between(-0.12, 0.12), this.cloddy, between(0.0016, 0.004), 0.9, { floor: (x, z) => this.course.heightAt(x, z) }); }
    }
  }

  /** What flies leaves something behind it. */
  trails(view, dt) {
    for (const { type, p, v } of view.shots) {
      if (type === 'rocket') { if (Math.random() < dt * 70) this.dust.emit(p[0] - v[0] * 0.03, p[1], p[2] - v[2] * 0.03, between(-0.01, 0.01), between(0, 0.02), between(-0.01, 0.01), [0.86, 0.85, 0.86], 0.006, between(0.5, 0.9), { grow: 0.016, alpha: 0.5 }); }
      else if (type === 'pickle') { if (Math.random() < dt * 40) this.lights.emit(...p, 0, 0, 0, [0.5, 1.1, 0.15], 0.006, 0.3); }
      else if (type === 'firework') this.lights.emit(...p, between(-0.02, 0.02), -0.03, between(-0.02, 0.02), [1.6, 1.2, 0.6], 0.0052, 0.28);
      else if (type === 'cork') { if (Math.random() < dt * 60) this.lights.emit(...p, 0, 0, 0, [1.3, 1.15, 0.7], 0.005, 0.2); }
    }
    for (const mine of view.mines) if (mine.for > 0.5 && (mine.for * 2.4) % 1 < dt * 2.4) this.lights.emit(mine.p[0], mine.p[1] + 0.005, mine.p[2], 0, 0, 0, [2, 0.25, 0.15], 0.03, 0.18);
  }

  /** What an arena does by itself: a fountain, a mountain that smokes, fires in the scrapyard. */
  places(view, dt) {
    const some = (rate) => { const n = rate * dt * (this.lite ? 0.5 : 1); return Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); };
    const { id } = this.course;
    if (id === 'town') {
      const fountain = view.things.find((one) => one.type === 'fountain');
      if (!fountain) return;
      const { x, y, z } = fountain, gone = fountain.state === 'gone';
      for (let k = some(gone ? 130 : 90); k > 0; k -= 1) {
        const a = gone ? Math.random() * 6.283 : (Math.floor(Math.random() * 8) / 8) * 6.283 + between(-0.05, 0.05), v = gone ? between(0, 0.07) : 0.064;
        this.dust.emit(x + (gone ? 0 : Math.cos(a) * 0.002), y + (gone ? 0.004 : 0.031), z + (gone ? 0 : Math.sin(a) * 0.002), Math.cos(a) * v, gone ? between(0.3, 0.42) : between(0.155, 0.17), Math.sin(a) * v, [0.8, 0.93, 1], 0.0032, gone ? 1 : 0.46, { grow: 0.0034, alpha: 0.85, fall: 0.8 });
      }
    } else if (id === 'volcano') {
      if (Math.random() < dt * 7) this.dust.emit(between(-0.014, 0.014), CRATER + 0.006, between(-0.012, 0.012), between(-0.01, 0.01), between(0.05, 0.08), between(-0.01, 0.01), [0.24, 0.2, 0.2], 0.02, between(1.8, 3), { grow: 0.07, alpha: 0.4, drag: 0.2 });
      if (Math.random() < dt * 9) this.lights.emit(between(-0.02, 0.02), CRATER + 0.003, between(-0.018, 0.018), between(-0.06, 0.06), between(0.1, 0.3), between(-0.06, 0.06), BLAST[0], 0.0044, between(0.5, 1), { fall: 0.3, flicker: true });
      for (let k = some(7); k > 0; k -= 1) {
        const a = Math.random() * 6.283, r = between(0.9, 1.05), [x, z] = [Math.cos(a) * 0.44 * r, Math.sin(a) * 0.345 * r];
        if (outside(x, z).by < -0.01 && this.course.heightAt(x, z) < view.lava) this.lights.emit(x, view.lava + 0.002, z, between(-0.02, 0.02), between(0.04, 0.15), between(-0.02, 0.02), BLAST[k % 2], 0.0045, between(0.5, 1.1), { flicker: true, fall: 0.05 });
      }
    }
  }

  // -------------------------------------------------------------- solid things

  solid(view, dt) {
    const { solids, w: { m, n, q, r, p, s, a, b, up, on } } = this;
    const count = Object.fromEntries(Object.keys(solids).map((name) => [name, 0]));
    const put = (name, matrix) => { const mesh = solids[name]; if (count[name] < mesh.instanceMatrix.count) mesh.setMatrixAt(count[name]++, matrix); };
    void dt;
    for (const one of view.shots) {
      if (!solids[one.type]) continue;
      a.fromArray(one.v).normalize();
      q.setFromUnitVectors(on, a);
      if (one.type === 'pickle') q.multiply(r.setFromAxisAngle(b.set(1, 0, 0), one.for * 16));
      if (one.type === 'cork') q.multiply(r.setFromAxisAngle(on, one.for * 30));
      put(one.type, m.compose(p.fromArray(one.p), q, s.setScalar(1)));
    }
    for (const mine of view.mines) { const f = this.course.facing(mine.p[0], mine.p[2]); q.setFromUnitVectors(up, a.fromArray(f)); put('mine', m.compose(p.fromArray(mine.p), q, s.setScalar(Math.min(1, 0.4 + mine.for * 3)))); }
    let nets = 0;
    for (const one of view.shots) if (one.type === 'net' && nets < 12) {
      // It opens as it goes.
      const open = smooth(0, 0.3, one.for / one.lasts);
      a.fromArray(one.v).normalize();
      q.setFromUnitVectors(up, a).multiply(r.setFromAxisAngle(up, one.for * 7));
      this.nets.setMatrixAt(nets++, m.compose(p.fromArray(one.p), q, s.set(0.008 + 0.022 * open, 0.012 - 0.004 * open, 0.008 + 0.022 * open)));
    }
    for (const car of view.cars) {
      if (car.mode === 'gone') continue;
      q.fromArray(car.q);
      const { long, wide, high } = car.build;
      if (car.tangled > 0 && nets < 12) { const k = Math.min(1, car.tangled * 3); this.nets.setMatrixAt(nets++, m.compose(p.set(car.p[0], car.p[1], car.p[2]), q, s.set(long * 0.6 * k, high * 0.62 * k, wide * 0.66 * k))); }
      if (car.punch) {
        const nose = long / 2, far = nose + 0.075 * (car.punch.out ?? 0);
        const f = a.set(1, 0, 0).applyQuaternion(q);
        r.setFromUnitVectors(on, f);
        put('glove', m.compose(p.set(car.p[0] + f.x * far, car.p[1] + f.y * far + 0.002, car.p[2] + f.z * far), r, s.setScalar(1.25)));
        r.setFromUnitVectors(up, f);
        put('spring', m.compose(p.set(car.p[0] + f.x * nose * 0.8, car.p[1] + f.y * nose * 0.8 + 0.002, car.p[2] + f.z * nose * 0.8), r, s.set(1, Math.max(0.002, far - nose * 0.8 - 0.006), 1)));
      }
      if (car.hook) {
        const from = this.on(car, MOUNT.jib), other = car.hook.on === null ? null : view.cars.find((one) => one.id === car.hook.on);
        const reach = Math.min(1, car.hook.for / 0.12);
        const goal = other ? [other.p[0], other.p[1] + other.build.high * 0.3, other.p[2]] : [from[0] + Math.sin(car.hook.for * 9) * 0.02, from[1] - 0.02, from[2]];
        const to = from.map((v, k) => v + (goal[k] - v) * reach), far = Math.hypot(...to.map((v, k) => v - from[k]));
        const many = Math.min(28, Math.max(3, Math.round(far / 0.0046))), sag = Math.max(0, 0.02 - far * 0.08);
        for (let k = 0; k < many; k += 1) {
          const t = (k + 0.5) / many, at = [0, 1, 2].map((i) => from[i] + (to[i] - from[i]) * t - (i === 1 ? Math.sin(t * Math.PI) * sag : 0));
          // Each link turned against the last.
          a.fromArray(to).sub(b.fromArray(from)).normalize();
          r.setFromUnitVectors(b.set(1, 0, 0), a).multiply(q.setFromAxisAngle(b, k % 2 ? Math.PI / 2 : 0));
          put('link', m.compose(p.fromArray(at), r, s.set(1.35, 1, 0.85)));
        }
        put('hook', m.compose(p.fromArray(to), q.setFromAxisAngle(up, this.time), s.setScalar(1.2)));
      }
      if (car.mode === 'hoisted') {
        const t = Math.min(1, (car.rights ?? 0) / HOIST_S), top = car.p[1] + car.build.high * 0.5;
        const down = car.goes && !car.lowers ? 1 : car.goes ? 1 - smooth(0.9, 1, t) * 0.4 : 1;
        // It comes down for a wreck before it takes it up; it lets go of one it has set down and is away.
        const above = 0.05 + (car.lowers || car.goes ? 0 : 0.25 * (1 - smooth(0, 0.16, t)));
        const y = top + above, shown = 1 - smooth(0.42, 0.5, y - 0.03);
        put('lifter', m.compose(p.set(car.p[0], y, car.p[2]), q.setFromAxisAngle(up, Math.sin(this.time * 2) * 0.2), s.setScalar(Math.max(0.001, shown * down))));
        put('rope', m.compose(p.set(car.p[0], top - 0.004, car.p[2]), q.identity(), s.set(shown, Math.max(0.001, above), shown)));
      }
    }
    void n;
    this.nets.count = nets;
    this.nets.instanceMatrix.needsUpdate = true;
    for (const [name, mesh] of Object.entries(solids)) { mesh.count = count[name]; mesh.visible = count[name] > 0; mesh.instanceMatrix.needsUpdate = true; }
  }

  // -------------------------------------------------------------- on the ground, over their heads

  lies(view, dt, night) {
    let n = 0;
    const put = (x, z, r, kind, age, own, much, y = -1) => { if (n >= FLATS || much <= 0) return; this.flatAt.setXYZW(n, x, z, r, kind); this.flatHow.setXYZW(n, age, own, much, y); n += 1; };
    for (const one of this.burns) { one.for += dt; put(one.x, one.z, one.r, FLAT.burn, one.for / 16, one.own, 1 - smooth(11, 16, one.for)); }
    this.burns = this.burns.filter((one) => one.for < 16);
    for (const one of view.slicks) put(one.x, one.z, one.r * 1.2, FLAT[one.kind], (one.lasts - one.left) / 5, (one.x * 37.7 + one.z * 91.3 + 9) % 1, smooth(0, 0.8, one.left));
    for (const one of this.rings) { one.for += dt; if (one.for > 0) put(one.x, one.z, one.r, FLAT.wave, one.for / one.lasts, 0, 1, one.y); }
    this.rings = this.rings.filter((one) => one.for < one.lasts);
    for (const car of view.cars) {
      if (car.magnet > 0) put(car.p[0], car.p[2], 0.2, FLAT.magnet, 0, 0, Math.min(1, car.magnet * 3));
      if (car.whirls > 0) put(car.p[0], car.p[2], 0.062, FLAT.whirl, 0, 0, Math.min(1, car.whirls * 3), car.p[1] - 0.004);
    }
    // Under the crane: whom it has its eye on.
    if (view.crane && view.crane.phase === 'roams') { const eyed = Math.max(0, ...Object.values(view.crane.seen ?? {})); put(view.crane.p[0], view.crane.p[2], 0.03, FLAT.mark, 0, 0, 0.35 + Math.min(1, eyed * 2)); }
    for (const one of view.shots) if (one.type === 'pickle') put(one.p[0], one.p[2], 0.022, FLAT.mark, 0, 0, 0.6);
    for (let k = n; k < FLATS; k += 1) this.flatHow.setZ(k, 0);
    this.flats.geometry.instanceCount = Math.max(1, n);
    this.flats.visible = n > 0;
    this.flatAt.needsUpdate = this.flatHow.needsUpdate = true;
    this.flats.material.uniforms.time.value = this.time;
    this.flats.material.uniforms.night.value = night;
    // The light of what went off.
    this.flares = this.flares.filter((one) => { one.for += dt; return one.for < one.lasts; });
  }

  over(view, dt, bars) {
    const { m, q, p, s } = this.w;
    let shields = 0;
    view.cars.forEach((car, k) => {
      const there = car.mode !== 'gone' && car.mode !== 'hoisted' && car.out === null;
      if (there && car.safe > 0 && shields < 8) this.bubbles.setMatrixAt(shields++, m.compose(p.fromArray(car.p), q.identity(), s.set(1, 0.8, 1).multiplyScalar(car.build.long * 0.66 * Math.min(1, car.safe * 5))));
      if (k > 7) return;
      this.barAt.setXYZW(k, car.p[0], car.p[1] + car.build.high * 0.62 + 0.013, car.p[2], bars && there ? Math.max(0, 1 - car.harm) : -1);
      this.barTint.setXYZW(k, ...light(car.kind.colour), car.id === this.yoursIs ? 1 : 0);
    });
    this.bubbles.count = shields;
    this.bubbles.visible = shields > 0;
    this.bubbles.instanceMatrix.needsUpdate = true;
    this.bubbles.material.uniforms.time.value = this.time;
    this.bar.visible = bars;
    this.barAt.needsUpdate = this.barTint.needsUpdate = true;
    // Words: up with a jolt, then away.
    for (const one of this.words) { one.for += dt; one.y += dt * 0.02; }
    this.words = this.words.filter((one) => one.for < 0.95);
    for (let k = 0; k < 8; k += 1) {
      const one = this.words[k];
      if (!one) { this.wordHow.setXYZ(k, 0, 0, 0); continue; }
      const t = one.for, big = t < 0.12 ? 0.3 + 0.95 * (t / 0.12) : 1 + 0.25 * Math.exp(-(t - 0.12) * 14);
      this.wordAt.setXYZW(k, one.x, one.y, one.z, one.size * big);
      this.wordHow.setXYZ(k, one.k, 1 - smooth(0.7, 0.95, t), one.turn);
    }
    this.called1.visible = this.words.length > 0;
    this.wordAt.needsUpdate = this.wordHow.needsUpdate = true;
  }

  /** Two of the lamps' spots are lent to what goes off: `[x, z, how strong]` each. */
  get glows() { return this.flares ?? []; }

  dispose() {
    super.dispose();
    for (const one of [this.wool, this.comic]) one.dispose();
  }
}
void SMALL;
