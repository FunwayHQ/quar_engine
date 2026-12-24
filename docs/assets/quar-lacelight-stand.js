/**
 * Lacelight's stand: a low round one that turns slowly with a pair on it, as
 * in a shop's window, one shoe flat and one tilted on a block. In metres, its
 * foot on the ground, y up. The page's Three.js is handed in.
 */
import { asLight, pictureTexture, repainted, roundedBox } from './quar-shared.js?v=66e4bd7ac0';

/** Half its width, and how high its top is. */
export const STAND = { radius: 0.235, high: 0.034 };
/** One turn takes so long, in seconds. */
const TURN_S = 26;
/** Where the two stand on it: across, up, along; turned about y, and tilted, heel up. */
const PLACES = {
  right: { at: [-0.070, 0, 0.028], turn: 0.16, tilt: 0 },
  left: { at: [0.084, 0, 0.004], turn: -0.26, tilt: 0.33 },
};
const BLOCK = { wide: 0.074, high: 0.070, deep: 0.052, at: [0.103, -0.068] };

/** The top: honed stone with a thin inlaid ring, and the name round its edge. */
function paintTop(canvas, { ring }) {
  const n = canvas.width;
  const ctx = canvas.getContext('2d');
  const middle = n / 2;
  const stone = ctx.createRadialGradient(middle, middle, 0, middle, middle, middle);
  stone.addColorStop(0, '#f6f3fb');
  stone.addColorStop(1, '#e6e0f0');
  ctx.fillStyle = stone;
  ctx.fillRect(0, 0, n, n);
  // Turned on a lathe: fine rings, hardly seen.
  ctx.lineWidth = 1;
  for (let r = 6; r < middle; r += 5) {
    ctx.strokeStyle = `rgba(60, 40, 110, ${0.018 + 0.016 * Math.sin(r * 1.7)})`;
    ctx.beginPath();
    ctx.arc(middle, middle, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = ring;
  ctx.lineWidth = n * 0.0055;
  ctx.beginPath();
  ctx.arc(middle, middle, middle * 0.80, 0, Math.PI * 2);
  ctx.stroke();
  const round = (words, from) => {
    ctx.font = `600 ${Math.round(n * 0.036)}px "Atkinson Hyperlegible Next", "Atkinson Hyperlegible", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2b1a55';
    const apart = 0.062;
    [...words].forEach((letter, i) => {
      const a = from + (i - (words.length - 1) / 2) * apart;
      ctx.save();
      ctx.translate(middle + Math.sin(a) * middle * 0.895, middle + Math.cos(a) * middle * 0.895);
      ctx.rotate(-a);
      ctx.fillText(letter, 0, 0);
      ctx.restore();
    });
  };
  round('LACELIGHT', 0);
  round('QUAR ENGINE', Math.PI);
}

export class ShoeStand {
  /** `shoes`: gives a pair's two shoes as they are worn, by side: `{ root, hover }`; theirs are drawn again here, not made again. */
  constructor(THREE, { shoes, still = false }) {
    this.THREE = THREE;
    this.shoes = shoes;
    this.still = still;
    this.turned = -0.5;
    this.pairs = new Map();
    this.root = new THREE.Group();
    this.root.name = 'lacelight-stand';
    this.root.visible = false;
    this.top = new THREE.Group();
    this.root.add(this.top);
    const { radius, high } = STAND;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 1024;
    paintTop(this.canvas, { ring: '#7a3be8' });
    this.picture = pictureTexture(THREE, this.canvas);
    Object.assign(this.picture, { colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
    const stone = new THREE.MeshPhysicalMaterial({ map: this.picture, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.18 });
    const side = new THREE.MeshPhysicalMaterial({ color: '#ded7ea', roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.18 });
    const dark = new THREE.MeshStandardMaterial({ color: '#17112a', roughness: 0.42, metalness: 0.35 });
    this.lit = new THREE.MeshStandardMaterial({ color: '#000000', roughness: 1, emissiveIntensity: 2.2 });

    // Turned on a lathe, from the middle of the top out over its edge and down.
    const turnedOut = (line) => new THREE.LatheGeometry(line.map(([r, y]) => new THREE.Vector2(r, y)), 72);
    const lip = 0.0045;
    const edge = [[radius - lip, high], [radius - lip * 0.3, high - lip * 0.3], [radius, high - lip], [radius, high - 0.013], [radius - 0.004, high - 0.0165], [radius - 0.012, high - 0.0165]];
    const face = new THREE.Mesh(new THREE.CircleGeometry(radius - lip, 72).rotateX(-Math.PI / 2), stone);
    face.position.y = high;
    const rim = new THREE.Mesh(turnedOut([...edge].reverse()), side);
    const light = new THREE.Mesh(turnedOut([[radius - 0.012, high - 0.0205], [radius - 0.012, high - 0.0165]]), this.lit);
    const foot = new THREE.Mesh(turnedOut([[radius - 0.022, 0], [radius - 0.017, 0.003], [radius - 0.017, high - 0.0205], [radius - 0.012, high - 0.0205]]), dark);
    const block = new THREE.Mesh(roundedBox(THREE, BLOCK.wide, BLOCK.high, BLOCK.deep, 0.004), side);
    block.position.set(BLOCK.at[0], high + BLOCK.high / 2 - 0.001, BLOCK.at[1]);
    block.rotation.set(0, PLACES.left.turn, 0);
    this.top.add(face, rim, block);
    this.root.add(light, foot);
    for (const one of [face, rim, foot, block]) one.castShadow = one.receiveShadow = true;

    // The ring's light on the floor round it.
    this.glow = { value: new THREE.Color() };
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(radius * 3.4, radius * 3.4).rotateX(-Math.PI / 2), new THREE.ShaderMaterial(asLight(THREE, {
      uniforms: { glow: this.glow },
      vertexShader: 'varying vec2 at; void main() { at = (uv * 2.0 - 1.0) * 1.7; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 glow; varying vec2 at; void main() { float d = length(at); float l = d < 0.9 ? 0.0 : pow(clamp(1.0 - (d - 0.92) / 0.75, 0.0, 1.0), 2.4) * 0.2; gl_FragColor = vec4(glow * l, 0.0); }',
    })));
    spill.position.y = 0.0014;
    spill.renderOrder = 5;
    this.root.add(spill);
  }

  /** A pair on the stand, its shoes' shapes and colours those of the ones worn. */
  pairOf(id) {
    if (this.pairs.has(id)) return this.pairs.get(id);
    const { THREE } = this;
    const group = new THREE.Group();
    const flames = [];
    for (const [side, { at, turn, tilt }] of Object.entries(PLACES)) {
      const { root, hover = 0 } = this.shoes(id, side);
      const one = root.clone(true);
      // Its middle over the group's own, so that it tilts about its toe.
      one.position.set(0, hover, -0.1475);
      const ball = new THREE.Group();
      ball.position.set(at[0], STAND.high, at[2]);
      ball.rotation.set(0, turn, 0);
      const tilted = new THREE.Group();
      const toe = 0.075;
      tilted.position.set(0, 0, toe);
      tilted.rotation.x = tilt;
      one.position.z -= toe;
      tilted.add(one);
      ball.add(tilted);
      group.add(ball);
      const from = root.children.filter((part) => part.name === 'flame');
      one.children.filter((part) => part.name === 'flame').forEach((part, i) => flames.push([part, from[i]]));
      // Its light on the floor is the worn shoe's; here the stand is under it.
      for (const part of one.children) if (part.name === 'spill') part.scale.setScalar(0.7);
    }
    group.visible = false;
    group.name = `stand-${id}`;
    this.top.add(group);
    const pair = { group, flames };
    this.pairs.set(id, pair);
    return pair;
  }

  /** The pair shown, and the light round the stand in its colour. */
  show(id, glow) {
    const shown = this.pairOf(id);
    for (const one of this.pairs.values()) one.group.visible = one === shown;
    this.glow.value.set(glow);
    this.lit.emissive.set(glow);
    paintTop(this.canvas, { ring: glow });
    repainted(this.picture, this.canvas);
  }

  /** Turned by hand, in radians. */
  turnBy(angle) {
    this.turned += angle;
  }

  update(dt, held = false) {
    if (!this.root.visible) return;
    if (!this.still && !held) this.turned += (dt / TURN_S) * Math.PI * 2;
    this.top.rotation.y = this.turned;
    for (const pair of this.pairs.values()) if (pair.group.visible) for (const [part, from] of pair.flames) part.scale.copy(from.scale);
  }
}
