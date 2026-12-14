/**
 * The desktop preview's made-up room: what a line of sight meets in it,
 * how its surfaces are found as they come into view, and how the person
 * looks round and walks. The room's drawing and the whole back end run in
 * the site's tests, in Chromium.
 */

import * as THREE from 'three';
import { Finding, FIND_AFTER, PANELS, TABLE, TABLE_TOP, landing, meet, shareInView, surfaceOf } from '../../session/preview/room';
import { PreviewControls } from '../../session/preview/controls';
import { multiply4, roomProjection, viewMatrix } from '../../session/preview/painter';
import { rotate, type Quat, type Vec3 } from '../../session/world';

const everything = () => true;
const round = (v: ArrayLike<number>, places = 6) => Array.from(v, (x) => Number(x.toFixed(places)) + 0);

describe('a line of sight in the made-up room', () => {
  it('lands on the floor, 1.5 m below where the view began', () => {
    const hit = landing([0, 0, 0], [0, -1, 0], everything);
    expect(hit).toEqual({ position: [0, -1.5, 0], normal: [0, 1, 0], upright: false, distance: 1.5, kind: 'surface', surface: 1, points: null });
  });

  it('lands on the table top from above, and on the walls ahead', () => {
    const table = landing([0, 0, -1.6], [0, -1, 0], everything);
    expect(table?.surface).toBe(TABLE_TOP);
    expect(round(table!.position)).toEqual([0, -0.75, -1.6]);
    expect(table?.upright).toBe(false);
    const ahead = landing([0, 0, 0], [0, 0, -1], everything);
    expect(ahead).toMatchObject({ surface: 3, upright: true, distance: 4.5, normal: [0, 0, 1] });
    const right = landing([0, 0, 0], [1, 0, 0], everything);
    expect(right).toMatchObject({ surface: 4, upright: true, distance: 3, normal: [-1, 0, 0] });
  });

  it('meets the table\'s legs and its underside, which are no surface', () => {
    // Along the floor, at a leg's middle: its near face.
    const legX = TABLE.maxX - TABLE.inset - TABLE.leg / 2;
    const leg = landing([legX, -1.2, 0], [0, 0, -1], everything);
    expect(leg).toMatchObject({ surface: null, upright: true, normal: [0, 0, 1] });
    expect(leg!.distance).toBeCloseTo(-(TABLE.maxZ - TABLE.inset), 10);
    // From under the table, looking up.
    const under = landing([0, -1.2, -1.6], [0, 1, 0], everything);
    expect(under).toMatchObject({ surface: null, upright: false, normal: [0, -1, 0] });
    expect(under!.distance).toBeCloseTo(TABLE.top - TABLE.thickness + 1.2, 10);
  });

  it('lands on nothing at the ceiling, or on a surface not found yet', () => {
    expect(landing([0, 0, 0], [0, 1, 0], everything)).toBeNull();
    expect(meet([0, 0, 0], [0, 1, 0])?.panel?.label).toBe('ceiling');
    expect(landing([0, 0, 0], [0, -1, 0], (id) => id !== 1)).toBeNull();
  });

  it('reports each surface with its outline, area and what it is', () => {
    const floor = surfaceOf(PANELS[0], 3);
    expect(floor).toMatchObject({ id: 1, upright: false, floor: true, normal: [0, 1, 0], area: 36, changed: 3, label: 'floor' });
    expect(floor.outline).toHaveLength(12);
    for (let i = 1; i < 12; i += 3) expect(floor.outline[i]).toBe(-1.5);
    const table = surfaceOf(PANELS[1], 0);
    expect(table).toMatchObject({ floor: false, label: 'table', centre: [0, -0.75, -1.6] });
    expect(table.area).toBeCloseTo(0.96, 10);
    const wall = surfaceOf(PANELS[2], 0);
    expect(wall).toMatchObject({ upright: true, floor: false, label: 'wall', normal: [0, 0, 1] });
  });
});

/** A camera's view and projection, as the preview has them. */
function viewProjectionOf(position: Vec3, q: Quat, fov = 60): Float32Array {
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.01, 100);
  camera.updateProjectionMatrix();
  return multiply4(roomProjection(camera.projectionMatrix.elements), viewMatrix(position, q));
}

describe('the room\'s surfaces are found as they come into view', () => {
  const ahead = viewProjectionOf([0, 0, 0], [0, 0, 0, 1]);

  it('sees the wall ahead and some of the floor from where the view begins, and nothing behind', () => {
    expect(shareInView(PANELS[2], [0, 0, 0], ahead)).toBeGreaterThan(0.5);
    expect(shareInView(PANELS[4], [0, 0, 0], ahead)).toBe(0);
    // The table top, from below its own height, not at all.
    expect(shareInView(PANELS[1], [0, -1, 0], viewProjectionOf([0, -1, 0], [0, 0, 0, 1]))).toBe(0);
  });

  it('finds a surface once it has been in view long enough, keeps its number, and never the ceiling', () => {
    const finding = new Finding();
    finding.look(FIND_AFTER / 2, [0, 0, 0], ahead, 1);
    expect(finding.has(3)).toBe(false);
    finding.look(FIND_AFTER / 2, [0, 0, 0], ahead, 2);
    expect(finding.has(3)).toBe(true);
    expect(finding.surfaces.find((s) => s.id === 3)?.changed).toBe(2);
    // Looking straight up for a long while.
    const up: Quat = [Math.sin(Math.PI / 4), 0, 0, Math.cos(Math.PI / 4)];
    for (let i = 0; i < 10; i += 1) finding.look(0.5, [0, 0, 0], viewProjectionOf([0, 0, 0], up), 3 + i);
    expect(finding.has(7)).toBe(false);
    finding.reset(true);
    expect(finding.surfaces.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6]);
    finding.reset();
    expect(finding.surfaces).toEqual([]);
  });
});

/** A pointer event as jsdom can make one. */
function pointer(type: string, target: EventTarget, x: number, y: number, id = 1): void {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerId', { value: id });
  target.dispatchEvent(event);
}

function key(type: 'keydown' | 'keyup', code: string, target: EventTarget = window): void {
  target.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
}

describe('looking round and walking in the made-up room', () => {
  function controls() {
    const stage = document.createElement('div');
    document.body.append(stage);
    const clicked = jest.fn();
    const made = new PreviewControls(stage, clicked);
    made.attach();
    return { stage, clicked, controls: made };
  }

  it('walks forward with W, and stops short of the table', () => {
    const { controls: walk } = controls();
    key('keydown', 'KeyW');
    walk.step(0.5);
    expect(round(walk.position)).toEqual([0, 0, -0.6]);
    expect(walk.moved).toBe(true);
    walk.step(1);
    // The table's near edge is 1.2 m ahead; the eye keeps 30 cm off it.
    expect(round(walk.position)).toEqual([0, 0, -0.9]);
    key('keyup', 'KeyW');
    walk.step(1);
    expect(round(walk.position)).toEqual([0, 0, -0.9]);
    walk.detach();
  });

  it('walks the way the view faces, sideways with A and D, and keeps inside the room and above the floor', () => {
    const { controls: walk } = controls();
    walk.yaw = Math.PI / 2;
    key('keydown', 'ArrowUp');
    walk.step(1);
    expect(round(walk.position)).toEqual([-1.2, 0, 0]);
    walk.step(10);
    expect(round(walk.position)).toEqual([-2.7, 0, 0]);
    key('keyup', 'ArrowUp');
    key('keydown', 'KeyQ');
    walk.step(10);
    expect(round(walk.position)).toEqual([-2.7, -1.2, 0]);
    key('keyup', 'KeyQ');
    walk.yaw = 0;
    key('keydown', 'KeyD');
    walk.step(0.5);
    expect(round(walk.position)).toEqual([-2.1, -1.2, 0]);
    walk.detach();
    // Let go: keys held when it stopped do nothing.
    walk.step(1);
    expect(round(walk.position)).toEqual([-2.1, -1.2, 0]);
  });

  it('takes no keys typed into the page\'s own fields', () => {
    const { controls: walk } = controls();
    const field = document.createElement('input');
    document.body.append(field);
    key('keydown', 'KeyW', field);
    walk.step(1);
    expect(round(walk.position)).toEqual([0, 0, 0]);
    walk.detach();
  });

  it('turns as the room is dragged, looks no further than straight up or down, and takes a click for a select', () => {
    const { stage, clicked, controls: look } = controls();
    look.turnPerPixel = 0.01;
    pointer('pointerdown', stage, 100, 100);
    pointer('pointermove', stage, 130, 100);
    expect(look.yaw).toBeCloseTo(0.3, 10);
    pointer('pointermove', stage, 130, -900);
    expect(look.pitch).toBeCloseTo((-85 * Math.PI) / 180, 10);
    pointer('pointerup', stage, 130, -900);
    expect(clicked).not.toHaveBeenCalled();
    // The view faces where yaw and pitch say.
    look.pitch = 0.2;
    const facing = rotate(look.quaternion(), [0, 0, -1]);
    expect(round(facing)).toEqual(round([-Math.sin(0.3) * Math.cos(0.2), Math.sin(0.2), -Math.cos(0.3) * Math.cos(0.2)]));
    // A click.
    pointer('pointerdown', stage, 50, 50, 2);
    pointer('pointerup', stage, 51, 50, 2);
    expect(clicked).toHaveBeenCalledTimes(1);
    // On the page's own controls, neither.
    const button = document.createElement('button');
    stage.append(button);
    const before = look.yaw;
    pointer('pointerdown', button, 50, 50, 3);
    pointer('pointermove', button, 150, 50, 3);
    pointer('pointerup', button, 150, 50, 3);
    expect(look.yaw).toBe(before);
    expect(clicked).toHaveBeenCalledTimes(1);
    look.detach();
  });

  it('steps forward with the wheel, and goes back to where the view began', () => {
    const { stage, controls: walk } = controls();
    const wheel = new MouseEvent('wheel', { bubbles: true, cancelable: true });
    Object.defineProperties(wheel, { deltaY: { value: -100 }, deltaMode: { value: 0 } });
    stage.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(round(walk.position)).toEqual([0, 0, -0.2]);
    walk.home();
    expect(round(walk.position)).toEqual([0, 0, 0]);
    expect([walk.yaw, walk.pitch, walk.moved]).toEqual([0, 0, false]);
    walk.detach();
  });
});
