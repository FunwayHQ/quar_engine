/**
 * What stands in the room at its real size and opens (the grand saloon,
 * TestoRace's trucks): its own sun and shadow, the light its lamps throw on
 * the floor, its doors on their hinges, and what of it a line of sight meets
 * first. A page hands its Three.js in; the thing's own axes are in metres, its
 * origin on the ground under its middle, y up, +z its front, +x its left.
 */
import { asLight, pictureTexture } from './quar-shared.js?v=66e4bd7ac0';

/** A picture drawn on a canvas, as a texture: `draw(context, width, height)`. */
export function drawn(THREE, width, height, draw, { colour = true } = {}) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = pictureTexture(THREE, canvas);
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** How long a door takes to swing, in seconds (a spring, critically damped, settles in about this). */
const SWING_S = 1.1;

/** This many triangles in a row share a box: near one another, as the car's shapes are laid. */
const IN_A_BOX = 48;

/**
 * A mesh's triangles for lines of sight: in boxes of `IN_A_BOX`, so that a line
 * is tried only against the few it passes. On a headset the car is asked twice
 * a frame where a controller points: tried against all of its 185,000
 * triangles, that took 12 ms each time on a laptop.
 */
function solid(mesh) {
  const { geometry } = mesh;
  const at = geometry.attributes.position.array;
  const index = geometry.index?.array ?? null;
  const count = (index ? index.length : at.length / 3) / 3;
  const boxes = new Float32Array(Math.ceil(count / IN_A_BOX) * 6);
  for (let k = 0; k < boxes.length; k += 6) boxes.fill(Infinity, k, k + 3).fill(-Infinity, k + 3, k + 6);
  for (let i = 0; i < count * 3; i += 1) {
    const p = 3 * (index ? index[i] : i);
    const k = 6 * Math.floor(i / (3 * IN_A_BOX));
    for (let a = 0; a < 3; a += 1) {
      const v = at[p + a];
      if (v < boxes[k + a]) boxes[k + a] = v;
      if (v > boxes[k + a + 3]) boxes[k + a + 3] = v;
    }
  }
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return { mesh, at, index, count, boxes, material };
}

/** What a line (arrays, in the world) meets first of `solids`: `{ solid, distance }` or null. */
function nearestMet(THREE, solids, origin, direction) {
  const start = new THREE.Vector3().fromArray(origin);
  const way = new THREE.Vector3().fromArray(direction).normalize();
  const [back, ray] = [new THREE.Matrix4(), new THREE.Ray()];
  const [a, b, c, hit] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  let best = null;
  for (const one of solids) {
    if (!one.mesh.visible) continue;
    // The line in the part's own axes, its direction as long as the world's
    // unit is there, so that distances along it are the world's.
    back.copy(one.mesh.matrixWorld).invert();
    ray.origin.copy(start).applyMatrix4(back);
    ray.direction.copy(way).transformDirection(back);
    const unit = one.mesh.matrixWorld.getMaxScaleOnAxis();
    const oneSided = one.material.side === THREE.FrontSide;
    const [ox, oy, oz] = [ray.origin.x, ray.origin.y, ray.origin.z];
    const [ix, iy, iz] = [1 / ray.direction.x, 1 / ray.direction.y, 1 / ray.direction.z];
    for (let k = 0; k * 6 < one.boxes.length; k += 1) {
      const p = k * 6;
      const x0 = (one.boxes[p] - ox) * ix;
      const x1 = (one.boxes[p + 3] - ox) * ix;
      const y0 = (one.boxes[p + 1] - oy) * iy;
      const y1 = (one.boxes[p + 4] - oy) * iy;
      const z0 = (one.boxes[p + 2] - oz) * iz;
      const z1 = (one.boxes[p + 5] - oz) * iz;
      const enter = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      const leave = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
      if (enter > leave + 1e-6 || (best && enter * unit > best.distance)) continue;
      for (let t = k * IN_A_BOX; t < Math.min(one.count, (k + 1) * IN_A_BOX); t += 1) {
        a.fromArray(one.at, 3 * (one.index ? one.index[3 * t] : 3 * t));
        b.fromArray(one.at, 3 * (one.index ? one.index[3 * t + 1] : 3 * t + 1));
        c.fromArray(one.at, 3 * (one.index ? one.index[3 * t + 2] : 3 * t + 2));
        if (!ray.intersectTriangle(a, b, c, oneSided, hit)) continue;
        const distance = hit.distanceTo(ray.origin) * unit;
        if (!best || distance < best.distance) best = { solid: one, distance };
      }
    }
  }
  return best;
}

/**
 * One of them: `root`, what it `opens` (`open`, `toggle`, `isOpen`), `update(dt)`.
 * Its own class makes its parts, puts what opens in `openings` (each `{ name,
 * hinge, axis, angle, open, speed, wanted }`), says its `box` with everything
 * shut (`{ min, max }`), and asks for `makeShadow` and `makeGlow`.
 */
export class Standing {
  constructor(THREE, name) {
    this.THREE = THREE;
    this.root = new THREE.Group();
    this.root.name = name;
    /** Each opening: its hinge (a group turned about it), how far it is open (0 to 1), and where it is going. */
    this.openings = {};
    this.lights = false;
  }

  /**
   * Its own light and shadow: a sun from above, ahead and to its left, whose
   * shadow falls on the real floor (a plane that shows only shadow), and a
   * soft shade right under it, where no sun reaches: `patches` of it, each
   * [middle across, middle along, width, length, how dark], in its own metres.
   */
  makeShadow({ width, length, reach, sun: [sx, sy, sz], ground: wide, bright = 1.5, shade: dark = 0.72, patches = [[0, 0, width, length, 1]] }) {
    const THREE = this.THREE;
    const sun = new THREE.DirectionalLight(0xfff4e6, bright);
    sun.position.set(sx, sy, sz);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 3;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.root.add(sun, sun.target);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(wide, wide).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.34 }),
    );
    ground.name = 'shadow';
    ground.receiveShadow = true;
    ground.position.y = -0.002;
    this.root.add(ground);
    // The shade under it: darkest under the sills, fading a hand's width beyond.
    const shade = new THREE.Mesh(
      new THREE.PlaneGeometry(width + 0.5, length + 0.5).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        depthWrite: false,
        opacity: dark,
        alphaMap: drawn(THREE, 128, 256, (g, w, h) => {
          g.fillStyle = '#000';
          g.fillRect(0, 0, w, h);
          // Blurred by its own shadow, drawn a canvas away so that only the shadow lands.
          g.shadowBlur = w * 0.14;
          g.shadowOffsetX = 2 * w;
          const [kx, ky] = [w / (width + 0.5), h / (length + 0.5)];
          for (const [x, z, across, along, how] of patches) {
            const [pw, ph] = [across * kx, along * ky];
            g.shadowColor = `rgba(255,255,255,${how})`;
            g.fillStyle = '#fff';
            g.beginPath();
            g.roundRect(w / 2 + x * kx - pw / 2 - 2 * w, h / 2 + z * ky - ph / 2, pw, ph, Math.min(w * 0.18, pw / 2, ph / 2));
            g.fill();
          }
        }, { colour: false }),
      }),
    );
    shade.name = 'shade';
    shade.renderOrder = -1;
    shade.position.y = 0.001;
    this.root.add(shade);
    this.sun = sun;
    this.ground = ground;
    this.shade = shade;
    this.reach = reach;
    this.fitShadow(1);
  }

  /**
   * The sun's own camera, which says where its shadow is worked out, kept
   * round the thing as it is made larger or smaller: it is in the world's
   * units, not the thing's.
   */
  fitShadow(scale) {
    const view = this.sun.shadow.camera;
    const reach = this.reach * Math.max(scale, 1e-6);
    view.left = view.bottom = -reach;
    view.right = view.top = reach;
    view.near = 0.05 * reach;
    view.far = 5 * reach;
    view.updateProjectionMatrix();
    this.shadowScale = scale;
  }

  /**
   * The light its lamps throw on the floor: white pools ahead, a red glow
   * behind, each `wide` by `long` and `at` along it. Drawn as light, added to
   * what is there, so that over the camera's picture they brighten it and
   * darken nothing.
   */
  makeGlow({ ahead: front, behind: rear }) {
    const THREE = this.THREE;
    // Pools of light, each fading out before its sheet ends: [across, along, half as wide, half as long], in shares of the sheet.
    const pool = (colour, wide, long, spots, strength) => new THREE.Mesh(
      new THREE.PlaneGeometry(wide, long).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: colour,
        map: drawn(THREE, 128, 256, (g, w, h) => {
          g.fillStyle = '#000';
          g.fillRect(0, 0, w, h);
          g.globalCompositeOperation = 'lighter';
          for (const [x, y, rx, ry] of spots) {
            g.save();
            g.translate(x * w, y * h);
            g.scale(rx * w, ry * h);
            const shine = g.createRadialGradient(0, 0, 0, 0, 0, 1);
            for (const [at, light] of [[0, 1], [0.25, 0.72], [0.5, 0.34], [0.75, 0.09], [1, 0]]) shine.addColorStop(at, `rgba(255,255,255,${light * strength})`);
            g.fillStyle = shine;
            g.fillRect(-1, -1, 2, 2);
            g.restore();
          }
        }),
        ...asLight(THREE),
      }),
    );
    // The canvas's top row lies away from the front: nearest the thing ahead of it, furthest from it behind.
    const ahead = pool(0xfff2dc, front.wide, front.long, front.spots, 0.3);
    ahead.position.set(0, 0.003, front.at);
    const behind = pool(0xff2030, rear.wide, rear.long, [[0.5, 0.5, 0.5, 0.5]], 0.42);
    behind.position.set(0, 0.003, rear.at);
    this.glow = new THREE.Group();
    this.glow.name = 'glow';
    this.glow.add(ahead, behind);
    this.glow.visible = false;
    this.root.add(this.glow);
  }

  /**
   * What a line from `origin` along `direction` (in the world) meets first
   * on it: `{ opening, distance }`, `opening` the id of a door, the bonnet
   * or what else opens, or null for the rest of it; null where it meets
   * nothing of it. Its shadow, shade and glow are not part of it.
   */
  partAlong(origin, direction) {
    this.root.updateMatrixWorld(true);
    this.solids ??= this.solidParts();
    const met = nearestMet(this.THREE, this.solids, origin, direction);
    return met && { opening: met.solid.opening, distance: met.distance };
  }

  /** The groups that turn when it opens. */
  hingesOf(opening) { return [opening.hinge]; }

  /** Every part (of `from`) a line can meet, with what it opens with, its triangles in boxes (`solid`). */
  solidParts(from = this.root) {
    const skip = new Set([this.ground, this.shade, ...this.glow.children]);
    const solids = [];
    from.traverse((mesh) => {
      if (!mesh.isMesh || skip.has(mesh)) return;
      let opening = null;
      for (let part = mesh; part && part !== this.root && !opening; part = part.parent) {
        opening = Object.values(this.openings).find((each) => this.hingesOf(each).includes(part))?.name ?? null;
      }
      solids.push({ ...solid(mesh), opening });
    });
    return solids;
  }

  /**
   * How far along the line its box (everything shut, grown by
   * `margin` in the world's units) is entered, 0 where it starts inside, or
   * null where it passes the box by.
   */
  boxAlong(origin, direction, margin = 0) {
    const THREE = this.THREE;
    this.root.updateMatrixWorld(true);
    const scale = this.root.scale.x || 1;
    const back = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const o = new THREE.Vector3().fromArray(origin).applyMatrix4(back);
    const d = new THREE.Vector3().fromArray(direction).normalize().transformDirection(back);
    const grow = margin / scale;
    const box = new THREE.Box3(new THREE.Vector3().fromArray(this.box.min).subScalar(grow), new THREE.Vector3().fromArray(this.box.max).addScalar(grow));
    if (box.containsPoint(o)) return 0;
    const at = new THREE.Ray(o, d).intersectBox(box, new THREE.Vector3());
    return at ? at.distanceTo(o) * scale : null;
  }

  /** Open (`true`) or close an opening; it swings there in `update`. */
  open(id, wanted = true) {
    const opening = this.openings[id];
    if (opening) opening.wanted = wanted ? 1 : 0;
  }

  toggle(id) {
    const opening = this.openings[id];
    if (opening) this.open(id, opening.wanted < 0.5);
  }

  isOpen(id) {
    return Boolean(this.openings[id]) && this.openings[id].wanted > 0.5;
  }

  /** Each frame: what opens or closes swings on, as a spring that settles without bouncing. */
  update(dt) {
    const scale = this.root.scale.x;
    if (scale !== this.shadowScale) this.fitShadow(scale);
    const step = Math.min(dt, 0.1);
    const w = 8 / SWING_S;
    for (const opening of Object.values(this.openings)) {
      const x = opening.open - opening.wanted;
      if (Math.abs(x) < 1e-4 && Math.abs(opening.speed) < 1e-4) {
        if (opening.open !== opening.wanted) this.turn(opening, opening.wanted);
        opening.speed = 0;
        continue;
      }
      const a = -w * w * x - 2 * w * opening.speed;
      opening.speed += a * step;
      this.turn(opening, opening.open + opening.speed * step);
    }
  }

  /** An opening turned on its hinge to `share` of the way open. */
  turn(opening, share) {
    opening.open = share;
    opening.hinge.quaternion.setFromAxisAngle(opening.axis, opening.angle * share);
  }
}

/**
 * Where such a thing will stand, drawn on the floor before it is placed: its
 * footprint as a band round a rounded rectangle, in its own axes and metres
 * (+z its front), with a chevron at the front to say which way it will face.
 */
export function outlineOf(THREE, { width, length, name = 'outline', colour = 0xeef0ff }) {
  const hw = width / 2;
  const hl = length / 2;
  const r = 0.42;
  const band = 0.03;
  const shape = (grow) => {
    const path = new THREE.Shape();
    const w = hw + grow;
    const l = hl + grow;
    const rr = r + grow;
    path.moveTo(-w + rr, -l);
    path.lineTo(w - rr, -l);
    path.quadraticCurveTo(w, -l, w, -l + rr);
    path.lineTo(w, l - rr);
    path.quadraticCurveTo(w, l, w - rr, l);
    path.lineTo(-w + rr, l);
    path.quadraticCurveTo(-w, l, -w, l - rr);
    path.lineTo(-w, -l + rr);
    path.quadraticCurveTo(-w, -l, -w + rr, -l);
    return path;
  };
  const outer = shape(band / 2);
  outer.holes.push(new THREE.Path(shape(-band / 2).getPoints(24).reverse()));
  const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthWrite: false });
  const group = new THREE.Group();
  group.name = name;
  // Shapes are drawn in x and y, laid flat with y along the thing's +z.
  const flat = (geometry) => geometry.rotateX(Math.PI / 2);
  group.add(new THREE.Mesh(flat(new THREE.ShapeGeometry(outer, 24)), material));
  const chevron = new THREE.Shape();
  chevron.moveTo(-0.32, hl - 0.62);
  chevron.lineTo(0, hl - 0.3);
  chevron.lineTo(0.32, hl - 0.62);
  chevron.lineTo(0.32, hl - 0.74);
  chevron.lineTo(0, hl - 0.42);
  chevron.lineTo(-0.32, hl - 0.74);
  chevron.closePath();
  group.add(new THREE.Mesh(flat(new THREE.ShapeGeometry(chevron)), material));
  group.renderOrder = 2;
  return group;
}
