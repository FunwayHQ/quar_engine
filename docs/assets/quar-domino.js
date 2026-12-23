/**
 * The domino run, drawn: lacquered dominoes stood where a finger draws
 * across the floor (one mesh for them all, each its own colour), the
 * stairs' wooden blocks, the three finales (a bell on a gallows, a ball on
 * a block with a ramp down from it, a flag on a pole), the line as it is
 * drawn, a mark at the end pieces are added to, and the run's own light
 * and shadow on the real floor. The rules, and how the dominoes fall, are
 * in `quar-domino-game.js`; this draws what they work out, and makes the
 * sounds.
 *
 * Nothing is downloaded: every piece is made here from simple shapes, its
 * textures drawn when the page opens. Sizes are metres; the root's origin
 * is on the floor where the first line began, y up, as the run's own axes
 * are.
 */

import {
  DOMINO, BALL, PADDLE, STAIRS, MOST, FINALES, seeded,
} from './quar-domino-game.js?v=1365a0fb61';

export {
  DOMINO, SPACING, MOST, CONNECT, STAIRS, FORK, FINALES, BALL, PADDLE, STEP_S, Run, seeded,
} from './quar-domino-game.js?v=1365a0fb61';

const { height: H, width: W, thick: T } = DOMINO;

/** The lacquers, in bands of five along the run. */
export const LACQUERS = ['#8a5cf0', '#ff6f61', '#ffb23e', '#25b8a8', '#f3ede0', '#4a7cf0'];
const BAND = 5;
/** A domino stood drops into place from this high, over this long. */
const DROP_M = 0.014;
const DROP_S = 0.16;
/** The line as it is drawn: a dot every this far, at most this many. */
const DOT_EVERY = 0.012;
const MOST_DOTS = 1200;
/** A press finds a standing domino this near where its line of sight comes down (metres), if it meets none. */
const PICK_REACH = 0.03;

function canvasOf(width, height = width) {
  if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement('canvas'), { width, height });
}

/**
 * A picture painted by `paint` (which makes a canvas and paints it), as a
 * texture that paints itself again when its canvas comes back. When the
 * browser resets its graphics (headless Chromium does half a second into a
 * page, a phone may on coming back to one), a canvas painted meanwhile, or
 * before, comes back blank, and the dominoes' faces were drawn black.
 * `map.repaint()` does it by hand (after the renderer's context is back).
 */
function texture(THREE, paint, { repeat = true, colour = true } = {}) {
  const canvas = paint();
  const map = new THREE.CanvasTexture(canvas);
  map.repaint = () => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(paint(), 0, 0);
    map.needsUpdate = true;
  };
  if (typeof canvas.addEventListener === 'function') canvas.addEventListener('contextrestored', map.repaint);
  if (repeat) {
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
  }
  if (colour) map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** A domino's face: white lacquer (coloured by each domino's own), a line across its middle and pips sunk in it. */
function facePicture(width = 128, height = 256) {
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  // The line across, sunk.
  ctx.fillStyle = 'rgba(40, 30, 60, 0.55)';
  ctx.fillRect(width * 0.14, height / 2 - 2, width * 0.72, 4);
  // A brass spinner in its middle.
  ctx.fillStyle = '#c9a45a';
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, width * 0.06, 0, Math.PI * 2);
  ctx.fill();
  // Three pips on each half, corner to corner.
  const pip = (u, v) => {
    const x = u * width;
    const y = v * height;
    const r = width * 0.085;
    const shade = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    shade.addColorStop(0, 'rgba(30, 22, 48, 0.95)');
    shade.addColorStop(1, 'rgba(60, 48, 80, 0.75)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const half of [0, 0.5]) {
    pip(0.28, half + 0.1);
    pip(0.5, half + 0.25);
    pip(0.72, half + 0.4);
  }
  return canvas;
}

/** Beech, for the stairs' blocks and the finales' wood. */
function woodPicture(width = 256, height = 64) {
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d');
  const random = seeded(23);
  ctx.fillStyle = '#dcb27c';
  ctx.fillRect(0, 0, width, height);
  for (let line = 0; line < 34; line += 1) {
    const y0 = random() * height;
    const wave = 1 + random() * 3;
    ctx.strokeStyle = random() < 0.5 ? `rgba(160,104,52,${0.16 + random() * 0.22})` : `rgba(248,214,164,${0.14 + random() * 0.2})`;
    ctx.lineWidth = 0.6 + random() * 1.4;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 8) {
      const y = y0 + Math.sin((x / width) * Math.PI * 2 * wave + line) * 2;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return canvas;
}

/** A marble: a violet swirl through milky glass. */
function marblePicture(width = 256, height = 128) {
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4f0fb';
  ctx.fillRect(0, 0, width, height);
  const random = seeded(5);
  for (let band = 0; band < 3; band += 1) {
    ctx.strokeStyle = ['#7a46e0', '#ff6f61', '#3f2a8c'][band];
    ctx.lineWidth = [14, 6, 4][band];
    ctx.beginPath();
    const phase = random() * Math.PI * 2;
    for (let x = 0; x <= width; x += 4) {
      const y = height / 2 + Math.sin((x / width) * Math.PI * 4 + phase) * height * 0.28 * (1 - band * 0.2);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return canvas;
}

/** A rounded rectangle, its bottom middle at (0, y0). */
function roundedRect(THREE, width, height, radius, y0 = 0) {
  const shape = new THREE.Shape();
  const x0 = -width / 2;
  const x1 = width / 2;
  const y1 = y0 + height;
  shape.moveTo(x0 + radius, y0);
  shape.lineTo(x1 - radius, y0);
  shape.quadraticCurveTo(x1, y0, x1, y0 + radius);
  shape.lineTo(x1, y1 - radius);
  shape.quadraticCurveTo(x1, y1, x1 - radius, y1);
  shape.lineTo(x0 + radius, y1);
  shape.quadraticCurveTo(x0, y1, x0, y1 - radius);
  shape.lineTo(x0, y0 + radius);
  shape.quadraticCurveTo(x0, y0, x0 + radius, y0);
  return shape;
}

/**
 * A domino in its own axes: x across, y up, z forward, the middle of its
 * base's front edge (what it turns about) at the origin; its faces are the
 * first group (with their pips), its edges the second.
 */
function dominoGeometry(THREE) {
  const bevel = 0.0011;
  const shape = roundedRect(THREE, W - 2 * bevel, H - 2 * bevel, 0.0016, bevel);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: T - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 3,
  });
  geometry.translate(0, 0, -T + bevel);
  // The faces' pictures: across and up the face, whole.
  const uv = geometry.attributes.uv;
  const position = geometry.attributes.position;
  const faces = geometry.groups[0];
  for (let i = faces.start; i < faces.start + faces.count; i += 1) {
    uv.setXY(i, position.getX(i) / W + 0.5, position.getY(i) / H);
  }
  return geometry;
}

/** A box of the given size, its base's middle at the origin. */
function boxOn(THREE, x, y, z) {
  return new THREE.BoxGeometry(x, y, z).translate(0, y / 2, 0);
}

/** A wedge: the ramp down from the ball's block, `length` along +x, `top` high at x = 0, `width` across. */
function rampGeometry(THREE, length, top, width) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(length, 0);
  shape.lineTo(0, top);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geometry.translate(0, 0, -width / 2);
  return geometry;
}

/** A bell's outline, turned: its crown at the top (y 0), its mouth `height` below. */
function bellGeometry(THREE, radius, height) {
  const points = [];
  const steps = 14;
  for (let k = 0; k <= steps; k += 1) {
    const t = k / steps;
    // A waist that flares to a lip.
    const r = radius * (0.32 + 0.42 * t + 0.26 * t ** 4);
    points.push(new THREE.Vector2(r, -height * t));
  }
  points.push(new THREE.Vector2(radius * 0.92, -height * 1.02));
  points.unshift(new THREE.Vector2(0.0001, 0));
  return new THREE.LatheGeometry(points, 28);
}

/** An arrow lying flat, pointing along +z, its tail at the origin. */
function arrowGeometry(THREE, length, width) {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.18, 0);
  shape.lineTo(width * 0.18, 0);
  shape.lineTo(width * 0.18, length * 0.55);
  shape.lineTo(width / 2, length * 0.55);
  shape.lineTo(0, length);
  shape.lineTo(-width / 2, length * 0.55);
  shape.lineTo(-width * 0.18, length * 0.55);
  shape.closePath();
  return new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2);
}

/** A finale's turn: its x along the way the run goes, as the run's axes have it. */
function turnFor(THREE, fx, fz) {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-fz, fx));
}

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class DominoSet {
  constructor(THREE) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.name = 'domino run';
    this.time = 0;
    this.makeMaterials();

    // The dominoes: one mesh for all of them.
    this.dominoes = new THREE.InstancedMesh(dominoGeometry(THREE), [this.materials.face, this.materials.edge], MOST);
    this.dominoes.name = 'dominoes';
    this.dominoes.count = 0;
    this.sent = new Float64Array(MOST * 6).fill(NaN); // each one's place and turn as last drawn
    this.dominoes.castShadow = true;
    this.dominoes.receiveShadow = true;
    this.dominoes.frustumCulled = false;
    this.dominoes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MOST; i += 1) {
      this.dominoes.setColorAt(i, new THREE.Color(LACQUERS[Math.floor(i / BAND) % LACQUERS.length]));
    }
    this.root.add(this.dominoes);
    this.born = [];

    // The stairs' blocks and the finales, made again whenever the run changes.
    this.pieces = new THREE.Group();
    this.pieces.name = 'stairs and finales';
    this.root.add(this.pieces);
    this.built = { key: '', pieces: '' };
    this.finaleParts = [];

    // The line as it is drawn, in dots.
    this.dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0034, 12).rotateX(-Math.PI / 2), this.materials.dot, MOST_DOTS);
    this.dots.name = 'the line drawn';
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 4;
    this.root.add(this.dots);
    this.dotsFade = 0;

    // The end the next piece goes on.
    this.endMark = new THREE.Mesh(arrowGeometry(THREE, 0.05, 0.04), this.materials.mark);
    this.endMark.name = 'the end pieces go on';
    this.endMark.renderOrder = 5;
    this.endMark.visible = false;
    this.root.add(this.endMark);

    // Its own light: the sky's from above, the sun's at a slant, casting.
    this.sky = new THREE.HemisphereLight(0xf4f2ff, 0x4a4440, 0.95);
    this.root.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xfff0dc, 2.3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.root.add(this.sun, this.sun.target);

    // Its shadow on the real floor.
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: 0x0c1014, opacity: 0.34, depthWrite: false }),
    );
    this.floor.name = 'shadow on the floor';
    this.floor.receiveShadow = true;
    this.floor.renderOrder = -1;
    this.floor.position.y = 0.0004;
    this.root.add(this.floor);
    this.extent = { x0: -0.3, x1: 0.3, z0: -0.3, z1: 0.3 };

    // One of each piece, shown only while everything is made ready.
    this.samples = new THREE.Group();
    this.samples.name = 'samples, made ready';
    this.samples.visible = false;
    this.samples.add(this.makeBlock({ x: 0.2, z: 0, fx: 1, fz: 0, along: 0.02, across: STAIRS.width / 2, top: 0.03 }));
    for (const [n, kind] of FINALES.entries()) {
      const finale = { kind, x: -0.2 + n * 0.12, z: 0.15, fx: 1, fz: 0 };
      this.samples.add(this.makeFinale(finale).group);
    }
    const marble = this.mesh(new THREE.SphereGeometry(BALL.radius, 28, 18), this.materials.marble, 'ball');
    marble.position.set(0.1, BALL.radius, 0.1);
    this.samples.add(marble);
    this.root.add(this.samples);
    this.temp = { matrix: new THREE.Matrix4(), turn: new THREE.Matrix4(), k: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), f: new THREE.Vector3() };
    this.fitShadow();
  }

  makeMaterials() {
    const { THREE } = this;
    const face = texture(THREE, () => facePicture(), { repeat: false });
    const wood = texture(THREE, () => woodPicture());
    const marble = texture(THREE, () => marblePicture());
    const lacquer = { roughness: 0.3, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.12 };
    this.materials = {
      face: new THREE.MeshPhysicalMaterial({ ...lacquer, map: face }),
      edge: new THREE.MeshPhysicalMaterial({ ...lacquer }),
      wood: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.5, metalness: 0 }),
      paint: new THREE.MeshStandardMaterial({ color: '#2d2346', roughness: 0.45 }),
      brass: new THREE.MeshStandardMaterial({ color: '#d9a94a', roughness: 0.22, metalness: 1 }),
      steel: new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.3, metalness: 1 }),
      cloth: new THREE.MeshStandardMaterial({ color: '#ff6f61', roughness: 0.85, side: THREE.DoubleSide }),
      marble: new THREE.MeshPhysicalMaterial({ map: marble, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }),
      dot: new THREE.MeshBasicMaterial({ color: '#d8c2ff', transparent: true, opacity: 0.9, depthWrite: false }),
      mark: new THREE.MeshBasicMaterial({ color: '#b48cff', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    };
  }

  /** A mesh casting and taking shadows. */
  mesh(geometry, material, name) {
    const mesh = new this.THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** One of the stairs' blocks: beech, from the floor to its top. */
  makeBlock(block) {
    const { THREE } = this;
    const mesh = this.mesh(boxOn(THREE, block.along * 2, block.top, block.across * 2), this.materials.wood, 'a step');
    mesh.position.set(block.x, 0, block.z);
    mesh.quaternion.copy(turnFor(THREE, block.fx, block.fz));
    return mesh;
  }

  /**
   * A finale, in its own axes: x along the run from its near face (where
   * the last domino strikes), y up. The bell and the flag have a flap
   * there, hung from its top, which the last domino swings back.
   */
  makeFinale(finale) {
    const { THREE } = this;
    const m = this.materials;
    const group = new THREE.Group();
    group.name = `finale: ${finale.kind}`;
    group.position.set(finale.x, 0, finale.z);
    group.quaternion.copy(turnFor(THREE, finale.fx, finale.fz));
    const parts = { kind: finale.kind, group, swing: 0, spin: 0, struckAt: null };

    if (finale.kind === 'ball') {
      const block = this.mesh(boxOn(THREE, BALL.block, BALL.top, BALL.block), m.wood, 'the ball\'s block');
      block.position.x = BALL.block / 2;
      const ramp = this.mesh(rampGeometry(THREE, BALL.ramp, BALL.top, BALL.block), m.wood, 'the ramp');
      ramp.position.x = BALL.block;
      group.add(block, ramp);
      return parts;
    }

    // The flap, hung from an axle at its top, between two posts.
    const flapHeight = PADDLE.height - 0.006;
    const hinge = new THREE.Group();
    hinge.position.set(PADDLE.thick / 2, PADDLE.height, 0);
    const flap = this.mesh(new THREE.BoxGeometry(PADDLE.thick, flapHeight, PADDLE.width).translate(0, -flapHeight / 2 - 0.003, 0), m.paint, 'the flap');
    hinge.add(flap);
    const axle = this.mesh(new THREE.CylinderGeometry(0.0022, 0.0022, PADDLE.width + 0.016, 10).rotateX(Math.PI / 2), m.steel, 'axle');
    hinge.add(axle);
    group.add(hinge);
    for (const side of [-1, 1]) {
      const post = this.mesh(boxOn(THREE, 0.008, PADDLE.height + 0.006, 0.006), m.wood, 'post');
      post.position.set(PADDLE.thick / 2, 0, side * (PADDLE.width / 2 + 0.008));
      group.add(post);
    }
    const plate = this.mesh(boxOn(THREE, finale.kind === 'bell' ? 0.09 : 0.06, 0.004, 0.1), m.wood, 'base');
    plate.position.x = finale.kind === 'bell' ? 0.042 : 0.027;
    group.add(plate);
    parts.hinge = hinge;

    if (finale.kind === 'bell') {
      // A gallows, the bell hung from its bar, and a hammer on the flap's back.
      const at = 0.07;
      for (const side of [-1, 1]) {
        const post = this.mesh(boxOn(THREE, 0.007, 0.13, 0.007), m.wood, 'gallows post');
        post.position.set(at, 0, side * 0.04);
        group.add(post);
      }
      const bar = this.mesh(new THREE.BoxGeometry(0.009, 0.009, 0.092), m.wood, 'gallows bar');
      bar.position.set(at, 0.132, 0);
      group.add(bar);
      // The bell hangs on a rod from the bar, its waist at the hammer's height.
      const hanger = new THREE.Group();
      hanger.position.set(at, 0.128, 0);
      const cord = this.mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.046, 6).translate(0, -0.023, 0), m.steel, 'bell rod');
      const bell = this.mesh(bellGeometry(THREE, 0.021, 0.034), m.brass, 'bell');
      bell.position.y = -0.046;
      const crown = this.mesh(new THREE.TorusGeometry(0.004, 0.0013, 6, 12), m.brass, 'crown');
      crown.position.y = -0.044;
      hanger.add(cord, bell, crown);
      group.add(hanger);
      parts.hanger = hanger;
      // The hammer, on the flap's back: the flap swung back strikes the bell with it.
      const rod = this.mesh(new THREE.CylinderGeometry(0.0013, 0.0013, 0.03, 6).rotateZ(Math.PI / 2), m.steel, 'hammer rod');
      rod.position.set(PADDLE.thick / 2 + 0.015, -0.03, 0);
      const head = this.mesh(new THREE.SphereGeometry(0.0055, 12, 8), m.steel, 'hammer');
      head.position.set(PADDLE.thick / 2 + 0.031, -0.03, 0);
      hinge.add(rod, head);
      return parts;
    }

    // The flag: a pole, a pulley at its top, and a pennant that runs up it.
    const pole = this.mesh(new THREE.CylinderGeometry(0.0022, 0.0028, 0.24, 10).translate(0, 0.12, 0), m.steel, 'pole');
    pole.position.set(0.034, 0, 0);
    const knob = this.mesh(new THREE.SphereGeometry(0.0045, 12, 8), m.brass, 'knob');
    knob.position.set(0.034, 0.243, 0);
    group.add(pole, knob);
    const pennant = new THREE.Group();
    pennant.position.set(0.034, 0.03, 0);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.075, -0.022);
    shape.lineTo(0, -0.044);
    shape.closePath();
    const cloth = this.mesh(new THREE.ShapeGeometry(shape, 1), m.cloth, 'pennant');
    // The pennant streams across the run, so that it is seen from where the run is drawn.
    cloth.rotation.y = -Math.PI / 2;
    pennant.add(cloth);
    group.add(pennant);
    parts.pennant = pennant;
    parts.cloth = cloth;
    return parts;
  }

  /** The stairs and finales made again where the run has changed them. */
  sync(run) {
    const pieces = `${run.blocks.length}:${run.finales.map((f) => `${f.kind}${f.x.toFixed(4)}${f.z.toFixed(4)}`).join(',')}`;
    const key = `${run.count}:${pieces}`;
    if (key === this.built.key) return;
    this.built.key = key;
    if (pieces !== this.built.pieces) {
      this.built.pieces = pieces;
      for (const child of this.pieces.children.slice()) {
        this.pieces.remove(child);
        child.traverse((node) => {
          if (node.geometry) node.geometry.dispose();
        });
      }
      for (const block of run.blocks) this.pieces.add(this.makeBlock(block));
      this.finaleParts = run.finales.map((finale) => {
        const parts = this.makeFinale(finale);
        this.pieces.add(parts.group);
        return parts;
      });
      this.ball = null;
      const ballFinale = run.finales.find((f) => f.kind === 'ball');
      if (ballFinale) {
        this.ball = this.mesh(new this.THREE.SphereGeometry(BALL.radius, 28, 18), this.materials.marble, 'ball');
        this.pieces.add(this.ball);
      }
    }
    if (run.count < this.born.length) this.born.length = run.count;
    this.measure(run);
  }

  /** How far the run reaches, for its shadow. */
  measure(run) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    const take = (x, z, r) => {
      x0 = Math.min(x0, x - r);
      x1 = Math.max(x1, x + r);
      z0 = Math.min(z0, z - r);
      z1 = Math.max(z1, z + r);
    };
    for (const d of run.dominoes) take(d.x, d.z, H * 1.2);
    for (const finale of run.finales) {
      const reach = finale.kind === 'ball' ? BALL.block + BALL.ramp + BALL.rolls : 0.25;
      take(finale.x, finale.z, 0.12);
      take(finale.x + finale.fx * reach, finale.z + finale.fz * reach, 0.08);
    }
    if (x0 > x1) {
      x0 = -0.3;
      x1 = 0.3;
      z0 = -0.3;
      z1 = 0.3;
    }
    this.extent = { x0, x1, z0, z1 };
    this.fitShadow();
  }

  /** The shadow's box and the floor that takes it, as large as the run at the size it is drawn. */
  fitShadow() {
    const { THREE } = this;
    const scale = this.root.getWorldScale(new THREE.Vector3()).x || 1;
    const { x0, x1, z0, z1 } = this.extent;
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const reach = Math.max(x1 - x0, z1 - z0) / 2 + 0.15;
    this.floor.position.set(mx, 0.0004, mz);
    this.floor.scale.set(reach * 2.2, 1, reach * 2.2);
    this.sun.position.set(mx + 0.8, 2.2, mz + 1.0);
    this.sun.target.position.set(mx, 0, mz);
    const camera = this.sun.shadow.camera;
    camera.left = -reach * scale;
    camera.right = reach * scale;
    camera.top = reach * scale;
    camera.bottom = -reach * scale;
    camera.near = 0.3 * scale;
    camera.far = 6 * scale;
    camera.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.003 * scale;
  }

  /** A domino just stood: it drops into place. */
  stood(index) {
    this.born[index] = this.time;
  }

  /**
   * Each frame: every domino where the run has it, the finales moved by
   * what struck them, the ball, the line drawn, and the end pieces go on.
   */
  update(dt, run, { line = null, end = null, slow = 1 } = {}) {
    const { THREE } = this;
    this.time += dt;
    const { matrix, turn, k, up, f } = this.temp;
    const count = run.count;
    this.dominoes.count = count;
    // Only those that have moved are worked out again, and sent only then.
    const { sent } = this;
    let moved = false;
    for (let i = 0; i < count; i += 1) {
      const d = run.dominoes[i];
      let drop = 0;
      const born = this.born[i];
      if (born !== undefined) {
        const age = (this.time - born) / DROP_S;
        if (age < 1) drop = DROP_M * (1 - ease(age));
        else this.born[i] = undefined;
      }
      const s = i * 6;
      const y = d.y + drop;
      if (sent[s] === d.x && sent[s + 1] === y && sent[s + 2] === d.z && sent[s + 3] === d.fx && sent[s + 4] === d.fz && sent[s + 5] === d.turn) continue;
      moved = true;
      sent[s] = d.x;
      sent[s + 1] = y;
      sent[s + 2] = d.z;
      sent[s + 3] = d.fx;
      sent[s + 4] = d.fz;
      sent[s + 5] = d.turn;
      f.set(d.fx, 0, d.fz);
      k.set(d.fz, 0, -d.fx);
      matrix.makeBasis(k, up, f);
      turn.makeRotationX(d.turn);
      matrix.multiply(turn);
      matrix.setPosition(d.x + (d.fx * T) / 2, y, d.z + (d.fz * T) / 2);
      this.dominoes.setMatrixAt(i, matrix);
    }
    if (moved) {
      this.dominoes.instanceMatrix.needsUpdate = true;
      this.dominoes.boundingSphere = null;
    }

    // The finales: a flap struck swings back and settles on what leans on it; the bell swings and the flag runs up.
    for (const [n, parts] of this.finaleParts.entries()) {
      const finale = run.finales[n];
      if (!finale) continue;
      if (finale.struck && parts.struckAt === null) {
        parts.struckAt = this.time;
        parts.spin = 9;
      }
      if (!finale.struck && parts.struckAt !== null) {
        parts.struckAt = null;
        parts.swing = 0;
        parts.spin = 0;
      }
      const step = dt * slow;
      if (parts.hinge) {
        // A spring back to hanging straight; it cannot swing forward past where it hangs.
        parts.spin += (-140 * parts.swing - 6 * parts.spin) * step;
        parts.swing += parts.spin * step;
        if (parts.swing < 0) {
          parts.swing = 0;
          parts.spin = Math.max(0, -parts.spin * 0.3);
        }
        // Its foot swings back, away from the run.
        parts.hinge.rotation.z = parts.swing * 0.3;
      }
      const since = parts.struckAt === null ? null : (this.time - parts.struckAt) * slow;
      if (parts.hanger) {
        parts.hanger.rotation.z = since === null ? 0 : 0.28 * Math.exp(-since * 1.4) * Math.sin(since * 11);
      }
      if (parts.pennant) {
        const rise = since === null ? 0 : ease(Math.min(1, since / 1.2));
        parts.pennant.position.y = 0.03 + 0.205 * rise;
        parts.cloth.rotation.x = since === null ? 0 : 0.18 * Math.sin(this.time * 6.5) * rise;
      }
    }

    // The ball, rolling.
    if (this.ball) {
      const place = run.ballPlace();
      if (place) {
        this.ball.position.set(place.x, place.y, place.z);
        const axis = new THREE.Vector3(place.fz, 0, -place.fx);
        this.ball.quaternion.setFromAxisAngle(axis, place.turned);
      }
    }

    // The line as it is drawn, then fading.
    if (line && line.length > 1) {
      this.dotsFade = 1;
      this.placeDots(line);
    } else if (this.dots.count) {
      this.dotsFade = Math.max(0, this.dotsFade - dt * 3);
      this.materials.dot.opacity = 0.9 * this.dotsFade;
      if (this.dotsFade === 0) this.dots.count = 0;
    }

    // The end the next piece goes on, breathing.
    this.endMark.visible = Boolean(end);
    if (end) {
      const y = run.dominoes[end.index] ? run.dominoes[end.index].y : 0;
      this.endMark.position.set(end.x + end.way[0] * 0.022, 0.001 + y, end.z + end.way[1] * 0.022);
      this.endMark.rotation.set(0, Math.atan2(end.way[0], end.way[1]), 0);
      this.materials.mark.opacity = 0.55 + 0.35 * Math.sin(this.time * 4);
    }
  }

  placeDots(line) {
    const { matrix } = this.temp;
    let count = 0;
    let left = 0;
    for (let k = 1; k < line.length && count < MOST_DOTS; k += 1) {
      const [ax, az] = line[k - 1];
      const [bx, bz] = line[k];
      const length = Math.hypot(bx - ax, bz - az);
      let s = left;
      while (s <= length && count < MOST_DOTS) {
        const t = length ? s / length : 0;
        matrix.makeTranslation(ax + (bx - ax) * t, 0.0012, az + (bz - az) * t);
        this.dots.setMatrixAt(count, matrix);
        count += 1;
        s += DOT_EVERY;
      }
      left = s - length;
    }
    this.dots.count = count;
    this.dots.instanceMatrix.needsUpdate = true;
    this.materials.dot.opacity = 0.9;
  }

  /**
   * The standing domino a line of sight (in the world) meets, or the one
   * nearest where it comes down to a domino's middle height, within a
   * finger's reach; null if none.
   */
  dominoAlong(run, origin, direction) {
    const { THREE } = this;
    if (!run.count) return null;
    this.root.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster(new THREE.Vector3().fromArray(origin), new THREE.Vector3().fromArray(direction).normalize());
    for (const hit of raycaster.intersectObject(this.dominoes, false)) {
      const d = run.dominoes[hit.instanceId];
      if (d && d.turn < 0.01 && !d.awake) return hit.instanceId;
    }
    // Missed by a little: the nearest standing one to where the line comes down, in the run's axes.
    const toRun = this.root.matrixWorld.clone().invert();
    const from = new THREE.Vector3().fromArray(origin).applyMatrix4(toRun);
    const way = new THREE.Vector3().fromArray(direction).transformDirection(toRun);
    if (Math.abs(way.y) < 1e-4) return null;
    const t = (H / 2 - from.y) / way.y;
    if (!(t > 0)) return null;
    const x = from.x + way.x * t;
    const z = from.z + way.z * t;
    let found = null;
    let nearest = PICK_REACH;
    for (const [i, d] of run.dominoes.entries()) {
      if (d.turn >= 0.01 || d.awake) continue;
      const apart = Math.hypot(d.x - x, d.z - z);
      if (apart < nearest) {
        nearest = apart;
        found = i;
      }
    }
    return found;
  }

  /**
   * Everything the run draws made ready (its programs compiled, drawn
   * once), behind the start screen: a domino, a block, and each finale,
   * ahead of the camera.
   */
  /** Every picture painted again (call when the renderer's graphics context is back). */
  repaint() {
    for (const material of Object.values(this.materials)) if (material.map && material.map.repaint) material.map.repaint();
  }

  warmUp(renderer, scene, camera) {
    const { THREE } = this;
    const place = [this.root.position.clone(), this.root.quaternion.clone(), this.root.scale.clone()];
    const shown = this.root.visible;
    this.root.visible = true;
    this.samples.visible = true;
    this.endMark.visible = true;
    const { matrix } = this.temp;
    this.dominoes.count = 3;
    for (let i = 0; i < 3; i += 1) {
      matrix.makeTranslation(i * 0.05, 0, 0);
      this.dominoes.setMatrixAt(i, matrix);
    }
    this.dominoes.instanceMatrix.needsUpdate = true;
    this.sent.fill(NaN);
    this.dots.count = 2;
    camera.updateMatrixWorld();
    const ahead = new THREE.Vector3(0, -0.6, -1.2).applyMatrix4(camera.matrixWorld);
    this.root.position.copy(ahead);
    this.root.quaternion.identity();
    this.root.scale.setScalar(1);
    this.root.updateMatrixWorld(true);
    try {
      renderer.compile(scene, camera);
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    } finally {
      this.root.visible = shown;
      this.samples.visible = false;
      this.endMark.visible = false;
      this.dominoes.count = 0;
      this.dots.count = 0;
      this.root.position.copy(place[0]);
      this.root.quaternion.copy(place[1]);
      this.root.scale.copy(place[2]);
      this.root.updateMatrixWorld(true);
      renderer.clear();
    }
  }

  state() {
    return {
      drawn: this.dominoes.count,
      blocks: this.pieces.children.filter((child) => child.name === 'a step').length,
      finales: this.finaleParts.map((parts) => ({
        kind: parts.kind,
        swing: parts.swing,
        bell: parts.hanger ? parts.hanger.rotation.z : null,
        flag: parts.pennant ? parts.pennant.position.y : null,
      })),
      ball: this.ball ? this.ball.position.toArray() : null,
      dots: this.dots.count,
      endShown: this.endMark.visible,
    };
  }
}

/**
 * The line where the run begins, for the aim: a ring on the floor with a
 * domino standing ghostly in it.
 */
export function aimMark(THREE) {
  const group = new THREE.Group();
  group.name = 'aim';
  const material = new THREE.MeshBasicMaterial({ color: '#f4f0ff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.058, 40).rotateX(-Math.PI / 2), material);
  ring.renderOrder = 5;
  const ghost = new THREE.Mesh(
    boxOn(THREE, W, H, T),
    new THREE.MeshBasicMaterial({ color: '#b48cff', transparent: true, opacity: 0.45, depthWrite: false }),
  );
  ghost.renderOrder = 5;
  group.add(ring, ghost);
  return group;
}

// ---------------------------------------------------------------- sounds

/**
 * The run's sounds, made as they play (Web Audio): each domino's click on
 * the next, softer thuds as they land, a tick as each is stood, the bell,
 * the ball's tock and roll, the flag's rise, and a chime when every one has
 * fallen. In slow motion each is lower and longer.
 */
export class DominoSounds {
  constructor(context = null) {
    this.on = true;
    this.context = null;
    this.live = !context;
    this.roll = null;
    this.rate = 1;
    this.lastStood = 0;
    this.stoodNote = 0;
    if (context) this.attach(context);
  }

  attach(context) {
    this.context = context;
    const length = context.sampleRate * 2;
    this.noise = context.createBuffer(1, length, context.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = seeded(11);
    let low = 0;
    for (let i = 0; i < length; i += 1) {
      const white = random() * 2 - 1;
      low = 0.96 * low + 0.04 * white;
      data[i] = 0.6 * white + 2 * low;
    }
    this.out = context.createGain();
    this.out.gain.value = 0.8;
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.002;
    squeeze.release.value = 0.15;
    this.out.connect(squeeze).connect(context.destination);
    this.random = seeded(29);
  }

  /** From a tap: browsers let sound begin only then. */
  wake() {
    if (!this.live) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.attach(new Context());
    if (this.context.state === 'suspended') this.context.resume();
  }

  get ready() {
    return Boolean(this.on && this.context && (!this.live || this.context.state === 'running'));
  }

  /** A sound for `kind`, as loud as `strength` (0 to 1), at `when` on the context's clock. */
  play(kind, strength = 1, when = null, extra = {}) {
    if (!this.ready) return;
    const ctx = this.context;
    const now = when ?? ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = Math.min(1, Math.max(0.04, strength));
    out.connect(this.out);
    const make = SOUNDS[kind];
    if (make) make({ ctx, now, out, noise: this.noise, random: this.random, rate: this.rate, ...extra });
  }

  /** What has just happened in the run, heard. */
  hear(events) {
    if (!this.ready) return;
    for (const event of events) {
      switch (event.type) {
        case 'hit': this.play('click', Math.min(1, 0.3 + event.speed * 0.6)); break;
        case 'land': this.play('land', Math.min(0.8, 0.15 + event.speed * 0.35)); break;
        case 'stood': {
          // A tick as each is stood, up a scale; no more than a few dozen a second.
          const now = this.context.currentTime;
          if (now - this.lastStood < 0.03) break;
          this.lastStood = now;
          this.stoodNote = (this.stoodNote + 1) % 8;
          this.play('stood', 0.45, null, { note: this.stoodNote });
          break;
        }
        case 'built': this.play(event.what === 'fork' || event.what === 'stairs' ? 'clatter' : 'set', 0.7); break;
        case 'undone': this.play('undo', 0.6); break;
        case 'tip': this.play('tip', 0.6); break;
        case 'bell': this.play('bell', 1); break;
        case 'ball': this.play('ballHit', 0.9); break;
        case 'flag': this.play('flag', 0.9); break;
        case 'replay': this.play('rewind', 0.6); break;
        case 'settled':
          if (event.of > 0 && event.fallen === event.of) this.play('done', 0.6, this.context.currentTime + 0.25);
          break;
        default: break;
      }
    }
  }

  /** Each frame: the ball's roll, as loud as it is fast. */
  update(ball) {
    if (!this.ready || !ball || !ball.rolling || ball.speed < 0.02) {
      if (this.roll) this.stopRoll();
      return;
    }
    if (!this.roll) this.startRoll();
    const ctx = this.context;
    this.roll.band.frequency.setTargetAtTime(380 * this.rate * (0.8 + ball.speed * 0.5), ctx.currentTime, 0.05);
    this.roll.gain.gain.setTargetAtTime(Math.min(1, ball.speed / 0.8) * 0.12, ctx.currentTime, 0.04);
  }

  startRoll() {
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 380;
    band.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    source.connect(band).connect(gain).connect(this.out);
    source.start();
    this.roll = { source, band, gain };
  }

  stopRoll() {
    const { source, gain } = this.roll;
    const ctx = this.context;
    if (ctx) {
      gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
      source.stop(ctx.currentTime + 0.3);
    }
    this.roll = null;
  }
}

function tone({ ctx, now, out }, frequency, to, length, level, type = 'sine', at = 0) {
  const start = now + at;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  if (to !== frequency) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

function hiss({ ctx, now, out, noise, random }, low, high, length, level, { rise = 0.002, q = 0.8, at = 0 } = {}) {
  const start = now + at;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(low, start);
  if (high !== low) band.frequency.exponentialRampToValueAtTime(high, start + length);
  band.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + rise);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band).connect(gain).connect(out);
  source.start(start, random() * 1.2);
  source.stop(start + length + 0.02);
}

/** A struck bell: partials at their own ratios, each dying at its own rate. */
function bell(sound, frequency, level, at = 0, length = 1.6) {
  for (const [ratio, share, die] of [[1, 1, 1], [2.4, 0.5, 0.6], [3.9, 0.28, 0.42], [5.4, 0.16, 0.3], [0.5, 0.25, 1.3]]) {
    tone(sound, frequency * ratio, frequency * ratio, length * die, level * share, 'sine', at);
  }
}

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);
/** The scale the ticks climb as dominoes are stood: C major pentatonic. */
const STOOD_SCALE = [72, 74, 76, 79, 81, 84, 86, 88];

const SOUNDS = {
  // Lacquered wood on lacquered wood: a bright click with a little body.
  click: (s) => {
    const r = s.rate;
    const pitch = (0.9 + s.random() * 0.22) * r;
    const long = 1 / r;
    tone(s, 2600 * pitch, 2300 * pitch, 0.028 * long, 0.38);
    tone(s, 980 * pitch, 900 * pitch, 0.04 * long, 0.3);
    hiss(s, 5200 * pitch, 3800 * pitch, 0.018 * long, 0.42, { q: 1.4 });
  },
  // On the floor: lower and softer.
  land: (s) => {
    const r = s.rate;
    tone(s, 420 * r, 360 * r, 0.05 / r, 0.35);
    hiss(s, 1400 * r, 900 * r, 0.03 / r, 0.25, { q: 1 });
  },
  stood: (s) => {
    const f = NOTE(STOOD_SCALE[s.note % STOOD_SCALE.length]);
    tone(s, f, f, 0.07, 0.22, 'triangle');
    hiss(s, 4200, 3600, 0.012, 0.18, { q: 2 });
  },
  set: (s) => {
    tone(s, 520, 470, 0.06, 0.4);
    tone(s, 780, 700, 0.05, 0.25, 'sine', 0.05);
  },
  clatter: (s) => {
    for (let k = 0; k < 4; k += 1) {
      const pitch = 0.85 + s.random() * 0.3;
      tone(s, 1900 * pitch, 1700 * pitch, 0.03, 0.25, 'sine', k * 0.045);
      hiss(s, 4000 * pitch, 3000 * pitch, 0.02, 0.2, { q: 1.2, at: k * 0.045 });
    }
  },
  undo: (s) => {
    hiss(s, 2400, 700, 0.16, 0.3, { rise: 0.03, q: 0.7 });
    tone(s, 600, 420, 0.1, 0.18);
  },
  // A fingertip's push.
  tip: (s) => {
    tone(s, 1300, 1200, 0.03, 0.22);
    hiss(s, 3000, 2600, 0.02, 0.15, { q: 1.5 });
  },
  bell: (s) => {
    const r = s.rate;
    tone(s, 3400 * r, 3000 * r, 0.02, 0.35);
    bell(s, NOTE(86) * r, 0.55, 0.005, 2.2 / Math.sqrt(r));
  },
  ballHit: (s) => {
    tone(s, 1500 * s.rate, 1400 * s.rate, 0.05, 0.4);
    tone(s, 3100 * s.rate, 2900 * s.rate, 0.03, 0.2);
  },
  // A whistle running up with the flag, then three notes.
  flag: (s) => {
    const r = s.rate;
    tone(s, NOTE(72) * r, NOTE(84) * r, 0.9 / r, 0.25, 'triangle');
    for (const [k, n] of [72, 76, 79, 84].entries()) {
      tone(s, NOTE(n) * r, NOTE(n) * r, 0.22 / r, 0.3, 'triangle', (0.95 + k * 0.13) / r);
    }
  },
  rewind: (s) => {
    hiss(s, 600, 3200, 0.35, 0.28, { rise: 0.1, q: 0.6 });
    tone(s, 300, 900, 0.3, 0.12, 'triangle');
  },
  done: (s) => {
    bell(s, NOTE(79), 0.35, 0, 1.4);
    bell(s, NOTE(84), 0.3, 0.16, 1.6);
  },
};
