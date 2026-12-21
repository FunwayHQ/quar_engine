/**
 * The session in an A-Frame scene: the components as A-Frame would call
 * them, on a stand-in for `AFRAME` and its scene.
 *
 * A-Frame itself drives them in the site's tests (the A-Frame demo, on the
 * engine in a made-up room and on the browser's AR through IWER).
 */

import * as THREE from 'three';
import { AFRAME_COMPONENTS, aframeSession, registerAFrame, type AFrameLike } from '../../session/aframe';
import { ARSession } from '../../session/ARSession';
import { ARSessionError } from '../../session/errors';
import type { ARHit, ARSurface } from '../../session/types';

type Definition = Record<string, any>;

/** A stand-in for `AFRAME`: it keeps what is registered. */
function aframeStandIn(): AFrameLike & { components: Record<string, Definition>; registerComponent: jest.Mock } {
  const components: Record<string, Definition> = {};
  return {
    components,
    registerComponent: jest.fn((name: string, definition: Definition) => {
      components[name] = definition;
    }),
    THREE: THREE as unknown as AFrameLike['THREE'],
  };
}

/** An entity as A-Frame makes it: an element with its Three.js object. */
function entity(tag = 'a-entity', object: THREE.Object3D = new THREE.Group()): any {
  const el = document.createElement(tag) as any;
  el.object3D = object;
  el.hasLoaded = true;
  el.emit = jest.fn();
  el.setObject3D = jest.fn((type: string, child: THREE.Object3D) => object.add(child));
  el.removeObject3D = jest.fn();
  return el;
}

/** A scene that has loaded, with A-Frame's default camera (1.6 m up, with its controls), on a stage. */
function scene({ loaded = true } = {}) {
  const stage = document.createElement('div');
  document.body.append(stage);
  const sceneEl = entity('a-scene', new THREE.Scene());
  sceneEl.sceneEl = sceneEl;
  sceneEl.hasLoaded = loaded;
  sceneEl.renderer = { setAnimationLoop: jest.fn(), render: jest.fn(), xr: { enabled: false } };
  sceneEl.setAttribute('device-orientation-permission-ui', '');
  const cameraEl = entity();
  cameraEl.setAttribute('look-controls', '');
  cameraEl.setAttribute('wasd-controls', '');
  cameraEl.object3D.position.set(0, 1.6, 0);
  cameraEl.object3D.rotation.set(0.1, 0.2, 0);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0.01, 0.02, 0.03);
  (camera as any).el = cameraEl;
  cameraEl.object3D.add(camera);
  sceneEl.camera = camera;
  sceneEl.append(cameraEl);
  stage.append(sceneEl);
  return { stage, sceneEl, cameraEl, camera };
}

/** A component of `name` on `el`, made as A-Frame makes one, with its data. */
function component(aframe: ReturnType<typeof aframeStandIn>, name: string, el: any, data: Record<string, unknown> = {}): any {
  const definition = aframe.components[name];
  const defaults: Record<string, unknown> = {};
  for (const [key, property] of Object.entries((definition.schema ?? {}) as Record<string, { default: unknown }>)) defaults[key] = property.default;
  const made = Object.assign(Object.create(definition), { el, data: { ...defaults, ...data } });
  made.init?.();
  return made;
}

/** A session that runs, as far as the components ask. */
function running(session: ARSession, extra: Record<string, unknown> = {}): any {
  Object.defineProperty(session, 'running', { get: () => true, configurable: true });
  return Object.assign(session, extra);
}

beforeEach(() => {
  Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
});

afterEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('registerAFrame', () => {
  it('registers the seven components, once', () => {
    const aframe = aframeStandIn();
    registerAFrame(aframe);
    expect(Object.keys(aframe.components)).toEqual([...AFRAME_COMPONENTS]);
    registerAFrame(aframe);
    expect(aframe.registerComponent).toHaveBeenCalledTimes(7);
    // The session moves first in every frame, so the others see where things are now.
    for (const name of ['quar-hold', 'quar-reticle', 'quar-surfaces', 'quar-pointer', 'quar-panel', 'quar-room-occluder']) expect(aframe.components[name].after).toEqual(['quar-ar']);
  });
});

describe('quar-ar', () => {
  it('makes the session from the scene\'s own renderer, scene and camera, for A-Frame\'s loop', async () => {
    const aframe = aframeStandIn();
    const engine = jest.fn();
    registerAFrame(aframe, { engine });
    const { stage, sceneEl, cameraEl, camera } = scene();
    const ar = component(aframe, 'quar-ar', sceneEl);
    const session = await aframeSession(sceneEl);
    expect(session).toBeInstanceOf(ARSession);
    expect(ar.session).toBe(session);
    expect(session.backend).toBe('engine');
    const given = (session as any).options;
    expect(given.loop).toBe('page');
    expect(given.renderer).toBe(sceneEl.renderer);
    expect(given.scene).toBe(sceneEl.object3D);
    expect(given.camera).toBe(camera);
    expect(given.stage).toBe(stage);
    expect(given.engine).toBe(engine);
    // The session moves the camera's entity, as A-Frame's own WebXR does: it
    // stands at the origin until then, the camera at the entity's origin,
    // and nothing else turns it.
    expect(given.poseTarget).toBe(cameraEl.object3D);
    expect(cameraEl.hasAttribute('look-controls')).toBe(false);
    expect(cameraEl.hasAttribute('wasd-controls')).toBe(false);
    expect(cameraEl.object3D.position.toArray()).toEqual([0, 0, 0]);
    expect(cameraEl.object3D.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
    expect(camera.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    // A-Frame's own way into AR, and its dialog for the motion sensors, stay out of it.
    expect(sceneEl.getAttribute('xr-mode-ui')).toBe('enabled: false');
    expect(sceneEl.hasAttribute('device-orientation-permission-ui')).toBe(false);
    expect(sceneEl.emit).toHaveBeenCalledWith('quar-ready', { session }, false);
    // Asked for again, the same session.
    await expect(aframeSession(sceneEl)).resolves.toBe(session);
  });

  it('takes its own attributes before the options it was registered with', async () => {
    const aframe = aframeStandIn();
    const elsewhere = document.createElement('section');
    registerAFrame(aframe, { prefer: 'webxr', pictureSize: 640 });
    const { sceneEl } = scene();
    component(aframe, 'quar-ar', sceneEl, { prefer: 'engine', capture: true, cameraPicture: 'wanted', stage: elsewhere });
    const given = (await aframeSession(sceneEl) as any).options;
    expect(given.prefer).toBe('engine');
    expect(given.capture).toBe(true);
    expect(given.cameraPicture).toBe('wanted');
    expect(given.stage).toBe(elsewhere);
    expect(given.pictureSize).toBe(640);
  });

  it('waits for the scene to load', async () => {
    const aframe = aframeStandIn();
    registerAFrame(aframe);
    const { sceneEl } = scene({ loaded: false });
    component(aframe, 'quar-ar', sceneEl);
    let made = false;
    const waiting = aframeSession(sceneEl).then(() => {
      made = true;
    });
    await Promise.resolve();
    expect(made).toBe(false);
    sceneEl.hasLoaded = true;
    sceneEl.dispatchEvent(new Event('loaded'));
    await waiting;
    expect(made).toBe(true);
  });

  it('says what is wrong with its attributes', async () => {
    const aframe = aframeStandIn();
    registerAFrame(aframe);
    const { sceneEl } = scene();
    const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    component(aframe, 'quar-ar', sceneEl, { prefer: 'phone' });
    await expect(aframeSession(sceneEl)).rejects.toThrow(ARSessionError);
    await expect(aframeSession(sceneEl)).rejects.toThrow("prefer is 'auto', 'engine', 'webxr', 'preview' or 'vr', not 'phone'");
    expect(sceneEl.emit).toHaveBeenCalledWith('quar-error', { error: expect.any(ARSessionError) }, false);
    expect(logged).toHaveBeenCalled();
  });

  it('hands the session each frame before A-Frame draws it, and again after', async () => {
    const aframe = aframeStandIn();
    registerAFrame(aframe);
    const { sceneEl } = scene();
    const ar = component(aframe, 'quar-ar', sceneEl);
    const session = await aframeSession(sceneEl);
    const before = jest.spyOn(session, 'beforeDraw').mockReturnValue(true);
    const after = jest.spyOn(session, 'afterDraw').mockImplementation(() => undefined);
    jest.spyOn(performance, 'now').mockReturnValue(1234);
    sceneEl.frame = { session: {} };
    ar.tick(50, 16);
    expect(before).toHaveBeenCalledWith(1234, sceneEl.frame);
    ar.tock(50, 16);
    expect(after).toHaveBeenCalledWith(1234);
    sceneEl.frame = undefined;
    ar.tick(66, 16);
    expect(before).toHaveBeenLastCalledWith(1234, null);
  });

  it('ends the session when it is taken off the scene', async () => {
    const aframe = aframeStandIn();
    registerAFrame(aframe);
    const { sceneEl } = scene();
    const ar = component(aframe, 'quar-ar', sceneEl);
    const session = await aframeSession(sceneEl);
    const end = jest.spyOn(session, 'end').mockResolvedValue(undefined);
    ar.remove();
    expect(end).toHaveBeenCalled();
    expect(ar.session).toBeNull();
  });
});

describe('quar-hold, quar-reticle and quar-surfaces', () => {
  async function madeScene() {
    const aframe = aframeStandIn();
    registerAFrame(aframe);
    const { sceneEl } = scene();
    component(aframe, 'quar-ar', sceneEl);
    const session = await aframeSession(sceneEl);
    const thing = entity();
    thing.sceneEl = sceneEl;
    sceneEl.object3D.add(thing.object3D);
    return { aframe, sceneEl, session, thing };
  }

  it('quar-hold holds its entity while the session runs, again after a new world, and lets go when taken off', async () => {
    const { aframe, session, thing } = await madeScene();
    const hold = component(aframe, 'quar-hold', thing);
    const holds = jest.spyOn(session, 'hold');
    hold.tick();
    // Not running yet: nothing to hold it to.
    expect(holds).not.toHaveBeenCalled();
    expect(hold.located).toBe(false);

    let held = false;
    running(session, {
      hold: jest.fn(() => (held = true)),
      holds: jest.fn(() => held),
      located: jest.fn(() => true),
      release: jest.fn(() => (held = false)),
    });
    hold.tick();
    hold.tick();
    expect((session as any).hold).toHaveBeenCalledTimes(1);
    expect((session as any).hold).toHaveBeenCalledWith(thing.object3D);
    expect(hold.located).toBe(true);
    // The world started afresh, which lets go of everything held: held again.
    held = false;
    hold.tick();
    expect((session as any).hold).toHaveBeenCalledTimes(2);
    hold.remove();
    expect((session as any).release).toHaveBeenCalledWith(thing.object3D);
  });

  it('quar-reticle lies on what the line of sight lands on, and hides where it lands on nothing', async () => {
    const { aframe, session, thing } = await madeScene();
    const reticle = component(aframe, 'quar-reticle', thing);
    expect(thing.object3D.visible).toBe(false);
    let hit: ARHit | null = null;
    running(session, { hitTest: jest.fn(() => hit) });
    const landing = (position: [number, number, number], normal: [number, number, number]): ARHit => ({
      position, normal, upright: Math.abs(normal[1]) < 0.5, distance: 1, kind: 'surface', surface: 1, points: null,
    });
    const upAlong = () => new THREE.Vector3(0, 1, 0).applyQuaternion(thing.object3D.quaternion).toArray().map((v: number) => Number(v.toFixed(6)) + 0);

    for (const normal of [[0, 1, 0], [0, 0, 1], [-1, 0, 0], [0.6, 0.8, 0], [0, -1, 0]] as [number, number, number][]) {
      hit = landing([0.2, -1.4, -1], normal);
      reticle.tick();
      expect(thing.object3D.visible).toBe(true);
      expect(thing.object3D.position.toArray()).toEqual([0.2, -1.4, -1]);
      expect(upAlong()).toEqual(normal);
      expect(reticle.hit).toBe(hit);
    }
    // Where the person aims: the middle of the view on a phone, a
    // controller's ray on a headset (the session's to say).
    expect((session as any).hitTest).toHaveBeenLastCalledWith();

    hit = null;
    reticle.tick();
    expect(thing.object3D.visible).toBe(false);
    expect(reticle.hit).toBeNull();

    // Another point of the view.
    const aside = component(aframe, 'quar-reticle', thing, { x: 0.25, y: 0.75 });
    aside.tick();
    expect((session as any).hitTest).toHaveBeenLastCalledWith(0.25, 0.75);
    // One given: the other in the middle.
    const across = component(aframe, 'quar-reticle', thing, { x: 0.25 });
    across.tick();
    expect((session as any).hitTest).toHaveBeenLastCalledWith(0.25, 0.5);
  });

  it('quar-reticle lands on level surfaces only, or upright ones only, where it is told to', async () => {
    const { aframe, session, thing } = await madeScene();
    const floor: ARHit = { position: [0, -1.5, -1], normal: [0, 1, 0], upright: false, distance: 1.8, kind: 'surface', surface: 1, points: null };
    const wall: ARHit = { position: [0, 0, -2], normal: [0, 0, 1], upright: true, distance: 2, kind: 'surface', surface: 2, points: null };
    let hit: ARHit = floor;
    running(session, { hitTest: jest.fn(() => hit) });
    const lands = (reticle: any, on: ARHit) => {
      hit = on;
      reticle.tick();
      return reticle.hit === on && thing.object3D.visible;
    };
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const level = component(aframe, 'quar-reticle', thing, { on: 'level' });
    level.update();
    expect([lands(level, floor), lands(level, wall)]).toEqual([true, false]);
    expect(level.hit).toBeNull();
    const upright = component(aframe, 'quar-reticle', thing, { on: 'upright' });
    upright.update();
    expect([lands(upright, floor), lands(upright, wall)]).toEqual([false, true]);
    const any = component(aframe, 'quar-reticle', thing);
    any.update();
    expect([lands(any, floor), lands(any, wall)]).toEqual([true, true]);
    expect(warn).not.toHaveBeenCalled();

    // A word it does not know: said so, and it lands on anything.
    const unknown = component(aframe, 'quar-reticle', thing, { on: 'floor' });
    unknown.update();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not 'floor'"));
    expect([lands(unknown, floor), lands(unknown, wall)]).toEqual([true, true]);
  });

  it('quar-pointer draws the ray the person aims with to where it lands, and nothing without one', async () => {
    const { aframe, sceneEl, session } = await madeScene();
    const pointer = component(aframe, 'quar-pointer', sceneEl, { colour: '#00ff00' });
    expect(sceneEl.setObject3D).toHaveBeenCalledWith('quar-pointer', pointer.ray.object);
    const beam = pointer.ray.object.children[0];
    expect(beam.material.color.getHex()).toBe(0x00ff00);
    // Not running: nothing.
    pointer.tick();
    expect(pointer.ray.object.visible).toBe(false);

    let ray: { origin: [number, number, number]; direction: [number, number, number]; hand: 'right' } | null = null;
    let hit: ARHit | null = null;
    running(session, { pointer: jest.fn(() => ray), hitTest: jest.fn(() => hit) });
    // A phone: no pointer, no ray.
    pointer.tick();
    expect(pointer.ray.object.visible).toBe(false);
    // A controller at hand height pointing straight down at a table 0.85 m below the start.
    ray = { origin: [0.8, -0.45, -0.3], direction: [0, -1, 0], hand: 'right' };
    hit = { position: [0.8, -0.85, -0.3], normal: [0, 1, 0], upright: false, distance: 1, kind: 'surface', surface: 1, points: null };
    pointer.tick();
    expect(pointer.ray.object.visible).toBe(true);
    beam.updateMatrixWorld(true);
    const foot = new THREE.Vector3(0, 0, 0).applyMatrix4(beam.matrixWorld).toArray();
    const tip = new THREE.Vector3(0, 1, 0).applyMatrix4(beam.matrixWorld).toArray();
    expect(foot.map((v: number) => Number(v.toFixed(6)) + 0)).toEqual([0.8, -0.45, -0.3]);
    expect(tip.map((v: number) => Number(v.toFixed(6)) + 0)).toEqual([0.8, -0.85, -0.3]);
    // Landing on nothing: three metres of it.
    hit = null;
    pointer.tick();
    beam.updateMatrixWorld(true);
    const far = new THREE.Vector3(0, 1, 0).applyMatrix4(beam.matrixWorld).toArray();
    expect(far.map((v: number) => Number(v.toFixed(6)) + 0)).toEqual([0.8, -3.45, -0.3]);
    pointer.remove();
    expect(sceneEl.removeObject3D).toHaveBeenCalledWith('quar-pointer');
    expect(pointer.ray).toBeNull();
  });

  it('quar-surfaces draws what was found while the session runs, and forgets it after', async () => {
    const { aframe, session, thing } = await madeScene();
    const floor: ARSurface = {
      id: 1, upright: false, floor: true, centre: [0, -1.5, -1], normal: [0, 1, 0],
      outline: [-1, -1.5, 0, 1, -1.5, 0, 1, -1.5, -2, -1, -1.5, -2], area: 4, changed: 10, label: 'floor',
    };
    const surfaces = component(aframe, 'quar-surfaces', thing, { floor: '#ff0000' });
    expect(thing.setObject3D).toHaveBeenCalledWith('quar-surfaces', surfaces.outlines.group);
    running(session);
    Object.defineProperty(session, 'surfaces', { get: () => [floor], configurable: true });
    surfaces.tick();
    expect(surfaces.outlines.shapes.size).toBe(1);
    expect(surfaces.outlines.shapes.get(1).line.material.color.getHex()).toBe(0xff0000);
    Object.defineProperty(session, 'running', { get: () => false, configurable: true });
    surfaces.tick();
    expect(surfaces.outlines.shapes.size).toBe(0);
    surfaces.remove();
    expect(thing.removeObject3D).toHaveBeenCalledWith('quar-surfaces');
  });
});
