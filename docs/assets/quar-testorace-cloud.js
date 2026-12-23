/**
 * Puffs and points of light in the air: TestoRace's dust, smoke, sparks and
 * flames, and the steam and smoke of its trucks in the garage. A page hands
 * its Three.js in.
 */
import { asLight } from './quar-shared.js?v=66e4bd7ac0';

/** Many small round things in the air: soft puffs, or (`light`) points of light. */
export class Cloud {
  constructor(THREE, most, { light = false } = {}) {
    this.THREE = THREE;
    this.most = most;
    this.next = 0;
    this.live = 0;
    this.all = Array.from({ length: most }, () => ({ life: 0 }));
    const geometry = new THREE.BufferGeometry();
    const list = (name, size) => {
      const one = new THREE.BufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, one);
      return one;
    };
    [this.position, this.look, this.size] = [list('position', 3), list('look', 4), list('size', 1)];
    this.uniforms = { scale: { value: 400 }, lit: { value: 1 } };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: /* glsl */ `
        attribute vec4 look; attribute float size;
        uniform float scale;
        varying vec4 vLook; varying float vSeed;
        void main() {
          vLook = look; vSeed = fract(float(gl_VertexID) * 0.618);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = size > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = size * scale / max(0.02, -mv.z);
        }`,
      fragmentShader: light ? /* glsl */ `
        varying vec4 vLook; varying float vSeed;
        void main() {
          float r = length(gl_PointCoord * 2.0 - 1.0);
          float a = pow(max(0.0, 1.0 - r), 1.6) + 0.9 * (1.0 - smoothstep(0.1, 0.3, r));
          gl_FragColor = vec4(vLook.rgb * vLook.a * a, 1.0);
          #include <colorspace_fragment>
        }` : /* glsl */ `
        uniform float lit;
        varying vec4 vLook; varying float vSeed;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float turn = atan(p.y, p.x) + vSeed * 6.28;
          float r = length(p) * (1.0 + 0.13 * sin(turn * 3.0 + vSeed * 9.0) + 0.08 * sin(turn * 5.0 + vSeed * 40.0));
          float a = vLook.a * (1.0 - smoothstep(0.25, 0.98, r));
          if (a < 0.004) discard;
          gl_FragColor = vec4(vLook.rgb * lit * mix(0.78, 1.14, 0.5 - 0.5 * p.y), a);
          #include <colorspace_fragment>
        }`,
    });
    if (light) asLight(THREE, material);
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = light ? 9 : 8;
    this.points.name = light ? 'lights' : 'dust';
  }

  /** One more: where, how fast, its colour (`[r, g, b]`), how large and how it grows, how long it lasts, how it falls and slows. */
  emit(x, y, z, vx, vy, vz, colour, size, lasts, { grow = 0, alpha = 1, fall = 0, drag = 0, floor = -1, flicker = false } = {}) {
    const one = this.all[this.next];
    if (one.life <= 0) this.live += 1;
    Object.assign(one, { x, y, z, vx, vy, vz, r: colour[0], g: colour[1], b: colour[2], size, lasts, life: lasts, grow, alpha, fall, drag, floor, flicker });
    this.next = (this.next + 1) % this.most;
  }

  update(dt) {
    this.points.visible = this.live > 0;
    if (!this.live) return;
    const { position, look, size } = this;
    this.live = 0;
    for (let i = 0; i < this.most; i += 1) {
      const one = this.all[i];
      if (one.life <= 0) { size.array[i] = 0; continue; }
      one.life -= dt;
      const slow = Math.exp(-one.drag * dt);
      one.vx *= slow;
      one.vz *= slow;
      one.vy = one.vy * slow - one.fall * dt;
      one.x += one.vx * dt;
      one.y += one.vy * dt;
      one.z += one.vz * dt;
      if (one.y < one.floor) { one.y = one.floor; one.vy *= -0.3; }
      const t = Math.max(0, one.life / one.lasts);
      position.setXYZ(i, one.x, one.y, one.z);
      const shown = one.grow ? Math.min(1, (1 - t) * 9) * t : one.flicker ? t * (0.4 + 0.6 * Math.random()) : Math.min(1, t * 1.6);
      look.setXYZW(i, one.r, one.g, one.b, one.alpha * shown);
      size.array[i] = one.life > 0 ? one.size + one.grow * (1 - t) : 0;
      this.live += one.life > 0 ? 1 : 0;
    }
    position.needsUpdate = look.needsUpdate = size.needsUpdate = true;
  }

  clear() { for (const one of this.all) one.life = 0; this.live = 1; this.update(0); }
}
