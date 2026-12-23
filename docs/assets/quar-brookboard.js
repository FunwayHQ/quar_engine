/**
 * Brookboard, drawn: an upright wooden board on a tray, brass pieces on it,
 * taps above and glasses at its foot, and the water; with its sounds, made
 * as it plays. The rules are in quar-brookboard-game.js. The page hands over
 * Three.js.
 */
import { WIDE, HIGH, GLASS, BUCKET, PIECES, Game, chuteFloor } from './quar-brookboard-game.js?v=cc1e65f271';

export * from './quar-brookboard-game.js?v=cc1e65f271';

export const CELL = 0.05;
export const VIEW_DISTANCE = 1.1;
/** Down the board, in cells, to where the glasses stand. */
const FOOT = HIGH + 1.7;
const BASE = 0.022;
export const SIZE = { wide: (WIDE + 1.1) * CELL, tall: BASE + (FOOT + 1.15) * CELL, deep: 0.13 };
const FRONT = 0.027;
export const LINK_COLOUR = 0xff6a5a;
const HUE_CSS = { blue: '#46a6ff', yellow: '#ffc83d', green: '#4fcf6b' };
/** Blue water, yellow water, and what they make together. */
const waterColour = (yellow) => {
  const [a, b, t] = yellow < 0.5 ? [[0.12, 0.45, 1.0], [0.10, 0.72, 0.28], yellow * 2] : [[0.10, 0.72, 0.28], [1.0, 0.66, 0.05], yellow * 2 - 1];
  return a.map((v, i) => v + (b[i] - v) * t);
};

const x = (c) => (c - WIDE / 2) * CELL;
const y = (r) => BASE + (FOOT - r) * CELL;

const MOST_SPLATS = 460;
const SPLAT_VERTEX = /* glsl */ `
  attribute vec4 aBox; attribute vec4 aTurn; attribute vec2 aHue;
  varying vec2 vAt; varying vec2 vHalf; varying float vRound; varying float vWeight; varying vec2 vHue;
  void main() {
    vHalf = aBox.zw; vRound = aTurn.z; vWeight = aTurn.w; vHue = aHue;
    vAt = position.xy * (vHalf + vRound * 2.4);
    vec2 p = vec2(vAt.x * aTurn.x - vAt.y * aTurn.y, vAt.x * aTurn.y + vAt.y * aTurn.x) + aBox.xy;
    gl_Position = projectionMatrix * viewMatrix * vec4(p.x, -p.y, 0.0, 1.0);
  }`;
const SPLAT_FRAGMENT = /* glsl */ `
  precision highp float; varying vec2 vAt; varying vec2 vHalf; varying float vRound; varying float vWeight; varying vec2 vHue;
  void main() {
    // A drop drawn long thins towards its ends, so that a stream necks between drops as water does.
    float thin = vHalf.y > 0.0 ? 1.0 : 1.0 - 0.52 * pow(min(abs(vAt.x) / (vHalf.x + vRound), 1.0), 2.0) * step(0.06, vHalf.x);
    float d = length(max(abs(vAt) - vHalf, 0.0)) / (vRound * thin); float f = exp(-d * d * 1.3) * vWeight; gl_FragColor = vec4(vHue * f, 0.0, f); }`;
// In the board's own axes; the eye from Three.js's cameraPosition, so that each of a headset's eyes has its own.
const WATER_VERTEX = /* glsl */ `
  uniform vec3 uAt; varying vec2 vUv; varying vec3 vPos; varying vec3 vEye;
  void main() {
    vUv = uv; vPos = position + uAt;
    vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz + uAt;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const HUE_GLSL = /* glsl */ `
  vec3 hue(float s) { vec3 g = vec3(0.10, 0.74, 0.30); return s < 0.5 ? mix(vec3(0.10, 0.46, 1.0), g, s * 2.0) : mix(g, vec3(1.0, 0.62, 0.05), s * 2.0 - 1.0); }`;
/**
 * The drops melted together: where enough of them lie there is water, round
 * like a rope of glass. It bends the grain of the wood behind it, takes its
 * own colour out of what passes through it, and carries the lights of a room
 * along as it runs.
 */
const WATER_FRAGMENT = /* glsl */ `
  precision highp float; varying vec2 vUv; varying vec3 vPos; varying vec3 vEye;
  uniform sampler2D uField; uniform sampler2D uWood; uniform vec2 uTexel; uniform float uTime; uniform vec2 uBoard;
  ${HUE_GLSL}
  float noise(vec2 p) { return sin(p.x * 1.7 + sin(p.y * 1.3)) * sin(p.y * 1.1 + sin(p.x * 0.9 + 1.7)); }
  float high(vec2 o) {
    float f = clamp((texture2D(uField, vUv + o * uTexel).a - 0.30) / 0.62, 0.0, 1.0);
    // Round from edge to edge, however thick the drops lie.
    return sqrt(f * (2.0 - f));
  }
  /** A room's lights: a tall window up to the left, a strip on the right, a soft sky. */
  vec3 lights(vec3 r) {
    vec2 a = r.xy / max(r.z + 0.35, 0.12);
    float window = smoothstep(0.34, 0.26, abs(a.x + 0.72)) * smoothstep(0.62, 0.52, abs(a.y - 0.72));
    window *= 1.0 - 0.75 * smoothstep(0.035, 0.015, abs(a.x + 0.72)) ;
    float strip = smoothstep(0.10, 0.05, abs(a.x - 1.05)) * smoothstep(1.3, 0.9, abs(a.y - 0.2));
    return vec3(1.0, 0.98, 0.94) * window * 1.9 + vec3(0.75, 0.85, 1.0) * strip * 0.7 + mix(vec3(0.10, 0.09, 0.08), vec3(0.42, 0.47, 0.55), smoothstep(-0.5, 0.9, r.y));
  }
  void main() {
    vec4 f = texture2D(uField, vUv);
    float a = smoothstep(0.27, 0.36, f.a);
    if (a < 0.01) discard;
    float h = high(vec2(0.0));
    vec2 slope = vec2(high(vec2(-1.0, 0.0)) - high(vec2(1.0, 0.0)), high(vec2(0.0, -1.0)) - high(vec2(0.0, 1.0)));
    // Ripples that run down with the water.
    vec2 q = vPos.xy * 210.0 + vec2(0.0, uTime * 15.0);
    vec2 run = vec2(noise(q + vec2(0.4, 0.0)) - noise(q - vec2(0.4, 0.0)), noise(q * vec2(1.0, 0.6) + vec2(0.0, 0.4)) - noise(q * vec2(1.0, 0.6) - vec2(0.0, 0.4)));
    vec3 n = normalize(vec3(slope * 1.9 + run * 0.20 * h, 0.62));
    vec3 way = normalize(vPos - vEye);
    // Through it to the wood, bent as water bends.
    vec3 in1 = refract(way, n, 0.75);
    vec3 at = vPos + in1 * (vPos.z / max(-in1.z, 0.25));
    vec2 wood = vec2(at.x / uBoard.x + 0.5, at.y / uBoard.y);
    vec3 behind = texture2D(uWood, clamp(wood, 0.0, 1.0)).rgb;
    vec3 tint = hue(f.g / max(f.r + f.g, 1e-3));
    // Colour is taken out by how much water there is on the way; what light it scatters is its own.
    vec3 deep = pow(tint, vec3(1.55));
    vec3 through = behind * pow(tint + 0.04, vec3(0.5 + 0.9 * h));
    vec3 own = deep * (0.22 + 0.36 * h);
    vec3 colour = mix(through * 1.2, own, 0.56);
    // Light gathered on the far side from the lamp, as in a glass rod.
    colour += tint * 0.80 * pow(clamp(dot(n, normalize(vec3(0.45, -0.75, 0.45))), 0.0, 1.0), 3.0);
    float facing = clamp(-dot(n, way), 0.0, 1.0);
    float shine = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
    vec3 r = reflect(way, n);
    colour = colour * (1.0 - 0.55 * pow(1.0 - facing, 2.0)) + lights(r) * min(shine + 0.10, 0.75);
    colour += vec3(1.0, 0.97, 0.9) * 1.6 * pow(max(dot(r, normalize(vec3(-0.35, 0.62, 0.70))), 0.0), 90.0);
    float alpha = a * 0.96;
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(min(gl_FragColor.rgb, vec3(1.0)) * alpha, alpha);
  }`;
/** On the wood behind it: its shadow, and in the middle of that the light it gathers, in its own colour. */
const CAUSTIC_FRAGMENT = /* glsl */ `
  precision highp float; varying vec2 vUv; uniform sampler2D uField; uniform vec2 uTexel; uniform vec2 uShift; uniform float uTime;
  ${HUE_GLSL}
  void main() {
    vec4 f = vec4(0.0);
    for (int i = 0; i < 9; i++) {
      float a = float(i) * 2.4, d = sqrt(float(i) / 9.0) * 5.0;
      f += texture2D(uField, vUv + uShift + vec2(cos(a), sin(a)) * d * uTexel);
    }
    f = min(f / 9.0, 1.2);
    float dark = smoothstep(0.04, 0.42, f.a);
    if (dark < 0.01) discard;
    float net = 0.65 + 0.35 * sin(vUv.x * 210.0 + sin(vUv.y * 90.0 + uTime * 9.0) * 1.6) * sin(vUv.y * 160.0 + uTime * 13.0);
    vec3 light = hue(f.g / max(f.r + f.g, 1e-3)) * smoothstep(0.34, 0.85, f.a) * net * 0.62;
    gl_FragColor = vec4(light, dark * 0.40);
  }`;
/** Water standing in a glass: its surface stirred by what falls in, bubbles rising while it is. */
const STANDING_VERTEX = /* glsl */ `
  uniform float uStir; uniform float uTime; uniform float uTall; varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vTop;
  void main() {
    vec3 p = position; vTop = step(0.999, position.y);
    p.y *= uTall;
    float d = length(position.xz);
    if (position.y > 0.5) p.y += uStir * 0.0016 * (sin(d * 900.0 - uTime * 26.0) * 0.6 + sin(position.x * 330.0 + uTime * 17.0) * 0.5 + sin(position.z * 290.0 - uTime * 14.0) * 0.5);
    vP = p; vN = normalize(normalMatrix * normal);
    vec4 at = modelViewMatrix * vec4(p, 1.0); vV = normalize(-at.xyz);
    gl_Position = projectionMatrix * at;
  }`;
const STANDING_FRAGMENT = /* glsl */ `
  precision highp float; varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vTop;
  uniform float uStir; uniform float uTime; uniform float uTall; uniform float uShare;
  ${HUE_GLSL}
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  void main() {
    vec3 tint = pow(hue(uShare), vec3(1.7)) * 0.9;
    vec3 n = normalize(vN); float facing = abs(dot(n, normalize(vV)));
    float up = clamp(vP.y / max(uTall, 1e-4), 0.0, 1.0);
    vec3 colour; float alpha;
    if (vTop > 0.5) {
      float d = length(vP.xz) / 0.0182;
      colour = tint * 0.85 + vec3(0.40, 0.44, 0.50) * (0.10 + 0.55 * pow(d, 7.0)) + 0.25 * uStir * max(0.0, sin(d * 17.0 - uTime * 26.0)) * (1.0 - d);
      alpha = 0.86;
    } else {
      // Darker towards its sides, where one looks through more of it; lit from below; a window down one side.
      colour = tint * mix(0.95, 0.42, pow(1.0 - facing, 1.5)) * (0.72 + 0.38 * (1.0 - up));
      colour += vec3(1.0) * 0.35 * smoothstep(0.10, 0.03, abs(n.x + 0.55)) + vec3(1.0) * 0.5 * smoothstep(0.0022, 0.0, abs(vP.y - uTall)) ;
      float around = atan(vP.x, vP.z);
      for (int i = 0; i < 2; i++) {
        vec2 q = vec2(around * 9.0 + float(i) * 3.7, vP.y * 420.0 - uTime * (4.0 + 2.0 * float(i)));
        vec2 c = floor(q); vec2 o = fract(q) - 0.5 - 0.3 * (vec2(hash(c), hash(c + 7.0)) - 0.5);
        float size = 0.10 + 0.20 * hash(c + 3.0), l = length(o);
        colour += vec3(0.9) * step(0.72, hash(c + 11.0)) * uStir * (smoothstep(size, size * 0.75, l) * 0.25 + smoothstep(size * 0.35, 0.0, length(o - vec2(-0.08, 0.08))) * 0.8);
      }
      alpha = mix(0.80, 0.94, 1.0 - facing);
    }
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(min(gl_FragColor.rgb, vec3(1.0)) * alpha, alpha);
  }`;

/** Where the board will stand: its foot, and which way it faces. */
export function boardMark(THREE, { dashed = false } = {}) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xb8a4ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const [w, d] = [SIZE.wide + 0.01, SIZE.deep];
  const bar = (cx, cz, long, along) => {
    const parts = dashed ? Math.max(3, Math.round(long / 0.04)) : 1;
    for (let i = 0; i < parts; i += 1) {
      const l = (long / parts) * (dashed ? 0.6 : 1), at = ((i + 0.5) / parts - 0.5) * long;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(along ? l : 0.005, along ? 0.005 : l).rotateX(-Math.PI / 2), material);
      mesh.position.set(cx + (along ? at : 0), 0, cz + (along ? 0 : at));
      group.add(mesh);
    }
  };
  bar(0, -d / 2, w, true);
  bar(0, d / 2, w, true);
  bar(-w / 2, 0, d, false);
  bar(w / 2, 0, d, false);
  const arrow = new THREE.Shape([new THREE.Vector2(-0.02, 0), new THREE.Vector2(0.02, 0), new THREE.Vector2(0, -0.022)]);
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2), material);
  mesh.position.set(0, 0, d / 2 + 0.012);
  group.add(mesh);
  return group;
}

export class BoardDrawing {
  constructor(THREE, { detail = 'full' } = {}) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.time = 0;
    this.nodes = new Map();
    this.bits = [];          // what splashes: drops of the drawing's own
    this.pictures = [];
    this.makeMaterials();
    this.makeShapes();
    this.makeBoard();
    this.makeWater();
    this.setDetail(detail);
    this.level = null;
  }

  // ---------------------------------------------------------------- made once

  picture(width, height, paint) {
    const { THREE } = this;
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const draw = () => {
      paint(canvas.getContext('2d'), width, height);
      texture.needsUpdate = true;
    };
    draw();
    // A canvas that lost its graphics comes back blank.
    canvas.addEventListener('contextrestored', draw);
    this.pictures.push(draw);
    return texture;
  }

  repaint() { for (const draw of this.pictures) draw(); }

  makeMaterials() {
    const { THREE } = this;
    const grain = (base, dark) => (g, w, h) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      let a = 7;
      const next = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
      for (let i = 0; i < 260; i += 1) {
        const at = next() * w, sway = next() * 9 + 2, phase = next() * 6;
        g.strokeStyle = `rgba(${dark}, ${0.05 + next() * 0.14})`;
        g.lineWidth = 0.6 + next() * 2.2;
        g.beginPath();
        for (let v = 0; v <= h; v += 16) g.lineTo(at + Math.sin(v * 0.009 + phase) * sway, v);
        g.stroke();
      }
    };
    const wood = this.picture(512, 640, (g, w, h) => {
      grain('#c89b66', '92, 54, 22')(g, w, h);
      // A small hole at the middle of each cell.
      const px = w / (WIDE + 1.1), top = (0.95 / (FOOT + 1.15)) * h, py = h / (FOOT + 1.15);
      for (let r = 0; r < HIGH; r += 1) for (let c = 0; c < WIDE; c += 1) {
        g.fillStyle = 'rgba(58, 32, 12, 0.72)';
        g.beginPath();
        g.ellipse((c + 1.05) * px, top + (r + 0.5) * py + py * 0.2, px * 0.055, px * 0.055, 0, 0, Math.PI * 2);
        g.fill();
      }
    });
    const walnut = this.picture(256, 256, grain('#5b3a24', '24, 12, 5'));
    const coat = { clearcoat: 0.35, clearcoatRoughness: 0.35 };
    const metal = (color, roughness = 0.3) => new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness, clearcoat: 0.3, clearcoatRoughness: 0.25 });
    this.made = {
      woodPicture: wood,
      wood: new THREE.MeshPhysicalMaterial({ map: wood, roughness: 0.62, ...coat }),
      walnut: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.55, ...coat }),
      brass: metal(0xd9a547, 0.26),
      copper: metal(0xc97a4c, 0.3),
      iron: metal(0x4a4d59, 0.42),
      link: new THREE.MeshPhysicalMaterial({ color: LINK_COLOUR, roughness: 0.35, ...coat }),
      knot: new THREE.MeshPhysicalMaterial({ color: 0x4a2c17, roughness: 0.75, clearcoat: 0.15 }),
      dark: new THREE.MeshPhysicalMaterial({ color: 0x1a1420, roughness: 0.4, clearcoat: 0.5 }),
      blue: new THREE.MeshPhysicalMaterial({ color: 0x2f8dff, roughness: 0.3, ...coat }),
      yellow: new THREE.MeshPhysicalMaterial({ color: 0xffb81f, roughness: 0.3, ...coat }),
      green: new THREE.MeshPhysicalMaterial({ color: 0x35bd58, roughness: 0.3, ...coat }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, roughness: 0.04, metalness: 0, side: THREE.DoubleSide, depthWrite: false }),
    };
  }

  /** A flat outline (cells, y down, about the middle of a cell) given depth. */
  cut(points, deep = 0.026, from = 0.001) {
    const { THREE } = this;
    const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2((a - 0.5) * CELL, (0.5 - b) * CELL)));
    return new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0008, bevelSegments: 1, curveSegments: 12 }).translate(0, 0, from);
  }

  /** A strip `thick` wide under a line of points. */
  strip(points, thick = 0.09) { return [...points, ...[...points].reverse().map(([a, b]) => [a, b + thick])]; }

  makeShapes() {
    const { THREE } = this;
    const chute = this.strip([[-0.02, chuteFloor(1, -0.02)], [1.02, chuteFloor(1, 1.02)]], 0.08);
    this.shapes = {
      chute: this.cut(chute),
      chuteLip: this.cut([[-0.02, 0.05], [0.05, 0.05], [0.05, chuteFloor(1, 0) + 0.08], [-0.02, chuteFloor(1, 0) + 0.08]]),
      wedge: this.cut([[0.5, 0.44], [0.98, 0.9], [0.86, 0.96], [0.5, 0.62], [0.14, 0.96], [0.02, 0.9]]),
      funnelLeft: this.cut(this.strip([[0.08, 0.08], [0.41, 0.30]], 0.07)),
      funnelRight: this.cut(this.strip([[0.59, 0.30], [0.92, 0.08]], 0.07)),
      hopper: this.cut([[0.08, 0.06], [0.16, 0.06], [0.16, 0.55], [0.40, 0.82], [0.40, 0.94], [0.34, 0.94], [0.08, 0.6]]),
      hopperRight: this.cut([[0.92, 0.06], [0.92, 0.6], [0.66, 0.94], [0.60, 0.94], [0.60, 0.82], [0.84, 0.55], [0.84, 0.06]]),
      door: this.cut([[0.30, 0.86], [0.70, 0.86], [0.70, 0.94], [0.30, 0.94]], 0.03),
      bucket: this.cut([[0.10, 0.22], [0.18, 0.22], [0.26, 0.80], [0.74, 0.80], [0.82, 0.22], [0.90, 0.22], [0.80, 0.89], [0.20, 0.89]]),
      pin: new THREE.CylinderGeometry(0.0022, 0.0022, 0.034, 16).rotateX(Math.PI / 2).translate(0, 0, 0.016),
      hub: new THREE.CylinderGeometry(0.0062, 0.0062, 0.027, 24).rotateX(Math.PI / 2).translate(0, 0, 0.0145),
      rim: new THREE.TorusGeometry(0.0135, 0.0011, 8, 40).translate(0, 0, 0.004),
      paddle: new THREE.BoxGeometry(0.0022, 0.0135, 0.022).translate(0, 0.0115, 0.0145),
      knot: new THREE.SphereGeometry(0.021, 32, 20).scale(1, 0.92, 0.75),
      knotRing: new THREE.TorusGeometry(0.0105, 0.0016, 8, 32).translate(0, 0, 0.0135),
      tapBody: new THREE.LatheGeometry([[0, 0.034], [0.0042, 0.034], [0.0046, 0.024], [0.0105, 0.021], [0.0110, 0.006], [0.0078, 0.002], [0.0072, -0.010], [0.0058, -0.010], [0.0058, 0], [0, 0]].map(([a, b]) => new THREE.Vector2(a, b)), 32),
      tapArm: new THREE.CylinderGeometry(0.0055, 0.0055, 0.022, 20).rotateX(Math.PI / 2),
      tapHandle: new THREE.CapsuleGeometry(0.0042, 0.021, 6, 16).rotateZ(Math.PI / 2),
      glass: new THREE.LatheGeometry([[0, 0.001], [0.0165, 0.001], [0.0178, 0.003], [0.0190, 0.079], [0.0184, 0.079], [0.0172, 0.0045], [0, 0.0045]].map(([a, b]) => new THREE.Vector2(a, b)), 48),
      inGlass: new THREE.CylinderGeometry(0.0182, 0.0171, 1, 48, 2).translate(0, 0.5, 0),
      mark: new THREE.TorusGeometry(0.0194, 0.0009, 8, 48).rotateX(Math.PI / 2),
      tag: new THREE.BoxGeometry(0.030, 0.0075, 0.003),
    };
  }

  makeBoard() {
    const { THREE, made } = this;
    const { wide, tall } = SIZE;
    const add = (geometry, material, at = [0, 0, 0], shadow = true) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...at);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    const plate = new THREE.BoxGeometry(wide, tall, 0.012);
    add(plate, [made.walnut, made.walnut, made.walnut, made.walnut, made.wood, made.walnut], [0, tall / 2, -0.007]);
    for (const side of [-1, 1]) add(new THREE.BoxGeometry(0.008, tall + 0.006, 0.03), made.walnut, [side * (wide / 2 + 0.004), tall / 2 + 0.003, 0.002]);
    add(new THREE.BoxGeometry(wide + 0.016, 0.009, 0.034), made.walnut, [0, tall + 0.0045, 0.002]);
    // The tray it stands in, which catches what is spilt.
    const [front, back] = [0.05, -0.02];
    add(new THREE.BoxGeometry(wide + 0.016, 0.006, front - back), made.walnut, [0, 0.003, (front + back) / 2]);
    add(new THREE.BoxGeometry(wide + 0.016, 0.017, 0.006), made.walnut, [0, 0.0085, front]);
    for (const side of [-1, 1]) add(new THREE.BoxGeometry(0.006, 0.017, front), made.walnut, [side * (wide / 2 + 0.005), 0.0085, front / 2]);
    add(new THREE.BoxGeometry(wide, 0.001, front - 0.003), made.dark, [0, 0.0066, front / 2]);
    const strut = new THREE.BoxGeometry(0.03, tall * 0.62, 0.008);
    const leg = add(strut, made.walnut, [0, tall * 0.29, -0.045]);
    leg.rotation.x = 0.2;
    this.puddle = new THREE.Mesh(new THREE.BoxGeometry(wide - 0.004, 1, front - 0.006).translate(0, 0.5, 0), new THREE.MeshPhysicalMaterial({ color: 0x2f8dff, transparent: true, opacity: 0.55, roughness: 0.05, depthWrite: false }));
    this.puddle.position.set(0, 0.0072, front / 2);
    this.puddle.visible = false;
    this.root.add(this.puddle);

    this.sun = new THREE.DirectionalLight(0xfff3e0, 2.1);
    this.sun.position.set(-0.35, 0.95, 0.75);
    this.sun.target.position.set(0, 0.2, 0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.radius = 3;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.002;
    this.root.add(this.sun, this.sun.target);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32 }));
    ground.position.y = 0.0008;
    ground.receiveShadow = true;
    this.root.add(ground);

    const outline = (colour) => {
      const shape = new THREE.Shape();
      const [a, b] = [0.49 * CELL, 0.45 * CELL];
      shape.moveTo(-a, -a).lineTo(a, -a).lineTo(a, a).lineTo(-a, a).lineTo(-a, -a);
      shape.holes.push(new THREE.Path([[-b, -b], [-b, b], [b, b], [b, -b]].map(([p, q]) => new THREE.Vector2(p, q))));
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.95, depthWrite: false }));
      mesh.visible = false;
      mesh.renderOrder = 6;
      this.root.add(mesh);
      return mesh;
    };
    this.cursor = outline(0xb8a4ff);
    this.wrong = outline(0xff6a5a);
    this.chosen = outline(0xffc857);
    this.levelParts = new THREE.Group();
    this.root.add(this.levelParts);
  }

  makeWater() {
    const { THREE } = this;
    const [left, top, w, h] = [-0.6, -0.7, WIDE + 1.2, FOOT + 1.0];
    this.field = new THREE.WebGLRenderTarget(16, 16, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false });
    this.fieldSize = [w, h];
    this.fieldCamera = new THREE.OrthographicCamera(left, left + w, -top, -(top + h), -1, 1);
    this.fieldScene = new THREE.Scene();
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const make = (name, n) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MOST_SPLATS * n), n);
      attribute.setUsage(THREE.DynamicDrawUsage);
      quad.setAttribute(name, attribute);
      return attribute;
    };
    this.splats = { box: make('aBox', 4), turn: make('aTurn', 4), hue: make('aHue', 2), geometry: quad, count: 0 };
    quad.instanceCount = 0;
    const mesh = new THREE.Mesh(quad, new THREE.ShaderMaterial({ vertexShader: SPLAT_VERTEX, fragmentShader: SPLAT_FRAGMENT, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }));
    mesh.frustumCulled = false;
    this.fieldScene.add(mesh);
    const field = { value: this.field.texture }, texel = { value: new THREE.Vector2() }, time = { value: 0 };
    const middle = [x(left + w / 2), y(top + h / 2)];
    const over = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
    this.over = over;
    this.waterUniforms = { uField: field, uTexel: texel, uTime: time, uWood: { value: this.made.woodPicture }, uBoard: { value: new THREE.Vector2(SIZE.wide, SIZE.tall) }, uAt: { value: new THREE.Vector3(...middle, FRONT) } };
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(w * CELL, h * CELL), new THREE.ShaderMaterial({ ...over, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, uniforms: this.waterUniforms }));
    this.water.position.set(...middle, FRONT);
    this.water.renderOrder = 4;
    // Its shadow falls down and to the right, as the pieces' do.
    this.caustic = new THREE.Mesh(this.water.geometry, new THREE.ShaderMaterial({ ...over, vertexShader: WATER_VERTEX, fragmentShader: CAUSTIC_FRAGMENT, uniforms: { uField: field, uTexel: texel, uTime: time, uAt: this.waterUniforms.uAt, uShift: { value: new THREE.Vector2(-0.010 / (w * CELL), 0.024 / (h * CELL)) } } }));
    this.caustic.position.set(...middle, 0.0012);
    this.caustic.renderOrder = 1;
    this.root.add(this.caustic);
    this.root.add(this.water);
  }

  setDetail(detail) {
    this.detail = detail;
    const px = detail === 'lite' ? 44 : 84;
    this.field.setSize(Math.round(this.fieldSize[0] * px), Math.round(this.fieldSize[1] * px));
    // A thirtieth of a cell, whatever the picture's size.
    this.waterUniforms.uTexel.value.set(1 / (this.fieldSize[0] * 30), 1 / (this.fieldSize[1] * 30));
  }

  // ---------------------------------------------------------------- pieces

  node(piece) {
    const { THREE, shapes: s, made: m } = this;
    const group = new THREE.Group();
    const add = (geometry, material, to = group) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };
    const metal = piece.fixed ? m.iron : m.brass;
    if (piece.kind === 'chute') {
      add(s.chute, metal);
      add(s.chuteLip, metal);
    } else if (piece.kind === 'split') {
      add(s.wedge, m.copper);
      add(s.funnelLeft, metal);
      add(s.funnelRight, metal);
    } else if (piece.kind === 'gate') {
      add(s.hopper, m.iron);
      add(s.hopperRight, m.iron);
      group.userData.door = add(s.door, m.link);
    } else if (piece.kind === 'bucket') {
      const pail = new THREE.Group();
      add(s.bucket, m.copper, pail);
      group.add(pail);
      add(s.pin, m.iron);
      group.userData.pail = pail;
    } else if (piece.kind === 'wheel') {
      const wheel = new THREE.Group();
      for (let i = 0; i < 8; i += 1) add(s.paddle, piece.stiff ? m.iron : m.brass, wheel).rotation.z = (i / 8) * Math.PI * 2;
      add(s.hub, piece.link ? m.link : m.copper, wheel);
      const rim = add(s.rim, piece.link ? m.link : m.copper, wheel);
      if (piece.stiff) rim.scale.set(1.12, 1.12, 2.2);
      wheel.scale.set(1.25, 1.25, 1);
      group.add(wheel);
      group.userData.wheel = wheel;
    } else {
      add(s.knot, m.knot);
      add(s.knotRing, m.walnut);
    }
    // From one hand to the other it turns about the upright through its middle.
    if (piece.kind === 'chute') for (const mesh of group.children) mesh.position.z = -0.014;
    group.userData.turned = piece.dir < 0 ? Math.PI : 0;
    group.userData.pop = 1;
    this.root.add(group);
    return group;
  }

  load(game) {
    const { THREE, shapes: s, made: m } = this;
    this.level = game.level;
    this.levelParts.clear();
    this.glasses = [];
    this.bits = [];
    const add = (geometry, material, at, shadow = true) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...at);
      mesh.castShadow = shadow;
      this.levelParts.add(mesh);
      return mesh;
    };
    this.handles = game.level.taps.map((tap) => {
      const at = [x(tap.c + 0.5), y(-0.42), 0.016];
      add(s.tapBody, m.brass, at);
      add(s.tapArm, m.brass, [at[0], at[1] + 0.013, 0.006]);
      return add(s.tapHandle, m[tap.hue], [at[0], at[1] + 0.036, 0.016]);
    });
    for (const glass of game.level.glasses) {
      const at = [x(glass.c + 0.5), BASE - 0.0145, 0.022];
      const body = add(s.glass, m.glass, at, false);
      body.renderOrder = 5;
      const uniforms = { uStir: { value: 0 }, uTime: this.waterUniforms.uTime, uTall: { value: 0.001 }, uShare: { value: 0 } };
      const water = add(s.inGlass, new THREE.ShaderMaterial({ ...this.over, side: THREE.FrontSide, vertexShader: STANDING_VERTEX, fragmentShader: STANDING_FRAGMENT, uniforms }), [at[0], at[1] + 0.0045, at[2]], false);
      water.visible = false;
      water.renderOrder = 3;
      const mark = add(s.mark, m[glass.hue], [at[0], at[1] + this.levelIn(glass.need), at[2]], false);
      const tag = add(s.tag, m[glass.hue], [at[0], 0.0105, 0.0545], false);
      this.glasses.push({ body, water, mark, tag, uniforms, all: 0 });
    }
  }

  /** How high so many millilitres stand in a glass. */
  levelIn(ml) { return 0.0045 + (ml / GLASS) * 0.0735; }

  toWorld(local) { return this.root.localToWorld(new this.THREE.Vector3(...local)); }
  /** The middle of a cell, in the board's axes. */
  middle(c, r) { return [x(c + 0.5), y(r + 0.5), 0.015]; }

  /** Where a line of sight (arrays, in the world) meets the board: `{ c, r, on, distance }`, or null where it does not. */
  along({ origin, direction }) {
    const { THREE } = this;
    this.root.updateMatrixWorld(true);
    const back = this.root.matrixWorld.clone().invert();
    const o = new THREE.Vector3(...origin).applyMatrix4(back);
    const d = new THREE.Vector3(...direction).transformDirection(back);
    if (d.z > -1e-4 || o.z < 0.015) return null;
    const t = (0.015 - o.z) / d.z;
    const px = o.x + d.x * t, py = o.y + d.y * t;
    const c = Math.floor(px / CELL + WIDE / 2), r = Math.floor(FOOT - (py - BASE) / CELL);
    const near = Math.abs(px) < SIZE.wide / 2 + 0.01 && py > -0.01 && py < SIZE.tall + 0.02;
    return { c, r, on: c >= 0 && c < WIDE && r >= 0 && r < HIGH, near, distance: t * this.root.scale.x };
  }

  // ---------------------------------------------------------------- each frame

  splat(cx, cy, hx, hy, round, weight, blue, yellow, turn = 0) {
    const { splats } = this;
    if (splats.count >= MOST_SPLATS) return;
    const i = splats.count;
    splats.box.setXYZW(i, cx, cy, hx, hy);
    splats.turn.setXYZW(i, Math.cos(turn), Math.sin(turn), round, weight);
    splats.hue.setXY(i, blue, yellow);
    splats.count += 1;
  }

  hear(events) {
    for (const event of events) {
      if (this.bits.length > 130) return;
      const { type } = event;
      if (type === 'spill') this.spray(event.x, event.y - 0.05, event.hue, event.splash ? 4 : 3, 2.4, 0.052);
      // Fine spray where a stream comes down hard, on a piece or into a glass.
      else if (type === 'land' && event.drop > 0) this.spray(event.piece.c + 0.5, event.piece.r + 0.25, event.hue, 1 + event.drop, 1.2 + event.drop * 0.4, 0.034);
      else if (type === 'in') this.spray(this.level.glasses[event.glass].c + 0.5, FOOT - 0.25 - (event.all / GLASS) * 1.5, event.hue, 2, 1.5, 0.032, 0.35);
    }
  }

  spray(cx, cy, hue, n, hard, size, narrow = 1) {
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI, v = hard * (0.7 + Math.random() * 1.1);
      this.bits.push({ x: cx, y: cy, vx: Math.cos(a) * v * 0.7 * narrow, vy: -Math.sin(a) * v, hue, age: 0, size: size * (0.7 + Math.random() * 0.6) });
    }
  }

  /** What the page points out: `cursor` and `chosen` are cells or null. */
  point({ cursor = null, wrong = false, chosen = null }) {
    this.cursor.visible = Boolean(cursor) && !wrong;
    this.wrong.visible = Boolean(cursor) && wrong;
    if (cursor) for (const mesh of [this.cursor, this.wrong]) mesh.position.set(x(cursor.c + 0.5), y(cursor.r + 0.5), 0.0305);
    this.chosen.visible = Boolean(chosen);
    if (chosen) this.chosen.position.set(x(chosen.c + 0.5), y(chosen.r + 0.5), 0.0302);
  }

  update(dt, { game, renderer, dragged = null }) {
    this.time += dt;
    this.waterUniforms.uTime.value = this.time % 1000;
    if (this.level !== game.level) this.load(game);
    const seen = new Set(game.board.values());
    for (const [piece, node] of this.nodes) {
      if (seen.has(piece)) continue;
      this.root.remove(node);
      this.nodes.delete(piece);
    }
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    for (const piece of seen) {
      let node = this.nodes.get(piece);
      if (!node) {
        node = this.node(piece);
        node.position.set(x(piece.c + 0.5), y(piece.r + 0.5), piece.fixed ? 0 : 0.03);
        this.nodes.set(piece, node);
      }
      const lifted = dragged && dragged.piece === piece;
      const to = lifted && dragged.at ? [dragged.at[0], dragged.at[1], 0.028] : [x(piece.c + 0.5), y(piece.r + 0.5), 0];
      const k = ease(0.05);
      node.position.x += (to[0] - node.position.x) * k;
      node.position.y += (to[1] - node.position.y) * k;
      node.position.z += (to[2] - node.position.z) * k;
      const { userData: u } = node;
      const part = game.parts.get(piece);
      if (piece.kind === 'chute') {
        u.turned += ((piece.dir < 0 ? Math.PI : 0) - u.turned) * ease(0.07);
        node.rotation.y = u.turned;
        for (const mesh of node.children) mesh.position.z = -0.0145;
        node.position.z += (0.0145 - node.position.z) * (lifted ? 0 : 1) * k;
      }
      if (u.wheel) u.wheel.rotation.z = -part.spin;
      if (u.door) u.door.position.x = part.open * 0.42 * CELL;
      if (u.pail) u.pail.rotation.z = -piece.dir * part.tip * 1.75;
    }
    for (const [i, handle] of (this.handles || []).entries()) handle.rotation.y += ((game.running && game.taps[i].left > 0 ? Math.PI / 2 : 0) - handle.rotation.y) * ease(0.08);
    for (const [i, glass] of (this.glasses || []).entries()) {
      const [blue, yellow] = game.caught[i];
      const all = blue + yellow;
      glass.water.visible = all > 0;
      const u = glass.uniforms;
      u.uStir.value += ((all > glass.all ? 1 : 0) - u.uStir.value) * ease(all > glass.all ? 0.05 : 0.5);
      const first = !glass.all;
      glass.all = all;
      if (!all) {
        u.uTall.value = 0.001;
        continue;
      }
      // Rising smoothly, a drop being a millimetre or so.
      u.uTall.value += (Math.max(0.001, this.levelIn(all) - 0.0045) - u.uTall.value) * ease(0.09);
      u.uShare.value = first ? yellow / all : u.uShare.value + (yellow / all - u.uShare.value) * ease(0.2);
    }
    const lost = game.lost;
    this.puddle.visible = lost > 0.5;
    this.puddle.scale.y = Math.min(0.0075, lost * 0.00012);
    const spilt = this.level.taps.some((tap) => tap.hue === 'yellow') ? (this.level.taps.length > 1 ? 0.5 : 1) : 0;
    this.puddle.material.color.setRGB(...waterColour(spilt));

    // The water, drop by drop into its field.
    this.splats.count = 0;
    for (const drop of game.drops) {
      const speed = Math.hypot(drop.vx, drop.vy);
      // As long as the way to the next one, so that a stream split thinner stays a stream.
      const long = Math.min(0.62, speed * 0.044 * 2 ** Math.min(2, drop.thin || 0));
      const yellow = drop.hue === 'yellow' ? 1 : 0;
      // No two drops alike: a stream swells and thins as it falls.
      const own = 0.82 + 0.36 * ((drop.n * 0.618) % 1), sway = drop.path ? 0 : Math.sin(drop.n * 2.4) * 0.014;
      this.splat(drop.x + sway, drop.y - (drop.path ? 0.07 : 0), long, 0, (drop.thin ? 0.094 : 0.112) * own, 0.72, 1 - yellow, yellow, Math.atan2(drop.vy, drop.vx));
    }
    for (const [piece, part] of game.parts) {
      if (!part.held.length || (piece.kind !== 'gate' && piece.kind !== 'bucket')) continue;
      const yellow = part.held.filter((one) => one.hue === 'yellow').length / part.held.length;
      if (piece.kind === 'gate') {
        const full = Math.min(1, part.held.length / 60);
        this.splat(piece.c + 0.5, piece.r + 0.82, 0.05, 0.03, 0.09, 1, 1 - yellow, yellow);
        this.splat(piece.c + 0.5, piece.r + 0.62 - full * 0.22, 0.17 * Math.min(1, 0.4 + full * 2), 0.05 + full * 0.22, 0.1, 1, 1 - yellow, yellow);
      } else {
        const full = Math.min(1, part.held.length / BUCKET);
        const tip = piece.dir * part.tip * 0.35;
        this.splat(piece.c + 0.5 + tip, piece.r + 0.74 - full * 0.18, 0.13 + full * 0.05, full * 0.18, 0.09, 1, 1 - yellow, yellow, piece.dir * part.tip * 1.2);
      }
    }
    for (const bit of this.bits) {
      bit.age += dt;
      bit.vy += 30 * dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      const yellow = bit.hue === 'yellow' ? 1 : 0;
      this.splat(bit.x, bit.y, Math.min(0.05, Math.hypot(bit.vx, bit.vy) * 0.008), 0, bit.size, 0.95, 1 - yellow, yellow, Math.atan2(bit.vy, bit.vx));
    }
    this.bits = this.bits.filter((bit) => bit.age < 0.8 && bit.y < FOOT);
    this.drawField(renderer);
  }

  drawField(renderer) {
    const { splats } = this;
    for (const one of [splats.box, splats.turn, splats.hue]) one.needsUpdate = true;
    splats.geometry.instanceCount = splats.count;
    this.water.visible = splats.count > 0;
    this.caustic.visible = splats.count > 0;
    if (!renderer || (!splats.count && this.dry)) return;
    this.dry = !splats.count;
    if (!this.fine) {
      // Finer than bytes where the device can add into it, so that the water's round has no steps in it.
      this.fine = true;
      const { extensions } = renderer;
      if (extensions.has('EXT_color_buffer_float') || extensions.has('EXT_color_buffer_half_float')) this.field.texture.type = this.THREE.HalfFloatType;
    }
    // Into a picture of its own; a headset's view is left as it was.
    const target = renderer.getRenderTarget();
    const xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.setRenderTarget(this.field);
    renderer.clear();
    renderer.render(this.fieldScene, this.fieldCamera);
    renderer.setRenderTarget(target);
    renderer.xr.enabled = xr;
  }

  /** Every kind of part made, compiled and drawn once ahead of the camera. */
  warmUp(renderer, scene, camera, game) {
    const { root } = this;
    const all = new Game({
      name: '', taps: [{ c: 1, ml: 9, hue: 'blue' }, { c: 4, ml: 9, hue: 'yellow' }], glasses: [{ c: 1, need: 5, hue: 'green' }], knots: [[0, 0]], give: { chute: 1, split: 1, bucket: 1 },
      fixed: [{ kind: 'wheel', c: 1, r: 2, link: 'a' }, { kind: 'wheel', c: 2, r: 2, link: 'a', stiff: true }, { kind: 'gate', c: 3, r: 2, link: 'a' }],
    });
    all.set('chute', 1, 1);
    all.set('split', 2, 0);
    all.set('bucket', 4, 1);
    all.start();
    for (let i = 0; i < 8; i += 1) all.step(0.25);
    all.lost = 5;
    const kept = { visible: root.visible, position: root.position.clone(), rotation: root.quaternion.clone(), scale: root.scale.clone() };
    try {
      camera.updateMatrixWorld();
      root.position.set(0, -0.2, -1).applyMatrix4(camera.matrixWorld);
      root.quaternion.identity();
      root.scale.setScalar(1);
      root.visible = true;
      this.update(0, { game: all, renderer });
      for (const glass of this.glasses) glass.water.visible = true;
      this.point({ cursor: { c: 0, r: 0 }, chosen: { c: 1, r: 1 } });
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
      renderer.clear();
    } finally {
      this.point({});
      this.update(0, { game, renderer });
      root.visible = kept.visible;
      root.position.copy(kept.position);
      root.quaternion.copy(kept.rotation);
      root.scale.copy(kept.scale);
    }
  }

  state() {
    return { shown: this.root.visible, detail: this.detail, pieces: this.nodes.size, splats: this.splats.count, bits: this.bits.length, glasses: this.glasses?.length || 0 };
  }
}

/** A piece from the front, for its button; cells drawn `s` wide from (ox, oy). */
export function drawPiece(g, kind, ox, oy, s, dir = 1, metal = '#e2b155') {
  const line = (points, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    for (const [a, b] of points) g.lineTo(ox + (dir > 0 ? a : 1 - a) * s, oy + b * s);
    g.closePath();
    g.fill();
  };
  if (kind === 'chute') {
    line([[0, 0.05], [0.09, 0.05], [0.09, 0.28], [1, 0.86], [1, 0.98], [0, 0.38]], metal);
  } else if (kind === 'split') {
    line([[0.5, 0.42], [1, 0.9], [0.86, 0.99], [0.5, 0.64], [0.14, 0.99], [0, 0.9]], '#d98a5c');
    line([[0.08, 0.05], [0.42, 0.28], [0.42, 0.38], [0.08, 0.16]], metal);
    line([[0.92, 0.05], [0.58, 0.28], [0.58, 0.38], [0.92, 0.16]], metal);
  } else if (kind === 'bucket') {
    line([[0.08, 0.2], [0.19, 0.2], [0.28, 0.78], [0.72, 0.78], [0.81, 0.2], [0.92, 0.2], [0.81, 0.9], [0.19, 0.9]], '#d98a5c');
  } else if (kind === 'wheel') {
    g.strokeStyle = metal;
    g.lineWidth = s * 0.08;
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI;
      g.beginPath();
      g.moveTo(ox + (0.5 - Math.cos(a) * 0.38) * s, oy + (0.5 - Math.sin(a) * 0.38) * s);
      g.lineTo(ox + (0.5 + Math.cos(a) * 0.38) * s, oy + (0.5 + Math.sin(a) * 0.38) * s);
      g.stroke();
    }
    g.fillStyle = '#ff6a5a';
    g.beginPath();
    g.arc(ox + s / 2, oy + s / 2, s * 0.14, 0, Math.PI * 2);
    g.fill();
  }
}

/** The board, for the start screen. */
export function drawBoard(canvas) {
  const g = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  g.clearRect(0, 0, w, h);
  const s = Math.min(w / 5.4, h / 6.3), ox = (w - 5 * s) / 2, oy = s * 0.55;
  const box = (a, b, c, d, r, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(a, b, c, d, r);
    g.fill();
  };
  box(ox - s * 0.14, 0, s * 5.28, h, s * 0.12, '#5b3a24');
  box(ox, s * 0.1, s * 5, h - s * 0.4, s * 0.06, '#c89b66');
  g.fillStyle = 'rgba(58, 32, 12, 0.7)';
  for (let r = 0; r < 4; r += 1) for (let c = 0; c < 5; c += 1) {
    g.beginPath();
    g.arc(ox + (c + 0.5) * s, oy + (r + 0.5) * s, s * 0.05, 0, Math.PI * 2);
    g.fill();
  }
  const stream = (points, colour) => {
    g.strokeStyle = colour;
    g.lineWidth = s * 0.17;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    for (const [a, b] of points) g.lineTo(ox + a * s, oy + b * s);
    g.stroke();
  };
  drawPiece(g, 'chute', ox + s, oy + s * 0.4, s, 1);
  drawPiece(g, 'chute', ox + s * 2, oy + s * 1.9, s, 1);
  drawPiece(g, 'chute', ox + s * 4, oy + s * 1.0, s, -1);
  stream([[1.5, -0.2], [1.5, 0.86], [2.03, 1.2], [2.4, 1.8], [2.5, 2.42], [3.05, 2.8], [3.45, 3.5], [3.5, 4.3]], HUE_CSS.blue);
  stream([[4.5, -0.2], [4.5, 1.46], [3.97, 1.82], [3.7, 2.6], [3.62, 3.4], [3.55, 4.4]], HUE_CSS.yellow);
  box(ox + s * 3.14, oy + s * 4.25, s * 0.72, s * 0.95, s * 0.06, HUE_CSS.green);
  g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  g.lineWidth = s * 0.05;
  g.strokeRect(ox + s * 3.1, oy + s * 3.75, s * 0.8, s * 1.47);
  for (const [c, colour] of [[1, HUE_CSS.blue], [4, HUE_CSS.yellow]]) {
    box(ox + (c + 0.36) * s, oy - s * 0.42, s * 0.28, s * 0.32, s * 0.05, '#e2b155');
    box(ox + (c + 0.2) * s, oy - s * 0.52, s * 0.6, s * 0.13, s * 0.06, colour);
  }
}

/** The water's sounds and the board's, made as they play. */
export class BrookSounds {
  constructor() {
    this.on = true;
    this.context = null;
    this.turned = new Map();
  }

  wake() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) {
      const ctx = new Context();
      this.context = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = 0.8;
      const squeeze = ctx.createDynamicsCompressor();
      squeeze.threshold.value = -16;
      this.out.connect(squeeze).connect(ctx.destination);
      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1500;
      band.Q.value = 0.6;
      this.trickle = ctx.createGain();
      this.trickle.gain.value = 0;
      source.connect(band).connect(this.trickle).connect(this.out);
      source.start();
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() { return Boolean(this.on && this.context && this.context.state === 'running'); }
  setOn(on) {
    this.on = Boolean(on);
    if (this.context) this.out.gain.setTargetAtTime(on ? 0.8 : 0, this.context.currentTime, 0.03);
  }

  tone(type, from, to, length, level, wait = 0) {
    const ctx = this.context;
    const at = ctx.currentTime + wait;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length * 0.8);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(this.out);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  hear(events) {
    if (!this.ready) return;
    let small = 0;
    for (const event of events) {
      const { type } = event;
      // A drop on metal, wood or water; a few of them a frame are plenty.
      if (type === 'land' && small < 2) { small += 1; const f = 620 + (6 - event.piece.r) * 95 + Math.random() * 160; this.tone('sine', f, f * 1.5, 0.07, 0.035 + Math.min(0.04, event.drop * 0.012)); }
      if (type === 'spill' && small < 2) { small += 1; this.tone('sine', 300 + Math.random() * 120, 170, 0.06, 0.03); }
      if (type === 'in') this.tone('sine', 420 + event.all * 5, 640 + event.all * 9, 0.09, 0.05);
      if (type === 'set' || type === 'out') { this.tone('triangle', 240, 130, 0.07, 0.2); this.tone('sine', 1900, 1500, 0.05, 0.03); }
      if (type === 'turned') this.tone('triangle', 330, 420, 0.07, 0.15);
      if (type === 'open' || type === 'shut') { this.tone('triangle', 520, 700, 0.06, 0.08); this.tone('triangle', 640, 520, 0.06, 0.08, 0.09); }
      if (type === 'gate') { this.tone('square', 120, 80, 0.12, 0.08); this.tone('sine', 660, 880, 0.35, 0.09, 0.05); }
      if (type === 'tip') { this.tone('triangle', 150, 90, 0.16, 0.2); this.tone('sine', 520, 210, 0.4, 0.09, 0.08); }
      if (type === 'right') [0, 4, 7].forEach((n, i) => this.tone('sine', 523.25 * 2 ** (n / 12), 523.25 * 2 ** (n / 12), 0.5, 0.1, i * 0.08));
      if (type === 'done') this.tune(event.stars);
    }
  }

  tune(stars) {
    const notes = stars ? [0, 4, 7, 12, ...(stars > 1 ? [16] : []), ...(stars > 2 ? [19, 24] : [])] : [3, 0];
    notes.forEach((n, i) => {
      const f = (stars ? 523.25 : 261.63) * 2 ** (n / 12);
      this.tone('sine', f, f, 0.7, 0.13, 0.35 + i * 0.12);
      this.tone('triangle', f * 2, f * 2, 0.3, 0.03, 0.35 + i * 0.12);
    });
  }

  update(game, playing) {
    if (!this.context) return;
    const falling = playing && game.running ? game.drops.length : 0;
    this.trickle.gain.setTargetAtTime(Math.min(0.055, falling * 0.0016), this.context.currentTime, 0.12);
    if (!this.ready || !playing) return;
    // A clack for each paddle that comes round.
    for (const [piece, part] of game.parts) {
      if (piece.kind !== 'wheel') continue;
      const paddle = Math.floor(part.spin / (Math.PI / 4));
      if (this.turned.has(piece) && this.turned.get(piece) !== paddle && paddle > 0) this.tone('triangle', piece.stiff ? 170 : 300, piece.stiff ? 110 : 210, 0.05, 0.1);
      this.turned.set(piece, paddle);
    }
  }
}

/** What a level asks for, in words. */
export function goalWords(level) {
  const glasses = level.glasses.map((glass) => `${glass.need} ml of ${glass.hue}`);
  return `Fill ${glasses.length > 1 ? 'the glasses' : 'the glass'} to ${glasses.length > 1 ? 'their marks' : 'its mark'}: ${glasses.join(' and ')}.`;
}

/** What went wrong, in words. */
export function missWords(level, caught) {
  for (const [i, glass] of level.glasses.entries()) {
    const all = caught[i][0] + caught[i][1];
    if (all < glass.need) return `The ${glass.hue} glass got ${Math.round(all)} of ${glass.need} ml.`;
  }
  const green = level.glasses.some((glass) => glass.hue === 'green');
  return green ? 'A glass is the wrong colour. Green wants as much blue as yellow.' : 'A glass has the wrong colour in it.';
}

export { PIECES };
