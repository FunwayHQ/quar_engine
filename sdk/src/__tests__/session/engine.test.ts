/**
 * What the engine reports, in the session's world: surfaces, landings, and
 * things held on its anchors.
 *
 * The tracker here is a stand-in. Whether the engine's handle has these
 * calls is for the contract (`src/contract/engine.ts`) to say, and whether
 * the session draws them where they belong is for the site's tests, which
 * run the real engine.
 */

import { Object3D, Quaternion } from 'three';
import { EngineAnchors, type AnchorTracker } from '../../session/engine/anchors';
import { landingInWorld, surfacesInWorld } from '../../session/engine/EngineBackend';
import { Levelling, angleOf, conjugate, multiply } from '../../session/world';
import type { Landing, Surface } from '../../ar/Tracker6DoF';
import type { Quat, Vec3 } from '../../session/world';

const close = (a: ArrayLike<number>, b: ArrayLike<number>, digits = 9) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i += 1) expect(a[i]).toBeCloseTo(b[i], digits);
};

/** A levelling for a phone pitched down 0.35 rad and rolled a little at the start. */
function tilted(): Levelling {
  const levelling = new Levelling();
  levelling.levelBy([0.08, Math.cos(0.35), Math.sin(0.35)]);
  return levelling;
}

const floor: Surface = {
  id: 4,
  upright: false,
  floor: true,
  // The engine's axes: Y down, so a floor 1.2 below and 2 ahead.
  centre: [0, 1.2, 2],
  normal: [0, -1, 0],
  outline: [-1, 1.2, 1, 1, 1.2, 1, 1, 1.2, 3, -1, 1.2, 3],
  area: 4,
  points: 120,
  thickness: 0.02,
  changed: 37,
  took_over: [2],
};

describe('surfacesInWorld', () => {
  it('flips the axes before the world is levelled', () => {
    const [surface] = surfacesInWorld([floor], new Levelling());
    expect(surface.id).toBe(4);
    expect(surface.floor).toBe(true);
    expect(surface.upright).toBe(false);
    close(surface.centre, [0, -1.2, -2]);
    close(surface.normal, [0, 1, 0]);
    close(surface.outline, [-1, -1.2, -1, 1, -1.2, -1, 1, -1.2, -3, -1, -1.2, -3]);
    expect(surface.area).toBe(4);
    expect(surface.changed).toBe(37);
    expect(surface.label).toBeNull();
  });

  it('puts every corner through the same turn as the centre', () => {
    const levelling = tilted();
    const [surface] = surfacesInWorld([floor], levelling);
    close(surface.centre, levelling.fromEngine(floor.centre));
    close(surface.normal, levelling.fromEngine(floor.normal));
    for (let corner = 0; corner < 4; corner += 1) {
      close(surface.outline.slice(corner * 3, corner * 3 + 3), levelling.fromEngine(floor.outline.slice(corner * 3, corner * 3 + 3)));
    }
  });
});

describe('landingInWorld', () => {
  const landing: Landing = {
    kind: 'surface',
    surface: 4,
    position: [0.2, 1.2, 1.8],
    normal: [0, -1, 0],
    distance: 2.1,
    upright: false,
    points: 31,
  };

  it('says where, how it faces and what it is, in the session world', () => {
    const levelling = tilted();
    const hit = landingInWorld(landing, levelling);
    close(hit.position, levelling.fromEngine(landing.position));
    close(hit.normal, levelling.fromEngine(landing.normal));
    expect(hit.distance).toBe(2.1);
    expect(hit.kind).toBe('surface');
    expect(hit.surface).toBe(4);
    expect(hit.upright).toBe(false);
    expect(hit.points).toBe(31);
  });

  it('says nothing of points the engine did not count', () => {
    const hit = landingInWorld({ ...landing, kind: 'points', surface: null, points: undefined as unknown as number }, new Levelling());
    expect(hit.surface).toBeNull();
    expect(hit.points).toBeNull();
  });
});

/** A tracker that keeps anchors where it is told, and moves them when a test says so. */
class StandIn implements AnchorTracker {
  placed: { id: number; at: Vec3 }[] = [];
  removed: number[] = [];
  poses = new Map<number, { position: Vec3; rotation: Quat; scale?: number; located: boolean }>();
  refuse = false;
  private next = 0;

  place_anchor(x: number, y: number, z: number): number | undefined {
    if (this.refuse) return undefined;
    const id = this.next++;
    this.placed.push({ id, at: [x, y, z] });
    this.poses.set(id, { position: [x, y, z], rotation: [0, 0, 0, 1], located: true });
    return id;
  }

  anchor_pose(id: number) {
    return this.poses.get(id) ?? null;
  }

  remove_anchor(id: number): boolean {
    this.removed.push(id);
    return this.poses.delete(id);
  }
}

function thing(at: Vec3, turned: Quat = [0, 0, 0, 1]): Object3D {
  const object = new Object3D();
  object.position.set(...at);
  object.quaternion.set(...turned).normalize();
  return object;
}

const turnOf = (object: Object3D): Quat => [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w];
const sameTurn = (a: Quat, b: Quat) => expect(angleOf(multiply(conjugate(a), b))).toBeLessThan(1e-6);

describe('EngineAnchors', () => {
  it('gives the engine the place in its own axes, and leaves a thing where it is while the anchor stays', () => {
    const levelling = tilted();
    const tracker = new StandIn();
    const anchors = new EngineAnchors(levelling);
    anchors.use(tracker);
    const picture = thing([0.4, 0.1, -2], new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, 0.6).toArray() as Quat);
    const turnedBefore = turnOf(picture);

    expect(anchors.hold(picture)).toBe(true);
    expect(anchors.holds(picture)).toBe(true);
    close(tracker.placed[0].at, levelling.toEngine([0.4, 0.1, -2]));

    anchors.update();
    close(picture.position.toArray(), [0.4, 0.1, -2]);
    sameTurn(turnOf(picture), turnedBefore);
    expect(anchors.located(picture)).toBe(true);
  });

  it('moves a thing with its anchor when the engine puts its map right', () => {
    const levelling = new Levelling();
    const tracker = new StandIn();
    const anchors = new EngineAnchors(levelling);
    anchors.use(tracker);
    const marker = thing([0, -1.2, -2]);
    anchors.hold(marker);

    // The engine moves the anchor 5 cm along its X, and says the world was
    // turned a quarter turn about its Y (down) under it.
    const s = Math.SQRT1_2;
    tracker.poses.set(0, { position: [0.05, 1.2, 2], rotation: [0, s, 0, s], located: false });
    anchors.update();
    close(marker.position.toArray(), [0.05, -1.2, -2]);
    // A quarter turn about the engine's down is a quarter turn about the
    // scene's up the other way: clockwise seen from above.
    sameTurn(turnOf(marker), [0, -s, 0, s]);
    expect(anchors.located(marker)).toBe(false);
  });

  it('lets an anchor go when the thing is released, and all of them at once', () => {
    const tracker = new StandIn();
    const anchors = new EngineAnchors(new Levelling());
    anchors.use(tracker);
    const a = thing([0, 0, -1]);
    const b = thing([1, 0, -1]);
    anchors.hold(a);
    anchors.hold(b);
    anchors.release(a);
    expect(tracker.removed).toEqual([0]);
    expect(anchors.holds(a)).toBe(false);
    anchors.releaseAll();
    expect(tracker.removed).toEqual([0, 1]);
    expect(anchors.holds(b)).toBe(false);
  });

  it('holds a thing again on a new anchor, not on two', () => {
    const tracker = new StandIn();
    const anchors = new EngineAnchors(new Levelling());
    anchors.use(tracker);
    const a = thing([0, 0, -1]);
    anchors.hold(a);
    a.position.x = 0.5;
    anchors.hold(a);
    expect(tracker.removed).toEqual([0]);
    expect(tracker.poses.size).toBe(1);
  });

  it('holds nothing the engine refuses, and nothing from an old tracker', () => {
    const tracker = new StandIn();
    const anchors = new EngineAnchors(new Levelling());
    expect(anchors.hold(thing([0, 0, -1]))).toBe(false);
    anchors.use(tracker);
    tracker.refuse = true;
    expect(anchors.hold(thing([0, 0, -1]))).toBe(false);
    tracker.refuse = false;
    const a = thing([0, 0, -1]);
    anchors.hold(a);
    anchors.use(new StandIn());
    expect(anchors.holds(a)).toBe(false);
  });

  it('makes a thing larger with the world under its anchor, and leaves the rest of its size to the page', () => {
    const tracker = new StandIn();
    const anchors = new EngineAnchors(new Levelling());
    anchors.use(tracker);
    const rocket = thing([0, -1.2, -2]);
    rocket.scale.set(1, 2, 1);
    anchors.hold(rocket);

    // The engine puts its world in metres: everything 0.8 as large.
    tracker.poses.set(0, { position: [0, 0.96, 1.6], rotation: [0, 0, 0, 1], scale: 0.8, located: true });
    anchors.update();
    close(rocket.position.toArray(), [0, -0.96, -1.6]);
    close(rocket.scale.toArray(), [0.8, 1.6, 0.8]);
    // Not again while the world stays as it is.
    anchors.update();
    close(rocket.scale.toArray(), [0.8, 1.6, 0.8]);

    // The page sizes it meanwhile; a later change of the world's size
    // applies only that change.
    rocket.scale.setScalar(2);
    tracker.poses.set(0, { position: [0, 1.2, 2], rotation: [0, 0, 0, 1], scale: 1, located: true });
    anchors.update();
    close(rocket.scale.toArray(), [2.5, 2.5, 2.5]);

    // An engine that says nothing of size leaves it alone.
    tracker.poses.set(0, { position: [0, 1.2, 2], rotation: [0, 0, 0, 1], located: true });
    anchors.update();
    close(rocket.scale.toArray(), [2.5, 2.5, 2.5]);
  });

  it('leaves a thing where it is if its anchor is gone', () => {
    const tracker = new StandIn();
    const anchors = new EngineAnchors(new Levelling());
    anchors.use(tracker);
    const a = thing([0.3, 0, -1]);
    anchors.hold(a);
    tracker.poses.clear();
    anchors.update();
    close(a.position.toArray(), [0.3, 0, -1]);
    expect(anchors.located(a)).toBe(false);
  });
});
