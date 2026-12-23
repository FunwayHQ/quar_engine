/**
 * The room a headset knows: things kept for the next visit (`Keeper`), the
 * room's real things drawn into the depth (`RoomOccluder`), a mesh told
 * for a box (`boxOfMesh`), and the advice to set the room up.
 *
 * The back end here is a stand-in that makes anchors lasting and gives
 * them back. The browser's own, on a headset, is tested in the site's
 * tests on IWER, which keeps persistent anchors as a Meta Quest does.
 */

import * as THREE from 'three';
import type { Backend, KeptAnchor } from '../../session/backend';
import { KEPT_KEY_PREFIX, Keeper } from '../../session/keep';
import { ROOM_OCCLUDER_ORDER, RoomOccluder, type RoomSource } from '../../session/RoomOccluder';
import { boxOfMesh } from '../../session/webxr/WebXRBackend';
import { adviceFor, COACHING_WORDS, type CoachingState } from '../../session/coaching';
import type { ARMesh, ARSurface } from '../../session/types';
import type { Object3D } from 'three';

/** A back end that keeps anchors: each a handle, at most `limit` at a time. */
class KeepingBackend {
  held = new Set<Object3D>();
  kept = new Map<string, KeptAnchor>();
  next = 1;
  limit = 8;
  backAt = new Map<Object3D, string>();
  holds(object: Object3D): boolean {
    return this.held.has(object);
  }
  async keepAnchor(object: Object3D): Promise<KeptAnchor | null> {
    if (!this.held.has(object) || this.kept.size >= this.limit) return null;
    const anchor: KeptAnchor = { handle: `anchor-${this.next++}`, relative: { p: [0, 0, 0], q: [0, 0, 0, 1] } };
    this.kept.set(anchor.handle, anchor);
    return anchor;
  }
  async bringBack(object: Object3D, kept: KeptAnchor): Promise<boolean> {
    if (!this.kept.has(kept.handle)) return false;
    this.held.add(object);
    this.backAt.set(object, kept.handle);
    return true;
  }
  async forgetAnchor(handle: string): Promise<void> {
    this.kept.delete(handle);
  }
  keptHandles(): string[] {
    return [...this.kept.keys()];
  }
}

const KEY = `${KEPT_KEY_PREFIX}/hoop-demo.html`;

describe('things kept for the next visit', () => {
  let backend: KeepingBackend;
  let keeper: Keeper;
  beforeEach(() => {
    localStorage.clear();
    backend = new KeepingBackend();
    keeper = new Keeper(() => backend as unknown as Backend, () => KEY);
  });

  it('keeps a held thing with its data, and brings it back on its anchor', async () => {
    const hoop = new THREE.Group();
    backend.held.add(hoop);
    expect(await keeper.keep(hoop, 'hoop', { scale: 1 })).toBe(true);
    expect(keeper.things()).toEqual([{ name: 'hoop', data: { scale: 1 } }]);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').hoop.handle).toBe('anchor-1');

    // The next visit: a new session, a new object.
    keeper.ended();
    const again = new THREE.Group();
    expect(await keeper.bringBack(again, 'hoop')).toBe(true);
    expect(backend.backAt.get(again)).toBe('anchor-1');
    expect(keeper.nameOf(again)).toBe('hoop');
  });

  it('refuses a thing that is not held', async () => {
    expect(await keeper.keep(new THREE.Group(), 'loose', null)).toBe(false);
    expect(keeper.things()).toEqual([]);
  });

  it('keeps a thing held again where it then stands, and lets its old anchor go', async () => {
    const car = new THREE.Group();
    backend.held.add(car);
    await keeper.keep(car, 'car', { paint: 'pearl' });
    keeper.heldAgain(car);
    await keeper.bringBack(new THREE.Group(), 'nothing'); // waits its turn behind the keeping
    expect(keeper.things()).toEqual([{ name: 'car', data: { paint: 'pearl' } }]);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').car.handle).toBe('anchor-2');
    expect(backend.keptHandles()).toEqual(['anchor-2']);
  });

  it('changes what is kept with a thing without moving it', async () => {
    const car = new THREE.Group();
    backend.held.add(car);
    await keeper.keep(car, 'car', { paint: 'pearl' });
    expect(keeper.setData('car', { paint: 'ink' })).toBe(true);
    expect(keeper.things()).toEqual([{ name: 'car', data: { paint: 'ink' } }]);
    expect(keeper.setData('nothing', 1)).toBe(false);
  });

  it('makes room at the browser\'s limit by letting the thing\'s own old anchor go', async () => {
    backend.limit = 1;
    const note = new THREE.Group();
    backend.held.add(note);
    expect(await keeper.keep(note, 'note-1', 'Milk')).toBe(true);
    expect(await keeper.keep(note, 'note-1', 'Milk and eggs')).toBe(true);
    expect(backend.keptHandles()).toEqual(['anchor-2']);
    // Another thing finds no room.
    const other = new THREE.Group();
    backend.held.add(other);
    expect(await keeper.keep(other, 'note-2', 'Bread')).toBe(false);
    expect(keeper.things().map((thing) => thing.name)).toEqual(['note-1']);
  });

  it('lets anchors no page wrote down go before it gives up at the limit', async () => {
    backend.limit = 2;
    // Kept by the car's page, and one left over that nobody wrote down.
    const car = new THREE.Group();
    backend.held.add(car);
    const carKeeper = new Keeper(() => backend as unknown as Backend, () => `${KEPT_KEY_PREFIX}/car-demo.html`);
    await carKeeper.keep(car, 'car', null);
    backend.kept.set('left-over', { handle: 'left-over', relative: { p: [0, 0, 0], q: [0, 0, 0, 1] } });
    const hoop = new THREE.Group();
    backend.held.add(hoop);
    expect(await keeper.keep(hoop, 'hoop', null)).toBe(true);
    expect(backend.keptHandles().sort()).toEqual(['anchor-1', 'anchor-2']);
    expect(carKeeper.things().map((thing) => thing.name)).toEqual(['car']);
  });

  it('forgets a thing, its anchor with it, and one the browser no longer keeps', async () => {
    const note = new THREE.Group();
    backend.held.add(note);
    await keeper.keep(note, 'note-1', 'Milk');
    await keeper.keep(note, 'note-1', 'Milk');
    await keeper.forget('note-1');
    expect(keeper.things()).toEqual([]);
    expect(backend.keptHandles()).toEqual([]);

    // Kept, then cleared by the browser (its site data).
    await keeper.keep(note, 'note-2', 'Eggs');
    backend.kept.clear();
    expect(await keeper.bringBack(new THREE.Group(), 'note-2')).toBe(false);
    expect(keeper.things()).toEqual([]);
  });

  it('leaves what stands in another room written down for that room', async () => {
    const hoop = new THREE.Group();
    backend.held.add(hoop);
    await keeper.keep(hoop, 'hoop', { scale: 1 });
    keeper.ended();
    // The browser keeps its anchor, and cannot give it back here.
    const bringBack = jest.spyOn(backend, 'bringBack').mockResolvedValueOnce(false);
    expect(await keeper.bringBack(new THREE.Group(), 'hoop')).toBe(false);
    expect(keeper.things()).toEqual([{ name: 'hoop', data: { scale: 1 } }]);
    // Home again.
    bringBack.mockRestore();
    expect(await keeper.bringBack(new THREE.Group(), 'hoop')).toBe(true);
  });

  /** A back end whose anchors take a while, and come to nothing if the thing is held again or let go meanwhile. */
  const slowly = () => {
    const make = backend.keepAnchor.bind(backend);
    const holds = new Map<Object3D, number>();
    const moves = { again: (thing: Object3D) => holds.set(thing, (holds.get(thing) ?? 0) + 1) };
    backend.keepAnchor = async (object: Object3D) => {
      const entry = holds.get(object);
      await new Promise((resolve) => setTimeout(resolve, 15));
      return holds.get(object) === entry ? make(object) : null;
    };
    return moves;
  };

  it('keeps a thing moved twice in a row where it ends, with what was kept with it', async () => {
    const car = new THREE.Group();
    backend.held.add(car);
    await keeper.keep(car, 'car', { paint: 'pearl' });
    const moves = slowly();
    moves.again(car);
    keeper.heldAgain(car);
    await new Promise((resolve) => setTimeout(resolve, 5));
    moves.again(car);
    keeper.heldAgain(car);
    await keeper.bringBack(new THREE.Group(), 'nothing');
    expect(keeper.things()).toEqual([{ name: 'car', data: { paint: 'pearl' } }]);
    expect(backend.keptHandles()).toEqual([JSON.parse(localStorage.getItem(KEY) ?? '{}').car.handle]);
  });

  it('says of the first asking what became of the last', async () => {
    const car = new THREE.Group();
    backend.held.add(car);
    const moves = slowly();
    const first = keeper.keep(car, 'car', 1);
    moves.again(car);
    const second = keeper.keep(car, 'car', 2);
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(keeper.things()).toEqual([{ name: 'car', data: 2 }]);
  });

  it('keeps the last place there was where the session ends while a thing just moved is being kept', async () => {
    const car = new THREE.Group();
    backend.held.add(car);
    await keeper.keep(car, 'car', { paint: 'pearl' });
    const moves = slowly();
    moves.again(car);
    keeper.heldAgain(car);
    await new Promise((resolve) => setTimeout(resolve, 5));
    moves.again(car);
    backend.held.delete(car);
    keeper.ended();
    await keeper.bringBack(new THREE.Group(), 'nothing');
    expect(keeper.things()).toEqual([{ name: 'car', data: { paint: 'pearl' } }]);
    expect(backend.keptHandles()).toEqual(['anchor-1']);
  });

  it('reads past what it did not write', async () => {
    localStorage.setItem(KEY, JSON.stringify({ broken: { handle: 4 }, fine: { handle: 'a', relative: { p: [0, 0, 0], q: [0, 0, 0, 1] }, data: 3 } }));
    expect(keeper.things()).toEqual([{ name: 'fine', data: 3 }]);
    localStorage.setItem(KEY, 'not json');
    expect(keeper.things()).toEqual([]);
  });
});

describe('a mesh told for a box', () => {
  const box = (sx: number, sy: number, sz: number): number[] => {
    const corners: number[] = [];
    for (const x of [-sx / 2, sx / 2]) for (const y of [0, sy]) for (const z of [-sz / 2, sz / 2]) corners.push(x, y, z);
    return corners;
  };

  it('finds the box a piece of furniture is, in its own axes', () => {
    expect(boxOfMesh(box(1.2, 0.75, 0.8))).toEqual({ centre: [0, 0.375, 0], size: [1.2, 0.75, 0.8] });
  });

  it('takes a mesh with corners inside its bounds for no box', () => {
    expect(boxOfMesh([...box(1, 1, 1), 0.1, 0.5, 0.2])).toBeNull();
    expect(boxOfMesh([0, 0, 0, 1, 0, 0, 0, 1, 0])).toBeNull();
    // Flat: no box.
    expect(boxOfMesh(box(1, 0, 1))).toBeNull();
  });
});

describe('the room drawn into the depth', () => {
  const mesh = (id: number, room: boolean, changed = 0): ARMesh => ({
    id,
    label: room ? 'global mesh' : 'table',
    room,
    position: [0, 0, -1],
    rotation: [0, 0, 0, 1],
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
    box: null,
    changed,
  });
  const surface: ARSurface = {
    id: 1,
    upright: true,
    floor: false,
    centre: [0, 1, -3],
    normal: [0, 0, 1],
    outline: [-1, 0, -3, 1, 0, -3, 1, 2, -3, -1, 2, -3],
    area: 4,
    changed: 0,
    label: 'wall',
  };
  const source = (meshes: ARMesh[], worldSpace = true): RoomSource => ({
    meshes: () => meshes,
    surfaces: [surface],
    running: true,
    can: { meshes: true, worldSpace },
  });

  it('draws the room\'s own mesh, first, into the depth alone, and no ray meets it', () => {
    const occluder = new RoomOccluder(THREE);
    occluder.update(source([mesh(1, true), mesh(2, false)]));
    expect(occluder.pieces).toBe(1);
    const piece = occluder.object.children[0] as THREE.Mesh;
    expect(piece.renderOrder).toBe(ROOM_OCCLUDER_ORDER);
    const material = piece.material as THREE.ShaderMaterial;
    expect(material.colorWrite).toBe(false);
    expect(material.depthWrite).toBe(true);
    expect(piece.position.z).toBe(-1);
    const hits: THREE.Intersection[] = [];
    piece.raycast(new THREE.Raycaster(new THREE.Vector3(0.2, 0.2, 1), new THREE.Vector3(0, 0, -1)), hits);
    expect(hits).toEqual([]);
    occluder.dispose();
  });

  it('draws the furniture and the surfaces where there is no mesh of the room', () => {
    const occluder = new RoomOccluder(THREE);
    occluder.update(source([mesh(2, false)]));
    expect(occluder.pieces).toBe(2);
    // A mesh gone is let go; one changed is made again.
    occluder.update(source([]));
    expect(occluder.pieces).toBe(1);
    occluder.dispose();
  });

  it('hides nothing on a phone, nor when it is switched off', () => {
    const occluder = new RoomOccluder(THREE);
    occluder.update({ ...source([mesh(1, true)], false), can: { meshes: false, worldSpace: false } });
    expect(occluder.object.visible).toBe(false);
    occluder.enabled = false;
    occluder.update(source([mesh(1, true)]));
    expect(occluder.object.visible).toBe(false);
    occluder.dispose();
  });
});

describe('the advice to set the room up', () => {
  const state = (extra: Partial<CoachingState> = {}): CoachingState => ({
    backend: 'webxr',
    tracking: 'tracking',
    mapPoints: null,
    held: 0,
    unlocated: 0,
    surfacesReported: true,
    level: 0,
    upright: 0,
    units: 'metres',
    metresWaitingFor: '',
    metresProgress: 0,
    turnRate: null,
    worldSpace: true,
    roomEmpty: true,
    ...extra,
  });

  it('asks for it on a headset with no room, where the page wants surfaces', () => {
    expect(adviceFor(state(), { surfaces: 'level' })).toEqual({ topic: 'room', words: COACHING_WORDS.room, progress: null });
    expect(adviceFor(state(), {})).toBeNull();
  });

  it('never on a phone, and not once the room is known', () => {
    expect(adviceFor(state({ worldSpace: false }), { surfaces: 'level' })?.topic).toBe('surfaces');
    expect(adviceFor(state({ roomEmpty: false }), { surfaces: 'level' })?.topic).toBe('surfaces');
  });
});
