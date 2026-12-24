/**
 * Bangerdome's vehicles as they are seen: eight of the nine at a time, each
 * in one drawing with its dents, its soot and what it has lost, over wheels
 * that all share a few drawings. A page hands its Three.js in.
 */
import { AXLE, MIDDLE, PARTS, STEEL, gloss, packedAs } from './quar-testorace-bodies.js?v=3f004a88f0';
import { coil, tube } from './quar-testorace-shapes.js?v=3ee6a8cb18';
import { HELD, RIMS, SPRINGS, axle, sheetOf, tyre } from './quar-testorace-trucks.js?v=4350648ed5';
import { dented, geometryOf, paint, seen } from './quar-testorace-paint.js?v=bada7d695f';
import { BUILDS, KINDS, PANELS, SMALL, smooth } from './quar-bangerdome-bout.js?v=86260d01f4';
import { vehicle, stand } from './quar-bangerdome-drive.js?v=a152df3aa7';
import { HUBS, bodyOf, roadTyre } from './quar-bangerdome-bodies.js?v=cae14a7475';

/** The four that are TestoRace's trucks: their wheels, axles and springs are too. */
const TRUCK = new Set(['quar', 'dill', 'granny', 'kettle']);
/** What is drawn on the kettle is copper too. */
const DRAWN_METAL = { kettle: 0.8 };

/** A pen that draws smaller, for a body too long for its sheet (`Build.fit`). */
const fitted = (pen, f) => ({
  corners: (points, fill) => pen.corners(points.map(([a, b]) => [a * f, b * f]), fill),
  dot: (z, y, r, fill) => pen.dot(z * f, y * f, r * f, fill),
  word: (text, z, y, high, fill, { wide = 0.05, most = 9, ...more } = {}) => pen.word(text, z * f, y * f, high * f, fill, { wide: wide * f, most: most * f, ...more }),
});

const DRAWN = {
  tow: {
    side(pen) {
      const p = fitted(pen, 0.8);
      p.word('TIPPY TOW', 0.34, 1.4, 0.17, '#fff4dc', { line: '#0b5f66', wide: 0.03, lean: 0.14, most: 1.06 });
      p.word('ALWAYS THERE TO PULL YOU OUT', 0.34, 1.02, 0.06, '#fff4dc', { weight: 700, most: 1.06 });
      for (let k = 0; k < 7; k += 1) p.corners([[-2.75 + k * 0.32, 1.24], [-2.62 + k * 0.32, 1.24], [-2.52 + k * 0.32, 1.32], [-2.65 + k * 0.32, 1.32]], '#ffb21f');
    },
    above(pen) {
      const p = fitted(pen, 0.8);
      p.corners([[3, 0.3], [3, -0.3], [0.6, -0.3], [0.6, 0.3]], '#fff4dc');
      p.word('TIPPY', 1.9, 0, 0.3, '#0f9aa0', { turn: -Math.PI / 2, most: 0.56 });
    },
  },
  fire: {
    side(pen) {
      const p = fitted(pen, 0.7);
      p.word('WET BLANKET', -0.1, 2.27, 0.24, '#fff4e2', { line: '#8c1712', wide: 0.03, lean: 0.1, most: 2.2 });
      p.dot(2.28, 1.3, 0.3, '#fff4e2');
      p.dot(2.28, 1.23, 0.15, '#2f7bff');
      p.corners([[2.28, 1.54], [2.4, 1.28], [2.16, 1.28]], '#2f7bff');
    },
    above(pen) { fitted(pen, 0.7).word('WET', 2.4, 0, 0.5, '#d8342a', { turn: Math.PI / 2, most: 1.2 }); },
  },
  plough: {
    side() {},
    above(pen) {
      for (const s of [1, -1]) pen.corners([[2.0, s * 0.24], [2.0, s * 0.16], [-0.5, s * 0.16], [-0.5, s * 0.24]], '#2f8f3a');
      pen.word('PUNCH', 0.7, 0, 0.18, '#2f8f3a', { turn: Math.PI / 2, most: 0.28 });
    },
  },
  van: {
    side(pen) {
      pen.dot(-0.92, 1.62, 0.3, '#fff4dc');
      pen.word('3', -0.92, 1.62, 0.34, '#2f6fe0');
      pen.word('THIRD WHEEL', 0.2, 0.86, 0.11, '#fff4dc', { lean: 0.14, most: 0.86 });
    },
    above(pen) {
      pen.corners([[1.8, 0.16], [1.8, -0.16], [0.8, -0.16], [0.8, 0.16]], '#fff4dc');
      pen.word('3', 0.12, 0, 0.36, '#2f6fe0', { turn: Math.PI / 2 });
    },
  },
};

export class Cars {
  /** `shared` what the paint reads (`seen`), or `room` a picture of every direction. `rest` awaited between one and the next. */
  static async make(THREE, { shared = null, room = null, lite = false, rest = async () => {} } = {}) {
    await document.fonts?.load?.('800 40px "Atkinson Hyperlegible Next"', 'QUAR').catch(() => {});
    const all = new Cars(THREE, { shared: shared ?? seen(THREE, room), lite });
    for (const { id } of KINDS) { all.body(id); await rest(); }
    all.wheels();
    return all;
  }

  constructor(THREE, { shared, lite }) {
    Object.assign(this, { THREE, shared, lite, group: new THREE.Group(), own: {}, plain: paint(THREE, shared) });
    this.group.name = 'vehicles';
    this.scratch = { m: new THREE.Matrix4(), n: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), none: new THREE.Matrix4().makeScale(0, 0, 0) };
  }

  body(id) {
    const { THREE } = this;
    const { pieces, where } = bodyOf(id);
    const kind = KINDS.find((one) => one.id === id);
    const gone = { value: [0, 0, 0, 0, 0, 0] }, dents = dented(THREE), drawnMetal = DRAWN_METAL[id] ?? 0;
    const sheet = TRUCK.has(id) ? sheetOf(THREE, id, 0.5) : DRAWN[id] ? sheetOf(THREE, id, 0.5, DRAWN[id]) : null;
    const material = paint(THREE, this.shared, { sheet, gone, drawnMetal, dents });
    const whole = new THREE.Group(), inner = new THREE.Group();
    whole.name = kind.name;
    inner.rotation.y = Math.PI / 2;
    inner.scale.setScalar(SMALL);
    inner.position.y = -kind.middle * SMALL;
    whole.add(inner);
    const geometries = pieces.map((piece) => geometryOf(THREE, piece));
    for (const geometry of geometries) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      inner.add(mesh);
    }
    this.group.add(whole);
    // What comes off: the same points, that part's triangles alone.
    const off = paint(THREE, this.shared, { sheet, drawnMetal });
    const loose = Object.fromEntries(PANELS.map((name) => {
      const { piece, start, count } = where[name];
      const geometry = new THREE.BufferGeometry();
      Object.entries(geometries[piece].attributes).forEach(([key, value]) => geometry.setAttribute(key, value));
      geometry.setIndex(geometries[piece].index);
      geometry.setDrawRange(start, count);
      return [name, { geometry, material: off }];
    }));
    this.own[id] = { id, kind, whole, inner, gone, dents, loose, sheet, off };
  }

  wheels() {
    const { THREE, group, plain, lite } = this;
    const many = (piece, count, name, shadow = true) => {
      const mesh = new THREE.InstancedMesh(geometryOf(THREE, piece), plain, count);
      mesh.name = name;
      mesh.castShadow = shadow;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      return mesh;
    };
    // The trucks' four each, and the tractor's two behind; and everybody else's.
    this.lugged = many(packedAs(tyre(true)), 18, 'lugged tyres');
    const roads = KINDS.filter(({ id }) => !TRUCK.has(id)).reduce((n, { id }) => n + BUILDS[id].wheels.length, 0) - 2;
    this.roads = many(packedAs(roadTyre()[0] ? roadTyre() : []), roads, 'road tyres');
    this.rims = Object.fromEntries(KINDS.map(({ id }) => [id, many(packedAs(TRUCK.has(id) ? RIMS[id]() : HUBS[id](0.3)), BUILDS[id].wheels.length, `rims ${id}`, false)]));
    this.axles = many(packedAs(axle()), 8, 'axles', false);
    this.springs = many(packedAs([[coil(0.13, 0.034, { turns: 5, each: 7, sides: 4 }), gloss(0xffffff)]]), 16, 'springs', false);
    this.bars = many(packedAs([[tube([[0, 0, 0], [0, 1, 0]], 0.05, { sides: 5 }), STEEL]]), 16, 'bars', false);
    const tint = new THREE.Color();
    [...TRUCK].forEach((id, k) => { for (let i = 0; i < 4; i += 1) this.springs.setColorAt(k * 4 + i, tint.set(SPRINGS[id])); });
    // Three's own colour for each needs one on every mesh that shares the paint.
    for (const mesh of this.instanced) if (mesh !== this.springs) for (let i = 0; i < mesh.count; i += 1) mesh.setColorAt(i, tint.set(0xffffff));
    void lite;
  }

  get instanced() { return [this.lugged, this.roads, ...Object.values(this.rims), this.axles, this.springs, this.bars]; }

  /** As the bout has them: `list` its vehicles. Whoever is not among them is not shown. */
  update(list) {
    const { m, n, p, s, none } = this.scratch;
    for (const own of Object.values(this.own)) own.whole.visible = false;
    const lugged = { at: 0 }, roads = { at: 0 };
    for (const rims of Object.values(this.rims)) for (let i = 0; i < rims.count; i += 1) rims.setMatrixAt(i, none);
    for (const car of list) {
      const { kind: { id }, build } = car, own = this.own[id];
      if (car.mode === 'gone') continue;
      own.whole.visible = true;
      own.whole.position.fromArray(car.p);
      own.whole.quaternion.fromArray(car.q);
      // Lifted out, it is gone in the dark under the crown.
      own.whole.scale.setScalar(car.mode === 'hoisted' ? Math.max(0.001, 1 - smooth(0.385, 0.455, car.p[1])) : 1);
      own.whole.updateMatrix();
      this.wear(own, car);
      const world = own.whole.matrix, truck = TRUCK.has(id);
      car.wheels.forEach((wheel, w) => {
        const { x, z, r, front, hangs } = build.wheels[w];
        const right = z < 0 ? -1 : 1, big = truck || (id === 'plough' && !front);
        p.set(x, hangs + wheel.give, z);
        // About its axle, then steered; its outer side away from the vehicle.
        n.makeRotationY((car.steers ?? 0) * (front ? 1 : truck ? -1 : 0));
        n.multiply(m.makeRotationZ(-wheel.turn));
        const facing = n.clone();
        const seat = (mesh, i, k, wide = k) => {
          m.copy(facing).multiply(this.turnedTo(mesh, right)).scale(mesh.userData.alongX ? s.set(wide, k, k) : s.set(k, wide, k)).setPosition(p);
          mesh.setMatrixAt(i, m.premultiply(world));
        };
        if (big) seat(this.lugged, lugged.at++, r / AXLE.radius, (truck ? 1 : 0.62) * (r / AXLE.radius));
        else seat(this.roads, roads.at++, r);
        if (truck) seat(this.rims[id], w, r / AXLE.radius); else seat(this.rims[id], w, r);
      });
      if (truck) this.under(car, world, [...TRUCK].indexOf(id));
    }
    // (Each truck keeps its place among the axles: who is not there has none.)
    [...TRUCK].forEach((id, k) => {
      if (this.own[id].whole.visible) return;
      for (let i = 0; i < 2; i += 1) this.axles.setMatrixAt(k * 2 + i, none);
      for (let i = 0; i < 4; i += 1) { this.springs.setMatrixAt(k * 4 + i, none); this.bars.setMatrixAt(k * 4 + i, none); }
    });
    for (; lugged.at < this.lugged.count; lugged.at += 1) this.lugged.setMatrixAt(lugged.at, none);
    for (; roads.at < this.roads.count; roads.at += 1) this.roads.setMatrixAt(roads.at, none);
    for (const mesh of this.instanced) mesh.instanceMatrix.needsUpdate = true;
  }

  /** A wheel made about y (the trucks') or about x, its outer face to the vehicle's outside. */
  turnedTo(mesh, right) {
    const { THREE } = this;
    mesh.userData.alongX ??= mesh !== this.lugged && ![...TRUCK].some((id) => this.rims[id] === mesh);
    mesh.userData.ways ??= mesh.userData.alongX
      ? { 1: new THREE.Matrix4().makeRotationY(-Math.PI / 2), '-1': new THREE.Matrix4().makeRotationY(Math.PI / 2) }
      : { 1: new THREE.Matrix4().makeRotationX(Math.PI / 2), '-1': new THREE.Matrix4().makeRotationX(-Math.PI / 2) };
    return mesh.userData.ways[right];
  }

  /** What it has lost, where it is dented, how charred it is. */
  wear(own, car) {
    PANELS.forEach((name, o) => { own.gone.value[PARTS.indexOf(name)] = o < car.lostParts ? 1 : 0; });
    const { dents, dentWays, charred } = own.dents;
    dents.value.forEach((one, k) => {
      const dent = car.dents[k];
      if (!dent) { one.set(0, 0, 0, 0); return; }
      // From the bout's axes, small and about its middle, into the body's own metres.
      const [x, y, z] = dent.p;
      one.set(-z / SMALL, y / SMALL + own.kind.middle, x / SMALL, dent.deep);
      dentWays.value[k].set(-dent.way[2], dent.way[1], dent.way[0]);
    });
    charred.value = car.out === null ? 0 : Math.min(1, (car.outFor ?? 9) * 1.6);
  }

  /** A truck's axles, a spring and a bar to each wheel. */
  under(car, world, k) {
    const { n, a, b } = this.scratch;
    const { wheels } = car.build;
    for (const [e, front] of [[0, 1], [1, -1]]) {
      // (Right, then left.)
      const [r, l] = [car.wheels[e * 2].give, car.wheels[e * 2 + 1].give];
      const high = (wheels[e * 2].hangs + (l + r) / 2) / SMALL + MIDDLE, tilt = (l - r) / (wheels[0].z * 2);
      const on = ([x, y, z]) => [x, high + y + x * tilt, front * (AXLE.z - z)];
      n.makeRotationZ(Math.atan(tilt)).setPosition(0, high, front * AXLE.z);
      this.put(this.axles, k * 2 + e, world, n);
      for (const [o, left] of [[0, 1], [1, -1]]) {
        const [spring, bar] = [HELD.springs[0], HELD.bars[0]];
        for (const [mesh, held] of [[this.springs, spring], [this.bars, bar]]) {
          a.set(...on([held.axle[0] * left, held.axle[1], held.axle[2]]));
          b.set(held.on[0] * left, held.on[1], front * (AXLE.z - held.on[2]));
          this.span(n, a, b);
          this.put(mesh, k * 4 + e * 2 + o, world, n);
        }
      }
    }
  }

  put(mesh, i, world, matrix) {
    const { m } = this.scratch;
    this.inside ??= new this.THREE.Matrix4().makeRotationY(Math.PI / 2).scale(new this.THREE.Vector3().setScalar(SMALL)).setPosition(0, -MIDDLE * SMALL, 0);
    m.multiplyMatrices(world, this.inside).multiply(matrix);
    mesh.setMatrixAt(i, m);
  }

  span(matrix, from, to) {
    const { q, p, s, up } = this.scratch;
    p.copy(to).sub(from);
    const long = p.length();
    q.setFromUnitVectors(up, p.divideScalar(long));
    matrix.compose(from, q, s.set(1, long, 1));
  }

  dispose() {
    this.group.traverse((one) => { if (one.isMesh) { one.geometry.dispose(); one.material.dispose(); one.dispose?.(); } });
    for (const { sheet, off } of Object.values(this.own)) { sheet?.dispose(); off.dispose(); }
  }
}

const LEVEL = { heightAt: () => 0, facing: () => [0, 1, 0] };
/** A vehicle standing still on level ground, for pictures and the start screen: `id` which of `KINDS`. */
export function parked(id, x, z, turn = 0, more = {}) {
  const k = KINDS.findIndex((kind) => kind.id === id);
  const car = vehicle(KINDS[k], k);
  stand(car, LEVEL, x, z, turn);
  return Object.assign(car, { mode: 'drive', harm: 0, lostParts: 0, dents: [], out: null, outFor: 0, steers: 0 }, more);
}
