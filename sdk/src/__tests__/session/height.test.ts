/**
 * The engine's world sized by how high the phone is held: when, and by how
 * much. That the engine back end then tells the tracker before its next
 * frame, and the page with that frame, is tested in the site's tests (the
 * hit-testing page in a made-up room whose phone is 1.2 m above the floor,
 * with the tracker in a worker and on the page).
 */

import { HEIGHT_DRIFT, HeightSizing, MOST_RESIZE, floorSeen, heightOf } from '../../session/engine/height';
import type { ARSurface } from '../../session/types';
import type { Vec3 } from '../../session/world';

function surface(id: number, centre: Vec3, normal: Vec3, kind: { floor?: boolean; upright?: boolean } = {}): ARSurface {
  return {
    id,
    upright: kind.upright ?? false,
    floor: kind.floor ?? false,
    centre,
    normal,
    outline: [],
    area: 1,
    changed: 1,
    label: null,
  };
}

const UP: Vec3 = [0, 1, 0];

describe('floorSeen', () => {
  it('finds the floor among the surfaces, and how far below where the phone started it lies', () => {
    const found = [
      surface(1, [0, 0, -3], [0, 0, 1], { upright: true }),
      surface(2, [0, -0.45, -1.5], [0, 1, 0]),
      surface(3, [0.4, -1.2, -2], [0, 1, 0], { floor: true }),
    ];
    expect(floorSeen(found, UP)).toEqual({ id: 3, below: 1.2 });
  });

  it('measures to the floor\'s middle along up, as the session reads heights above the floor', () => {
    // A world not yet levelled: up tilted, and not given as a unit vector.
    const up: Vec3 = [0, 1.6, 1.2];
    // The floor's middle 1.2 below the origin along up, and half a unit to
    // the side.
    const centre: Vec3 = [0.5, -1.2 * 0.8, -1.2 * 0.6];
    expect(floorSeen([surface(4, centre, [0, 0.8, 0.6], { floor: true })], up)?.below).toBeCloseTo(1.2, 12);
    // Fitted three degrees off level, its middle 2.5 ahead: still the height
    // of its middle, not the distance to its plane along its normal.
    const tilt = (3 * Math.PI) / 180;
    const tilted = surface(5, [0, -1.2, -2.5], [0, Math.cos(tilt), -Math.sin(tilt)], { floor: true });
    expect(floorSeen([tilted], UP)?.below).toBeCloseTo(1.2, 12);
    expect(floorSeen([{ ...tilted, normal: [0, -Math.cos(tilt), Math.sin(tilt)] }], UP)?.below).toBeCloseTo(1.2, 12);
  });

  it('says nothing where no floor has been found, or the one found is not below where the phone started', () => {
    expect(floorSeen([], UP)).toBeNull();
    expect(floorSeen([surface(2, [0, -0.45, -1.5], [0, 1, 0])], UP)).toBeNull();
    expect(floorSeen([surface(5, [0, 0.3, -1], [0, 1, 0], { floor: true })], UP)).toBeNull();
    // A wall is never taken for the floor.
    expect(floorSeen([surface(1, [0, -1, -3], [0, 0, 1], { floor: true, upright: true })], UP)).toBeNull();
    // Nor is anything, without a way up.
    expect(floorSeen([surface(3, [0.4, -1.2, -2], [0, 1, 0], { floor: true })], [0, 0, 0])).toBeNull();
  });
});

describe('heightOf', () => {
  it('takes a positive number of metres, and nothing else', () => {
    expect(heightOf(1.3)).toBe(1.3);
    expect(heightOf(0)).toBeNull();
    expect(heightOf(-1.2)).toBeNull();
    expect(heightOf(Number.NaN)).toBeNull();
    expect(heightOf(Number.POSITIVE_INFINITY)).toBeNull();
    expect(heightOf(null)).toBeNull();
    expect(heightOf(undefined)).toBeNull();
  });
});

describe('HeightSizing', () => {
  it('sizes nothing without a height, or without a floor below where the phone started', () => {
    const untold = new HeightSizing();
    expect(untold.height).toBeNull();
    expect(untold.update({ id: 3, below: 0.6 })).toBe(0);
    expect(untold.sized).toBe(false);
    const told = new HeightSizing(1.2);
    expect(told.update(null)).toBe(0);
    expect(told.update({ id: 3, below: -0.4 })).toBe(0);
    expect(told.update({ id: 3, below: 0 })).toBe(0);
    expect(told.sized).toBe(false);
  });

  it('makes the world as large as the height says when the first floor is found, and then leaves it', () => {
    const sizing = new HeightSizing(1.2);
    // The floor 0.6 of the engine's units below where the phone started:
    // twice as large, and the floor is 1.2 below.
    expect(sizing.update({ id: 3, below: 0.6 })).toBeCloseTo(2, 12);
    expect(sizing.sized).toBe(true);
    expect(sizing.update({ id: 3, below: 1.2 })).toBe(0);
    expect(sizing.update({ id: 3, below: 1.25 })).toBe(0);
  });

  it('changes nothing where the floor already lies at the height, and says the world is sized', () => {
    const sizing = new HeightSizing(1.2);
    expect(sizing.update({ id: 3, below: 1.205 })).toBe(0);
    expect(sizing.sized).toBe(true);
  });

  it('sizes the world again for another floor: the real one, where a table top was taken for it', () => {
    // The phone 1.2 m above the floor, over a table top 75 cm high, in an
    // engine whose units happen to be metres. The table top, 0.45 below,
    // is taken for the floor first: everything 2.67 times too large.
    const sizing = new HeightSizing(1.2);
    const first = sizing.update({ id: 2, below: 0.45 });
    expect(first).toBeCloseTo(1.2 / 0.45, 12);
    // Then the real floor is found, under its own number, as far below as
    // the world has been made larger: back to metres.
    const second = sizing.update({ id: 5, below: 1.2 * first });
    expect(second).toBeCloseTo(0.45 / 1.2, 12);
    expect(first * second).toBeCloseTo(1, 12);
    // Found again, and again a hair off: nothing.
    expect(sizing.update({ id: 5, below: 1.21 })).toBe(0);
  });

  it('sizes the world again for the same floor only once it has come a tenth from the height', () => {
    const sizing = new HeightSizing(1.2);
    sizing.update({ id: 3, below: 0.6 });
    expect(sizing.update({ id: 3, below: 1.2 * (1 + HEIGHT_DRIFT * 0.9) })).toBe(0);
    expect(sizing.update({ id: 3, below: 1.2 * (1 - HEIGHT_DRIFT * 0.9) })).toBe(0);
    expect(sizing.update({ id: 3, below: 1.4 })).toBeCloseTo(1.2 / 1.4, 12);
  });

  it('sizes the world again by the change of height, with the floor seen next', () => {
    const sizing = new HeightSizing(1.2);
    sizing.update({ id: 3, below: 0.6 });
    sizing.height = 1.5;
    expect(sizing.height).toBe(1.5);
    expect(sizing.update({ id: 3, below: 1.2 })).toBeCloseTo(1.25, 12);
    // Anything but a height leaves sizing aside, and the world as it is.
    sizing.height = -1;
    expect(sizing.height).toBeNull();
    expect(sizing.update({ id: 3, below: 0.9 })).toBe(0);
    expect(sizing.sized).toBe(true);
  });

  it('does not believe a floor that would make the world more than four times larger or smaller', () => {
    const sizing = new HeightSizing(1.2);
    expect(sizing.update({ id: 3, below: 1.2 / (MOST_RESIZE * 1.1) })).toBe(0);
    expect(sizing.update({ id: 3, below: 1.2 * MOST_RESIZE * 1.1 })).toBe(0);
    expect(sizing.sized).toBe(false);
    expect(sizing.update({ id: 3, below: 1.2 / (MOST_RESIZE * 0.9) })).toBeCloseTo(MOST_RESIZE * 0.9, 12);
  });

  it('starts afresh in a new world', () => {
    const sizing = new HeightSizing(1.2);
    sizing.update({ id: 3, below: 0.6 });
    sizing.reset();
    expect(sizing.sized).toBe(false);
    expect(sizing.height).toBe(1.2);
    expect(sizing.update({ id: 3, below: 0.8 })).toBeCloseTo(1.5, 12);
  });
});
