/**
 * Targets of known size in the camera's picture: a target kept in the
 * world, with the world's units measured from two sightings, and the way up
 * of the browser's camera picture learned from what is found in it.
 */

import { PICTURE_WAY_PROBE_EVERY, PictureWay, TargetAnchor } from '../../session/targets';
import type { ARCameraPicture } from '../../session/types';
import { WAY_UP_KEY } from '../../session/webxr/wayUp';

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

function about(axis: Vec3, angle: number): Quat {
  const n = Math.hypot(...axis);
  const s = Math.sin(angle / 2) / n;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

function multiply(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

function rotate(q: Quat, v: Vec3): Vec3 {
  const p = multiply(multiply(q, [v[0], v[1], v[2], 0]), conjugate(q));
  return [p[0], p[1], p[2]];
}

/** The angle between two turns, in radians. */
function apart(a: Quat, b: Quat): number {
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, dot));
}

/** Numbers from -1 to 1, the same every run. */
function noise(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return (x / 2147483648) * 2 - 1;
  };
}

/**
 * A camera stepping sideways past a target in a world of `unitsPerMetre`
 * units to the metre: what the session says of the camera, and what a
 * detector says of the target, for each step.
 */
function walkPast(unitsPerMetre: number, { steps = 16, stepMetres = 0.02, jitter = 0, seed = 7 } = {}) {
  const target: Vec3 = [0.5, -0.4, -2];
  const lying = about([1, 0, 0], -Math.PI / 2);
  const random = noise(seed);
  const views = [];
  for (let i = 0; i < steps; i += 1) {
    const camera: Vec3 = [(i - steps / 2) * stepMetres * unitsPerMetre, 0.1 * i * stepMetres, 0];
    const turned = multiply(about([0, 1, 0], 0.02 * i), about([1, 0, 0], -0.3));
    // The target as the camera sees it, in metres.
    const offset: Vec3 = [target[0] - camera[0], target[1] - camera[1], target[2] - camera[2]];
    const seen = rotate(conjugate(turned), offset).map((v) => (v / unitsPerMetre) * (1 + jitter * random())) as Vec3;
    views.push({ camera, turned, seen, seenTurned: multiply(conjugate(turned), lying) });
  }
  return { target, lying, views };
}

describe('TargetAnchor', () => {
  it('measures the world\'s units from sightings a few centimetres apart, and keeps the target where it is', () => {
    const { target, lying, views } = walkPast(2.5);
    const anchor = new TargetAnchor();
    let measured = false;
    for (const view of views) measured = anchor.see(view.camera, view.turned, view.seen, view.seenTurned);
    expect(measured).toBe(true);
    expect(anchor.unitsPerMetre).toBeCloseTo(2.5, 6);
    for (let i = 0; i < 3; i += 1) expect(anchor.position![i]).toBeCloseTo(target[i], 6);
    expect(apart(anchor.rotation!, lying)).toBeLessThan(1e-6);
  });

  it('measures through a detector\'s noise', () => {
    const { target, views } = walkPast(0.8, { steps: 30, jitter: 0.01, seed: 3 });
    const anchor = new TargetAnchor();
    for (const view of views) anchor.see(view.camera, view.turned, view.seen, view.seenTurned);
    expect(anchor.unitsPerMetre).not.toBeNull();
    expect(Math.abs(anchor.unitsPerMetre! / 0.8 - 1)).toBeLessThan(0.05);
    const off = Math.hypot(...anchor.position!.map((v, i) => v - target[i]));
    expect(off).toBeLessThan(0.05 * Math.hypot(...target));
  });

  it('does not measure from one place, and places the target by the guess until it has', () => {
    const { views } = walkPast(2.5, { steps: 6, stepMetres: 0.001 });
    const anchor = new TargetAnchor();
    for (const view of views) expect(anchor.see(view.camera, view.turned, view.seen, view.seenTurned)).toBe(false);
    // Sightings closer together than 2 cm are one.
    expect(anchor.sightings).toHaveLength(1);
    expect(anchor.unitsPerMetre).toBeNull();
    expect(anchor.units()).toBe(1);
    anchor.guess = 2.5;
    const last = views[views.length - 1];
    anchor.see(last.camera, last.turned, last.seen, last.seenTurned);
    // Right on screen whatever the scale: along the line from the camera.
    const toTarget = anchor.position!.map((v, i) => v - last.camera[i]);
    const sight = rotate(last.turned, last.seen);
    const cross = [
      toTarget[1] * sight[2] - toTarget[2] * sight[1],
      toTarget[2] * sight[0] - toTarget[0] * sight[2],
      toTarget[0] * sight[1] - toTarget[1] * sight[0],
    ];
    expect(Math.hypot(...cross)).toBeLessThan(1e-9);
    expect(anchor.units()).toBe(2.5);
  });

  it('does not take a scale the sightings disagree on', () => {
    const { views } = walkPast(1, { steps: 16 });
    const anchor = new TargetAnchor();
    // The session's account of the camera's travel, a tenth of the truth
    // one step and three times it the next: no one scale fits.
    views.forEach((view, i) => anchor.see(view.camera.map((v) => v * (i % 2 === 0 ? 0.1 : 3)), view.turned, view.seen, view.seenTurned));
    expect(anchor.sightings.length).toBeGreaterThan(10);
    expect(anchor.unitsPerMetre).toBeNull();
  });

  it('takes a known scale, keeps it through a new world, and measures again when told to', () => {
    const anchor = new TargetAnchor();
    anchor.knowScale(1);
    expect(anchor.unitsPerMetre).toBe(1);
    const { views } = walkPast(2.5);
    for (const view of views) expect(anchor.see(view.camera, view.turned, view.seen, view.seenTurned)).toBe(true);
    expect(anchor.unitsPerMetre).toBe(1);
    anchor.forget();
    expect(anchor.unitsPerMetre).toBe(1);
    expect(anchor.position).toBeNull();
    anchor.knowScale(null);
    expect(anchor.unitsPerMetre).toBeNull();
    for (const view of views) anchor.see(view.camera, view.turned, view.seen, view.seenTurned);
    expect(anchor.unitsPerMetre).toBeCloseTo(2.5, 6);
    anchor.measureAgain();
    expect(anchor.sightings).toHaveLength(0);
    expect(anchor.unitsPerMetre).toBeNull();
  });

  it('goes with the world when the world is made larger', () => {
    const { target, views } = walkPast(2.5);
    const anchor = new TargetAnchor();
    for (const view of views) anchor.see(view.camera, view.turned, view.seen, view.seenTurned);
    anchor.guess = 2;
    anchor.rescaled(0.4);
    expect(anchor.unitsPerMetre).toBeCloseTo(1, 6);
    expect(anchor.guess).toBeCloseTo(0.8, 9);
    for (let i = 0; i < 3; i += 1) expect(anchor.position![i]).toBeCloseTo(target[i] * 0.4, 6);
    // Sightings from then on, in the larger world's units, agree with the ones before.
    for (const view of views) anchor.see(view.camera.map((v) => v * 0.4), view.turned, view.seen, view.seenTurned);
    expect(anchor.unitsPerMetre).toBeCloseTo(1, 6);
    // A known scale is not the world's to change.
    const known = new TargetAnchor();
    known.knowScale(1);
    known.rescaled(3);
    expect(known.unitsPerMetre).toBe(1);
  });
});

function picture(orientationKnown: boolean): ARCameraPicture {
  const width = 2;
  const height = 2;
  // Each pixel's red is its row: a turned-over picture shows the rows the other way.
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data[(y * width + x) * 4] = y;
  return {
    data,
    width,
    height,
    fx: 1,
    fy: 1,
    cx: 1,
    cy: 1,
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    orientationKnown,
  } as ARCameraPicture;
}

describe('PictureWay', () => {
  beforeEach(() => localStorage.clear());

  it('looks at the picture as it comes where the session knows its way up', () => {
    const way = new PictureWay();
    for (let i = 0; i < 4; i += 1) {
      const look = way.look(picture(true));
      expect(look.turned).toBe(false);
      expect(look.trusted).toBe(true);
    }
    expect(way.label()).toBe("Known from the phone's motion");
  });

  it('looks both ways by turns until something found tells, then keeps that way on the device', () => {
    const way = new PictureWay();
    const ways = [0, 1, 2, 3].map(() => way.look(picture(false)));
    expect(ways.map((l) => l.turned)).toEqual([false, true, false, true]);
    expect(ways.every((l) => !l.trusted)).toBe(true);
    // The upside-down look is the picture turned over.
    expect(ways[1].seen.data[0]).toBe(1);
    expect(way.label()).toBe('Not known yet');
    way.found(picture(false), true, true);
    expect(way.way).toEqual({ known: true, turned: true, remembered: false });
    expect(localStorage.getItem(WAY_UP_KEY)).toBe('turned-over');
    expect(way.label()).toBe('Turned over');
    // The next visit starts from it.
    const next = new PictureWay();
    expect(next.way).toEqual({ known: true, turned: true, remembered: true });
    expect(next.label()).toBe('Turned over (remembered)');
    const look = next.look(picture(false));
    expect(look.turned).toBe(true);
    expect(look.trusted).toBe(true);
  });

  it('with the way kept and nothing found, tries the other way now and then', () => {
    localStorage.setItem(WAY_UP_KEY, 'as-read');
    const way = new PictureWay();
    const turned: boolean[] = [];
    for (let i = 0; i < 2 * PICTURE_WAY_PROBE_EVERY + 1; i += 1) {
      const look = way.look(picture(false));
      turned.push(look.turned);
      way.found(picture(false), look.turned, false);
    }
    expect(turned.filter(Boolean)).toHaveLength(2);
    expect(turned[PICTURE_WAY_PROBE_EVERY]).toBe(true);
    // Found the other way: the browser changed, and the way kept changes with it.
    way.found(picture(false), true, true);
    expect(localStorage.getItem(WAY_UP_KEY)).toBe('turned-over');
    expect(way.unfound).toBe(0);
  });

  it('counts afresh in a new world without forgetting the way', () => {
    const way = new PictureWay();
    way.look(picture(false));
    way.found(picture(false), false, true);
    way.restart();
    expect(way.looks).toBe(0);
    expect(way.unfound).toBe(0);
    expect(way.way.known).toBe(true);
  });
});
