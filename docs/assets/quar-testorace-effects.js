/**
 * TestoRace's effects: dust, mud and snow off the wheels, sparks, nitro's
 * flames, jets of fire and fireworks round the arena, confetti, beams of
 * light at night, the tyres' marks, and the parts that fly off the trucks. A
 * page hands its Three.js in; places are the arena's, in its own metres.
 */
import { asLight } from './quar-shared.js?v=66e4bd7ac0';
import { Cloud } from './quar-testorace-cloud.js?v=040adedff9';
import { CELL, outside } from './quar-testorace-course.js?v=fb23723d5e';
import { drawnInto } from './quar-testorace-arena.js?v=a1a6c7a5b3';

const G = 0.9;
const between = (a, b) => a + Math.random() * (b - a);

/** Small solid things thrown about: clods, broken glass, confetti. */
export class Bits {
  constructor(THREE, most) {
    this.THREE = THREE;
    this.all = Array.from({ length: most }, () => ({ life: 0 }));
    this.next = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), most);
    this.mesh.name = 'bits';
    this.mesh.frustumCulled = false;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < most; i += 1) this.mesh.setColorAt(i, white);
    this.mesh.count = 0;
    this.s = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), k: new THREE.Vector3(), axis: new THREE.Vector3(), c: new THREE.Color() };
  }

  throw(x, y, z, vx, vy, vz, colour, size, lasts, { flat = 1, fall = G, drag = 0, floor = () => 0 } = {}) {
    Object.assign(this.all[this.next], { x, y, z, vx, vy, vz, colour, size, lasts, life: lasts, flat, fall, drag, floor, turn: Math.random() * 6, spin: between(-14, 14), ax: between(-1, 1), ay: between(-1, 1), az: between(-1, 1), still: false });
    this.next = (this.next + 1) % this.all.length;
  }

  update(dt) {
    const { m, q, p, k, axis, c } = this.s;
    let n = 0;
    for (const one of this.all) {
      if (one.life <= 0) continue;
      one.life -= dt;
      if (!one.still) {
        const slow = Math.exp(-one.drag * dt);
        one.vx = one.vx * slow + (one.flat < 1 ? Math.sin(one.turn * 1.3) * 0.12 * dt : 0);
        one.vz *= slow;
        one.vy = one.vy * slow - one.fall * dt;
        one.x += one.vx * dt;
        one.y += one.vy * dt;
        one.z += one.vz * dt;
        one.turn += one.spin * dt;
        const ground = one.floor(one.x, one.z) + one.size * 0.3;
        if (one.y < ground) {
          one.y = ground;
          if (Math.abs(one.vy) < 0.12 || one.flat < 1) one.still = true;
          one.vy *= -0.35;
          one.vx *= 0.6;
          one.vz *= 0.6;
          one.spin *= 0.6;
        }
      }
      const size = one.size * Math.min(1, one.life * 3);
      q.setFromAxisAngle(axis.set(one.ax, one.ay, one.az).normalize(), one.turn);
      if (one.still && one.flat < 1) q.identity();
      this.mesh.setMatrixAt(n, m.compose(p.set(one.x, one.y, one.z), q, k.set(size, size * one.flat, size * (one.flat < 1 ? 0.62 : 0.9))));
      this.mesh.setColorAt(n, c.setRGB(...one.colour));
      n += 1;
    }
    this.mesh.count = n;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { for (const one of this.all) one.life = 0; this.mesh.count = 0; }
}

/** Tongues of fire, and beams: strips that turn to face the eye. */
export class Tongues {
  constructor(THREE, most) {
    const geometry = new THREE.InstancedBufferGeometry();
    const rows = 9;
    const position = [], index = [];
    for (let k = 0; k <= rows; k += 1) { position.push(-1, k / rows, 0, 1, k / rows, 0); if (k) { const i = k * 2; index.push(i - 2, i - 1, i, i, i - 1, i + 1); } }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setIndex(index);
    const list = (name, size) => {
      const one = new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, one);
      return one;
    };
    // Where it begins and how strong; where to, and how it is drawn (0 fire, 1 a beam); how wide it begins and ends; its colour.
    [this.from, this.along, this.wide, this.tint] = [list('from', 4), list('along', 4), list('wide', 2), list('tint', 3)];
    this.uniforms = { time: { value: 0 } };
    this.mesh = new THREE.Mesh(geometry, asLight(THREE, new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: /* glsl */ `
        attribute vec4 from; attribute vec4 along; attribute vec2 wide; attribute vec3 tint;
        varying vec2 at; varying vec3 vTint; varying float vPower; varying float vBeam; varying float vSeed;
        void main() {
          at = position.xy; vTint = tint; vPower = from.w; vBeam = along.w; vSeed = fract(from.x * 91.7 + float(gl_InstanceID) * 0.37);
          vec3 p = (modelViewMatrix * vec4(from.xyz + along.xyz * position.y, 1.0)).xyz;
          vec3 way = normalize((modelViewMatrix * vec4(along.xyz, 0.0)).xyz + vec3(1e-6));
          vec3 side = normalize(cross(way, normalize(-p)));
          float grown = length(modelViewMatrix[0].xyz);
          p += side * position.x * mix(wide.x, wide.y, position.y) * grown;
          gl_Position = from.w > 0.001 ? projectionMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float time;
        varying vec2 at; varying vec3 vTint; varying float vPower; varying float vBeam; varying float vSeed;
        float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(speck(i), speck(i + vec2(1.0, 0.0)), f.x), mix(speck(i + vec2(0.0, 1.0)), speck(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() {
          vec3 c;
          if (vBeam > 0.5) {
            float across = 1.0 - at.x * at.x;
            c = vTint * across * across * mix(1.0, 0.3, at.y) * smoothstep(0.0, 0.03, at.y) * smoothstep(1.0, 0.8, at.y);
          } else {
            float flow = noise(vec2(at.x * 2.2 + vSeed * 20.0, at.y * 3.0 - time * 9.0)) * 0.6 + noise(vec2(at.x * 5.0, at.y * 7.0 - time * 17.0 + vSeed * 9.0)) * 0.4;
            float edge = abs(at.x) + at.y * 0.75 + (flow - 0.5) * (0.35 + 0.9 * at.y);
            float body = 1.0 - smoothstep(0.35, 0.95, edge);
            float core = 1.0 - smoothstep(0.05, 0.5, edge + at.y * 0.25);
            c = vTint * body * 1.5 + vec3(1.0, 0.93, 0.8) * core * 1.3;
          }
          gl_FragColor = vec4(c * vPower, 1.0);
          #include <colorspace_fragment>
        }`,
    })));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.name = 'flames';
    this.most = most;
    this.begin();
  }

  begin() { this.many = 0; }

  add([x, y, z], [ax, ay, az], power, wide, ends, [r, g, b], beam = 0) {
    if (this.many >= this.most || power <= 0.001) return;
    const i = this.many;
    this.from.setXYZW(i, x, y, z, power);
    this.along.setXYZW(i, ax, ay, az, beam);
    this.wide.setXY(i, wide, ends);
    this.tint.setXYZ(i, r, g, b);
    this.many += 1;
  }

  done(dt) {
    this.uniforms.time.value = (this.uniforms.time.value + dt) % 600;
    this.mesh.geometry.instanceCount = this.many;
    this.mesh.visible = this.many > 0;
    for (const one of [this.from, this.along, this.wide, this.tint]) one.needsUpdate = true;
  }
}

/** The tyres' marks, drawn from where each wheel was to where it is into the ground's own picture of them. */
export class Marks {
  constructor(THREE, wheels) {
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(wheels * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.deep = new THREE.BufferAttribute(new Float32Array(wheels * 4), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('deep', this.deep);
    geometry.setIndex(Array.from({ length: wheels }, (_, k) => [0, 1, 2, 2, 1, 3].map((i) => i + k * 4)).flat());
    this.last = Array.from({ length: wheels }, () => null);
    this.scene = new THREE.Scene();
    // Each pass darkens what is left, so that a groove never grows past black.
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
      vertexShader: 'attribute float deep; varying float d; void main() { d = deep; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying float d; void main() { gl_FragColor = vec4(vec3(d), 1.0); }',
    }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  forget() { this.last.fill(null); }

  /** Its shader made ready, with nothing drawn. */
  prime(renderer, target) { drawnInto(renderer, target, () => renderer.render(this.scene, this.eye)); }

  /** `list`: for each wheel its place, how wide it presses and how deep (0: it is in the air). */
  draw(renderer, target, course, list) {
    const cell = course.cell ?? CELL;
    const [w, h] = [((course.wide - 1) * cell) / 2, ((course.deep - 1) * cell) / 2];
    const at = (x, z) => [(x - course.x0) / w - 1, (z - course.z0) / h - 1];
    let any = false;
    list.forEach((one, k) => {
      const was = this.last[k];
      const d = this.deep.array;
      d.fill(0, k * 4, k * 4 + 4);
      if (!one.deep) { this.last[k] = null; return; }
      if (!was) { this.last[k] = { x: one.x, z: one.z }; return; }
      const [dx, dz] = [one.x - was.x, one.z - was.z];
      const far = Math.hypot(dx, dz);
      if (far < 0.0022) return;
      this.last[k] = { x: one.x, z: one.z };
      if (far > 0.09) return;
      const [nx, nz] = [(-dz / far) * one.wide, (dx / far) * one.wide];
      [[was.x + nx, was.z + nz], [was.x - nx, was.z - nz], [one.x + nx, one.z + nz], [one.x - nx, one.z - nz]].forEach(([x, z], i) => this.position.setXYZ(k * 4 + i, ...at(x, z), 0));
      d.fill(one.deep, k * 4, k * 4 + 4);
      any = true;
    });
    if (!any) return;
    this.position.needsUpdate = true;
    this.deep.needsUpdate = true;
    drawnInto(renderer, target, () => renderer.render(this.scene, this.eye));
  }
}

/** Where nitro's flames come out of each truck, in its own metres (left; the other is its mirror image), which way, and what colour. */
const BURNERS = {
  quar: { at: [0.34, 1.62, -2.62], way: [0.05, 0.12, -1], tint: [0.62, 0.3, 1.5] },
  dill: { at: [0.42, 1.55, -2.62], way: [0.05, 0.12, -1], tint: [0.35, 1.25, 0.25] },
  granny: { at: [0.42, 1.5, -2.7], way: [0.05, 0.12, -1], tint: [1.5, 0.3, 0.75] },
  kettle: { at: [1.08, 1.44, -0.76], way: [0.24, 0.1, -1], tint: [1.6, 0.55, 0.12] },
};
/** The kettle's mouth, and where it steams to. */
const SPOUT = { at: [0, 3.25, 2.24], way: [0, 0.86, 0.5] };

const DUST = { dust: [0.78, 0.55, 0.36], ember: [0.4, 0.25, 0.23], mud: [0.45, 0.33, 0.22], snow: [0.95, 0.97, 1] };
const CLODS = { dust: [0.42, 0.25, 0.14], ember: [0.16, 0.09, 0.1], mud: [0.12, 0.075, 0.045], snow: [0.95, 0.98, 1] };
const PARTY = [[0.56, 0.29, 1], [1, 0.82, 0.29], [1, 0.35, 0.48], [0.2, 0.88, 0.82], [1, 1, 1]];

/** Where TestoRace's jets of fire stand at its wall. */
const JETS = [[-0.3, -0.297], [-0.1, -0.297], [0.1, -0.297], [0.3, -0.297]];

export class Effects {
  /** `most` how many puffs, lights, bits and flames there may be at once, `wheels` how many leave marks, `within` how far a place is outside the wall. */
  constructor(THREE, { trucks, course = null, lite = false, most = lite ? [170, 340, 120, 24] : [420, 620, 260, 24], wheels = 16, jets = JETS, within = outside }) {
    Object.assign(this, { THREE, trucks, course, lite, within });
    this.group = new THREE.Group();
    this.group.name = 'effects';
    this.dust = new Cloud(THREE, most[0]);
    this.lights = new Cloud(THREE, most[1], { light: true });
    this.bits = new Bits(THREE, most[2]);
    this.tongues = new Tongues(THREE, most[3]);
    this.marks = new Marks(THREE, wheels);
    this.group.add(this.dust.points, this.lights.points, this.bits.mesh, this.tongues.mesh);
    /** Parts that have come off: up to ten lie about at once. */
    this.off = Array.from({ length: 10 }, (_, k) => {
      const { geometry, material } = trucks.trucks[k % trucks.trucks.length].loose.bonnet;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { mesh, life: 0 };
    });
    this.nextOff = 0;
    /** Jets of fire at the wall: `[x, z]`, how strong now. */
    this.jets = jets.map(([x, z]) => ({ x, z, power: 0, wait: 0 }));
    this.rockets = [];
    this.flashing = 0;
    this.v = { a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), m: new THREE.Matrix4() };
  }

  /** `dust` and `clods` the colours of what is thrown up. */
  use(course, { dust = DUST[course.track.ground], clods = CLODS[course.track.ground] } = {}) {
    this.course = course;
    this.ground = course.track?.ground ?? null;
    Object.assign(this, { dusty: dust, cloddy: clods });
    this.rest();
  }

  /** Nothing in the air, nothing lying about. */
  rest() {
    this.dust.clear();
    this.lights.clear();
    this.bits.clear();
    this.marks.forget();
    this.rockets.length = 0;
    this.flashing = 0;
    for (const jet of this.jets) jet.power = jet.wait = 0;
    for (const one of this.off) { one.life = 0; one.mesh.visible = false; }
  }

  // -------------------------------------------------------------- what happened

  react(events, race) {
    const { lights, dust, bits } = this;
    const floor = (x, z) => this.course.heightAt(x, z);
    for (const event of events) {
      const { at } = event;
      const truck = event.bot === null || event.bot === undefined ? null : race.trucks[event.bot];
      const burst = (many, colours, fast, size, lasts, more) => {
        for (let k = 0; k < many; k += 1) { const a = Math.random() * 6.283, v = fast * between(0.3, 1); lights.emit(at[0], at[1], at[2], Math.cos(a) * v, fast * between(0.2, 1), Math.sin(a) * v, colours[k % colours.length], size, lasts * between(0.6, 1), { fall: G, floor: floor(at[0], at[2]) + 0.002, ...more }); }
      };
      const puff = (many, fast, size, alpha = 0.5) => {
        for (let k = 0; k < many; k += 1) { const a = Math.random() * 6.283, v = fast * between(0.5, 1); dust.emit(at[0] + Math.cos(a) * 0.015, floor(at[0], at[2]) + 0.006, at[2] + Math.sin(a) * 0.015, Math.cos(a) * v, between(0.01, 0.06), Math.sin(a) * v, this.dusty, size, between(0.5, 1), { grow: size * 2.4, alpha, drag: 3 }); }
      };
      if (event.type === 'land') {
        puff(Math.round(5 + 9 * event.strength), 0.18 + 0.16 * event.strength, 0.018, 0.34 + 0.2 * event.strength);
        this.clods(at, Math.round(3 + 8 * event.strength), 0.24);
      } else if (event.type === 'crush') {
        burst(12, [[1.6, 1, 0.4], [1.5, 1.4, 1.2]], 0.34, 0.0045, 0.5);
        for (let k = 0; k < (this.lite ? 7 : 16); k += 1) bits.throw(at[0], at[1], at[2], between(-0.3, 0.3), between(0.15, 0.5), between(-0.3, 0.3), k % 3 ? [0.75, 0.9, 1] : [0.2, 0.2, 0.24], between(0.0014, 0.0034), between(1.2, 2.4), { flat: 0.4, floor });
        puff(5, 0.16, 0.016, 0.35);
      } else if (event.type === 'bump' || event.type === 'wall') {
        if (event.strength > 0.07) burst(Math.min(16, Math.round(4 + event.strength * 40)), [[1.7, 1.1, 0.45], [1.5, 1.3, 1]], 0.3, 0.004, 0.4);
      } else if (event.type === 'panel') this.fling(truck, event.panel);
      else if (event.type === 'find') {
        burst(18, event.what === 'nitro' ? [[0.2, 1.5, 1.3], [0.7, 1.6, 1.5]] : [[1.6, 1.2, 0.35], [1.6, 1.5, 1]], 0.2, 0.0055, 0.6, { fall: -0.1, drag: 3 });
      } else if (event.type === 'stunt') {
        if (event.kind.endsWith('flip')) { this.fire(0.9); this.flash(1.4); this.party([truck.p[0], truck.p[1] + 0.06, truck.p[2]], this.lite ? 18 : 40); } else if (event.kind === 'air') { this.flash(0.9); this.fire(0.5); }
      } else if (event.type === 'wreck') { puff(9, 0.2, 0.02, 0.5); this.flash(0.7); }
      else if (event.type === 'go') { this.fire(0.8); this.flash(0.8); }
      else if (event.type === 'finish' && event.place === 1) {
        this.fire(1.6);
        this.flash(3);
        for (let k = 0; k < (this.lite ? 5 : 9); k += 1) this.rockets.push({ wait: 0.2 + k * 0.42, x: between(-0.4, 0.4), z: between(-0.42, -0.3), y: 0.08, vy: 0, colour: PARTY[k % 4], fuse: between(0.65, 0.95) });
        for (const x of [-0.25, 0, 0.25]) this.party([x, 0.3, -0.1], this.lite ? 14 : 34);
      }
    }
  }

  clods([x, , z], many, fast) {
    const floor = (a, b) => this.course.heightAt(a, b);
    for (let k = 0; k < (this.lite ? many / 2 : many); k += 1) this.bits.throw(x, floor(x, z) + 0.004, z, between(-fast, fast), between(0.12, 0.4), between(-fast, fast), this.cloddy, between(0.0016, 0.0042), between(0.7, 1.5), { floor });
  }

  party([x, y, z], many) {
    const floor = (a, b) => this.course.heightAt(a, b);
    for (let k = 0; k < many; k += 1) this.bits.throw(x, y, z, between(-0.34, 0.34), between(0.1, 0.5), between(-0.34, 0.34), PARTY[k % 5], between(0.0042, 0.0066), between(2.6, 4.2), { flat: 0.08, fall: 0.22, drag: 1.5, floor });
  }

  /** The jets go up, for so many seconds. */
  fire(seconds) { this.jets.forEach((jet, k) => { jet.power = Math.max(jet.power, seconds); jet.wait = Math.abs(k - 1.5) * 0.07; }); }

  /** The viewers' cameras go off. */
  flash(seconds) { this.flashing = Math.max(this.flashing, seconds); }

  /** A part of a truck, torn off as it goes. */
  fling(truck, panel) {
    const own = this.trucks.trucks[truck.id];
    const one = this.off[this.nextOff];
    this.nextOff = (this.nextOff + 1) % this.off.length;
    const { geometry, material } = own.loose[panel];
    one.middle ??= new this.THREE.Vector3();
    this.middleOf(geometry, one.middle);
    one.mesh.geometry = geometry;
    one.mesh.material = material;
    own.inner.updateWorldMatrix(true, false);
    // Where it was, in the arena's metres.
    this.v.m.copy(this.group.matrixWorld).invert().multiply(own.inner.matrixWorld).decompose(one.mesh.position, one.mesh.quaternion, one.mesh.scale);
    one.size = one.mesh.scale.x;
    one.p = one.middle.clone().multiplyScalar(one.size).applyQuaternion(one.mesh.quaternion).add(one.mesh.position);
    one.q = one.mesh.quaternion.clone();
    const side = { left: [0, 0, -1], right: [0, 0, 1], bonnet: [0.3, 1, 0], topper: [-0.4, 0.9, 0], bumper: [1, 0.3, 0] }[panel];
    const out = this.v.a.fromArray(side).applyQuaternion(own.whole.quaternion);
    one.v = [truck.v[0] * 0.75 + out.x * 0.2, 0.26 + Math.max(0, out.y) * 0.16, truck.v[2] * 0.75 + out.z * 0.2];
    one.axis = new this.THREE.Vector3(between(-1, 1), between(-0.5, 0.5), between(-1, 1)).normalize();
    one.spin = between(5, 11) * (Math.random() < 0.5 ? -1 : 1);
    one.life = 7;
    one.mesh.visible = true;
  }

  /** The middle of the triangles a loose part is drawn with. */
  middleOf(geometry, into) {
    if (geometry.userData.middle) return into.copy(geometry.userData.middle);
    const { index, attributes: { position }, drawRange } = geometry;
    const low = [9, 9, 9], high = [-9, -9, -9];
    for (let k = drawRange.start; k < drawRange.start + drawRange.count; k += 1) {
      const i = index.getX(k);
      [position.getX(i), position.getY(i), position.getZ(i)].forEach((v, a) => { low[a] = Math.min(low[a], v); high[a] = Math.max(high[a], v); });
    }
    geometry.userData.middle = new this.THREE.Vector3((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2);
    geometry.userData.reach = Math.max(high[0] - low[0], high[2] - low[2]) / 2;
    return into.copy(geometry.userData.middle);
  }

  // -------------------------------------------------------------- in every frame

  /** `beams`: `{ from, to, power, tint }` each. `rows`: where the viewers sit, for their cameras (`[x, y, z]` each). */
  update(dt, { race, renderer, earth, beams = [], rows = null, night = 0 }) {
    const { dust, lights, bits, tongues } = this;
    if (dt > 0) {
      this.wheels(race, renderer, earth, dt);
      this.steam(race, dt);
      this.fly(dt);
      this.launch(dt);
      this.cameras(dt, rows);
    }
    dust.uniforms.lit.value = 1 - 0.62 * night;
    dust.update(dt);
    lights.update(dt);
    bits.update(dt);
    // Flames: out of the trucks, out of the wall; and the beams.
    tongues.begin();
    for (const truck of race.trucks) {
      truck.flame = Math.max(0, Math.min(1, (truck.flame ?? 0) + (truck.burning ? 9 : -6) * dt));
      if (truck.flame <= 0.01) continue;
      const own = this.trucks.trucks[truck.id];
      const { at, way, tint } = BURNERS[own.id];
      for (const s of [1, -1]) {
        const from = this.inArena(own, [at[0] * s, at[1], at[2]]);
        const to = this.inArena(own, [at[0] * s + way[0] * s, at[1] + way[1], at[2] + way[2]]);
        const long = (0.028 + 0.012 * Math.random()) / Math.hypot(...to.map((v, k) => v - from[k]));
        tongues.add(from, to.map((v, k) => (v - from[k]) * long), truck.flame * 1.15, 0.0048, 0.0078, tint);
      }
    }
    this.shine(dt, beams);
    tongues.done(dt);
  }

  /** The viewers' cameras, while they go off. */
  cameras(dt, rows) {
    if (this.flashing <= 0 || !rows?.length) return;
    this.flashing -= dt;
    for (let k = 0; k < 2; k += 1) if (Math.random() < dt * 34) { const [x, y, z] = rows[Math.floor(Math.random() * rows.length)]; this.lights.emit(x, y + 0.018, z, 0, 0, 0, [1.6, 1.7, 2], 0.021, 0.11); }
  }

  /** The jets out of the wall, the lamps' beams. */
  shine(dt, beams) {
    const { lights, tongues } = this;
    for (const jet of this.jets) {
      if (jet.wait > 0) jet.wait -= dt;
      else if (jet.power > 0) {
        jet.power -= dt;
        const p = Math.min(1, jet.power * 5);
        tongues.add([jet.x, 0.034, jet.z], [0, (0.13 + 0.03 * Math.random()) * p, 0], p * 1.2, 0.011, 0.024, [1.7, 0.62, 0.14]);
        if (Math.random() < dt * 30) lights.emit(jet.x, 0.06, jet.z, between(-0.05, 0.05), between(0.2, 0.42), between(-0.05, 0.05), [1.7, 0.8, 0.2], 0.0042, between(0.4, 0.8), { flicker: true });
      }
    }
    for (const { from, to, power, tint, wide = 0.006, ends = 0.05 } of beams) tongues.add(from, to.map((v, k) => v - from[k]), power, wide, ends, tint, 1);
  }

  /** From a truck's own metres into the arena's. */
  inArena(own, place) {
    const { whole, inner } = own;
    return this.v.a.fromArray(place).applyMatrix4(inner.matrix).applyMatrix4(whole.matrix).toArray();
  }

  /** What the wheels throw up, and the marks they leave. */
  wheels(race, renderer, earth, dt) {
    const { dust, course, ground } = this;
    const list = [];
    for (const truck of race.trucks) {
      const own = this.trucks.trucks[truck.id];
      const { a } = this.v;
      truck.wheels.forEach((wheel, w) => {
        a.set((w < 2 ? 1 : -1) * 0.0225, 0, (w % 2 ? 1 : -1) * 0.0195).applyQuaternion(own.whole.quaternion);
        const [x, z] = [truck.p[0] + a.x, truck.p[2] + a.z];
        const down = wheel.on && truck.mode !== 'righting';
        list.push({ x, z, wide: 0.0062, deep: down ? Math.min(0.5, 0.11 + 0.3 * wheel.slip + (wheel.kind === 1 ? 0.12 : 0) + (wheel.kind === 2 ? 0.25 : 0)) : 0 });
        if (!down) return;
        const speed = Math.abs(truck.speed);
        const mud = wheel.kind === 2, ice = wheel.kind === 3;
        const rate = (speed * 20 * (wheel.kind === 1 ? 2.4 : 1) + wheel.slip * 34 + (truck.burning ? 10 : 0)) * (w < 2 ? 0.45 : 1) * (this.lite ? 0.45 : 1) * (ice ? 0.3 : 1);
        if (Math.random() < rate * dt) {
          const y = wheel.ground + 0.005;
          const size = between(0.012, 0.02) * (1 + wheel.slip);
          dust.emit(x, y, z, truck.v[0] * 0.25 + between(-0.03, 0.03), between(0.015, 0.06), truck.v[2] * 0.25 + between(-0.03, 0.03), this.dusty, size, between(0.5, 1.1), { grow: size * between(1.8, 3.2), alpha: (ground === 'snow' ? 0.7 : 0.55) + 0.25 * wheel.slip, drag: 2.4 });
        }
        if ((mud || wheel.slip > 0.5 || wheel.kind === 1) && speed > 0.06 && Math.random() < (mud ? 26 : 7) * dt) {
          this.bits.throw(x, wheel.ground + 0.006, z, truck.v[0] * -0.25 + between(-0.1, 0.1), between(0.16, 0.42), truck.v[2] * -0.25 + between(-0.1, 0.1), this.cloddy, between(0.0014, 0.0036) * (mud ? 1.3 : 1), between(0.5, 1), { floor: (p, q) => course.heightAt(p, q) });
        }
      });
    }
    if (renderer) this.marks.draw(renderer, earth.marks, course, list);
  }

  /** The kettle boils: a wisp when it idles, a plume when it works. */
  steam(race, dt) {
    const own = this.trucks.trucks[3], truck = race.trucks[3];
    if (Math.random() > dt * (6 + 26 * Math.abs(truck.speed) + (truck.burning ? 26 : 0))) return;
    const from = this.inArena(own, SPOUT.at);
    const to = this.inArena(own, SPOUT.at.map((v, k) => v + SPOUT.way[k]));
    const push = truck.burning ? 11 : 6;
    this.dust.emit(...from, ...to.map((v, k) => (v - from[k]) * push + truck.v[k] * 0.55), [0.92, 0.94, 0.98], 0.005, between(0.6, 1.1), { grow: 0.02, alpha: truck.burning ? 0.6 : 0.36, drag: 2.2, fall: -0.05 });
  }

  /** The parts in the air: they tumble, land flat and lie there, then are gone. */
  fly(dt) {
    const { v } = this;
    for (const one of this.off) {
      if (one.life <= 0) continue;
      one.life -= dt;
      if (one.life <= 0) { one.mesh.visible = false; continue; }
      const { p } = one;
      one.v[1] -= G * dt;
      p.x += one.v[0] * dt;
      p.y += one.v[1] * dt;
      p.z += one.v[2] * dt;
      // Not out over the wall.
      const { by, nx, nz } = this.within(p.x, p.z);
      const out = by + 0.03;
      if (out > 0) { p.x -= nx * out; p.z -= nz * out; one.v = [one.v[0] - nx * 0.12, one.v[1], one.v[2] - nz * 0.12]; }
      one.q.premultiply(v.q.setFromAxisAngle(one.axis, one.spin * dt));
      const ground = this.course.heightAt(p.x, p.z) + 0.006;
      if (p.y < ground) {
        p.y = ground;
        one.v = [one.v[0] * 0.55, one.v[1] < -0.1 ? -one.v[1] * 0.32 : 0, one.v[2] * 0.55];
        one.spin *= 0.5;
      }
      const size = one.size * Math.min(1, one.life * 1.6);
      one.mesh.scale.setScalar(size);
      one.mesh.quaternion.copy(one.q);
      one.mesh.position.copy(one.middle).multiplyScalar(-size).applyQuaternion(one.q).add(p);
    }
  }

  launch(dt) {
    const { lights } = this;
    this.rockets = this.rockets.filter((one) => {
      if (one.wait > 0) { one.wait -= dt; one.vy = 0.62; return true; }
      one.fuse -= dt;
      one.vy -= 0.35 * dt;
      one.y += one.vy * dt;
      lights.emit(one.x, one.y, one.z, between(-0.01, 0.01), -0.05, between(-0.01, 0.01), [1.4, 1, 0.5], 0.004, 0.25, {});
      if (one.fuse > 0) return true;
      const many = this.lite ? 30 : 58;
      for (let k = 0; k < many; k += 1) {
        // Evenly over a ball.
        const h = 1 - (2 * (k + 0.5)) / many, a = k * 2.39996, r = Math.sqrt(1 - h * h), fast = 0.34 * between(0.85, 1.05);
        const tint = one.colour.map((c) => c * 1.7 + 0.15);
        lights.emit(one.x, one.y, one.z, Math.cos(a) * r * fast, h * fast, Math.sin(a) * r * fast, tint, 0.0085, between(0.8, 1.25), { fall: 0.24, drag: 2.1, flicker: k % 3 === 0 });
      }
      lights.emit(one.x, one.y, one.z, 0, 0, 0, [1.5, 1.4, 1.6], 0.09, 0.16);
      return false;
    });
  }

  dispose() {
    this.group.traverse((one) => { if (one.isMesh || one.isPoints) { if (!this.off.some(({ mesh }) => mesh === one)) { one.geometry.dispose(); one.material.dispose(); } one.dispose?.(); } });
    this.marks.scene.traverse((one) => { if (one.isMesh) { one.geometry.dispose(); one.material.dispose(); } });
  }
}
