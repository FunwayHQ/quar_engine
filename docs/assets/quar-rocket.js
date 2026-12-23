/**
 * The toy rocket of rocket-demo.html: its shape, its launch pad, and the
 * flight it makes (countdown, climb, parachute, landing).
 *
 * Everything is built from Three.js shapes when the page starts; there are
 * no model files. Lengths are in the site's own units, in which the rocket is
 * 0.46 tall; `buildLaunchSite` scales the whole site to the size asked for.
 * The origin is the middle of the pad's top surface, Y is up, and the
 * rocket's window faces +Z.
 *
 * The site brings its own light, and the rocket, its parachute and its smoke
 * throw shadows: on the pad, and on the floor around it through a plane that
 * shows nothing but shadow, so that over a camera picture they darken the
 * real floor. The renderer must have its shadow map switched on
 * (`renderer.shadowMap.enabled = true`).
 */

import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

/** The site's colours: the demos' palette, taken from the logo. */
const COLOURS = {
  hull: 0xeef0ff,
  violet: 0x9a4fd8,
  deep: 0x7b3fe4,
  lilac: 0xcdb2f5,
  amber: 0xffb84d,
  ink: 0x241a3f,
  pad: 0x3a2d63,
  glass: 0x2b1a55,
  flameCore: 0xfff2d0,
};

/** Height of the rocket from its feet to the tip of its nose. */
export const ROCKET_HEIGHT = 0.46;
/** Height at which the nose meets the hull. */
const JOINT = 0.335;
/** From the tip of the nose up to the rim of the open parachute. */
const CHUTE_LINES = 0.3;
/** Radius of the pad's top surface: a little more than the reach of the fins. */
export const PAD_RADIUS = 0.225;
/** How thick the pad is: its top is the origin, the floor is this far below. */
export const PAD_THICKNESS = 0.035;
/** Where the light comes from: above, in front and to the left of the window. */
const SUN = [-1.2, 3.0, 1.6];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoothstep = (from, to, x) => {
  const u = clamp01((x - from) / (to - from));
  return u * u * (3 - 2 * u);
};
/** Runs a little past 1 and settles back: something arriving with a bounce. */
const overshoot = (u) => {
  const x = clamp01(u) - 1;
  return 1 + 2.70158 * x * x * x + 1.70158 * x * x;
};

// ------------------------------------------------------------------ rocket

function buildRocket(THREE) {
  const group = new THREE.Group();
  const materials = {
    hull: new THREE.MeshStandardMaterial({ color: COLOURS.hull, roughness: 0.38, metalness: 0.05 }),
    violet: new THREE.MeshStandardMaterial({ color: COLOURS.violet, roughness: 0.42 }),
    deep: new THREE.MeshStandardMaterial({ color: COLOURS.deep, roughness: 0.45 }),
    amber: new THREE.MeshStandardMaterial({ color: COLOURS.amber, roughness: 0.4 }),
    engine: new THREE.MeshStandardMaterial({ color: COLOURS.ink, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }),
  };

  // The outline of hull and nose as radius against height, a smooth curve
  // through a handful of points, then turned on a lathe. It is cut in two at
  // the joint so that the nose can have its own colour.
  const outline = new THREE.CatmullRomCurve3([
    [0.040, 0.070], [0.060, 0.100], [0.074, 0.160], [0.078, 0.230], [0.070, 0.300],
    [0.062, JOINT], [0.046, 0.380], [0.026, 0.420], [0.010, 0.448], [0.000, ROCKET_HEIGHT],
  ].map(([radius, height]) => new THREE.Vector3(radius, height, 0)), false, 'centripetal').getPoints(72);
  const hullOutline = [];
  const noseOutline = [];
  for (let i = 0; i < outline.length; i += 1) {
    const point = new THREE.Vector2(Math.max(outline[i].x, 0), outline[i].y);
    const before = outline[i - 1];
    if (before && before.y < JOINT && point.y >= JOINT) {
      const share = (JOINT - before.y) / (point.y - before.y);
      const joint = new THREE.Vector2(before.x + share * (point.x - before.x), JOINT);
      hullOutline.push(joint);
      noseOutline.push(joint.clone());
    }
    (point.y < JOINT ? hullOutline : noseOutline).push(point);
  }
  group.add(new THREE.Mesh(new THREE.LatheGeometry(hullOutline, 48), materials.hull));
  group.add(new THREE.Mesh(new THREE.LatheGeometry(noseOutline, 48), materials.violet));

  // A band where the nose meets the hull, and a thinner one near the tail.
  const band = (radius, thickness, height, material) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, thickness, 12, 56), material);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = height;
    group.add(ring);
  };
  band(0.0615, 0.0055, JOINT, materials.amber);
  band(0.0628, 0.004, 0.108, materials.deep);

  // The engine bell under the tail.
  const bell = [[0.046, 0.008], [0.044, 0.012], [0.034, 0.03], [0.027, 0.05], [0.03, 0.062], [0.041, 0.076]]
    .map(([radius, height]) => new THREE.Vector2(radius, height));
  group.add(new THREE.Mesh(new THREE.LatheGeometry(bell, 32), materials.engine));

  // Three swept fins, which are also what it stands on. Drawn flat, as
  // distance from the axis against height, then given a thickness.
  const side = new THREE.Shape();
  side.moveTo(0.058, 0.215);
  side.quadraticCurveTo(0.132, 0.172, 0.168, 0.012);
  side.lineTo(0.168, 0);
  side.lineTo(0.142, 0);
  side.quadraticCurveTo(0.106, 0.076, 0.046, 0.088);
  side.closePath();
  const finShape = new THREE.ExtrudeGeometry(side, {
    depth: 0.014, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 14,
  });
  finShape.translate(0, 0, -0.007);
  // One at the back, two at the front on either side of the window.
  for (const turn of [90, 210, 330]) {
    const fin = new THREE.Mesh(finShape, materials.violet);
    fin.rotation.y = (turn * Math.PI) / 180;
    group.add(fin);
  }

  // The window: a ring, dark glass, and the glint a toy would have painted on.
  const porthole = new THREE.Group();
  porthole.position.set(0, 0.245, 0.0762);
  porthole.rotation.x = -0.11; // the hull leans in a little at this height
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0062, 12, 40), materials.amber);
  frame.position.z = 0.002;
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(0.0245, 40),
    new THREE.MeshStandardMaterial({ color: COLOURS.glass, roughness: 0.15, metalness: 0.3, emissive: COLOURS.deep, emissiveIntensity: 0.25 }),
  );
  glass.position.z = 0.0036;
  const glint = new THREE.Mesh(new THREE.CircleGeometry(0.0062, 20), new THREE.MeshBasicMaterial({ color: COLOURS.hull }));
  glint.position.set(-0.0085, 0.0085, 0.0043);
  porthole.add(frame, glass, glint);
  group.add(porthole);

  // The flame: two cones pointing down from the bell, drawn as light.
  const flame = new THREE.Group();
  flame.position.y = 0.012;
  const cone = (radius, length, colour, opacity) => {
    const shape = new THREE.ConeGeometry(radius, length, 20, 1, true);
    shape.rotateX(Math.PI);
    shape.translate(0, -length / 2, 0);
    return new THREE.Mesh(shape, new THREE.MeshBasicMaterial({
      color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
  };
  const outer = cone(0.04, 0.24, COLOURS.amber, 0.85);
  const core = cone(0.022, 0.14, COLOURS.flameCore, 0.95);
  flame.add(outer, core);
  flame.visible = false;
  const glow = new THREE.PointLight(COLOURS.amber, 0, 1.4, 2);
  // Beside the flame, not in it: a light that comes and goes has every
  // material it can shine on compiled again, in the middle of the countdown.
  glow.position.y = flame.position.y - 0.05;
  group.add(flame, glow);

  // The parachute, folded away until it is needed. Its origin is the tip of
  // the nose, where the lines meet.
  const chute = new THREE.Group();
  chute.position.y = ROCKET_HEIGHT;
  const radius = 0.25;
  const spread = (62 * Math.PI) / 180; // how far down the sphere the canopy reaches
  const gores = 8;
  const canopyShape = new THREE.SphereGeometry(radius, gores * 2, 6, 0, Math.PI * 2, 0, spread).toNonIndexed();
  const places = canopyShape.attributes.position;
  const tints = new Float32Array(places.count * 3);
  const light = new THREE.Color(COLOURS.lilac);
  const dark = new THREE.Color(COLOURS.violet);
  for (let face = 0; face < places.count; face += 3) {
    // Each triangle takes the colour of the gore its middle falls in.
    const x = places.getX(face) + places.getX(face + 1) + places.getX(face + 2);
    const z = places.getZ(face) + places.getZ(face + 1) + places.getZ(face + 2);
    const around = (Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2);
    const tint = Math.floor(around / ((Math.PI * 2) / gores)) % 2 ? dark : light;
    for (let corner = 0; corner < 3; corner += 1) tint.toArray(tints, (face + corner) * 3);
  }
  canopyShape.setAttribute('color', new THREE.BufferAttribute(tints, 3));
  canopyShape.computeVertexNormals();
  const canopy = new THREE.Mesh(canopyShape, new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, flatShading: true, roughness: 0.85,
  }));
  canopy.position.y = CHUTE_LINES - radius * Math.cos(spread);
  const rim = radius * Math.sin(spread);
  const strings = [];
  for (let k = 0; k < gores; k += 1) {
    const around = (k * Math.PI * 2) / gores;
    strings.push(0, 0.004, 0, rim * Math.cos(around), CHUTE_LINES, rim * Math.sin(around));
  }
  const lines = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(strings, 3)),
    new THREE.LineBasicMaterial({ color: COLOURS.hull, transparent: true, opacity: 0.85 }),
  );
  chute.add(canopy, lines);
  chute.visible = false;
  group.add(chute);

  // Every solid part throws a shadow and takes one; light and string do not.
  group.traverse((part) => {
    if (part.isMesh && part.material.isMeshStandardMaterial) {
      part.castShadow = true;
      part.receiveShadow = true;
    }
  });

  return { group, flame, outer, core, glow, chute };
}

// --------------------------------------------------------------------- pad

/** A soft round patch of shade, as a texture: what sits under something resting on the floor. */
function shadeTexture(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  fade.addColorStop(0, 'rgba(10, 6, 20, 1)');
  fade.addColorStop(0.55, 'rgba(10, 6, 20, 0.55)');
  fade.addColorStop(1, 'rgba(10, 6, 20, 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 128, 128);
  return pictureTexture(THREE, canvas);
}

function buildPad(THREE) {
  const group = new THREE.Group();
  const flat = (shape, colour, height) => {
    const mesh = new THREE.Mesh(
      shape.rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: colour, roughness: 0.7, emissive: colour, emissiveIntensity: 0.25 }),
    );
    mesh.position.y = height;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // The shade right under the pad, where no light gets in.
  const under = new THREE.Mesh(
    new THREE.CircleGeometry(PAD_RADIUS * 1.55, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: shadeTexture(THREE), transparent: true, opacity: 0.4, depthWrite: false }),
  );
  under.position.y = -PAD_THICKNESS + 0.001;
  group.add(under);

  const slab = new THREE.Mesh(
    new THREE.CylinderGeometry(PAD_RADIUS, PAD_RADIUS + 0.025, PAD_THICKNESS, 56),
    new THREE.MeshStandardMaterial({ color: COLOURS.pad, roughness: 0.85 }),
  );
  slab.position.y = -PAD_THICKNESS / 2;
  slab.castShadow = true;
  slab.receiveShadow = true;
  group.add(slab);

  // Markings: a ring to aim for, and a spot for each foot.
  flat(new THREE.RingGeometry(0.186, 0.198, 64), COLOURS.amber, 0.0012);
  flat(new THREE.RingGeometry(0.088, 0.093, 48), COLOURS.lilac, 0.0012);
  for (const turn of [90, 210, 330]) {
    const spot = flat(new THREE.CircleGeometry(0.021, 24), COLOURS.lilac, 0.0014);
    const around = (turn * Math.PI) / 180;
    spot.position.x = 0.155 * Math.cos(around);
    spot.position.z = -0.155 * Math.sin(around);
  }
  return group;
}

// ------------------------------------------------------------------- smoke

/**
 * Puffs of smoke: chunky white balls that swell, drift and shrink away, the
 * way a toy's smoke would. One mesh drawn many times; a puff that has had
 * its time is handed out again.
 */
class Smoke {
  constructor(THREE, count = 220) {
    this.THREE = THREE;
    this.mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }),
      count,
    );
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.puffs = Array.from({ length: count }, () => ({
      age: 1, life: 1, size: 0, place: new THREE.Vector3(), speed: new THREE.Vector3(), spin: new THREE.Euler(), warm: 0,
    }));
    this.next = 0;
    this.scratch = new THREE.Object3D();
    this.fresh = new THREE.Color(0xffd9a0); // lit by the flame it came from
    this.cool = new THREE.Color(COLOURS.hull);
    this.tint = new THREE.Color();
    this.clear();
  }

  clear() {
    for (const puff of this.puffs) puff.age = puff.life;
    this.update(0);
  }

  /** One new puff at `place`, moving with `speed`, lasting `life` seconds. */
  puff(place, speed, size, life, warm = 0) {
    const puff = this.puffs[this.next];
    this.next = (this.next + 1) % this.puffs.length;
    puff.age = 0;
    puff.life = life;
    puff.size = size;
    puff.warm = warm;
    puff.place.copy(place);
    puff.speed.copy(speed);
    puff.spin.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
  }

  update(dt) {
    // No smoke: nothing to work out, and nothing to send or draw.
    const smoking = this.puffs.some((puff) => puff.age < puff.life);
    if (!smoking && !this.mesh.visible) return;
    this.mesh.visible = smoking;
    const slow = Math.exp(-2.2 * dt);
    this.puffs.forEach((puff, i) => {
      this.scratch.scale.setScalar(0);
      if (puff.age < puff.life) {
        puff.age += dt;
        puff.speed.multiplyScalar(slow);
        puff.speed.y += 0.12 * dt; // warm air rises
        puff.place.addScaledVector(puff.speed, dt);
        const u = clamp01(puff.age / puff.life);
        // Swells fast, then dwindles to nothing.
        const size = puff.size * smoothstep(0, 0.18, u) * (1 - smoothstep(0.35, 1, u)) * (1 + 0.9 * u);
        this.scratch.position.copy(puff.place);
        this.scratch.rotation.copy(puff.spin);
        this.scratch.scale.setScalar(size);
        // Lit by the flame at first, as far as it was near it, then white.
        this.tint.copy(this.cool).lerp(this.fresh, puff.warm * (1 - smoothstep(0, 0.3, u)));
        this.mesh.setColorAt(i, this.tint);
      }
      this.scratch.updateMatrix();
      this.mesh.setMatrixAt(i, this.scratch.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// -------------------------------------------------------------------- site

/**
 * The launch site: pad, rocket and smoke, with the light they stand in and
 * the floor their shadows fall on, in one group to be put on the floor
 * (the group's origin is the middle of the pad's top; the floor is the pad's
 * thickness below it). `scale` is the size of the whole: 1 makes the rocket
 * 0.46 units tall. Returns the parts the flight moves, and `resize(size)` to
 * change the size afterwards.
 */
export function buildLaunchSite(THREE, { scale = 1 } = {}) {
  const site = new THREE.Group();
  const pad = buildPad(THREE);
  const rocket = buildRocket(THREE);
  const smoke = new Smoke(THREE);

  // Shows nothing but the shadows that fall on it.
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(4, 48).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ color: 0x0a0614, opacity: 0.36 }),
  );
  floor.position.y = -PAD_THICKNESS + 0.0005;
  floor.receiveShadow = true;
  floor.material.depthWrite = false;
  floor.renderOrder = -1;

  const sky = new THREE.HemisphereLight(0xffffff, 0x6a5a8a, 1.5);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(...SUN);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0004;

  /** Make the whole site `size` times its built size (1: the rocket is 0.46 tall). */
  const resize = (size) => {
    site.scale.setScalar(size);
    // The shadow is worked out for a box around the site, big enough for
    // the whole flight and the shadow it throws to the side. The box and
    // the light's reach are in world units, so they grow with the site.
    const reach = 2.1 * size;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5 * size, far: 9 * size });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.012 * size;
    rocket.glow.distance = 1.4 * size;
  };
  resize(scale);

  site.add(floor, pad, rocket.group, smoke.mesh, sky, sun, sun.target);
  return { site, pad, rocket, smoke, floor, sun, resize };
}

// ------------------------------------------------------------------ flight

const COUNT_SECONDS = 0.7; // per number of the countdown
const BURN_SECONDS = 0.95;
const THRUST = 2.4; // acceleration under power, site units per second squared
const GRAVITY = 3.0; // toy gravity: slow enough to watch
const LEAN = 0.09; // how far it tips over while climbing, radians
const SINK = 0.55; // speed under the parachute
const SWAY = 0.12; // how far it swings under the parachute, radians

/** So small that it is not seen, and still there. */
const NOWHERE = 1e-4;

/**
 * The rocket's flight, from arriving on the pad to landing back on it.
 *
 * Call `update(dt)` once per drawn frame. `launch()` starts the countdown;
 * `reset()` puts everything back on the pad at once.
 */
export class Flight {
  constructor(THREE, parts) {
    this.THREE = THREE;
    this.parts = parts;
    this.place = new THREE.Vector3(); // where the rocket's feet are
    this.speed = new THREE.Vector3();
    this.hang = new THREE.Vector3(); // the point it swings from under the parachute
    // It tips over towards the right and a little away from the window side.
    this.leanTowards = new THREE.Vector3(0.6, 0, -0.8).normalize();
    this.leanAxis = new THREE.Vector3(this.leanTowards.z, 0, -this.leanTowards.x);
    this.upright = new THREE.Vector3(0, 1, 0);
    this.axis = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
    this.scratch = new THREE.Vector3();
    this.clock = 0;
    this.reset();
  }

  /** Standing on the pad, ready to go. */
  get onPad() {
    return this.phase === 'ready';
  }

  /** Height of the rocket's feet above the pad, in site units. */
  get height() {
    return Math.max(0, this.place.y);
  }

  /** A word or two for the readout. */
  get label() {
    switch (this.phase) {
      case 'arriving': return 'Ready';
      case 'countdown': return String(Math.max(1, 3 - Math.floor(this.time / COUNT_SECONDS)));
      case 'climb': return 'Climbing';
      case 'coast': return 'Coasting';
      case 'descent': return 'Parachute';
      case 'landed': return 'Landed';
      default: return 'Ready';
    }
  }

  /** Back on the pad, at once. */
  reset() {
    const { rocket, smoke, pad } = this.parts;
    this.phase = 'ready';
    this.time = 0;
    this.place.set(0, 0, 0);
    this.speed.set(0, 0, 0);
    this.tilt = 0;
    this.roll = 0;
    this.rollRate = 0;
    this.throttle = 0;
    this.smokeDue = 0;
    this.trailDue = 0;
    rocket.group.visible = true;
    rocket.group.scale.set(1, 1, 1);
    rocket.chute.visible = false;
    rocket.chute.rotation.set(0, 0, 0);
    pad.scale.setScalar(1);
    smoke.clear();
    this.pose();
    this.burn(0);
  }

  /** The pad has just been put down: bring the rocket in to stand on it. */
  arrive() {
    this.reset();
    this.phase = 'arriving';
    // Not hidden: its light would go with it, and every material it can
    // shine on be compiled again, now and as it comes back.
    this.parts.rocket.group.scale.setScalar(NOWHERE);
    this.parts.pad.scale.setScalar(0.01);
  }

  launch() {
    if (this.phase !== 'ready') return;
    this.phase = 'countdown';
    this.time = 0;
  }

  update(dt) {
    // The flight keeps to the clock however slowly the page draws: a long
    // gap between two drawn frames is walked through in short steps. Only a
    // page that stood still altogether (a tab in the background) is not
    // caught up with.
    let left = Math.min(dt, 0.25);
    while (left > 1e-6) {
      const step = Math.min(left, 1 / 30);
      left -= step;
      this.clock += step;
      this.time += step;
      this[this.phase](step);
      this.parts.smoke.update(step);
    }
  }

  // ---- the phases, one method each

  ready() {
    this.burn(0);
  }

  arriving() {
    const { rocket, pad } = this.parts;
    // The pad grows out of the ring it was aimed with; the rocket drops onto it.
    pad.scale.setScalar(Math.max(0.01, overshoot(this.time / 0.36)));
    const fall = clamp01((this.time - 0.16) / 0.3);
    this.place.set(0, 0.42 * (1 - fall * fall), 0);
    this.pose();
    if (this.time <= 0.16) rocket.group.scale.setScalar(NOWHERE);
    if (fall >= 1) this.settle(this.time - 0.46);
    if (this.time > 0.95) {
      this.phase = 'ready';
      rocket.group.scale.set(1, 1, 1);
    }
  }

  countdown(dt) {
    // The engine lights on "one" and builds.
    const lit = this.time - 2 * COUNT_SECONDS;
    this.throttle = lit > 0 ? 0.55 * smoothstep(0, COUNT_SECONDS, lit) : 0;
    this.burn(this.throttle);
    this.pose(this.throttle);
    if (lit > 0) this.groundSmoke(dt, 44 * this.throttle);
    if (this.time >= 3 * COUNT_SECONDS) {
      this.phase = 'climb';
      this.time = 0;
    }
  }

  climb(dt) {
    const done = this.time / BURN_SECONDS;
    this.throttle = 1;
    this.tilt = LEAN * smoothstep(0.15, 1, done);
    this.rollRate = 2.6 * smoothstep(0, 1, done);
    this.roll += this.rollRate * dt;
    // Thrust along the rocket's own axis, wherever that points.
    this.axis.copy(this.upright).applyAxisAngle(this.leanAxis, this.tilt);
    this.speed.addScaledVector(this.axis, THRUST * smoothstep(0, 0.3, this.time) * dt);
    this.place.addScaledVector(this.speed, dt);
    this.burn(1);
    this.pose(0.5 * (1 - done));
    if (this.time < 0.4) this.groundSmoke(dt, 64);
    this.trailSmoke(dt, 40);
    if (this.time >= BURN_SECONDS) {
      this.phase = 'coast';
      this.time = 0;
    }
  }

  coast(dt) {
    this.throttle = Math.max(0, this.throttle - dt / 0.12);
    this.speed.y -= GRAVITY * dt;
    this.place.addScaledVector(this.speed, dt);
    // As it runs out of speed the nose begins to tip over.
    const sideways = Math.hypot(this.speed.x, this.speed.z);
    const tipped = Math.min(0.45, Math.atan2(sideways, Math.max(this.speed.y, 0.05)));
    this.tilt += (tipped - this.tilt) * (1 - Math.exp(-4 * dt));
    this.rollRate += (1.2 - this.rollRate) * (1 - Math.exp(-2 * dt));
    this.roll += this.rollRate * dt;
    this.burn(this.throttle);
    this.pose();
    if (this.throttle > 0) this.trailSmoke(dt, 20 * this.throttle);
    if (this.speed.y <= 0.25) {
      // Out comes the parachute. From here the rocket hangs from a point
      // above it and swings like a pendulum.
      this.phase = 'descent';
      this.time = 0;
      this.swing = this.tilt;
      this.axis.copy(this.upright).applyAxisAngle(this.leanAxis, this.tilt);
      this.hang.copy(this.place).addScaledVector(this.axis, ROCKET_HEIGHT + CHUTE_LINES);
      this.sink = this.speed.y;
      this.parts.rocket.chute.visible = true;
    }
  }

  descent(dt) {
    const { chute } = this.parts.rocket;
    const length = ROCKET_HEIGHT + CHUTE_LINES;
    // The canopy snaps open, then breathes a little as it comes down.
    const open = overshoot(this.time / 0.45);
    const breath = 1 + 0.035 * Math.sin(this.time * 8);
    chute.scale.set(0.12 + 0.88 * open * breath, 0.35 + 0.65 * open, 0.12 + 0.88 * open * breath);

    this.sink += (-SINK - this.sink) * (1 - Math.exp(-3 * dt));
    this.hang.y += this.sink * dt;
    const above = this.hang.y - length; // how high the feet would be, hanging straight
    const near = 1 - smoothstep(0, 0.6, above);
    // Drift back over the pad, more firmly as the ground comes up.
    const home = Math.exp(-(1.2 + 4 * near) * dt);
    this.hang.x *= home;
    this.hang.z *= home;

    // The swing it opened with dies away; a slower sway carries on until
    // the ground is close.
    const settled = smoothstep(0, 0.5, above);
    this.tilt = settled * (this.swing * Math.exp(-1.5 * this.time) * Math.cos(5 * this.time)
      + SWAY * Math.sin(2.5 * this.time) * smoothstep(0.2, 1, this.time));
    this.axis.copy(this.upright).applyAxisAngle(this.leanAxis, this.tilt);
    this.place.copy(this.hang).addScaledVector(this.axis, -length);

    // It twirls slowly, and comes round to show its window as it lands.
    this.rollRate += (0.5 - this.rollRate) * (1 - Math.exp(-2 * dt));
    this.roll += this.rollRate * dt * settled;
    const facing = Math.round(this.roll / (Math.PI * 2)) * Math.PI * 2;
    this.roll += (facing - this.roll) * near * (1 - Math.exp(-5 * dt));
    this.pose();

    if (this.place.y <= 0) {
      this.phase = 'landed';
      this.time = 0;
      this.place.y = 0;
      this.tilt = 0;
      // Dust, kicked out all round.
      for (let i = 0; i < 12; i += 1) {
        const around = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
        this.scratch.set(Math.cos(around) * 0.12, 0.012, Math.sin(around) * 0.12);
        this.parts.smoke.puff(this.scratch, this.scratch.clone().multiplyScalar(5).setY(0.1), 0.018 + Math.random() * 0.012, 0.6);
      }
    }
  }

  landed(dt) {
    const { chute } = this.parts.rocket;
    // Slide the last little way onto the middle of the pad, and settle.
    const home = Math.exp(-8 * dt);
    this.place.x *= home;
    this.place.z *= home;
    this.roll += (Math.round(this.roll / (Math.PI * 2)) * Math.PI * 2 - this.roll) * (1 - Math.exp(-8 * dt));
    this.pose();
    this.settle(this.time);
    // The canopy has nothing to hold it up: it falls over and folds.
    const fold = smoothstep(0, 0.7, this.time);
    chute.rotation.z = 1.45 * fold * fold;
    chute.scale.set(1 - 0.5 * fold, 1 - 0.9 * smoothstep(0.3, 0.85, this.time), 1 - 0.5 * fold);
    if (this.time > 0.85) chute.visible = false;
    if (this.time > 1.2) this.reset();
  }

  // ---- shared pieces

  /** Put the rocket where `place`, `tilt` and `roll` say, shaking by `shake` (0 to 1). */
  pose(shake = 0) {
    const { group } = this.parts.rocket;
    group.position.copy(this.place);
    group.quaternion.setFromAxisAngle(this.leanAxis, this.tilt);
    group.quaternion.multiply(this.turn.setFromAxisAngle(this.upright, this.roll));
    if (shake > 0) {
      const tremble = 0.0035 * shake;
      group.position.x += tremble * Math.sin(this.clock * 83);
      group.position.z += tremble * Math.sin(this.clock * 71 + 1.3);
      group.position.y += 0.4 * tremble * Math.abs(Math.sin(this.clock * 97));
    }
  }

  /** The bounce of something that has just been set down, `since` seconds ago. */
  settle(since) {
    const { group } = this.parts.rocket;
    const squash = since >= 0 ? 0.09 * Math.exp(-9 * since) * Math.cos(21 * since) : 0;
    group.scale.set(1 + 0.5 * squash, 1 - squash, 1 + 0.5 * squash);
  }

  /** Draw the flame for a throttle setting between 0 and 1. */
  burn(throttle) {
    const { flame, outer, core, glow } = this.parts.rocket;
    flame.visible = throttle > 0.02;
    if (!flame.visible) {
      glow.intensity = 0;
      return;
    }
    // Never the same two frames running, but not pure noise either.
    const flicker = 0.5 * Math.sin(this.clock * 61) + 0.3 * Math.sin(this.clock * 37 + 1.7) + 0.4 * (Math.random() - 0.5);
    let width = 0.7 + 0.5 * throttle + 0.08 * flicker;
    let length = (0.35 + 0.95 * throttle) * (1 + 0.18 * flicker);
    // Close to the pad there is no room for a long flame: it is cut short at
    // the pad and spreads sideways instead of poking through the floor.
    const room = (this.place.y + 0.014) / 0.24;
    if (length > room) {
      width *= 1 + 0.9 * (1 - room / length);
      length = Math.max(room, 0.02);
    }
    outer.scale.set(width, length, width);
    core.scale.set(width, length * (1 + 0.1 * flicker), width);
    glow.intensity = 2.4 * throttle * (0.8 + 0.3 * flicker);
  }

  /** Smoke rolling out across the pad from under the engine, `rate` puffs a second. */
  groundSmoke(dt, rate) {
    this.smokeDue += rate * dt;
    while (this.smokeDue >= 1) {
      this.smokeDue -= 1;
      const around = Math.random() * Math.PI * 2;
      const out = 0.5 + Math.random() * 0.5;
      this.scratch.set(Math.cos(around) * 0.03, 0.02, Math.sin(around) * 0.03);
      this.parts.smoke.puff(
        this.scratch,
        new this.THREE.Vector3(Math.cos(around) * out, 0.05 + Math.random() * 0.1, Math.sin(around) * out),
        0.022 + Math.random() * 0.026,
        0.9 + Math.random() * 0.6,
        0.6,
      );
    }
  }

  /** Smoke left behind in the air from the engine, `rate` puffs a second. */
  trailSmoke(dt, rate) {
    this.trailDue += rate * dt;
    while (this.trailDue >= 1) {
      this.trailDue -= 1;
      this.axis.copy(this.upright).applyAxisAngle(this.leanAxis, this.tilt);
      this.scratch.copy(this.place).addScaledVector(this.axis, -0.04);
      const speed = new this.THREE.Vector3((Math.random() - 0.5) * 0.25, 0, (Math.random() - 0.5) * 0.25)
        .addScaledVector(this.axis, -(0.3 + Math.random() * 0.3));
      this.parts.smoke.puff(this.scratch, speed, 0.02 + Math.random() * 0.02, 0.8 + Math.random() * 0.5, 1);
    }
  }
}
