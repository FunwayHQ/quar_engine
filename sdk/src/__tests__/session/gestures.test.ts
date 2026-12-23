/**
 * Moving, turning and sizing a placed thing with the fingers (`Gestures`):
 * what is a tap and what a drag, two fingers' turn and pinch, the page's own
 * controls left alone, the catch at real size and the limits, the size
 * chosen kept when the world's units change, and the end of a gesture kept
 * from `onSelect`. The session here is a stand-in with a real camera's
 * geometry (a floor, a table top, walls as plain planes); the helper on the
 * three back ends runs in the site's tests, in Chromium.
 */

import * as THREE from 'three';
import {
  GRAB_MARGIN_DEG,
  GROW_MS,
  Gestures,
  PINCH_DEAD,
  SIZE_CATCH,
  SIZE_LEAST,
  SIZE_MOST,
  between,
  isTap,
  sizedShare,
  turnBetween,
  type GestureChange,
  type GestureSession,
} from '../../session/gestures';
import { isThePages } from '../../session/thePages';
import { GESTURE_QUIET_MS, eventTaken, selectGate } from '../../session/gate';
import { lineOfSight, seenAt } from '../../session/sight';
import { PreviewControls } from '../../session/preview/controls';
import { ARSession } from '../../session/ARSession';
import { rotate } from '../../session/world';
import type { ARFrame, ARHit, ARPointer, ARPressTaker, ARScaleFrom, ARSessionOptions, ARSurface } from '../../session/types';
import type { Vec3 } from '../../session/world';

const WIDTH = 400;
const HEIGHT = 800;

let clock = 1000;
beforeEach(() => {
  clock = 1000;
  jest.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('taps, turns and pinches, as numbers', () => {
  it('takes a press that moves under 6 px and lifts within half a second for a tap', () => {
    expect(isTap(0, 10)).toBe(true);
    expect(isTap(5.9, 499)).toBe(true);
    expect(isTap(6, 100)).toBe(false);
    expect(isTap(1, 500)).toBe(false);
  });

  it('measures two fingers\' turn the short way round, clockwise on the screen', () => {
    expect(turnBetween(0.1, 0.3)).toBeCloseTo(0.2, 12);
    // Across the angle's seam, from just under half a turn to just over.
    expect(turnBetween(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 12);
    const { angle, distance } = between({ x: 0, y: 0 }, { x: 10, y: 10 });
    expect(angle).toBeCloseTo(Math.PI / 4, 12); // down and to the right: clockwise from the right
    expect(distance).toBeCloseTo(Math.SQRT2 * 10, 12);
  });

  it('holds a pinch at real size as it passes it, then goes on without a jump', () => {
    // From real size, 7% either way of the fingers' distance stays real size.
    expect(sizedShare(1, 1.069)).toEqual({ share: 1, caught: true });
    expect(sizedShare(1, 1 / 1.069)).toEqual({ share: 1, caught: true });
    // Past it, from where it let go: a little over.
    expect(sizedShare(1, 1.08).share).toBeCloseTo(1.08 / 1.07, 12);
    expect(sizedShare(1, 1 / 1.08).share).toBeCloseTo(1.07 / 1.08, 12);
    // From half its size, pinched out through real size: held there for 7%
    // of the fingers' distance on either side of it.
    const at = (ratio: number) => sizedShare(0.5, ratio);
    expect(at(1.9).share).toBeCloseTo(0.95, 12);
    expect(at(2)).toEqual({ share: 1, caught: true });
    expect(at(2 * 1.07 * 1.069)).toEqual({ share: 1, caught: true });
    expect(at(2.5).share).toBeCloseTo(2.5 / 2 / 1.07 ** 2, 12);
    // Continuous on both sides of the catch.
    expect(at(2 * 1.07 ** 2 * (1 + 1e-9)).share).toBeCloseTo(1, 6);
    expect(at(2 * (1 - 1e-9)).share).toBeCloseTo(1, 6);
    expect(SIZE_CATCH).toBeCloseTo(Math.log(1.07), 12);
  });

  it('goes no smaller than a tenth and no larger than ten times', () => {
    expect([SIZE_LEAST, SIZE_MOST]).toEqual([0.1, 10]);
    expect(sizedShare(1, 1000).share).toBeCloseTo(10, 12);
    expect(sizedShare(1, 0.001).share).toBeCloseTo(0.1, 12);
    expect(sizedShare(3, 0.5, { least: 0.5, most: 2 }).share).toBeCloseTo(1.5, 12);
    expect(sizedShare(3, 10, { least: 0.5, most: 2 }).share).toBeCloseTo(2, 12);
  });

  it('leaves the page\'s own controls alone', () => {
    document.body.innerHTML = '<div id="stage"><button><span id="in-button">Go</span></button><details><p id="in-details">More</p></details><div data-xr-ui><p id="marked">x</p></div><canvas id="view"></canvas></div>';
    for (const id of ['in-button', 'in-details', 'marked']) expect(isThePages(document.getElementById(id))).toBe(true);
    expect(isThePages(document.getElementById('view'))).toBe(false);
    expect(isThePages(null)).toBe(false);
  });
});

/** A camera 1.5 above a floor, 2.5 back from the thing, looking down at it; a stage the size of a phone's. */
function aRoom({ scaleFrom = 'metres' as ARScaleFrom, surfaces = [] as ARSurface[] } = {}) {
  document.body.innerHTML = '<div id="stage"><canvas id="view"></canvas><button id="button">A control</button></div>';
  const stage = document.getElementById('stage') as HTMLElement;
  const view = document.getElementById('view') as HTMLElement;
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT, right: WIDTH, bottom: HEIGHT, x: 0, y: 0, toJSON: () => ({}) });
  const camera = new THREE.PerspectiveCamera(60, WIDTH / HEIGHT, 0.01, 100);
  camera.position.set(0, 1.5, 2.5);
  camera.lookAt(0, 0.4, 0);
  camera.updateProjectionMatrix();
  const scene = new THREE.Scene();
  scene.add(camera);
  // A table top 75 cm up, behind the thing.
  const table = { y: 0.75, x: [-0.6, 0.6], z: [-2.4, -1.6] };
  let hits: (x: number, y: number) => ARHit | null = (x, y) => {
    const sight = lineOfSight(camera, x, y)!;
    if (sight.direction[1] >= 0) return null;
    for (const h of [table.y, 0]) {
      const t = (h - sight.origin[1]) / sight.direction[1];
      const p: Vec3 = [sight.origin[0] + sight.direction[0] * t, h, sight.origin[2] + sight.direction[2] * t];
      const onTable = p[0] > table.x[0] && p[0] < table.x[1] && p[2] > table.z[0] && p[2] < table.z[1];
      if (h === 0 || onTable) return { position: p, normal: [0, 1, 0], upright: false, distance: t, kind: 'surface', surface: h ? 2 : 1, points: null };
    }
    return null;
  };
  const held = new Set<THREE.Object3D>();
  const frames: Array<(frame: ARFrame) => void> = [];
  const rescales: Array<(factor: number) => void> = [];
  const resets: Array<() => void> = [];
  const ends: Array<() => void> = [];
  const session = {
    backend: 'preview',
    running: true,
    scaleFrom,
    up: [0, 1, 0] as Vec3,
    surfaces,
    stage,
    hitTest: (x = 0.5, y = 0.5) => hits(x, y),
    lineOfSight: (x: number, y: number) => lineOfSight(camera, x, y),
    seenAt: (p: ArrayLike<number>) => seenAt(camera, p),
    hold: (object: THREE.Object3D) => {
      held.add(object);
      return true;
    },
    release: (object: THREE.Object3D) => {
      held.delete(object);
    },
    holds: (object: THREE.Object3D) => held.has(object),
    onFrame: (callback: (frame: ARFrame) => void) => {
      frames.push(callback);
      return () => undefined;
    },
    onRescale: (callback: (factor: number) => void) => {
      rescales.push(callback);
      return () => undefined;
    },
    onReset: (callback: () => void) => {
      resets.push(callback);
      return () => undefined;
    },
    onEnd: (callback: () => void) => {
      ends.push(callback);
      return () => undefined;
    },
  } satisfies GestureSession & { scaleFrom: ARScaleFrom };
  // An armchair-sized box standing on its base at the origin.
  const thing = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1, 0.8), new THREE.MeshBasicMaterial());
  body.position.y = 0.5;
  thing.add(body);
  // The floor its shadow falls on is not the thing.
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.ShadowMaterial());
  thing.add(shadow);
  scene.add(thing);
  return {
    stage,
    view,
    camera,
    session,
    thing,
    held,
    /** Where a point of the world is seen, in the page's pixels. */
    pixel(p: Vec3): [number, number] {
      const [x, y] = seenAt(camera, p)!;
      return [x * WIDTH, y * HEIGHT];
    },
    frame() {
      for (const callback of frames) callback({ time: clock, delta: 1 / 60, tracked: true });
    },
    /** Time passing, frames drawn sixty a second. */
    after(ms: number) {
      for (let t = 0; t < ms; t += 1000 / 60) {
        clock += 1000 / 60;
        for (const callback of frames) callback({ time: clock, delta: 1 / 60, tracked: true });
      }
    },
    rescale(factor: number, then: ARScaleFrom) {
      // As the session does: what it holds carried along and made larger, then the page told.
      for (const object of held) {
        object.position.multiplyScalar(factor);
        object.scale.multiplyScalar(factor);
      }
      session.scaleFrom = then;
      for (const callback of rescales) callback(factor);
    },
    reset() {
      held.clear();
      for (const callback of resets) callback();
    },
    hitsWith(made: (x: number, y: number) => ARHit | null) {
      hits = made;
    },
  };
}

/**
 * A pointer event as jsdom can make one, at a point of the page given to a
 * fraction of a pixel (jsdom keeps a mouse event's own to whole pixels).
 */
function pointer(type: string, target: EventTarget, [x, y]: [number, number], id = 1, extra: MouseEventInit = {}): PointerEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...extra });
  Object.defineProperties(event, { pointerId: { value: id }, clientX: { value: x }, clientY: { value: y } });
  target.dispatchEvent(event);
  return event as PointerEvent;
}

function wheel(target: EventTarget, [x, y]: [number, number], deltaY: number, ctrlKey = false): WheelEvent {
  const event = new MouseEvent('wheel', { bubbles: true, cancelable: true, ctrlKey });
  Object.defineProperties(event, { clientX: { value: x }, clientY: { value: y }, deltaY: { value: deltaY }, deltaMode: { value: 0 } });
  target.dispatchEvent(event);
  return event as WheelEvent;
}

const plus = (a: [number, number], b: [number, number]): [number, number] => [a[0] + b[0], a[1] + b[1]];
const minus = (a: [number, number], b: [number, number]): [number, number] => [a[0] - b[0], a[1] - b[1]];
const where = (object: THREE.Object3D) => object.position.toArray();
/** How far round about up the thing is turned, in degrees (counter-clockwise seen from above). */
const yaw = (object: THREE.Object3D) => {
  const front = rotate([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w], [0, 0, 1]);
  return (Math.atan2(front[0], front[2]) * 180) / Math.PI;
};

describe('one finger on the thing', () => {
  it('is a tap if it hardly moves and lifts soon: nothing moves, and the session\'s select passes', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    room.session.hold(room.thing);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    const on = room.pixel([0, 0.5, 0]);
    const down = pointer('pointerdown', room.view, on);
    expect(eventTaken(down)).toBe(true);
    // While the finger is down, no select is a tap of its own yet.
    expect(selectGate(room.session).passes(clock)).toBe(false);
    clock += 120;
    pointer('pointermove', room.view, plus(on, [3, 2]));
    room.frame();
    pointer('pointerup', room.view, plus(on, [3, 2]));
    expect(where(room.thing)).toEqual([0, 0, 0]);
    expect(told).toEqual([]);
    expect(selectGate(room.session).passes(clock)).toBe(true);
    expect(room.held.has(room.thing)).toBe(true);
  });

  it('drags it along the floor and onto the table top, the base where the finger takes it, and its end is no tap', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    room.session.hold(room.thing);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    // Pressed high on the thing: its base follows the finger as it was seen from there.
    const on = room.pixel([0.1, 0.8, 0]);
    const base = room.pixel([0, 0, 0]);
    pointer('pointerdown', room.view, on);
    clock += 50;
    const toFloor = room.pixel([0.4, 0, 0.3]);
    pointer('pointermove', room.view, plus(on, minus(toFloor, base)));
    expect(told.map((change) => [change.phase, change.kind])).toEqual([['start', 'move'], ['change', 'move']]);
    // Let go of while the finger has it.
    expect(room.held.has(room.thing)).toBe(false);
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.4, 0, 0.3]);
    // On to the table top, 75 cm up.
    const toTable = room.pixel([0.1, 0.75, -2]);
    pointer('pointermove', room.view, plus(on, minus(toTable, base)));
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.1, 0.75, -2]);
    expect(told[told.length - 1]).toMatchObject({ phase: 'change', kind: 'move', along: 'surface', share: 1, caught: true, sizeFrom: 'metres' });
    clock += 600;
    pointer('pointerup', room.view, plus(on, minus(toTable, base)));
    expect(told[told.length - 1]).toMatchObject({ phase: 'end', kind: 'move' });
    // Held again where it was left; the select that ends the touch is no tap.
    expect(room.held.has(room.thing)).toBe(true);
    expect(selectGate(room.session).passes(clock)).toBe(false);
    expect(selectGate(room.session).passes(clock + GESTURE_QUIET_MS)).toBe(true);
    // Nor did it turn or change size.
    expect(room.thing.scale.toArray()).toEqual([1, 1, 1]);
    expect(yaw(room.thing)).toBe(0);
  });

  it('slides on along the floor over places found a little higher or lower, and steps up only where the difference is clear', () => {
    const room = aRoom();
    // Level places as the engine may find them: this far above the floor.
    let rise = 0.1;
    room.hitsWith((x, y) => {
      const sight = lineOfSight(room.camera, x, y)!;
      const t = (rise - sight.origin[1]) / sight.direction[1];
      const p: Vec3 = [sight.origin[0] + sight.direction[0] * t, rise, sight.origin[2] + sight.direction[2] * t];
      return { position: p, normal: [0, 1, 0], upright: false, distance: t, kind: 'points', surface: null, points: 5 };
    });
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const base = room.pixel([0, 0, 0]);
    pointer('pointerdown', room.view, base);
    // 10 cm up, under three metres away: the floor still, where the finger points on it.
    pointer('pointermove', room.view, room.pixel([0.4, 0, 0.3]));
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.4, 0, 0.3]);
    rise = -0.15;
    pointer('pointermove', room.view, room.pixel([-0.3, 0, 0.5]));
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([-0.3, 0, 0.5]);
    // Half a metre up is another level: it steps up onto it.
    rise = 0.5;
    const step = room.pixel([0.2, 0.5, -1]);
    pointer('pointermove', room.view, step);
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.2, 0.5, -1]);
    pointer('pointerup', room.view, step);
  });

  it('ends where the finger lifts, though no frame came since it last moved', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const base = room.pixel([0, 0, 0]);
    pointer('pointerdown', room.view, base);
    pointer('pointermove', room.view, room.pixel([0.2, 0, 0]));
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.2, 0, 0]);
    // Moved on and lifted between two frames.
    pointer('pointermove', room.view, room.pixel([0.3, 0, 0.1]));
    pointer('pointerup', room.view, room.pixel([0.4, 0, 0.2]));
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.4, 0, 0.2]);
    expect(room.held.has(room.thing)).toBe(true);
    // Taken from the browser instead: it stays where the last frame had it.
    pointer('pointerdown', room.view, room.pixel([0.4, 0, 0.2]), 2);
    pointer('pointermove', room.view, room.pixel([0.5, 0, 0.2]), 2);
    room.frame();
    pointer('pointercancel', room.view, [0, 0], 2);
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.5, 0, 0.2]);
    expect(room.held.has(room.thing)).toBe(true);
  });

  it('moves along the plane it stands on where nothing is hit, and stays where nothing is in reach', () => {
    const room = aRoom();
    room.hitsWith(() => null);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    const on = room.pixel([0, 0.5, 0]);
    const base = room.pixel([0, 0, 0]);
    pointer('pointerdown', room.view, on);
    pointer('pointermove', room.view, plus(on, minus(room.pixel([-0.5, 0, 0.5]), base)));
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([-0.5, 0, 0.5]);
    expect(told[told.length - 1].along).toBe('plane');
    // Up past the horizon: the floor is not met; it stays.
    pointer('pointermove', room.view, [on[0], 0]);
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([-0.5, 0, 0.5]);
    pointer('pointerup', room.view, [on[0], 0]);
  });

  it('takes a surface found where the hit test says nothing yet', () => {
    // A table top found, as the engine reports one: its outline, in the world.
    const top: ARSurface = {
      id: 7, upright: false, floor: false, centre: [0, 0.75, -2], normal: [0, 1, 0], area: 0.96,
      outline: [-0.6, 0.75, -2.4, 0.6, 0.75, -2.4, 0.6, 0.75, -1.6, -0.6, 0.75, -1.6], points: 40, thickness: 0.01, changed: 1, took_over: [], label: 'table',
    } as unknown as ARSurface;
    const room = aRoom({ surfaces: [top] });
    room.hitsWith(() => null);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const on = room.pixel([0, 0.5, 0]);
    pointer('pointerdown', room.view, on);
    pointer('pointermove', room.view, plus(on, minus(room.pixel([0.2, 0.75, -1.9]), room.pixel([0, 0, 0]))));
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.2, 0.75, -1.9]);
  });

  it('is not the thing\'s where it starts beside it, nor on the page\'s own controls', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    // Well to the side of it.
    const beside = room.pixel([1.2, 0, 0]);
    const down = pointer('pointerdown', room.view, beside);
    pointer('pointermove', room.view, plus(beside, [80, 0]));
    room.frame();
    pointer('pointerup', room.view, plus(beside, [80, 0]));
    expect(eventTaken(down)).toBe(false);
    expect(told).toEqual([]);
    expect(where(room.thing)).toEqual([0, 0, 0]);
    // A button of the page's over the thing: the press is the button's.
    const on = room.pixel([0, 0.5, 0]);
    const button = document.getElementById('button') as HTMLElement;
    const pressed = pointer('pointerdown', button, on);
    pointer('pointermove', button, plus(on, [80, 0]));
    room.frame();
    pointer('pointerup', button, plus(on, [80, 0]));
    expect(eventTaken(pressed)).toBe(false);
    expect(told).toEqual([]);
    expect(selectGate(room.session).passes(clock)).toBe(true);
    // And none of it once let go of.
    gestures.drop();
    expect(gestures.object).toBeNull();
    expect(eventTaken(pointer('pointerdown', room.view, on, 2))).toBe(false);
  });

  it('takes a splat by the box its splats give, or by the box the page gives', () => {
    const room = aRoom();
    // A splat as Spark's SplatMesh is one: no mesh, a box of its splats'
    // middles in its own axes (here 1.6 high, its base 0.3 below its origin).
    room.thing.clear();
    const splat = new THREE.Object3D() as THREE.Object3D & { getBoundingBox: (centresOnly?: boolean) => THREE.Box3 };
    let loaded = false;
    splat.getBoundingBox = () => {
      if (!loaded) throw new Error('Cannot get bounding box before SplatMesh is initialized');
      return new THREE.Box3(new THREE.Vector3(-0.2, -0.3, -0.2), new THREE.Vector3(0.2, 1.3, 0.2));
    };
    splat.position.y = 0.3;
    room.thing.add(splat);
    const gestures = new Gestures(room.session);
    const high = room.pixel([0, 1.5, 0]);
    const drag = (at: [number, number], id: number) => {
      const down = pointer('pointerdown', room.view, at, id);
      pointer('pointerup', room.view, at, id);
      return eventTaken(down);
    };
    // Before it has loaded it has no size, and a press on it is not its.
    gestures.take(room.thing);
    expect(drag(high, 1)).toBe(false);
    // Loaded and measured again: its top, 1.6 up, is its.
    loaded = true;
    gestures.measure();
    expect(drag(high, 2)).toBe(true);
    expect(drag(room.pixel([0, 2.2, 0]), 3)).toBe(false);
    // The page's own box (its strays left out, say) is taken as it is.
    gestures.measure({ min: [-0.2, 0, -0.2], max: [0.2, 0.6, 0.2] });
    expect(drag(high, 4)).toBe(false);
    expect(drag(room.pixel([0, 0.3, 0]), 5)).toBe(true);
    gestures.take(room.thing, { min: [-0.2, 0, -0.2], max: [0.2, 2.4, 0.2] });
    expect(drag(room.pixel([0, 2.2, 0]), 6)).toBe(true);
  });

  it('carries the thing along when the world is made larger while the finger has it', () => {
    const room = aRoom({ scaleFrom: 'height' });
    room.thing.position.set(0.2, 0, 0.1);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const on = room.pixel([0.2, 0.5, 0.1]);
    pointer('pointerdown', room.view, on);
    pointer('pointermove', room.view, plus(on, [10, 0]));
    const before = where(room.thing);
    expect(room.held.has(room.thing)).toBe(false);
    room.rescale(2, 'metres');
    expect(where(room.thing)).toEqual(before.map((v) => v * 2));
    expect(room.thing.scale.toArray()).toEqual([1, 1, 1]);
  });
});

describe('two fingers', () => {
  it('turn the thing about up, clockwise on the screen clockwise as seen from above, and not until they have turned a little', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    room.session.hold(room.thing);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    // Anywhere on the view, not only on the thing.
    const first: [number, number] = [120, 650];
    const second = (degrees: number, apart = 100): [number, number] => [first[0] + apart * Math.cos((degrees * Math.PI) / 180), first[1] + apart * Math.sin((degrees * Math.PI) / 180)];
    pointer('pointerdown', room.view, first, 1);
    pointer('pointerdown', room.view, second(0), 2);
    expect(told.map((change) => [change.phase, change.kind])).toEqual([['start', 'pinch']]);
    expect(room.held.has(room.thing)).toBe(false);
    pointer('pointermove', room.view, second(4), 2);
    expect(yaw(room.thing)).toBeCloseTo(0, 9);
    pointer('pointermove', room.view, second(30), 2);
    // 30 degrees clockwise on the screen, less the 5 it took to start turning:
    // clockwise seen from above is the other way about up.
    expect(yaw(room.thing)).toBeCloseTo(-25, 6);
    // Turned, not sized: the fingers stayed as far apart.
    expect(gestures.share).toBe(1);
    expect(room.thing.position.toArray()).toEqual([0, 0, 0]);
    pointer('pointerup', room.view, second(30), 2);
    expect(told[told.length - 1]).toMatchObject({ phase: 'end', kind: 'pinch' });
    expect(room.held.has(room.thing)).toBe(true);
    // The finger left down does nothing more, and when it lifts the select is no tap.
    pointer('pointermove', room.view, plus(first, [60, 0]), 1);
    expect(told[told.length - 1].phase).toBe('end');
    expect(selectGate(room.session).passes(clock + GESTURE_QUIET_MS)).toBe(false);
    pointer('pointerup', room.view, plus(first, [60, 0]), 1);
    expect(selectGate(room.session).passes(clock)).toBe(false);
    expect(selectGate(room.session).passes(clock + GESTURE_QUIET_MS)).toBe(true);
  });

  it('size it about its base when pinched, catching at real size and going no further than the limits', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    gestures.setShare(0.5);
    expect(room.thing.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    const first: [number, number] = [100, 500];
    const apart = (pixels: number): [number, number] => [first[0] + pixels, first[1]];
    pointer('pointerdown', room.view, first, 1);
    pointer('pointerdown', room.view, apart(100), 2);
    // Under 4% further apart: not sized yet.
    pointer('pointermove', room.view, apart(103.9), 2);
    expect(gestures.share).toBe(0.5);
    // Twice as far apart, less the 4% it took to begin: nearly real size.
    pointer('pointermove', room.view, apart(200), 2);
    expect(gestures.share).toBeCloseTo(sizedShare(0.5, 2 / Math.exp(PINCH_DEAD)).share, 12);
    expect(gestures.share).toBeLessThan(1);
    // A little further: held at real size.
    pointer('pointermove', room.view, apart(100 * Math.exp(Math.log(2) + PINCH_DEAD + SIZE_CATCH / 2)), 2);
    expect([gestures.share, gestures.caught]).toEqual([1, true]);
    expect(told[told.length - 1]).toMatchObject({ kind: 'pinch', share: 1, caught: true });
    expect(room.thing.scale.toArray()).toEqual([1, 1, 1]);
    // Further, out of the catch without a jump.
    pointer('pointermove', room.view, apart(100 * Math.exp(Math.log(2) + PINCH_DEAD + 2 * SIZE_CATCH + 0.01)), 2);
    expect(gestures.share).toBeCloseTo(Math.exp(0.01), 9);
    // About its base: it stands where it stood.
    expect(room.thing.position.toArray()).toEqual([0, 0, 0]);
    // As far apart as the screen allows, and then some: ten times, no more.
    pointer('pointermove', room.view, apart(100000), 2);
    expect(gestures.share).toBeCloseTo(SIZE_MOST, 9);
    // Together: a tenth, no less.
    pointer('pointermove', room.view, apart(0.5), 2);
    expect(gestures.share).toBeCloseTo(SIZE_LEAST, 9);
    pointer('pointerup', room.view, apart(0.5), 2);
    pointer('pointerup', room.view, first, 1);
    // The way back to real size.
    gestures.setShare(1);
    expect(told[told.length - 1]).toMatchObject({ phase: 'change', kind: 'size', share: 1, caught: true });
    expect(room.thing.scale.toArray()).toEqual([1, 1, 1]);
  });

  it('take over from one finger that was moving it', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    const on = room.pixel([0, 0.5, 0]);
    pointer('pointerdown', room.view, on, 1);
    pointer('pointermove', room.view, plus(on, [20, 0]), 1);
    pointer('pointerdown', room.view, plus(on, [120, 40]), 2);
    expect(told.map((change) => [change.phase, change.kind])).toEqual([['start', 'move'], ['change', 'move'], ['end', 'move'], ['start', 'pinch']]);
    // The first finger no longer moves it.
    const at = where(room.thing);
    pointer('pointermove', room.view, plus(on, [60, 0]), 1);
    room.frame();
    expect(where(room.thing)).toEqual(at);
  });
});

describe('buttons that do what two fingers do', () => {
  it('size it a step at a time about its base, stopping at real size on the way and going no further than the limits', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    // Nothing taken: nothing to size.
    gestures.sizeBy(2);
    expect(gestures.share).toBe(1);
    room.session.hold(room.thing);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    gestures.sizeBy(1.25);
    expect([gestures.share, gestures.caught, room.thing.scale.x]).toEqual([1.25, false, 1.25]);
    expect(told).toEqual([expect.objectContaining({ phase: 'change', kind: 'size', share: 1.25, caught: false })]);
    // Back down: exactly its real size.
    gestures.sizeBy(1 / 1.25);
    expect([gestures.share, gestures.caught]).toEqual([1, true]);
    // A step that would pass real size stops at it; the next goes on from it.
    gestures.setShare(0.9);
    gestures.sizeBy(1.25);
    expect([gestures.share, gestures.caught]).toEqual([1, true]);
    gestures.sizeBy(1.25);
    expect(gestures.share).toBeCloseTo(1.25, 12);
    gestures.setShare(1.1);
    gestures.sizeBy(1 / 1.25);
    expect(gestures.share).toBe(1);
    gestures.sizeBy(1 / 1.25);
    expect(gestures.share).toBeCloseTo(0.8, 12);
    // About its base, where it stood, held all the while.
    expect(where(room.thing)).toEqual([0, 0, 0]);
    expect(room.held.has(room.thing)).toBe(true);
    // Up to ten times, through real size, and no further; down to a tenth.
    for (let i = 0; i < 20; i += 1) gestures.sizeBy(1.25);
    expect(gestures.share).toBe(SIZE_MOST);
    expect(told.filter((change) => change.caught).length).toBe(4);
    for (let i = 0; i < 40; i += 1) gestures.sizeBy(1 / 1.25);
    expect(gestures.share).toBe(SIZE_LEAST);
    for (const nonsense of [0, -2, Number.NaN, Infinity]) gestures.sizeBy(nonsense);
    expect(gestures.share).toBe(SIZE_LEAST);
  });

  it('turn it a step at a time about up, anticlockwise as seen for a positive angle, and hold it again as it now is', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    room.session.hold(room.thing);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    const holds = jest.spyOn(room.session, 'hold');
    gestures.turnBy(15);
    expect(yaw(room.thing)).toBeCloseTo(15, 9);
    gestures.turnBy(-45);
    expect(yaw(room.thing)).toBeCloseTo(-30, 9);
    // Held again each time, as it now is (the session keeps a held thing's turn).
    expect(holds).toHaveBeenCalledTimes(2);
    expect(room.held.has(room.thing)).toBe(true);
    expect(told.map((change) => [change.phase, change.kind, change.share])).toEqual([['change', 'turn', 1], ['change', 'turn', 1]]);
    // Turned, standing where it stood, at its size, upright.
    expect(where(room.thing)).toEqual([0, 0, 0]);
    expect(room.thing.scale.toArray()).toEqual([1, 1, 1]);
    const q: [number, number, number, number] = [room.thing.quaternion.x, room.thing.quaternion.y, room.thing.quaternion.z, room.thing.quaternion.w];
    expect(rotate(q, [0, 1, 0]).map((v) => Number(v.toFixed(9)) + 0)).toEqual([0, 1, 0]);
    for (const nonsense of [0, Number.NaN, Infinity]) gestures.turnBy(nonsense);
    expect(yaw(room.thing)).toBeCloseTo(-30, 9);
    expect(told.length).toBe(2);
  });

  it('end what fingers were doing first', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    room.session.hold(room.thing);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    pointer('pointerdown', room.view, [100, 500], 1);
    pointer('pointerdown', room.view, [200, 500], 2);
    expect(room.held.has(room.thing)).toBe(false);
    gestures.sizeBy(1.25);
    expect(told.map((change) => [change.phase, change.kind])).toEqual([['start', 'pinch'], ['end', 'pinch'], ['change', 'size']]);
    expect([gestures.active, room.held.has(room.thing), gestures.share]).toEqual([null, true, 1.25]);
    // The fingers that were down do nothing more.
    pointer('pointermove', room.view, [300, 500], 2);
    expect(gestures.share).toBe(1.25);
  });

  it('turn it as seen: from below the other way about up, and something hung about the wall\'s normal', () => {
    const room = aRoom();
    // On a shelf above the camera.
    room.thing.position.set(0, 2.2, 0);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    gestures.turnBy(15);
    expect(yaw(room.thing)).toBeCloseTo(-15, 9);
    // A picture on the wall ahead, facing the camera: its top goes to the left.
    room.camera.position.set(0, 0, 0);
    room.camera.lookAt(0, 0, -1);
    const picture = new THREE.Group();
    picture.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.02).translate(0, 0, 0.01), new THREE.MeshBasicMaterial()));
    picture.position.set(0, 0, -3);
    room.camera.parent!.add(picture);
    const hung = new Gestures(room.session, { on: 'upright' });
    hung.take(picture);
    hung.turnBy(90);
    const q: [number, number, number, number] = [picture.quaternion.x, picture.quaternion.y, picture.quaternion.z, picture.quaternion.w];
    expect(rotate(q, [0, 1, 0]).map((v) => Number(v.toFixed(9)) + 0)).toEqual([-1, 0, 0]);
    expect(rotate(q, [0, 0, 1]).map((v) => Number(v.toFixed(9)) + 0)).toEqual([0, 0, 1]);
    expect(picture.position.toArray()).toEqual([0, 0, -3]);
  });
});

describe('the size chosen', () => {
  it('is a share of a guessed size until sizes are known, and stays the same share when they are', () => {
    // The engine before it knows sizes: the thing placed at a guessed scale.
    const room = aRoom({ scaleFrom: 'scene' });
    room.thing.scale.setScalar(0.8);
    room.session.hold(room.thing);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    expect([gestures.share, gestures.sizeFrom]).toEqual([1, 'guess']);
    gestures.setShare(0.5);
    expect(room.thing.scale.x).toBeCloseTo(0.4, 12);
    // Sized by the phone's height: half its real size, grown into.
    room.rescale(1.25, 'height');
    expect([gestures.share, gestures.sizeFrom]).toEqual([0.5, 'height']);
    room.after(GROW_MS);
    expect(room.thing.scale.x).toBeCloseTo(0.5, 12);
    // Put in metres, then a part of the map measured again: still half.
    room.rescale(0.9, 'metres');
    room.after(GROW_MS);
    expect(room.thing.scale.x).toBeCloseTo(0.5, 12);
    room.rescale(1.1, 'metres');
    room.after(GROW_MS);
    expect([gestures.share, gestures.sizeFrom, room.thing.scale.x]).toEqual([0.5, 'metres', 0.5]);
  });

  it('grows into its new size when sizes become known, rather than jumping', () => {
    // Placed at a guessed scale, which turns out to be too small: the world
    // made 1.25 times larger, the thing half as large again as it was seen.
    const room = aRoom({ scaleFrom: 'scene' });
    room.thing.scale.setScalar(0.5);
    room.session.hold(room.thing);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    room.rescale(1.25, 'height');
    // As the session carried it: as large as before against the scene.
    expect(room.thing.scale.x).toBeCloseTo(0.625, 12);
    expect([gestures.share, gestures.caught]).toEqual([1, true]);
    // Halfway, halfway on a log scale; growing all the time; then its real size.
    room.after(GROW_MS / 2);
    expect(Math.log(room.thing.scale.x)).toBeCloseTo(Math.log(0.625) / 2, 1);
    let last = room.thing.scale.x;
    for (let i = 0; i < 10; i++) {
      room.after(GROW_MS / 20);
      expect(room.thing.scale.x).toBeGreaterThanOrEqual(last);
      last = room.thing.scale.x;
    }
    room.after(GROW_MS);
    expect(room.thing.scale.x).toBe(1);
  });

  it('is made at once where it grew while being sized, measured again or let go', () => {
    const room = aRoom({ scaleFrom: 'scene' });
    room.thing.scale.setScalar(0.5);
    room.session.hold(room.thing);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    // A press of a button while it grows: the size pressed for, at once.
    room.rescale(1.25, 'height');
    room.after(GROW_MS / 4);
    gestures.sizeBy(1.25);
    expect(room.thing.scale.x).toBeCloseTo(1.25, 12);
    room.after(GROW_MS);
    expect(room.thing.scale.x).toBeCloseTo(1.25, 12);
    // Measured again while it grows: from where it stands, to the size chosen.
    room.rescale(2, 'metres');
    room.after(GROW_MS / 4);
    const between = room.thing.scale.x;
    room.rescale(0.5, 'metres');
    expect(room.thing.scale.x).toBeCloseTo(between * 0.5, 12);
    room.after(GROW_MS);
    expect(room.thing.scale.x).toBeCloseTo(1.25, 12);
    // Let go while it grows: at its new size.
    room.rescale(2, 'metres');
    gestures.drop();
    expect(room.thing.scale.x).toBeCloseTo(1.25, 12);
  });

  it('is made at once where it is asked', () => {
    const room = aRoom({ scaleFrom: 'scene' });
    room.thing.scale.setScalar(0.5);
    room.session.hold(room.thing);
    const gestures = new Gestures(room.session, { grow: 0 });
    gestures.take(room.thing);
    room.rescale(1.25, 'height');
    expect(room.thing.scale.x).toBe(1);
  });

  it('goes by the page\'s real scale and guess where it gives them', () => {
    const room = aRoom({ scaleFrom: 'scene' });
    room.thing.scale.setScalar(3);
    const gestures = new Gestures(room.session, { realScale: 2, guessScale: () => 1.5 });
    gestures.take(room.thing);
    expect(gestures.share).toBeCloseTo(2, 12);
    room.rescale(1, 'metres');
    room.after(GROW_MS);
    expect(room.thing.scale.x).toBeCloseTo(4, 12);
    // Taken again (its model changed): the share stays.
    gestures.take(room.thing);
    expect(gestures.share).toBeCloseTo(2, 12);
  });

  it('is forgotten with the world', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    room.reset();
    expect(gestures.object).toBeNull();
    // Nothing was held again by the helper.
    expect(room.held.size).toBe(0);
  });
});

describe('a mouse in the desktop preview', () => {
  it('moves the thing from a drag on it, while a drag elsewhere still turns the view, and a click on it is still a select', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const clicked = jest.fn();
    const look = new PreviewControls(room.stage, clicked);
    look.attach();
    look.turnPerPixel = 0.01;
    const on = room.pixel([0, 0.5, 0]);
    pointer('pointerdown', room.view, on);
    pointer('pointermove', room.view, plus(on, [40, 0]));
    room.frame();
    pointer('pointerup', room.view, plus(on, [40, 0]));
    expect(look.yaw).toBe(0);
    expect(room.thing.position.x).toBeGreaterThan(0.05);
    expect(clicked).not.toHaveBeenCalled();
    // Beside it: the view turns, and the thing stays.
    const x = room.thing.position.x;
    const beside: [number, number] = [20, 100];
    pointer('pointerdown', room.view, beside);
    pointer('pointermove', room.view, plus(beside, [30, 0]));
    pointer('pointerup', room.view, plus(beside, [30, 0]));
    expect(look.yaw).toBeCloseTo(0.3, 10);
    expect(room.thing.position.x).toBe(x);
    // A click on it.
    const now = room.pixel([x, 0.5, 0]);
    pointer('pointerdown', room.view, now);
    clock += 100;
    pointer('pointerup', room.view, plus(now, [1, 0]));
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(selectGate(room.session).passes(clock)).toBe(true);
    look.detach();
  });

  it('turns it with Shift and a drag, a drag across the view a whole turn, its near side following the mouse', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const on = room.pixel([0, 0.5, 0]);
    pointer('pointerdown', room.view, on, 1, { shiftKey: true });
    pointer('pointermove', room.view, plus(on, [10, 0]), 1, { shiftKey: true });
    pointer('pointermove', room.view, plus(on, [10 + WIDTH / 8, 0]), 1, { shiftKey: true });
    // An eighth of the view's width: an eighth of a turn, counter-clockwise seen from above.
    expect(yaw(room.thing)).toBeCloseTo(45, 6);
    expect(room.thing.position.toArray()).toEqual([0, 0, 0]);
    pointer('pointerup', room.view, plus(on, [10 + WIDTH / 8, 0]), 1);
    expect(gestures.active).toBeNull();
  });

  it('sizes it with the wheel over it, or a trackpad\'s pinch anywhere, and leaves the wheel elsewhere to walk with', () => {
    const room = aRoom();
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const look = new PreviewControls(room.stage, jest.fn());
    look.attach();
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    const on = room.pixel([0, 0.5, 0]);
    // A notch towards the screen: larger, past the catch.
    const rolled = wheel(room.view, on, -100);
    expect(rolled.defaultPrevented).toBe(true);
    expect(gestures.share).toBeCloseTo(Math.exp(0.2 - SIZE_CATCH), 9);
    expect(look.position).toEqual([0, 0, 0]);
    expect(told.map((change) => [change.phase, change.kind])).toEqual([['start', 'size'], ['change', 'size']]);
    // The wheel's turns end as a gesture once they stop.
    clock += 300;
    room.frame();
    expect(told[told.length - 1]).toMatchObject({ phase: 'end', kind: 'size' });
    // Elsewhere, the wheel walks.
    wheel(room.view, [20, 100], -100);
    expect(look.position[2]).toBeLessThan(0);
    expect(gestures.share).toBeCloseTo(Math.exp(0.2 - SIZE_CATCH), 9);
    // A trackpad's pinch anywhere sizes it (and passes real size, stopping there a while).
    const before = gestures.share;
    wheel(room.view, [20, 100], 40, true);
    expect(gestures.share).toBeCloseTo(sizedShare(before, Math.exp(-0.4)).share, 9);
    expect(gestures.share).toBeCloseTo(Math.exp(0.2 - 0.4 + SIZE_CATCH), 9);
    look.detach();
  });
});

describe('something hung on a wall', () => {
  it('slides along the wall, and turns to face out of the next wall it is dragged onto', () => {
    const room = aRoom();
    // Looking at walls: one ahead (z = -3, facing +z), one to the right (x = 1.5, facing -x).
    room.camera.position.set(0, 0, 0);
    room.camera.lookAt(0.6, 0, -1);
    room.hitsWith((x, y) => {
      const sight = lineOfSight(room.camera, x, y)!;
      const ahead = sight.direction[2] < 0 ? -3 / sight.direction[2] : Infinity;
      const right = sight.direction[0] > 0 ? 1.5 / sight.direction[0] : Infinity;
      const t = Math.min(ahead, right);
      if (!Number.isFinite(t)) return null;
      const p: Vec3 = [sight.direction[0] * t, sight.direction[1] * t, sight.direction[2] * t];
      return { position: p, normal: t === ahead ? [0, 0, 1] : [-1, 0, 0], upright: true, distance: t, kind: 'surface', surface: t === ahead ? 3 : 4, points: null };
    });
    // A picture 40 cm wide, its back on the wall ahead, a centimetre out.
    const picture = new THREE.Group();
    picture.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.02).translate(0, 0, 0.01), new THREE.MeshBasicMaterial()));
    picture.position.set(0.5, 0, -2.99);
    room.camera.parent!.add(picture);
    room.thing.removeFromParent();
    const gestures = new Gestures(room.session, { on: 'upright', gap: 0.01 });
    gestures.take(picture);
    const on = room.pixel([0.5, 0, -2.99]);
    pointer('pointerdown', room.view, on);
    // Along the wall ahead.
    pointer('pointermove', room.view, room.pixel([0.9, 0.1, -3]));
    room.frame();
    expect(picture.position.toArray().map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.9, 0.1, -2.99]);
    // On to the wall to the right: turned to face out of it, plumb.
    pointer('pointermove', room.view, room.pixel([1.5, 0.1, -2]));
    room.frame();
    expect(picture.position.toArray().map((v) => Number(v.toFixed(6)) + 0)).toEqual([1.49, 0.1, -2]);
    const q: [number, number, number, number] = [picture.quaternion.x, picture.quaternion.y, picture.quaternion.z, picture.quaternion.w];
    expect(rotate(q, [0, 0, 1]).map((v) => Number(v.toFixed(9)) + 0)).toEqual([-1, 0, 0]);
    expect(rotate(q, [0, 1, 0]).map((v) => Number(v.toFixed(9)) + 0)).toEqual([0, 1, 0]);
    pointer('pointerup', room.view, room.pixel([1.5, 0.1, -2]));
  });
});

/**
 * A headset's controllers in the stand-in room, as the session hands them
 * over: their rays (`pointers()`), the one aimed with (`pointer()`), its
 * hit test (the table top or the floor along its ray), and presses offered
 * to what takes them (`takePresses`). Given before the helper is made.
 */
function withControllers(room: ReturnType<typeof aRoom>) {
  const takers: ARPressTaker[] = [];
  const rays = new Map<number, ARPointer>();
  let aimed: number | null = null;
  const table = { y: 0.75, x: [-0.6, 0.6], z: [-2.4, -1.6] };
  const hitAlong = (ray: ARPointer): ARHit | null => {
    if (ray.direction[1] >= 0) return null;
    for (const h of [table.y, 0]) {
      const t = (h - ray.origin[1]) / ray.direction[1];
      const p: Vec3 = [ray.origin[0] + ray.direction[0] * t, h, ray.origin[2] + ray.direction[2] * t];
      const onTable = p[0] > table.x[0] && p[0] < table.x[1] && p[2] > table.z[0] && p[2] < table.z[1];
      if (h === 0 || onTable) return { position: p, normal: [0, 1, 0], upright: false, distance: t, kind: 'surface', surface: h ? 2 : 1, points: null };
    }
    return null;
  };
  const session = room.session as typeof room.session & Required<Pick<GestureSession, 'pointers' | 'pointer' | 'takePresses'>>;
  const asked = session.hitTest;
  Object.assign(session, {
    pointers: () => [...rays.values()],
    pointer: () => (aimed === null ? null : rays.get(aimed) ?? null),
    takePresses: (taker: ARPressTaker) => {
      takers.push(taker);
      return () => undefined;
    },
    // No arguments: where the controller aimed with lands.
    hitTest: (x?: number, y?: number) => (x === undefined && y === undefined ? (aimed === null ? null : hitAlong(rays.get(aimed)!)) : asked(x, y)),
  });
  const pressed = new Map<number, ARPressTaker>();
  return {
    takers,
    /** Controller `id` held at `from`, pointing at `at`; the one aimed with unless `aim` is false. */
    point(id: number, from: Vec3, at: Vec3, aim = true): ARPointer {
      const d: Vec3 = [at[0] - from[0], at[1] - from[1], at[2] - from[2]];
      const length = Math.hypot(...d);
      const ray: ARPointer = { origin: from, direction: [d[0] / length, d[1] / length, d[2] / length], hand: id === 1 ? 'right' : 'left', id };
      rays.set(id, ray);
      if (aim) aimed = id;
      return ray;
    },
    /** Its trigger pulled: whether something took the press. */
    pull(id: number): boolean {
      const ray = rays.get(id)!;
      for (const taker of takers) {
        if (!taker.pressStart(ray)) continue;
        pressed.set(id, taker);
        return true;
      }
      return false;
    },
    letGo(id: number): void {
      pressed.get(id)?.pressEnd(id, rays.get(id) ?? null, true);
      pressed.delete(id);
    },
  };
}

describe('a headset\'s controller', () => {
  /** Where a ray from `from` through `through` meets the floor. */
  const onFloor = (from: Vec3, through: Vec3): Vec3 => {
    const t = -from[1] / (through[1] - from[1]);
    return [from[0] + (through[0] - from[0]) * t, 0, from[2] + (through[2] - from[2]) * t];
  };

  it('drags the thing with its trigger held on it, along the floor and onto the table top, its base kept where it was from where the ray took it', () => {
    const room = aRoom();
    const hand = withControllers(room);
    const gestures = new Gestures(room.session);
    room.session.hold(room.thing);
    gestures.take(room.thing);
    const told: GestureChange[] = [];
    gestures.onGesture((change) => told.push(change));
    expect(hand.takers).toHaveLength(1);
    // Held at the waist a metre and a half off, pointing at the thing's top
    // a little to the left of its middle: the ray goes on to the floor
    // behind it, 0.2 to the left and further back. The base keeps that offset.
    const from: Vec3 = [0.3, 1, 1.5];
    const top: Vec3 = [-0.1, 0.9, 0];
    hand.point(1, from, top);
    const grabbed = onFloor(from, top);
    const offset: Vec3 = [0 - grabbed[0], 0, 0 - grabbed[2]];
    expect(hand.pull(1)).toBe(true);
    expect(told.map((change) => [change.phase, change.kind])).toEqual([['start', 'move']]);
    // Let go of while the trigger has it, as with a finger.
    expect(room.held.has(room.thing)).toBe(false);
    // Pointing at the floor 0.6 to the right: the thing follows, the ray
    // where it grabbed it.
    hand.point(1, from, [0.6, 0, 0.5]);
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.6 + offset[0], 0, 0.5 + offset[2]].map((v) => Number(v.toFixed(6)) + 0));
    expect(told[told.length - 1]).toMatchObject({ phase: 'change', kind: 'move', along: 'surface' });
    // On to the table top, 75 cm up.
    hand.point(1, from, [0.1, 0.75, -2]);
    room.frame();
    expect(where(room.thing).map((v) => Number(v.toFixed(6)) + 0)).toEqual([0.1 + offset[0], 0.75, -2 + offset[2]].map((v) => Number(v.toFixed(6)) + 0));
    // Let go: held where it was left, neither turned nor sized.
    hand.letGo(1);
    expect(told[told.length - 1]).toMatchObject({ phase: 'end', kind: 'move' });
    expect(room.held.has(room.thing)).toBe(true);
    expect(room.thing.scale.toArray()).toEqual([1, 1, 1]);
    expect(yaw(room.thing)).toBe(0);
    // Pointing elsewhere does nothing more.
    hand.point(1, from, [-1, 0, 0.5]);
    room.frame();
    expect(where(room.thing)[1]).toBeCloseTo(0.75, 9);
  });

  it('follows the controller that holds it, not the one aimed with, along the plane it stands on', () => {
    const room = aRoom();
    const hand = withControllers(room);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    // The left hand (2) takes it straight down through its middle; the right
    // hand (1) stays the one aimed with, at the table.
    hand.point(1, [0.3, 1, 1.5], [0, 0.75, -2]);
    hand.point(2, [-0.2, 1.6, 0], [0, 0.5, 0], false);
    expect(hand.pull(2)).toBe(true);
    hand.point(2, [-0.2, 1.6, 0], [0.5, 0, 0.4], false);
    room.frame();
    // The ray grabbed it 0.2 to the right of its base, nearly under the hand.
    const grabbed = onFloor([-0.2, 1.6, 0], [0, 0.5, 0]);
    const there = where(room.thing);
    expect(there[0]).toBeCloseTo(0.5 - grabbed[0], 6);
    expect(there[1]).toBeCloseTo(0, 9);
    expect(there[2]).toBeCloseTo(0.4 - grabbed[2], 6);
    hand.letGo(2);
  });

  it('takes only a press whose ray meets the thing\'s box from outside it, give or take a degree and a half at its distance, and none while fingers have it', () => {
    const room = aRoom();
    const hand = withControllers(room);
    const gestures = new Gestures(room.session);
    gestures.take(room.thing);
    const [taker] = hand.takers;
    // Straight at its front face, which stands 0.4 ahead of its middle.
    const ray = hand.point(1, [0, 0.5, 2], [0, 0.5, 0]);
    expect(taker.meets!(ray)).toBeCloseTo(1.6 - 2 * Math.tan((GRAB_MARGIN_DEG * Math.PI) / 180), 6);
    // Its near corner, 0.4 to the side and 1.6 away, missed by a degree:
    // still taken (the margin is the thing's distance, 2, times the tangent
    // of a degree and a half, about two degrees at the corner). By three: not.
    const missed = (degrees: number) => {
      const a = Math.atan2(0.4, 1.6) + (degrees * Math.PI) / 180;
      return hand.point(1, [0, 0.5, 2], [2 * Math.tan(a), 0.5, 0]);
    };
    expect(taker.meets!(missed(1))).not.toBeNull();
    expect(taker.meets!(missed(3))).toBeNull();
    expect(hand.pull(1)).toBe(false);
    // A controller held within it (a person standing in it) points past
    // it, whichever way: the press is left to whatever else it meets.
    expect(taker.meets!(hand.point(1, [0, 0.5, 0.2], [0, 0.5, 2]))).toBeNull();
    expect(taker.meets!(hand.point(1, [0, 0.5, 0.2], [0, 0.5, -2]))).toBeNull();
    expect(hand.pull(1)).toBe(false);
    // Nothing taken while a finger moves it.
    const on = room.pixel([0, 0.5, 0]);
    pointer('pointerdown', room.view, on);
    pointer('pointermove', room.view, plus(on, [40, 0]));
    expect(taker.meets!(hand.point(1, [0, 0.5, 2], [0, 0.5, 0]))).toBeNull();
    expect(hand.pull(1)).toBe(false);
    pointer('pointerup', room.view, plus(on, [40, 0]));
    // Nor while a trigger has it: the ray goes through it to where it lands.
    hand.point(1, [0, 0.5, 2], [where(room.thing)[0], 0.5, 0]);
    expect(hand.pull(1)).toBe(true);
    expect(taker.meets!(hand.point(1, [0, 0.5, 2], [0, 0.5, 0]))).toBeNull();
    hand.letGo(1);
    // With nothing taken, nothing.
    gestures.drop();
    expect(taker.meets!(hand.point(1, [0, 0.5, 2], [0, 0.5, 0]))).toBeNull();
  });
});

describe('the session and the end of a gesture', () => {
  function sessionOptions(): ARSessionOptions {
    const renderer = { setAnimationLoop: jest.fn(), render: jest.fn(), xr: { enabled: false } };
    return {
      renderer: renderer as unknown as THREE.WebGLRenderer,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      stage: document.createElement('div'),
      prefer: 'engine',
    } as ARSessionOptions;
  }

  it('keeps a select that ends a drag or a pinch from onSelect, and lets a tap\'s through', async () => {
    Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
    const session = await ARSession.create(sessionOptions());
    const selected = jest.fn();
    session.onSelect(selected);
    const host = (session as unknown as { host: { select(): void } }).host;
    host.select();
    expect(selected).toHaveBeenCalledTimes(1);
    const gate = selectGate(session);
    // Fingers down on the thing: nothing is a select until they lift.
    gate.hold();
    host.select();
    expect(selected).toHaveBeenCalledTimes(1);
    // Lifted after a drag: the browser's select for it comes a little later.
    gate.free(clock, GESTURE_QUIET_MS);
    clock += 50;
    host.select();
    expect(selected).toHaveBeenCalledTimes(1);
    clock += GESTURE_QUIET_MS;
    host.select();
    expect(selected).toHaveBeenCalledTimes(2);
    // A tap on the thing: its select passes at once.
    gate.hold();
    gate.free(clock, 0);
    host.select();
    expect(selected).toHaveBeenCalledTimes(3);
    // The browser's select for a tap may come before the page hears the finger lift: it waits for it.
    gate.hold();
    host.select();
    expect(selected).toHaveBeenCalledTimes(3);
    gate.free(clock, 0);
    expect(selected).toHaveBeenCalledTimes(4);
    // And one that came before a drag's end is dropped with it.
    gate.hold();
    host.select();
    gate.free(clock, GESTURE_QUIET_MS);
    clock += GESTURE_QUIET_MS;
    expect(selected).toHaveBeenCalledTimes(4);
  });

  it('gives lines of sight and where points are seen from the camera it moves, once it runs', async () => {
    Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
    const options = sessionOptions();
    options.camera.position.set(1, 2, 3);
    const session = await ARSession.create(options);
    expect(session.stage).toBe(options.stage);
    expect(session.lineOfSight(0.5, 0.5)).toBeNull();
    (session as unknown as { isRunning: boolean }).isRunning = true;
    const sight = session.lineOfSight(0.5, 0.5)!;
    expect(sight.origin).toEqual([1, 2, 3]);
    expect(sight.direction.map((v) => Number(v.toFixed(9)) + 0)).toEqual([0, 0, -1]);
    expect(session.seenAt([1, 2, 1])!.map((v) => Number(v.toFixed(9)) + 0)).toEqual([0.5, 0.5]);
    expect(session.seenAt([1, 2, 5])).toBeNull();
    // A point up and to the right of the middle of the view, seen up and to the right.
    const [x, y] = session.seenAt([1.5, 2.5, 1])!;
    expect(x).toBeGreaterThan(0.5);
    expect(y).toBeLessThan(0.5);
    const back = session.lineOfSight(x, y)!;
    const toPoint = [0.5, 0.5, -2].map((v) => v / Math.hypot(0.5, 0.5, 2));
    back.direction.forEach((v, i) => expect(v).toBeCloseTo(toPoint[i], 9));
  });
});
