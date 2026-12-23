/**
 * A grand saloon at its real size, made in the page: a car of the demo's
 * own design (no maker's), five metres long, whose four doors, bonnet and
 * boot open on their hinges, in bright metal that reflects the room it
 * stands in, with its lights on or off and a cabin of leather, wood and
 * screens inside.
 *
 * Nothing is downloaded: its surfaces are drawn through its own lines
 * (`quar-car-body.js`), its panels, glass and lamps cut out of them
 * (`quar-car-panels.js`), and its wheels, mirrors and cabin put in
 * (`quar-car-parts.js`, `quar-car-cabin.js`). Nothing here imports three:
 * the page hands it in.
 *
 * The car's own axes, in metres: its origin on the ground under its middle,
 * y up, +z its front, +x its left side (a car facing you has its left on
 * your right).
 */
import { CAR, lerp, joined, seat, sideAt } from './quar-car-body.js?v=b07d4f872a';
import { LINES, OPENS, makePanels, seats, cowlEdge } from './quar-car-panels.js?v=3e54e14d26';
import { badge, beam, drawn, geometryOf, mirror, put, roundedBox, seated, sheet, wheels } from './quar-car-parts.js?v=246f1e7529';
import { bays, cabin, doorTrim, dress } from './quar-car-cabin.js?v=0b0f05a070';
import { reflecting } from './quar-car-room.js?v=1e981ffc9e';
import { Standing, outlineOf } from './quar-standing.js?v=09936286a9';

export { CAR };

/** The paints, bright metal under clear lacquer but for the pearl: the colour as drawn, how it shines, and the swatch's own colour. */
export const PAINTS = [
  { id: 'violet', name: 'Violet chrome', colour: '#7a45ea', metal: 0.9, rough: 0.07, swatch: '#7a4be0' },
  { id: 'black', name: 'Black chrome', colour: '#3b3c44', metal: 0.9, rough: 0.07, swatch: '#26272d' },
  { id: 'pearl', name: 'Pearl white', colour: '#f0ede7', metal: 0.2, rough: 0.2, swatch: '#f1efe9' },
  { id: 'silver', name: 'Mirror chrome', colour: '#eceef2', metal: 1, rough: 0.03, swatch: '#c6cad1' },
  { id: 'green', name: 'Emerald chrome', colour: '#14875a', metal: 0.9, rough: 0.07, swatch: '#167a53' },
  { id: 'red', name: 'Ruby chrome', colour: '#c4172f', metal: 0.9, rough: 0.07, swatch: '#b3142a' },
  { id: 'blue', name: 'Sapphire chrome', colour: '#1f56d6', metal: 0.9, rough: 0.07, swatch: '#1d4fc4' },
];

/** What opens, in the order the buttons give them: each its words. */
export const OPENINGS = [
  { id: 'frontLeft', name: 'Front left door', short: 'Front left' },
  { id: 'frontRight', name: 'Front right door', short: 'Front right' },
  { id: 'rearLeft', name: 'Rear left door', short: 'Rear left' },
  { id: 'rearRight', name: 'Rear right door', short: 'Rear right' },
  { id: 'bonnet', name: 'Bonnet', short: 'Bonnet' },
  { id: 'boot', name: 'Boot', short: 'Boot' },
];

/** How far each opens, in radians, and about which axis of its hinge. */
const OPEN_ANGLE = { door: (64 * Math.PI) / 180, bonnet: (52 * Math.PI) / 180, boot: (68 * Math.PI) / 180 };

/**
 * The most points one mesh may have. On an AMD Radeon Pro 5300M through
 * Metal a mesh with large buffers draws wrongly (the heart came out torn):
 * every mesh here is cut into pieces no larger than the heart's.
 */
export const PIECE_MOST = 16384;

/** A geometry cut into pieces of at most `most` points each, each keeping its material groups. */
function inPieces(THREE, geometry, most = PIECE_MOST) {
  const count = geometry.attributes.position.count;
  if (count <= most) return [geometry];
  const index = geometry.index ? geometry.index.array : Array.from({ length: count }, (_, k) => k);
  const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: index.length, materialIndex: 0 }];
  const names = Object.keys(geometry.attributes);
  const pieces = [];
  let map = new Map();
  let triangles = [];
  const flush = () => {
    if (!triangles.length) return;
    const piece = new THREE.BufferGeometry();
    for (const name of names) {
      const source = geometry.attributes[name];
      const size = source.itemSize;
      const array = new Float32Array(map.size * size);
      for (const [old, now] of map) for (let k = 0; k < size; k += 1) array[now * size + k] = source.array[old * size + k];
      piece.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    const indices = [];
    let material = -1;
    let start = 0;
    for (const [a, b, c, m] of triangles) {
      if (m !== material) {
        if (material >= 0) piece.addGroup(start, indices.length - start, material);
        material = m;
        start = indices.length;
      }
      indices.push(a, b, c);
    }
    piece.addGroup(start, indices.length - start, material);
    piece.setIndex(indices);
    pieces.push(piece);
    map = new Map();
    triangles = [];
  };
  for (const group of groups) {
    for (let t = group.start; t < group.start + group.count; t += 3) {
      const corner = [index[t], index[t + 1], index[t + 2]];
      const fresh = new Set(corner.filter((v) => !map.has(v))).size;
      if (map.size + fresh > most) flush();
      const ids = corner.map((v) => {
        if (!map.has(v)) map.set(v, map.size);
        return map.get(v);
      });
      triangles.push([...ids, group.materialIndex]);
    }
  }
  flush();
  return pieces;
}

/**
 * The meshes under `group` that do not move apart, put together: one mesh
 * for each material (cut into pieces), placed as they were in `group`.
 * Fewer meshes are fewer draws, which a phone feels more than points.
 */
function merged(THREE, group, { cast = true } = {}) {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const byMaterial = new Map();
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const matrix = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const geometry = mesh.geometry;
    const count = geometry.index ? geometry.index.count : geometry.attributes.position.count;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const range of groups) {
      const material = materials[range.materialIndex];
      if (!byMaterial.has(material)) byMaterial.set(material, []);
      byMaterial.get(material).push({ geometry, matrix, range });
    }
  });
  const out = new THREE.Group();
  out.name = group.name;
  const normalMatrix = new THREE.Matrix3();
  const v = new THREE.Vector3();
  for (const [material, entries] of byMaterial) {
    const position = [];
    const normal = [];
    const uv = [];
    const colour = [];
    const index = [];
    const coloured = Boolean(material.vertexColors);
    for (const { geometry, matrix, range } of entries) {
      normalMatrix.getNormalMatrix(matrix);
      const base = position.length / 3;
      const p = geometry.attributes.position;
      const n = geometry.attributes.normal;
      const t = geometry.attributes.uv;
      const c = geometry.attributes.color;
      for (let k = 0; k < p.count; k += 1) {
        v.fromBufferAttribute(p, k).applyMatrix4(matrix);
        position.push(v.x, v.y, v.z);
        if (n) v.fromBufferAttribute(n, k).applyMatrix3(normalMatrix).normalize();
        else v.set(0, 1, 0);
        normal.push(v.x, v.y, v.z);
        uv.push(t ? t.getX(k) : 0, t ? t.getY(k) : 0);
        if (coloured) colour.push(c ? c.getX(k) : 1, c ? c.getY(k) : 1, c ? c.getZ(k) : 1);
      }
      // A turn that mirrors (a negative scale) would turn the triangles inside out.
      const flip = matrix.determinant() < 0;
      const source = geometry.index ? geometry.index.array : null;
      for (let k = range.start; k < range.start + range.count; k += 3) {
        const a = source ? source[k] : k;
        const b = source ? source[k + 1] : k + 1;
        const cc = source ? source[k + 2] : k + 2;
        if (flip) index.push(base + a, base + cc, base + b);
        else index.push(base + a, base + b, base + cc);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (coloured) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geometry.setIndex(index);
    for (const piece of inPieces(THREE, geometry)) {
      piece.clearGroups();
      const mesh = new THREE.Mesh(piece, material);
      mesh.name = `${group.name} (${material.name || 'merged'})`;
      mesh.castShadow = cast && !material.transparent;
      mesh.receiveShadow = true;
      out.add(mesh);
    }
  }
  return out;
}

/** The car's leather and what goes with it. */
const LEATHER = { tan: 0x8a4c2c, dark: 0x241d1b, carpet: 0x1d1a19, headliner: 0x2b2726 };

/**
 * The car's materials, made once; the paint and the lights change. Those of
 * `shiny` reflect the room round the car (`reflecting`), the panes letting
 * through what they do not throw back.
 */
function makeMaterials(THREE, shared) {
  const standard = (color, roughness, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
  const physical = (color, roughness, metalness = 0, more = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...more });
  const lacquer = { clearcoat: 1, clearcoatRoughness: 0.02 };
  const clear = { transparent: true, depthWrite: false };
  const both = { side: THREE.DoubleSide };
  const shiny = {
    paint: physical(0x7a45ea, 0.07, 1, lacquer),
    chrome: standard(0xe8eaee, 0.05, 1),
    brushed: standard(0xb9bcc2, 0.3, 1),
    black: standard(0x07070a, 0.06, 0.1),
    roof: standard(0x050608, 0.035, 0.1),
    rim: standard(0xd5d8de, 0.12, 1),
    pocket: standard(0x111114, 0.22, 0.6),
    mirror: standard(0xffffff, 0.01, 1),
    housing: standard(0x101116, 0.16, 0.7),
    tailHousing: standard(0x1b0407, 0.18, 0.7),
    reflector: standard(0x9c0d18, 0.12, 0.6),
    deck: standard(0x0b0b0d, 0.16, 0.3, both),
  };
  const panes = {
    glass: standard(0x0a0e12, 0.02, 0, { ...clear, opacity: 0.36 }),
    lampGlass: standard(0x0a0c10, 0.02, 0, { ...clear, opacity: 0.12 }),
    tailGlass: standard(0x4a0309, 0.03, 0, { ...clear, opacity: 0.42 }),
  };
  for (const material of Object.values(shiny)) reflecting(THREE, material, shared);
  for (const material of Object.values(panes)) reflecting(THREE, material, shared, { pane: true });
  const m = {
    ...shiny,
    ...panes,
    inside: standard(0x0b0b0c, 0.95),
    cowl: standard(0x0b0b0c, 0.7),
    dark: standard(0x050506, 0.7, 0.2),
    lining: standard(0x1a1a1d, 0.95),
    headliner: standard(LEATHER.headliner, 0.95),
    doorLeather: physical(LEATHER.tan, 0.58, 0, { sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0xffe3c8 }),
    lamp: standard(0xdfe5ee, 0.3, 0, { emissive: 0xf2f6ff, emissiveIntensity: 0 }),
    beam: standard(0x4a5666, 0.04, 0.7, { emissive: 0xfff3e0, emissiveIntensity: 0 }),
    tail: standard(0xb0101c, 0.35, 0, { emissive: 0xff1624, emissiveIntensity: 0 }),
    tyre: standard(0x141415, 0.82),
    barrel: standard(0x303236, 0.42, 0.85, both),
    disc: standard(0x85888d, 0.3, 0.95),
    caliper: standard(0x7a4cff, 0.3, 0.1),
    plate: standard(0xffffff, 0.35),
    well: standard(0x0a0a0b, 0.95, 0, both),
    blackBoth: standard(0x0b0b0c, 0.4, 0, both),
    leather: physical(LEATHER.tan, 0.55, 0, { sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0xffe3c8, ...both }),
    quilted: physical(LEATHER.tan, 0.55, 0, { sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0xffe3c8, ...both }),
    darkLeather: standard(LEATHER.dark, 0.6, 0, both),
    shell: standard(0x0d0d0f, 0.32, 0.1, both),
    sideTrim: standard(LEATHER.dark, 0.7, 0, both),
    carpet: standard(LEATHER.carpet, 1),
    wood: physical(0xffffff, 0.25, 0, { ...lacquer, ...both }),
    screen: standard(0x000000, 0.08, 0.2, { emissive: 0xffffff, emissiveIntensity: 0.75, ...both }),
    glow: standard(0x1a1030, 0.6, 0, { emissive: 0x9a7bff, emissiveIntensity: 0.55, ...both }),
    plastic: standard(0x151517, 0.7),
    plasticBoth: standard(0x151517, 0.75, 0, both),
    bay: standard(0x29292e, 0.85, 0, both),
    luggage: physical(0x6e3f24, 0.5, 0, { sheen: 0.3 }),
    brushedBoth: standard(0xb9bcc2, 0.3, 1, both),
  };
  for (const [name, material] of Object.entries(m)) material.name = name;
  return m;
}

/**
 * The car: `root`, its origin on the ground under its middle, +z its
 * front; its doors, bonnet and boot on hinges (`open`, `toggle`); its
 * paint (`setPaint`) and lights (`setLights`); what it reflects
 * (`reflect`); `update(dt)` swings what is opening. `partAlong(origin,
 * direction)` says which opening a line of sight meets first.
 */
export class GrandSaloon extends Standing {
  /** Made at once; or with `GrandSaloon.make`, a little at a time, so that a page stays alive meanwhile. */
  constructor(THREE, { now = true } = {}) {
    super(THREE, 'grand saloon');
    /** What its bright surfaces all read: the picture they reflect, how it stands in the world, how bright. */
    this.shared = { carRoom: { value: null }, carTurn: { value: new THREE.Matrix3() }, carBright: { value: 1 } };
    this.materials = makeMaterials(THREE, this.shared);
    this.paint = PAINTS[0].id;
    const making = this.making();
    if (now) while (!making.next().done);
    else this.steps = making;
  }

  /** A car made in slices of `slice` milliseconds, the page's own work between them. */
  static async make(THREE, { slice = 14 } = {}) {
    const car = new GrandSaloon(THREE, { now: false });
    let from = performance.now();
    while (!car.steps.next().done) {
      if (performance.now() - from < slice) continue;
      await new Promise((done) => { setTimeout(done, 0); });
      from = performance.now();
    }
    delete car.steps;
    return car;
  }

  * making() {
    const { THREE } = this;
    dress(THREE, this.materials);
    yield* this.build();
    // Its box with everything shut, in its own axes and metres: what a press must meet.
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root, true);
    this.box = { min: box.min.toArray(), max: box.max.toArray() };
    // Its size as a maker gives it, the mirrors left out: width, height and length.
    const body = new THREE.Box3();
    this.root.traverse((part) => {
      if (part.isMesh && !/ fittings$/.test(part.parent?.name ?? '')) body.expandByObject(part, true);
    });
    this.size = body.getSize(new THREE.Vector3()).toArray();
    this.makeShadow({ width: CAR.width, length: CAR.length, reach: 3.3, sun: [2.2, 6, 3], ground: 9 });
    this.makeGlow({
      ahead: { wide: 3.6, long: 4.4, spots: [[0.31, 0.36, 0.3, 0.36], [0.69, 0.36, 0.3, 0.36], [0.5, 0.45, 0.5, 0.45]], at: CAR.length / 2 + 1.7 },
      behind: { wide: 2.8, long: 1.8, at: -CAR.length / 2 - 0.35 },
    });
    this.setPaint(this.paint);
    this.setLights(false);
  }

  /** What it reflects: a picture of every direction round it (`CarRoom`'s), `bright` times as bright. */
  reflect(picture, bright = 1) {
    this.shared.carRoom.value = picture;
    this.shared.carBright.value = bright;
  }

  /** Its panels cut and put in their places, a little at a time; then what it is fitted with. */
  * build() {
    const { THREE, materials: m } = this;
    this.body = new THREE.Group();
    this.body.name = 'body';
    this.root.add(this.body);
    // What moves together in one material is one mesh (or a few pieces).
    const heaps = new Map();
    let surfaces;
    for (const made of makePanels()) {
      yield;
      if (made?.surfaces) ({ surfaces } = made);
      if (!made?.part) continue;
      const key = `${made.to}/${made.look}`;
      if (!heaps.has(key)) heaps.set(key, []);
      heaps.get(key).push(made.part);
    }
    for (const [key, parts] of heaps) {
      const [to, look] = key.split('/');
      const holder = to === 'body' ? this.body : this.holderFor(to, surfaces);
      const { position, normal, uv, index } = joined(parts);
      for (const piece of inPieces(THREE, geometryOf(THREE, { position, normal, uv, index }))) {
        piece.clearGroups();
        const mesh = new THREE.Mesh(piece, m[look]);
        mesh.name = `${to} ${look}`;
        mesh.castShadow = !m[look].transparent && !['inside', 'lining', 'headliner', 'lamp', 'tail'].includes(look);
        mesh.receiveShadow = !m[look].transparent;
        holder.add(mesh);
      }
      yield;
    }
    this.root.add(merged(THREE, wheels(THREE, m)));
    yield;
    this.body.add(merged(THREE, cabin(THREE, m, surfaces), { cast: false }));
    yield;
    this.body.add(merged(THREE, bays(THREE, m, surfaces), { cast: false }));
    yield;
    const places = seats(surfaces);
    const [onBody, onLid] = this.trims(places, surfaces);
    this.body.add(merged(THREE, onBody));
    this.openings.boot.inner.add(merged(THREE, onLid));
    yield;
    // What each door carries: its trim inside, and a front one its mirror.
    for (const name of ['frontLeft', 'rearLeft', 'frontRight', 'rearRight']) {
      const { side, front } = OPENS[name];
      const fitted = new THREE.Group();
      fitted.name = `${name} fittings`;
      if (front) fitted.add(mirror(THREE, m, side, [side * places.mirror[0], places.mirror[1], places.mirror[2]]));
      fitted.add(doorTrim(THREE, m, name, surfaces));
      this.openings[name].inner.add(merged(THREE, fitted));
      yield;
    }
  }

  /** Its lamps' lenses, badges, plate, wipers, the diffuser's blades and the aerial's fin: on the body, and on the boot's lid. */
  trims(places, { skin, top }) {
    const { THREE, materials: m } = this;
    const body = new THREE.Group();
    body.name = 'trims';
    const lid = new THREE.Group();
    lid.name = 'word';
    const inChrome = (group) => { group.traverse((bar) => { if (bar.isMesh) bar.material = m.chrome; }); return group; };
    for (const side of [1, -1]) {
      const half = new THREE.Group();
      half.scale.x = side;
      for (const place of places.beams) half.add(seated(THREE, beam(THREE, m), place));
      // The wipers, asleep at the windscreen's foot.
      half.add(put(THREE, body, sheet(THREE, 6, 20, (u, v) => {
        const x = side > 0 ? lerp(0.66, 0.06, v) : lerp(0.04, 0.6, v);
        const z = cowlEdge(x) - 0.012 - 0.05 * Math.sin(v * 2.6);
        let [lo, hi] = [1, 2];
        for (let k = 0; k < 18; k += 1) { const w = (lo + hi) / 2; if (top.point(z, w)[0] > x) lo = w; else hi = w; }
        const p = top.point(z, lo), a = u * Math.PI * 2, r = lerp(0.008, 0.0045, v);
        return [x, p[1] + 0.008 + r * Math.sin(a), z + r * 1.5 * Math.cos(a)];
      }), m.blackBoth, undefined, undefined, 'wiper'));
      for (const x of [0.14, 0.42]) put(THREE, half, roundedBox(THREE, 0.012, 0.17, 0.3, 0.005, 1), m.black, [x, 0.315, -2.3 + 0.12 * x], [0.16, 0, 0], 'diffuser blade');
      body.add(half);
      // QUAR's mark on each front wing, behind the wheel.
      const wing = (x, y) => { const [across, up, out, at] = seat(skin, sideAt(1.06) + x, 7.55 + y / 0.066); return [across, up, out, at]; };
      const mark = inChrome(badge(THREE, wing, { high: 0.03, thick: 0.002 }));
      const turned = new THREE.Group();
      turned.scale.x = side;
      turned.add(mark);
      body.add(turned);
    }
    // On the nose, over the light; and the name across the boot's lid.
    const flat = ([across, up, out, at], k = 1) => (x, y) => [across, up, out, at.map((v, i) => v + across[i] * x * k + up[i] * y)];
    body.add(inChrome(badge(THREE, flat(places.nose), { high: 0.052, thick: 0.003 })));
    const tail = (x, y) => { const p = seat(skin, Math.abs(x), 6.25 + y / 0.058); if (x < 0) return p; const [a, u, o, at] = p; return [[a[0], -a[1], -a[2]], [-u[0], u[1], u[2]], [-o[0], o[1], o[2]], [-at[0], at[1], at[2]]]; };
    lid.add(inChrome(badge(THREE, tail, { word: true, high: 0.032, thick: 0.002 })));
    const plate = new THREE.Group();
    put(THREE, plate, roundedBox(THREE, 0.52, 0.112, 0.006, 0.003, 2), m.black, undefined, undefined, 'plate');
    put(THREE, plate, new THREE.PlaneGeometry(0.508, 0.1), m.plate, [0, 0, 0.0036], undefined, 'plate face');
    body.add(seated(THREE, plate, places.plate));
    m.plate.map = drawn(THREE, 512, 100, (g, w, h) => {
      g.fillStyle = '#f4f2ee';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#5a2fc0';
      g.fillRect(0, 0, 46, h);
      g.fillStyle = '#17151c';
      g.font = `700 ${h * 0.78}px Manrope, "Helvetica Neue", Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('QUAR 6DOF', w / 2 + 23, h * 0.54);
    });
    // The aerial, a fin on the roof.
    const [, roofAt] = top.point(-1.0, 2);
    put(THREE, body, sheet(THREE, 14, 6, (u, v) => {
      const a = u * Math.PI * 2, long = lerp(0.075, 0.02, v ** 0.8);
      return [0.016 * Math.sin(a) * (1 - v) ** 0.6, roofAt - 0.006 + 0.05 * v, -1.0 + long * Math.cos(a) - 0.045 * v];
    }), m.roof, undefined, undefined, 'aerial');
    return [body, lid];
  }

  /** The group a part that opens goes in: turned about its hinge. */
  holderFor(name, { bonnet, lid, skin }) {
    const { THREE } = this;
    if (this.openings[name]) return this.openings[name].inner;
    const { kind, side, front } = OPENS[name];
    const hinge = new THREE.Group();
    hinge.name = `${name} hinge`;
    const inner = new THREE.Group();
    // A door's hinge is at its front edge, just outside the skin; the
    // bonnet's at its back edge, under the skin; the boot's at its front.
    let at;
    let axis = new THREE.Vector3(1, 0, 0);
    let angle = OPEN_ANGLE[kind];
    if (kind === 'door') {
      const z = front ? LINES.front - 0.02 : LINES.meet - 0.012;
      at = new THREE.Vector3(side * (skin.point(sideAt(z), 5)[0] + 0.012), 0, z);
      axis = new THREE.Vector3(0, 1, 0);
      angle *= -side;
    } else if (kind === 'bonnet') {
      at = new THREE.Vector3(0, bonnet.high(0, LINES.cowl) - 0.05, LINES.cowl + 0.012);
      angle *= -1;
    } else at = new THREE.Vector3(0, lid.high(0, LINES.lid) - 0.045, LINES.lid - 0.012);
    hinge.position.copy(at);
    inner.position.copy(at).negate();
    hinge.add(inner);
    this.root.add(hinge);
    this.openings[name] = { name, hinge, inner, axis, angle, open: 0, speed: 0, wanted: 0 };
    return inner;
  }

  /** The paint (`PAINTS`' id). */
  setPaint(id) {
    const paint = PAINTS.find((each) => each.id === id) ?? PAINTS[0];
    this.paint = paint.id;
    const { paint: material } = this.materials;
    material.color.set(paint.colour);
    material.metalness = paint.metal;
    material.roughness = paint.rough;
  }

  /** Each frame: what opens or closes swings on; what it reflects turns with it. */
  update(dt) {
    this.shared.carTurn.value.setFromMatrix4(new this.THREE.Matrix4().makeRotationFromQuaternion(this.root.getWorldQuaternion(new this.THREE.Quaternion()).invert()));
    super.update(dt);
  }

  /** Its lights on or off: the line across its nose and the marks in the lamps, their lenses, the band across the tail. */
  setLights(on) {
    this.lights = Boolean(on);
    const m = this.materials;
    m.lamp.emissiveIntensity = on ? 3.4 : 0.12;
    m.beam.emissiveIntensity = on ? 2.6 : 0;
    m.tail.emissiveIntensity = on ? 2.8 : 0.1;
    if (this.glow) this.glow.visible = this.lights;
  }
}

/** Where the car will stand (`outlineOf`). */
export const carOutline = (THREE, { colour } = {}) => outlineOf(THREE, { width: CAR.width, length: CAR.length, name: 'car outline', colour });
