/**
 * The toy ship demo's A-Frame components, built from Three.js shapes
 * (nothing is loaded):
 *
 * - `water-tank`: a small glass tank with sand, weed and an island with a
 *   lighthouse, and water whose surface moves with a gentle swell and with
 *   the ripples the page asks for (`ripple`, `rippleWhereSeen`). It brings
 *   its own sun, which casts the tank's shadow onto the real surface under
 *   it.
 * - `toy-ship`: a toy steamer, on an entity inside the tank's, that sails
 *   round the island, rocking on the water, with a wake behind it and smoke
 *   from its funnel.
 *
 * Lengths are metres at the tank's own size (50 cm long). A page makes the
 * tank's entity larger or smaller as a whole, and everything in it follows.
 *
 *   registerShipTank(AFRAME);
 *   <a-entity water-tank><a-entity toy-ship></a-entity></a-entity>
 */

import { pictureTexture } from './quar-shared.js?v=bdd4c19e25';

const FRAME = 0x2b2140;
const PURPLE = 0x7b3fe4;
const LILAC = 0xcdb2f5;
const AMBER = 0xffb84d;
const WHITE = 0xf7f4ff;
const RED = 0xc4473d;

/** The tank's measures, in metres. */
export const TANK = Object.freeze({
  length: 0.5,
  width: 0.32,
  height: 0.15,
  /** The frame's foot, under the sand. */
  foot: 0.014,
  /** The frame's bars. */
  bar: 0.01,
  sand: 0.014,
  /** How deep the water is above the sand. */
  water: 0.095,
});

/** The water's extent: inside the glass. */
const INNER_X = TANK.length / 2 - TANK.bar / 2 - 0.002;
const INNER_Z = TANK.width / 2 - TANK.bar / 2 - 0.002;
const SAND_TOP = TANK.foot + TANK.sand;
/** The water's surface at rest, above the tank's foot. */
export const WATER_LEVEL = SAND_TOP + TANK.water;
const ISLAND_TOP = WATER_LEVEL + 0.024;

/** The swell: three trains of small waves (heights and lengths in metres, speeds in radians a second). */
const SWELL = [
  { height: 0.0022, length: 0.16, heading: 0.29, speed: 2.6, phase: 0 },
  { height: 0.0016, length: 0.11, heading: 1.95, speed: 3.1, phase: 1.3 },
  { height: 0.001, length: 0.07, heading: -0.72, speed: 4.2, phase: 2.1 },
].map((wave) => {
  const k = (2 * Math.PI) / wave.length;
  return { ...wave, kx: k * Math.cos(wave.heading), kz: k * Math.sin(wave.heading) };
});

/** A ripple: a ring of waves that spreads from where it is made and dies away. */
const RIPPLE = {
  height: 0.0075,
  speed: 0.2, // metres a second, of its front
  band: 0.12, // how wide the ring of waves is
  length: 0.045, // between crests
  fades: 1.5, // seconds to fall to a third
  spreads: 0.06, // lower by half at this distance from where it began
  most: 4,
  lasts: 4,
};

/** The ship's loop round the island: half its length and half its breadth. */
const LOOP = [0.165, 0.09];

/** A deterministic sequence of numbers between 0 and 1. */
function sequence(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function swellAt(x, z, t) {
  let h = 0;
  for (const wave of SWELL) h += wave.height * Math.sin(wave.kx * x + wave.kz * z - wave.speed * t + wave.phase);
  return h;
}

// ------------------------------------------------------------------ the tank

/** The frame, the glass, the sand and what lies on it, and the island with its lighthouse. */
function buildTank(THREE, group) {
  const { length, width, height, foot, bar } = TANK;
  const frame = new THREE.MeshStandardMaterial({ color: FRAME, roughness: 0.55, metalness: 0.1 });
  const solid = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // The frame: a foot, four posts and the bars round the top.
  solid(new THREE.BoxGeometry(length, foot, width), frame, 0, foot / 2, 0);
  const postHeight = height - foot;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      solid(new THREE.BoxGeometry(bar, postHeight, bar), frame, sx * (length / 2 - bar / 2), foot + postHeight / 2, sz * (width / 2 - bar / 2));
    }
  }
  for (const sz of [-1, 1]) solid(new THREE.BoxGeometry(length, bar, bar), frame, 0, height - bar / 2, sz * (width / 2 - bar / 2));
  for (const sx of [-1, 1]) solid(new THREE.BoxGeometry(bar, bar, width - 2 * bar), frame, sx * (length / 2 - bar / 2), height - bar / 2, 0);

  // The glass, one pane to a side, so that each is drawn in its turn.
  const glass = new THREE.MeshPhongMaterial({
    color: 0xeef8ff, specular: 0xffffff, shininess: 120, transparent: true, opacity: 0.13, depthWrite: false,
  });
  const paneHeight = height - foot - bar;
  const paneY = foot + paneHeight / 2;
  const panes = [
    [new THREE.BoxGeometry(length - 2 * bar, paneHeight, 0.004), 0, width / 2 - bar / 2],
    [new THREE.BoxGeometry(length - 2 * bar, paneHeight, 0.004), 0, -(width / 2 - bar / 2)],
    [new THREE.BoxGeometry(0.004, paneHeight, width - 2 * bar), length / 2 - bar / 2, 0],
    [new THREE.BoxGeometry(0.004, paneHeight, width - 2 * bar), -(length / 2 - bar / 2), 0],
  ];
  for (const [geometry, x, z] of panes) {
    const pane = new THREE.Mesh(geometry, glass);
    pane.position.set(x, paneY, z);
    pane.renderOrder = 2;
    group.add(pane);
  }

  // Sand, with pebbles and weed on it.
  const sand = solid(new THREE.BoxGeometry(2 * INNER_X, TANK.sand, 2 * INNER_Z), new THREE.MeshStandardMaterial({ color: 0xe8d4a6, roughness: 1 }), 0, foot + TANK.sand / 2, 0);
  sand.castShadow = false;
  const random = sequence(7);
  const stones = [0xb9b0c6, 0x8e879c, 0xd7cbb5, 0x9d8fb8].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  for (let i = 0; i < 14; i += 1) {
    const radius = 0.005 + 0.007 * random();
    const pebble = solid(new THREE.SphereGeometry(radius, 9, 6), stones[i % stones.length], (random() * 2 - 1) * (INNER_X - 0.02), SAND_TOP + radius * 0.3, (random() * 2 - 1) * (INNER_Z - 0.02));
    pebble.scale.set(1, 0.55, 0.8 + 0.4 * random());
    pebble.rotation.y = random() * Math.PI;
  }
  const weed = new THREE.MeshStandardMaterial({ color: 0x4fa66a, roughness: 0.7, flatShading: true });
  const weeds = [];
  for (const [x, z, tall] of [[-0.2, -0.11, 0.06], [-0.185, -0.125, 0.045], [0.205, 0.1, 0.065], [0.19, 0.118, 0.05], [0.215, -0.115, 0.055]]) {
    const blade = solid(new THREE.ConeGeometry(0.0055, tall, 5).translate(0, tall / 2, 0), weed, x, SAND_TOP, z);
    weeds.push(blade);
  }

  // The island: a rock with grass on top, and a lighthouse.
  const rockHeight = ISLAND_TOP - SAND_TOP;
  const rockGeometry = new THREE.CylinderGeometry(0.028, 0.05, rockHeight, 9, 4);
  const position = rockGeometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    // The same push for every copy of a point (caps and sides share rims).
    const angle = Math.atan2(z, x);
    const push = 1 + 0.16 * Math.sin(3 * angle + 7 * y) * Math.cos(5 * angle - 11 * y);
    position.setXYZ(i, x * push, y + (Math.abs(y) < rockHeight / 2 - 1e-6 ? 0.004 * Math.sin(4 * angle) : 0), z * push);
  }
  rockGeometry.computeVertexNormals();
  solid(rockGeometry, new THREE.MeshStandardMaterial({ color: 0x8e879c, roughness: 0.95, flatShading: true }), 0, SAND_TOP + rockHeight / 2, 0);
  const grass = solid(new THREE.SphereGeometry(0.031, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6cbf74, roughness: 0.9, flatShading: true }), 0, ISLAND_TOP - 0.003, 0);
  grass.scale.y = 0.42;

  const towerBase = ISLAND_TOP + 0.008;
  const towerHeight = 0.045;
  const white = new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.5 });
  const purple = new THREE.MeshStandardMaterial({ color: PURPLE, roughness: 0.5 });
  solid(new THREE.CylinderGeometry(0.0072, 0.0092, towerHeight, 18), white, 0, towerBase + towerHeight / 2, 0);
  for (const at of [0.25, 0.62]) {
    const radius = (share) => 0.0092 - 0.002 * share + 0.0004;
    const low = at - 0.07;
    const high = at + 0.07;
    solid(new THREE.CylinderGeometry(radius(high), radius(low), 0.14 * towerHeight, 18), purple, 0, towerBase + at * towerHeight, 0);
  }
  const top = towerBase + towerHeight;
  solid(new THREE.CylinderGeometry(0.0105, 0.0105, 0.0025, 18), frame, 0, top + 0.00125, 0);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.0085, 14), new THREE.MeshBasicMaterial({ color: AMBER }));
  lamp.position.set(0, top + 0.0025 + 0.00425, 0);
  group.add(lamp);
  solid(new THREE.ConeGeometry(0.0085, 0.009, 14), frame, 0, top + 0.011 + 0.0045, 0);

  return { lamp, weeds };
}

/** The water: a surface that moves, and sides down to the sand that follow it. */
function buildWater(THREE) {
  const nx = 64;
  const nz = 40;
  const columns = nx + 1;
  const rows = nz + 1;
  const dx = (2 * INNER_X) / nx;
  const dz = (2 * INNER_Z) / nz;
  const heights = new Float32Array(columns * rows);

  const surfacePositions = new Float32Array(columns * rows * 3);
  const surfaceNormals = new Float32Array(columns * rows * 3);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const k = (j * columns + i) * 3;
      surfacePositions[k] = -INNER_X + i * dx;
      surfacePositions[k + 1] = WATER_LEVEL;
      surfacePositions[k + 2] = -INNER_Z + j * dz;
      surfaceNormals[k + 1] = 1;
    }
  }
  const surfaceIndex = [];
  for (let j = 0; j < nz; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const a = j * columns + i;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      // Facing up.
      surfaceIndex.push(a, c, b, b, c, d);
    }
  }
  const surfaceGeometry = new THREE.BufferGeometry();
  surfaceGeometry.setAttribute('position', new THREE.BufferAttribute(surfacePositions, 3));
  surfaceGeometry.setAttribute('normal', new THREE.BufferAttribute(surfaceNormals, 3));
  surfaceGeometry.setIndex(surfaceIndex);

  // The sides: a strip under each edge of the surface, its top row the
  // edge's points, its bottom row on the sand.
  const edges = [
    { cells: Array.from({ length: columns }, (_, i) => nz * columns + i), outward: [0, 0, 1] },
    { cells: Array.from({ length: columns }, (_, i) => i), outward: [0, 0, -1] },
    { cells: Array.from({ length: rows }, (_, j) => j * columns + nx), outward: [1, 0, 0] },
    { cells: Array.from({ length: rows }, (_, j) => j * columns), outward: [-1, 0, 0] },
  ];
  const sideCount = edges.reduce((sum, edge) => sum + 2 * edge.cells.length, 0);
  const sidePositions = new Float32Array(sideCount * 3);
  const sideNormals = new Float32Array(sideCount * 3);
  const sideIndex = [];
  const sideTops = []; // [vertex, surface cell] for the rows that follow the surface
  let vertex = 0;
  for (const edge of edges) {
    const first = vertex;
    for (const cell of edge.cells) {
      for (const [y, isTop] of [[WATER_LEVEL, true], [SAND_TOP, false]]) {
        sidePositions[vertex * 3] = surfacePositions[cell * 3];
        sidePositions[vertex * 3 + 1] = y;
        sidePositions[vertex * 3 + 2] = surfacePositions[cell * 3 + 2];
        sideNormals.set(edge.outward, vertex * 3);
        if (isTop) sideTops.push(vertex, cell);
        vertex += 1;
      }
    }
    for (let n = 0; n < edge.cells.length - 1; n += 1) {
      const top0 = first + 2 * n;
      const bottom0 = top0 + 1;
      const top1 = top0 + 2;
      const bottom1 = top0 + 3;
      // Whichever way round faces outward. (bottom0, bottom1, top0) faces
      // along (bottom1 - bottom0) x up, which is (-along z, 0, along x).
      const alongX = sidePositions[top1 * 3] - sidePositions[top0 * 3];
      const alongZ = sidePositions[top1 * 3 + 2] - sidePositions[top0 * 3 + 2];
      const faces = alongX * edge.outward[2] - alongZ * edge.outward[0];
      if (faces > 0) sideIndex.push(bottom0, bottom1, top0, bottom1, top1, top0);
      else sideIndex.push(bottom0, top0, bottom1, bottom1, top0, top1);
    }
  }
  const sideGeometry = new THREE.BufferGeometry();
  sideGeometry.setAttribute('position', new THREE.BufferAttribute(sidePositions, 3));
  sideGeometry.setAttribute('normal', new THREE.BufferAttribute(sideNormals, 3));
  sideGeometry.setIndex(sideIndex);

  const surface = new THREE.Mesh(surfaceGeometry, new THREE.MeshPhongMaterial({
    color: 0x3aa8dc, specular: 0xffffff, shininess: 80, transparent: true, opacity: 0.62,
  }));
  const sides = new THREE.Mesh(sideGeometry, new THREE.MeshPhongMaterial({
    color: 0x2b8cc4, specular: 0x222233, shininess: 20, transparent: true, opacity: 0.45,
  }));
  for (const mesh of [surface, sides]) {
    // After what is solid and before the glass; it hides what lies behind it.
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
  }
  surface.receiveShadow = true;

  /** Set every point of the surface by `heightAt(x, z)`, and the sides with it. */
  const update = (heightAt) => {
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < columns; i += 1) {
        const cell = j * columns + i;
        const h = heightAt(surfacePositions[cell * 3], surfacePositions[cell * 3 + 2]);
        heights[cell] = h;
        surfacePositions[cell * 3 + 1] = WATER_LEVEL + h;
      }
    }
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < columns; i += 1) {
        const cell = j * columns + i;
        const left = heights[cell - (i > 0 ? 1 : 0)];
        const right = heights[cell + (i < nx ? 1 : 0)];
        const back = heights[cell - (j > 0 ? columns : 0)];
        const front = heights[cell + (j < nz ? columns : 0)];
        const sx = (right - left) / (dx * ((i > 0 ? 1 : 0) + (i < nx ? 1 : 0)));
        const sz = (front - back) / (dz * ((j > 0 ? 1 : 0) + (j < nz ? 1 : 0)));
        const length = Math.hypot(sx, 1, sz);
        surfaceNormals[cell * 3] = -sx / length;
        surfaceNormals[cell * 3 + 1] = 1 / length;
        surfaceNormals[cell * 3 + 2] = -sz / length;
      }
    }
    for (let n = 0; n < sideTops.length; n += 2) sidePositions[sideTops[n] * 3 + 1] = WATER_LEVEL + heights[sideTops[n + 1]];
    surfaceGeometry.attributes.position.needsUpdate = true;
    surfaceGeometry.attributes.normal.needsUpdate = true;
    sideGeometry.attributes.position.needsUpdate = true;
  };

  return { surface, sides, update };
}

/** A soft dark patch under the tank, where the room's light cannot reach (drawn here, not loaded). */
function buildContactShadow(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  // Rounded rectangles, each a little smaller and darker: a soft edge
  // without the canvas's blur filter, which not every browser has.
  for (let step = 0; step < 16; step += 1) {
    const inset = 4 + step * 2.2;
    ctx.fillStyle = 'rgba(10, 6, 20, 0.075)';
    ctx.beginPath();
    ctx.roundRect(inset, inset, canvas.width - 2 * inset, canvas.height - 2 * inset, 18);
    ctx.fill();
  }
  const texture = pictureTexture(THREE, canvas);
  const patch = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK.length * 1.18, TANK.width * 1.22).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  patch.position.y = 0.0006;
  patch.renderOrder = -1;
  return patch;
}

// ------------------------------------------------------------------ the ship

/** A toy steamer, its bow along +X and its waterline at 0. */
function buildShip(THREE) {
  const group = new THREE.Group();
  const halfLength = 0.055;
  const halfBeam = 0.017;
  const plastic = (color, roughness = 0.45) => new THREE.MeshStandardMaterial({ color, roughness });
  const add = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };

  /** The hull seen from above, `k` times its size: a pointed bow, a rounded stern. */
  const outline = (k) => {
    const l = halfLength * k;
    const b = halfBeam * k;
    const r = 0.008 * k;
    const shape = new THREE.Shape();
    shape.moveTo(-l + r, -b);
    shape.lineTo(l * 0.25, -b);
    shape.quadraticCurveTo(l * 0.85, -b, l, 0);
    shape.quadraticCurveTo(l * 0.85, b, l * 0.25, b);
    shape.lineTo(-l + r, b);
    shape.quadraticCurveTo(-l, b, -l, b - r);
    shape.lineTo(-l, -b + r);
    shape.quadraticCurveTo(-l, -b, -l + r, -b);
    return shape;
  };
  const bevel = 0.0012;
  /** The outline drawn up from `bottom` to `bottom + depth`. */
  const hull = (k, depth, bottom, color) => {
    const geometry = new THREE.ExtrudeGeometry(outline(k), {
      depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10,
    });
    geometry.rotateX(-Math.PI / 2);
    return add(geometry, plastic(color), 0, bottom, 0);
  };
  // Below the waterline red, above it purple, and a white deck.
  hull(0.93, 0.013, -0.014, RED);
  hull(1, 0.016, 0, PURPLE);
  const deckY = 0.016 + bevel;
  const deck = new THREE.Mesh(new THREE.ShapeGeometry(outline(0.9)).rotateX(-Math.PI / 2), plastic(WHITE, 0.6));
  deck.position.y = deckY + 0.0003;
  group.add(deck);

  // Portholes along both sides.
  const glassDark = new THREE.MeshBasicMaterial({ color: FRAME });
  const porthole = new THREE.CircleGeometry(0.0021, 12);
  for (const x of [-0.034, -0.022, -0.01, 0.002, 0.014]) {
    for (const side of [1, -1]) {
      const hole = new THREE.Mesh(porthole, glassDark);
      hole.position.set(x, 0.008, side * (halfBeam + bevel + 0.0004));
      if (side < 0) hole.rotation.y = Math.PI;
      group.add(hole);
    }
  }

  // The cabin and the bridge, each with a band of windows.
  const white = plastic(WHITE, 0.5);
  add(new THREE.BoxGeometry(0.044, 0.013, 0.022), white, -0.008, deckY + 0.0065, 0);
  add(new THREE.BoxGeometry(0.0446, 0.0035, 0.0226), glassDark, -0.008, deckY + 0.0075, 0);
  const bridgeY = deckY + 0.013;
  add(new THREE.BoxGeometry(0.015, 0.009, 0.018), white, 0.007, bridgeY + 0.0045, 0);
  add(new THREE.BoxGeometry(0.0154, 0.0028, 0.0184), glassDark, 0.007, bridgeY + 0.0055, 0);

  // The funnel, amber with a dark top.
  const funnelHeight = 0.022;
  add(new THREE.CylinderGeometry(0.0062, 0.0068, funnelHeight, 18), plastic(AMBER, 0.4), -0.016, bridgeY + funnelHeight / 2, 0);
  add(new THREE.CylinderGeometry(0.0064, 0.0064, 0.005, 18), plastic(FRAME, 0.4), -0.016, bridgeY + funnelHeight - 0.0025, 0);
  const funnelTop = new THREE.Vector3(-0.016, bridgeY + funnelHeight + 0.002, 0);

  // A mast at the bow, with a flag.
  add(new THREE.CylinderGeometry(0.0011, 0.0011, 0.032, 6), plastic(FRAME), 0.03, deckY + 0.016, 0);
  const pennant = new THREE.Shape();
  pennant.moveTo(0, 0);
  pennant.lineTo(-0.014, 0.0035);
  pennant.lineTo(0, 0.007);
  pennant.closePath();
  const flag = new THREE.Mesh(new THREE.ShapeGeometry(pennant), new THREE.MeshStandardMaterial({ color: LILAC, roughness: 0.6, side: THREE.DoubleSide }));
  flag.position.set(0.03, deckY + 0.024, 0);
  flag.castShadow = true;
  group.add(flag);

  return { group, funnelTop, flag };
}

/** Bits of foam on the water (the ship's wake) or puffs of smoke, each made, grown, faded and let go. */
class Puffs {
  constructor(THREE, count, geometry, material, renderOrder) {
    this.group = new THREE.Group();
    this.bits = [];
    this.next = 0;
    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(geometry, material.clone());
      mesh.visible = false;
      mesh.renderOrder = renderOrder;
      this.group.add(mesh);
      this.bits.push({ mesh, age: 0, life: 1, at: new THREE.Vector3(), moves: new THREE.Vector3(), grows: 1, opacity: 1 });
    }
  }

  /** A new bit at `at`, moving by `moves` a second, `grows` times larger by the end of its `life`. */
  add(at, moves, life, grows, opacity) {
    const bit = this.bits[this.next];
    this.next = (this.next + 1) % this.bits.length;
    bit.at.copy(at);
    bit.moves.copy(moves);
    Object.assign(bit, { age: 0, life, grows, opacity });
    bit.mesh.visible = true;
  }

  /** Move them on by `dt`; `place(bit)` may say where a bit is (false: let it go). */
  update(dt, place) {
    for (const bit of this.bits) {
      if (!bit.mesh.visible) continue;
      bit.age += dt;
      if (bit.age >= bit.life) {
        bit.mesh.visible = false;
        continue;
      }
      bit.at.addScaledVector(bit.moves, dt);
      if (place(bit) === false) {
        bit.mesh.visible = false;
        continue;
      }
      const share = bit.age / bit.life;
      bit.mesh.position.copy(bit.at);
      bit.mesh.scale.setScalar(1 + bit.grows * share);
      bit.mesh.material.opacity = bit.opacity * (1 - share) * (1 - share);
    }
  }

  hide() {
    for (const bit of this.bits) bit.mesh.visible = false;
  }
}

// ------------------------------------------------------------------ the components

/** Register `water-tank` and `toy-ship` with A-Frame (once). */
export function registerShipTank(aframe) {
  if (aframe.components['water-tank']) return;
  const { THREE } = aframe;

  aframe.registerComponent('water-tank', {
    after: ['quar-ar'],

    init() {
      this.time = 0;
      this.ripples = [];
      this.group = new THREE.Group();
      const { lamp, weeds } = buildTank(THREE, this.group);
      this.lamp = lamp;
      this.weeds = weeds;
      this.water = buildWater(THREE);
      this.effects = new THREE.Group();
      this.group.add(this.water.surface, this.water.sides, this.effects, buildContactShadow(THREE));

      // Shows nothing but the shadows that fall on it.
      const catcher = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 0.8).rotateX(-Math.PI / 2),
        new THREE.ShadowMaterial({ color: 0x0a0614, opacity: 0.3, depthWrite: false }),
      );
      catcher.position.y = 0.0008;
      catcher.receiveShadow = true;
      catcher.renderOrder = -1;

      // Its own sun, from above and to one side, which casts the shadows.
      this.sun = new THREE.DirectionalLight(0xffffff, 1.5);
      this.sun.position.set(-0.32, 0.85, 0.42);
      this.sun.target.position.set(0, 0.06, 0);
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.bias = -0.0004;
      this.size = 0;
      this.group.add(catcher, this.sun, this.sun.target);

      this.el.setObject3D('mesh', this.group);
      this.el.sceneEl.systems.shadow?.setShadowMapEnabled(true);
      this.water.update((x, z) => this.heightAt(x, z));
    },

    tick(time, delta) {
      if (!this.el.object3D.visible) return;
      const dt = Math.min(delta, 100) / 1000;
      this.time += dt;
      this.ripples = this.ripples.filter((ripple) => this.time - ripple.since < RIPPLE.lasts);
      this.water.update((x, z) => this.heightAt(x, z));
      // The lighthouse's lamp: a flash every 2.4 seconds.
      this.lamp.material.color.setHex(this.time % 2.4 < 0.45 ? 0xffe2a0 : 0x6a5426);
      this.weeds.forEach((blade, i) => {
        blade.rotation.z = 0.12 * Math.sin(1.3 * this.time + i * 1.7);
        blade.rotation.x = 0.08 * Math.sin(0.9 * this.time + i);
      });
      // The shadow's box is in the world's units: it grows with the tank.
      const size = this.el.object3D.getWorldScale(new THREE.Vector3()).x;
      if (Math.abs(size - this.size) > 1e-6 * size) {
        this.size = size;
        const reach = 0.42 * size;
        Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.3 * size, far: 1.8 * size });
        this.sun.shadow.camera.updateProjectionMatrix();
        this.sun.shadow.normalBias = 0.0015 * size;
      }
    },

    remove() {
      this.el.removeObject3D('mesh');
    },

    /** How far above its level at rest the water is at `x`, `z` (the tank's own coordinates), now. */
    heightAt(x, z) {
      let h = swellAt(x, z, this.time);
      for (const ripple of this.ripples) {
        const age = this.time - ripple.since;
        const front = RIPPLE.speed * age;
        const away = Math.hypot(x - ripple.x, z - ripple.z);
        const behind = (front - away) / RIPPLE.band;
        if (behind <= 0 || behind >= 1) continue;
        h += RIPPLE.height * Math.exp(-age / RIPPLE.fades) * Math.sin(Math.PI * behind)
          * Math.sin(((2 * Math.PI) / RIPPLE.length) * (away - front)) / (1 + away / RIPPLE.spreads);
      }
      return h;
    },

    /** The swell alone at `x`, `z`, now: what the water would do without the ripples. */
    swellAt(x, z) {
      return swellAt(x, z, this.time);
    },

    /** Whether `x`, `z` is inside the glass, `margin` in from it. */
    inside(x, z, margin = 0) {
      return Math.abs(x) < INNER_X - margin && Math.abs(z) < INNER_Z - margin;
    },

    /** A ring of waves from `x`, `z` (the tank's own coordinates). */
    ripple(x, z) {
      this.ripples.push({ x, z, since: this.time });
      if (this.ripples.length > RIPPLE.most) this.ripples.shift();
    },

    /**
     * A ring of waves from where the middle of `camera`'s view meets the
     * water, or where `ray` does (`{ origin, direction }` in the world: a
     * headset's controller); from the nearest point of the water where it
     * does not. Gives the point, in the tank's own coordinates.
     */
    rippleWhereSeen(camera, ray = null) {
      const object = this.el.object3D;
      object.updateMatrixWorld();
      camera.updateMatrixWorld();
      // Along a headset controller's ray where one is given (`session.pointer()`), else the middle of the view.
      const eye = ray ? new THREE.Vector3(...ray.origin) : camera.getWorldPosition(new THREE.Vector3());
      const ahead = (ray ? new THREE.Vector3(...ray.direction) : camera.getWorldDirection(new THREE.Vector3())).add(eye);
      object.worldToLocal(eye);
      object.worldToLocal(ahead);
      const direction = ahead.sub(eye);
      let x = 0;
      let z = 0;
      const along = direction.y < -1e-6 ? (WATER_LEVEL - eye.y) / direction.y : -1;
      if (along > 0) {
        x = eye.x + direction.x * along;
        z = eye.z + direction.z * along;
      }
      const margin = 0.01;
      x = Math.min(Math.max(x, -INNER_X + margin), INNER_X - margin);
      z = Math.min(Math.max(z, -INNER_Z + margin), INNER_Z - margin);
      this.ripple(x, z);
      return { x, z };
    },
  });

  aframe.registerComponent('toy-ship', {
    schema: {
      /** Metres a second, along its loop round the island. */
      speed: { type: 'number', default: 0.07 },
    },
    after: ['water-tank'],

    init() {
      this.model = buildShip(THREE);
      this.el.setObject3D('mesh', this.model.group);
      this.angle = 0;
      this.travelled = 0;
      this.pitch = 0;
      this.roll = 0;
      this.since = { wake: 0, spray: 0, smoke: 0 };
      this.side = 1;
      this.wake = new Puffs(THREE, 48, new THREE.CircleGeometry(0.006, 14).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), 2);
      this.smoke = new Puffs(THREE, 16, new THREE.SphereGeometry(0.0045, 10, 8),
        new THREE.MeshLambertMaterial({ color: 0xece8f4, transparent: true, depthWrite: false }), 3);
      this.tank = null;
    },

    remove() {
      this.el.removeObject3D('mesh');
      this.wake.group.removeFromParent();
      this.smoke.group.removeFromParent();
    },

    tick(time, delta) {
      // The tank's component starts after this one (A-Frame starts the
      // inner entity first): found on the first tick it is there.
      const tank = this.el.parentEl && this.el.parentEl.components['water-tank'];
      if (!tank) return;
      if (this.tank !== tank) {
        this.tank = tank;
        tank.effects.add(this.wake.group, this.smoke.group);
      }
      if (!tank.el.object3D.visible) return;
      const dt = Math.min(delta, 100) / 1000;

      // On along the loop, a little faster and slower by turns.
      const [a, b] = LOOP;
      const speed = this.data.speed * (1 + 0.12 * Math.sin(0.37 * tank.time));
      const pace = (angle) => Math.hypot(a * Math.sin(angle), b * Math.cos(angle));
      this.angle = (this.angle + (speed * dt) / pace(this.angle)) % (2 * Math.PI);
      this.travelled += speed * dt;
      const x = a * Math.cos(this.angle);
      const z = b * Math.sin(this.angle);
      const along = pace(this.angle);
      const fx = (-a * Math.sin(this.angle)) / along;
      const fz = (b * Math.cos(this.angle)) / along;
      // To starboard: the island's side of the loop.
      const sx = -fz;
      const sz = fx;

      // Riding on the water: its height where it floats, its bow and stern,
      // and its sides; leaning out a little in the turns.
      const h = (ahead, aside) => tank.heightAt(x + fx * ahead + sx * aside, z + fz * ahead + sz * aside);
      const bow = h(0.04, 0);
      const stern = h(-0.04, 0);
      const starboard = h(0, 0.015);
      const port = h(0, -0.015);
      const curvature = (a * b) / along ** 3;
      const follow = 1 - Math.exp(-dt / 0.12);
      this.pitch += (Math.atan((bow - stern) / 0.08) - this.pitch) * follow;
      this.roll += (Math.atan((port - starboard) / 0.03) - 0.0022 * curvature - this.roll) * follow;
      const object = this.el.object3D;
      object.position.set(x, WATER_LEVEL + (bow + stern + starboard + port) / 4, z);
      object.rotation.set(this.roll, Math.atan2(-fz, fx), this.pitch, 'YZX');
      object.updateMatrix();
      this.model.flag.rotation.y = 0.35 * Math.sin(9 * tank.time) + 0.2;

      // The wake: foam from the stern spreading to both sides, and spray at the bow.
      const at = new THREE.Vector3();
      const moves = new THREE.Vector3();
      this.since.wake += dt;
      while (this.since.wake >= 0.06) {
        this.since.wake -= 0.06;
        this.side = -this.side;
        at.set(x - fx * 0.05 + sx * 0.004 * this.side, 0, z - fz * 0.05 + sz * 0.004 * this.side);
        moves.set(sx * 0.014 * this.side, 0, sz * 0.014 * this.side);
        this.wake.add(at, moves, 1.9, 2.6, 0.62);
      }
      this.since.spray += dt;
      while (this.since.spray >= 0.13) {
        this.since.spray -= 0.13;
        at.set(x + fx * 0.05, 0, z + fz * 0.05);
        moves.set(sx * 0.03 * this.side, 0, sz * 0.03 * this.side);
        this.wake.add(at, moves, 0.7, 1.2, 0.5);
      }
      this.wake.update(dt, (bit) => {
        if (!tank.inside(bit.at.x, bit.at.z, 0.004)) return false;
        bit.at.y = WATER_LEVEL + tank.heightAt(bit.at.x, bit.at.z) + 0.0012;
        return true;
      });

      // Smoke from the funnel, rising and left behind.
      this.since.smoke += dt;
      while (this.since.smoke >= 0.3) {
        this.since.smoke -= 0.3;
        at.copy(this.model.funnelTop).applyMatrix4(object.matrix);
        moves.set(0.004, 0.028, -0.003);
        this.smoke.add(at, moves, 2.4, 2.4, 0.75);
      }
      this.smoke.update(dt, () => true);
    },
  });
}
