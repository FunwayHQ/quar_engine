/**
 * The location module: the World Magnetic Model against NOAA's own test
 * values, places on the Earth, the Sun, the compass as each browser hands
 * it over, the fit of the session's world to the map, and `Geo` on a
 * made-up session walked through a made-up park with a GPS and a compass
 * that are a little wrong, as real ones are.
 */

import { Alignment } from '../../modules/geo/align';
import { axesOnEarth, CompassWeigher, headingOnEarth, phoneAxesFromScreen, yawInWorld, type PhoneAxes } from '../../modules/geo/compass';
import { bearingBetween, distanceBetween, LocalFrame, placeAlong, wrap180, type GeoPlace } from '../../modules/geo/earth';
import { Geo } from '../../modules/geo/Geo';
import { sunPosition } from '../../modules/geo/sun';
import type { GeoSession, Vec3 } from '../../modules/geo/types';
import { declination, magneticField } from '../../modules/geo/wmm';

const RAD = Math.PI / 180;

/** NOAA's test values for WMM2025 (WMM2025_TEST_VALUES.txt): year, km, lat, lon, X, Y, Z (nT), I, D (degrees). */
const NOAA = [
  [2025.0, 0.0, 80.0, 0.0, 6521.6, 145.9, 54791.5, 83.21, 1.28],
  [2025.0, 0.0, 0.0, 120.0, 39677.8, -109.6, -10580.2, -14.93, -0.16],
  [2025.0, 0.0, -80.0, 240.0, 6117.5, 15751.9, -52022.5, -72.00, 68.78],
  [2025.0, 100.0, 80.0, 0.0, 6216.0, 92.4, 52598.8, 83.26, 0.85],
  [2025.0, 100.0, 0.0, 120.0, 37688.6, -96.2, -10152.1, -15.08, -0.15],
  [2025.0, 100.0, -80.0, 240.0, 5907.6, 14780.3, -49540.7, -72.19, 68.21],
  [2027.5, 0.0, 80.0, 0.0, 6500.8, 294.5, 54869.4, 83.24, 2.59],
  [2027.5, 0.0, 0.0, 120.0, 39701.6, -167.4, -10381.8, -14.65, -0.24],
  [2027.5, 0.0, -80.0, 240.0, 6200.7, 15730.3, -51783.7, -71.92, 68.49],
  [2027.5, 100.0, 80.0, 0.0, 6196.7, 233.8, 52670.5, 83.29, 2.16],
  [2027.5, 100.0, 0.0, 120.0, 37711.5, -148.7, -9969.8, -14.81, -0.23],
  [2027.5, 100.0, -80.0, 240.0, 5984.0, 14760.1, -49317.7, -72.10, 67.93],
];

describe('the World Magnetic Model', () => {
  it('gives NOAA\'s own test values', () => {
    for (const [year, km, lat, lon, x, y, z, inclination, decl] of NOAA) {
      const field = magneticField(lat, lon, km * 1000, year);
      expect(Math.abs(field.x - x)).toBeLessThan(0.1);
      expect(Math.abs(field.y - y)).toBeLessThan(0.1);
      expect(Math.abs(field.z - z)).toBeLessThan(0.1);
      expect(Math.abs(field.declination - decl)).toBeLessThan(0.01);
      expect(Math.abs(field.inclination - inclination)).toBeLessThan(0.01);
    }
  });

  it('gives the declination at a place on a day', () => {
    // NOAA's own values at 80 N, 0 E: 1.28 at 2025.0, 2.59 at 2027.5.
    expect(declination(80, 0, new Date(Date.UTC(2025, 0, 1)))).toBeCloseTo(1.28, 1);
    expect(declination(80, 0, new Date(Date.UTC(2027, 6, 2, 12)))).toBeCloseTo(2.59, 1);
  });
});

describe('places on the Earth', () => {
  const london: GeoPlace = { latitude: 51.5074, longitude: -0.1278 };
  const paris: GeoPlace = { latitude: 48.8566, longitude: 2.3522 };

  it('gives the distance and the way between two cities', () => {
    expect(distanceBetween(london, paris) / 1000).toBeCloseTo(343.5, 0);
    expect(bearingBetween(london, paris)).toBeCloseTo(148.1, 0);
    expect(bearingBetween(paris, london)).toBeCloseTo(330.1, 0);
  });

  it('goes along a bearing and comes back', () => {
    const there = placeAlong(london, 72, 12345);
    expect(distanceBetween(london, there)).toBeCloseTo(12345, 0);
    expect(bearingBetween(london, there)).toBeCloseTo(72, 1);
  });

  it('lays places a few hundred metres off in metres east and north', () => {
    const frame = new LocalFrame(london);
    const there = placeAlong(london, 30, 400);
    const [east, north, up] = frame.toLocal(there);
    // placeAlong goes round a sphere, the frame by the ellipsoid: a few parts in a thousand apart.
    expect(Math.abs(east - 400 * Math.sin(30 * RAD))).toBeLessThan(1.5);
    expect(Math.abs(north - 400 * Math.cos(30 * RAD))).toBeLessThan(1.5);
    // The Earth curves away by a hundredth of a metre in 400 m.
    expect(Math.abs(up)).toBeLessThan(0.05);
    const back = frame.toPlace(east, north, up);
    expect(back.latitude).toBeCloseTo(there.latitude, 9);
    expect(back.longitude).toBeCloseTo(there.longitude, 9);
  });
});

describe('the Sun', () => {
  it('stands where NOAA\'s calculator puts it', () => {
    // Midsummer at Greenwich, a little after noon by the clock.
    const summer = sunPosition(51.4779, 0, new Date(Date.UTC(2026, 5, 21, 12, 2)));
    expect(summer.elevation).toBeCloseTo(90 - 51.4779 + 23.44, 0);
    expect(Math.abs(wrap180(summer.azimuth - 180))).toBeLessThan(1);
    // Six in the morning: low in the east-north-east.
    const morning = sunPosition(51.4779, 0, new Date(Date.UTC(2026, 5, 21, 5, 0)));
    expect(morning.azimuth).toBeGreaterThan(60);
    expect(morning.azimuth).toBeLessThan(80);
    expect(morning.elevation).toBeGreaterThan(5);
    expect(morning.elevation).toBeLessThan(12);
    // Midnight: below the horizon, to the north.
    const night = sunPosition(51.4779, 0, new Date(Date.UTC(2026, 11, 21, 0, 0)));
    expect(night.elevation).toBeLessThan(-50);
    expect(Math.abs(wrap180(night.azimuth))).toBeLessThan(5);
  });
});

/** A phone held upright (or tilted down by `pitch`), its back at a yaw in the session's world. */
function axesAt(yaw: number, pitch = 0, turning = 0): PhoneAxes {
  const y = yaw * RAD;
  const p = pitch * RAD;
  const level: Vec3 = [Math.sin(y), 0, -Math.cos(y)];
  const back: Vec3 = [level[0] * Math.cos(p), -Math.sin(p), level[2] * Math.cos(p)];
  const top: Vec3 = [level[0] * Math.sin(p), Math.cos(p), level[2] * Math.sin(p)];
  const right: Vec3 = [Math.cos(y), 0, Math.sin(y)];
  return { back, top, right, turning };
}

/** The same phone turned about its own back by `roll` degrees. */
function rolled(axes: PhoneAxes, roll: number): PhoneAxes {
  const c = Math.cos(roll * RAD);
  const s = Math.sin(roll * RAD);
  const top = axes.top.map((v, i) => v * c + axes.right[i] * s) as Vec3;
  const right = axes.right.map((v, i) => v * c - axes.top[i] * s) as Vec3;
  return { ...axes, top, right };
}

describe('the compass', () => {
  it('reads Chrome\'s absolute orientation', () => {
    // Upright, alpha 0: the back looks north; alpha 90 turns it to the west.
    expect(headingOnEarth(axesOnEarth(0, 90, 0).back)).toBeCloseTo(0, 6);
    expect(headingOnEarth(axesOnEarth(90, 90, 0).back)).toBeCloseTo(270, 6);
    // Flat on a table, alpha 0: the top points north.
    expect(headingOnEarth(axesOnEarth(0, 0, 0).top)).toBeCloseTo(0, 6);
    expect(headingOnEarth(axesOnEarth(-30, 0, 0).top)).toBeCloseTo(30, 6);
  });

  it('turns the screen\'s axes into the phone\'s', () => {
    const up: Vec3 = [0, 1, 0];
    const right: Vec3 = [1, 0, 0];
    // Turned to landscape (90): the phone's top is to the screen's left.
    const turned = phoneAxesFromScreen(up, right, 90);
    expect(turned.top[0]).toBeCloseTo(-1, 6);
    expect(turned.right[1]).toBeCloseTo(1, 6);
  });

  it('finds how the world is turned from absolute readings while the phone turns', () => {
    const heading = 40;
    const weigher = new CompassWeigher();
    for (let i = 0; i < 60; i += 1) {
      const yaw = i * 6;
      // The heading of the back on the Earth is the world's heading plus its yaw in the world.
      const alpha = -(heading + yaw);
      weigher.add({ kind: 'absolute', time: i * 50, alpha, beta: 90, gamma: 0 }, axesAt(yaw));
    }
    const estimate = weigher.estimate();
    expect(estimate).not.toBeNull();
    expect(Math.abs(wrap180(estimate!.offset - heading))).toBeLessThan(0.01);
    expect(estimate!.source).toBe('absolute');
  });

  it('reads Safari\'s heading as the back\'s while the phone is held up', () => {
    const heading = 300;
    const weigher = new CompassWeigher();
    for (let i = 0; i < 80; i += 1) {
      const yaw = i * 4.5;
      const pitch = 10 + 10 * Math.sin(i / 7);
      const back = axesAt(yaw, pitch);
      weigher.add({ kind: 'webkit', time: i * 50, heading: (heading + yawInWorld(back.back)) % 360, accuracy: 10 }, back);
    }
    const estimate = weigher.estimate()!;
    expect(Math.abs(wrap180(estimate.offset - heading))).toBeLessThan(0.01);
    expect(estimate.reading).toBe('back');
  });

  it('reads Safari\'s heading as the top\'s where that is what agrees', () => {
    const heading = 120;
    const weigher = new CompassWeigher();
    for (let i = 0; i < 120; i += 1) {
      const yaw = i * 3;
      // Looking down a little, and turned between upright and on its side as it goes.
      const axes = rolled(axesAt(yaw, 30), 45 + 45 * Math.sin(i / 9));
      weigher.add({ kind: 'webkit', time: i * 50, heading: (heading + yawInWorld(axes.top) + 360) % 360, accuracy: 10 }, axes);
    }
    const estimate = weigher.estimate()!;
    expect(Math.abs(wrap180(estimate.offset - heading))).toBeLessThan(0.5);
    expect(estimate.reading).toBe('top');
  });

  it('says nothing from a handful of readings, and widens with scattered ones', () => {
    const weigher = new CompassWeigher();
    for (let i = 0; i < 3; i += 1) weigher.add({ kind: 'webkit', time: i * 50, heading: 10, accuracy: 10 }, axesAt(0));
    expect(weigher.estimate()).toBeNull();
    let seed = 7;
    const noise = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647 - 0.5) * 2;
    };
    for (let i = 3; i < 200; i += 1) weigher.add({ kind: 'webkit', time: i * 50, heading: (10 + 20 * noise() + 360) % 360, accuracy: 10 }, axesAt(0));
    const estimate = weigher.estimate()!;
    expect(Math.abs(wrap180(estimate.offset - 10))).toBeLessThan(5);
    expect(estimate.spread).toBeGreaterThan(5);
  });
});

/** A made-up park: the session's world laid on the map at `heading`, its origin at `origin`, `scale` metres to a unit. */
function park(origin: GeoPlace, heading: number, scale = 1) {
  const frame = new LocalFrame(origin);
  const phi = heading * RAD;
  return {
    placeOf(x: number, z: number): GeoPlace {
      const y = -z;
      const east = scale * (x * Math.cos(phi) + y * Math.sin(phi));
      const north = scale * (-x * Math.sin(phi) + y * Math.cos(phi));
      const place = frame.toPlace(east, north);
      return { latitude: place.latitude, longitude: place.longitude };
    },
  };
}

function noisy(seed: number) {
  let s = seed;
  const uniform = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  return () => Math.sqrt(-2 * Math.log(Math.max(uniform(), 1e-12))) * Math.cos(2 * Math.PI * uniform());
}

/** A walk in the session's world: a straight 30 m, a turn, 20 m more. */
function walk(t: number): [number, number] {
  if (t < 30) return [0, -t];
  const along = Math.min(t - 30, 20);
  return [along, -30];
}

describe('laying the world on the map', () => {
  const origin: GeoPlace = { latitude: 51.4779, longitude: -0.0015 };

  it('takes the heading from the compass and the place from a fix', () => {
    const truth = park(origin, 40);
    const align = new Alignment();
    align.setCompass(40, 5);
    align.setScaleSpread(0.01);
    align.addFix({ time: 0, place: truth.placeOf(0, 0), accuracy: 6, x: 0, z: 0 });
    const lie = align.solve(0)!;
    expect(lie.heading).toBeCloseTo(40, 3);
    expect(lie.from).toBe('compass');
    const [x, z] = align.toWorld(...(align.frame!.toLocal(truth.placeOf(3, -8)).slice(0, 2) as [number, number]));
    expect(x).toBeCloseTo(3, 1);
    expect(z).toBeCloseTo(-8, 1);
  });

  it('finds north from a walk alone, as well as GPS allows', () => {
    const heading = 230;
    const truth = park(origin, heading);
    const align = new Alignment();
    align.setScaleSpread(0.01);
    const gauss = noisy(3);
    for (let t = 0; t <= 50; t += 1) {
      const [x, z] = walk(t);
      const place = truth.placeOf(x + 3 * gauss(), z + 3 * gauss());
      align.addFix({ time: t * 1000, place, accuracy: 6, x, z });
    }
    const lie = align.solve(50000)!;
    expect(Math.abs(wrap180(lie.heading - heading))).toBeLessThan(5);
    expect(lie.from).toBe('walk');
    expect(lie.headingSpread!).toBeLessThan(8);
    expect(lie.walked).toBeGreaterThan(10);
  });

  it('leaves out a compass the walk plainly contradicts', () => {
    const heading = 75;
    const truth = park(origin, heading);
    const align = new Alignment();
    align.setScaleSpread(0.01);
    // A car parked beside the phone: the compass 35 degrees out, and sure of itself.
    align.setCompass(heading + 35, 5);
    const gauss = noisy(11);
    for (let t = 0; t <= 50; t += 1) {
      const [x, z] = walk(t);
      align.addFix({ time: t * 1000, place: truth.placeOf(x + 2.5 * gauss(), z + 2.5 * gauss()), accuracy: 5, x, z });
    }
    const lie = align.solve(50000)!;
    expect(lie.compassOverruled).toBe(true);
    expect(Math.abs(wrap180(lie.heading - heading))).toBeLessThan(6);
  });

  it('keeps a compass the walk agrees with, and is surer for both', () => {
    const heading = 75;
    const truth = park(origin, heading);
    const align = new Alignment();
    align.setScaleSpread(0.01);
    align.setCompass(heading + 4, 8);
    const gauss = noisy(5);
    for (let t = 0; t <= 50; t += 1) {
      const [x, z] = walk(t);
      align.addFix({ time: t * 1000, place: truth.placeOf(x + 2.5 * gauss(), z + 2.5 * gauss()), accuracy: 5, x, z });
    }
    const lie = align.solve(50000)!;
    expect(lie.compassOverruled).toBe(false);
    expect(lie.from).toBe('both');
    expect(Math.abs(wrap180(lie.heading - heading))).toBeLessThan(4);
  });

  it('measures the world\'s size where the session does not know it, and follows it when it grows', () => {
    const heading = 10;
    // The engine's own units: a unit is 0.8 m.
    const truth = park(origin, heading, 0.8);
    const align = new Alignment();
    align.setCompass(heading, 5);
    align.setScaleSpread(0.7);
    const gauss = noisy(17);
    for (let t = 0; t <= 50; t += 1) {
      const [x, z] = walk(t);
      align.addFix({ time: t * 1000, place: truth.placeOf(x + 2 * gauss() / 0.8, z + 2 * gauss() / 0.8), accuracy: 4, x, z });
    }
    expect(align.solve(50000)!.scale).toBeCloseTo(0.8, 1);
    // The engine measures metres: everything 0.8 times as large in its units.
    align.rescale(0.8);
    expect(align.solve(50000)!.scale).toBeCloseTo(1, 1);
  });
});

/** A session walked along a path, its lines of sight from a phone held upright. */
class WalkedSession implements GeoSession {
  backend = 'engine';
  running = true;
  levelled = true;
  units: 'metres' | 'assumed' = 'metres';
  scaleFrom: 'metres' | 'height' | 'scene' = 'metres';
  phoneHeight: number | null = null;
  turnRate: number | null = 0;
  floor: { centre: Vec3 } | null = null;
  position: Vec3 = [0, 0, 0];
  yaw = 0;
  private frames = new Set<(frame: { tracked: boolean }) => void>();
  private resets = new Set<() => void>();
  private rescales = new Set<(factor: number) => void>();

  onFrame(callback: (frame: { tracked: boolean }) => void) {
    this.frames.add(callback);
    return () => this.frames.delete(callback);
  }
  onReset(callback: () => void) {
    this.resets.add(callback);
    return () => this.resets.delete(callback);
  }
  onRescale(callback: (factor: number) => void) {
    this.rescales.add(callback);
    return () => this.rescales.delete(callback);
  }
  onEnd() {
    return () => undefined;
  }
  tracking = 'tracking';
  private errors = new Set<(err: unknown) => void>();
  onError(callback: (err: unknown) => void) {
    this.errors.add(callback);
    return () => this.errors.delete(callback);
  }
  fail(err: unknown) {
    for (const callback of this.errors) callback(err);
  }
  frame() {
    for (const callback of this.frames) callback({ tracked: true });
  }
  lineOfSight(x: number, y: number) {
    const axes = axesAt(this.yaw);
    // Thirty degrees from the middle to the edge, either way.
    const across = (x - 0.5) * 2 * Math.tan(30 * RAD);
    const up = (0.5 - y) * 2 * Math.tan(30 * RAD);
    const way: Vec3 = [
      axes.back[0] + across * axes.right[0] + up * axes.top[0],
      axes.back[1] + across * axes.right[1] + up * axes.top[1],
      axes.back[2] + across * axes.right[2] + up * axes.top[2],
    ];
    const length = Math.hypot(...way);
    return { origin: [...this.position] as Vec3, direction: way.map((v) => v / length) as Vec3 };
  }
}

describe('Geo', () => {
  const origin: GeoPlace = { latitude: 51.4779, longitude: -0.0015 };
  let clock = 1000;
  let watcher: PositionCallback | null = null;

  beforeEach(() => {
    clock = 1000;
    watcher = null;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition(success: PositionCallback) {
          watcher = success;
          return 1;
        },
        clearWatch() {
          watcher = null;
        },
      },
    });
    (window as unknown as { ondeviceorientationabsolute: null }).ondeviceorientationabsolute = null;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function fix(place: GeoPlace, accuracy: number) {
    watcher?.({
      coords: { latitude: place.latitude, longitude: place.longitude, accuracy } as GeolocationCoordinates,
      timestamp: (performance.timeOrigin || 0) + clock,
    } as GeolocationPosition);
  }

  function compass(alpha: number) {
    const event = new Event('deviceorientationabsolute');
    Object.assign(event, { alpha, beta: 90, gamma: 0 });
    window.dispatchEvent(event);
  }

  it('lays the session on the map from a compass and GPS, and keeps a thing at a place', async () => {
    const heading = 65;
    const truth = park(origin, heading);
    const session = new WalkedSession();
    const geo = await Geo.create({ session, ease: 0 });
    geo.start();
    expect(geo.state).toBe('asking');
    const decl = declination(origin.latitude, origin.longitude);
    const flag = { position: { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } }, visible: true };
    // Twelve metres north of where the walk begins.
    const flagPlace = placeAlong(truth.placeOf(0, 0), 0, 12);
    geo.place(flag, { ...flagPlace, above: 1 });
    expect(flag.visible).toBe(false);
    const gauss = noisy(23);
    for (let i = 0; i <= 600; i += 1) {
      clock = 1000 + i * 50;
      session.yaw = (i * 1.5) % 360;
      const t = i / 20;
      const [x, z] = walk(t * 1.2);
      session.position = [x, 0, z];
      // The compass says the magnetic heading of the back, a little noisily.
      compass(-(heading + session.yaw - decl + gauss()));
      if (i % 20 === 0) fix(truth.placeOf(x + 2 * gauss(), z + 2 * gauss()), 5);
      session.frame();
    }
    expect(geo.state).toBe('ready');
    expect(Math.abs(wrap180(geo.details.declination! - decl))).toBeLessThan(1e-3);
    const north = geo.north!;
    expect(Math.abs(wrap180(Math.atan2(north[0], -north[2]) / RAD + heading))).toBeLessThan(3);
    expect(Math.abs(wrap180(geo.heading! - (heading + session.yaw)))).toBeLessThan(3);
    // Where the walk began, in the world: within a few metres of the origin.
    const there = geo.toWorld(truth.placeOf(0, 0))!;
    expect(Math.hypot(there[0], there[2])).toBeLessThan(3);
    // The flag: twelve metres north of it, a metre above the ground.
    const trueFlag: Vec3 = [-12 * Math.sin(heading * RAD), 0, -12 * Math.cos(heading * RAD)];
    expect(flag.visible).toBe(true);
    expect(Math.hypot(flag.position.x - trueFlag[0], flag.position.z - trueFlag[2])).toBeLessThan(3.5);
    // The ground 1.4 m below where the phone is held, a metre lower in the fit's units.
    expect(flag.position.y).toBeCloseTo(-0.4 / geo.metresPerUnit, 6);
    // And the way to it, far off: Paris.
    const paris = { latitude: 48.8566, longitude: 2.3522 };
    const way = geo.directionTo(paris)!;
    const wayHeading = (Math.atan2(way[0], -way[2]) / RAD + heading + 360) % 360;
    expect(Math.abs(wrap180(wayHeading - bearingBetween(geo.here!, paris)))).toBeLessThan(3.5);
    expect(geo.details.compass).toBe('absolute');
    geo.close();
  });

  it('stands in for the GPS and compass in the made-up room', async () => {
    const session = new WalkedSession();
    session.backend = 'preview';
    const geo = await Geo.create({ session, standIn: { ...origin, heading: 90 } });
    geo.start();
    session.frame();
    expect(geo.state).toBe('ready');
    expect(geo.headingFrom).toBe('stand-in');
    // The world's -Z points east: north is to its left.
    expect(geo.north![0]).toBeCloseTo(-1, 6);
    const east = geo.toWorld(placeAlong(origin, 90, 5))!;
    expect(east[0]).toBeCloseTo(0, 1);
    expect(east[2]).toBeCloseTo(-5, 1);
    const place = geo.toPlace([0, 0, -5])!;
    expect(distanceBetween(place, placeAlong(origin, 90, 5))).toBeLessThan(0.05);
    geo.close();
  });

  it('is refused, and says so', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition(_success: PositionCallback, failure: PositionErrorCallback) {
          failure({ code: 1, message: 'User denied Geolocation' } as GeolocationPositionError);
          return 1;
        },
        clearWatch() {},
      },
    });
    const geo = await Geo.create({ session: new WalkedSession() });
    geo.start();
    expect(geo.state).toBe('refused');
    expect(geo.details.error).toBe('User denied Geolocation');
    expect(geo.toWorld(origin)).toBeNull();
  });

  it('stops asking where the phone is when the session stops on an error', async () => {
    const session = new WalkedSession();
    const geo = await Geo.create({ session });
    geo.start();
    expect(watcher).not.toBeNull();
    session.fail(new Error('The camera was taken away'));
    expect(watcher).toBeNull();
    expect(geo.state).toBe('off');
  });

  it('goes on waiting where the browser runs out of time before the first fix', async () => {
    let tell: PositionErrorCallback = () => undefined;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition(_success: PositionCallback, failure: PositionErrorCallback) {
          tell = failure;
          return 1;
        },
        clearWatch() {},
      },
    });
    const geo = await Geo.create({ session: new WalkedSession() });
    geo.start();
    expect(geo.state).toBe('asking');
    tell({ code: 3, message: 'Timeout expired' } as GeolocationPositionError);
    expect(geo.state).toBe('waiting');
  });

  it('hears nothing against a pose that is only the last one known', async () => {
    const session = new WalkedSession();
    const geo = await Geo.create({ session });
    geo.start();
    const decl = declination(origin.latitude, origin.longitude);
    for (let i = 0; i < 100; i += 1) {
      clock = 1000 + i * 50;
      compass(-session.yaw + decl);
      if (i % 20 === 0) fix(park(origin, 0).placeOf(0, 0), 5);
      session.frame();
    }
    const before = geo.details;
    // Lost, the phone goes on turning while the view stands as it was.
    session.tracking = 'lost';
    for (let i = 100; i < 200; i += 1) {
      clock = 1000 + i * 50;
      compass(-(i - 100) + decl);
      session.frame();
    }
    expect(geo.details.compassReadings).toBeLessThanOrEqual(before.compassReadings);
    expect(Math.abs(wrap180(Math.atan2(geo.north![0], -geo.north![2]) / RAD))).toBeLessThan(2);
  });

  it('forgets what it measured when the world starts afresh', async () => {
    const truth = park(origin, 0);
    const session = new WalkedSession();
    const geo = await Geo.create({ session });
    geo.start();
    for (let i = 0; i < 100; i += 1) {
      clock = 1000 + i * 50;
      compass(-session.yaw + declination(origin.latitude, origin.longitude));
      if (i % 20 === 0) fix(truth.placeOf(0, 0), 5);
      session.frame();
    }
    expect(geo.state).toBe('ready');
    session.levelled = false;
    session.frame();
    session.levelled = true;
    session.frame();
    expect(geo.state).toBe('waiting');
  });

  it('carries the last fix into a world begun afresh, for a phone held still that is told where it is once', async () => {
    const truth = park(origin, 0);
    const session = new WalkedSession();
    const geo = await Geo.create({ session });
    geo.start();
    fix(truth.placeOf(0, 0), 5);
    for (let i = 0; i < 60; i += 1) {
      clock = 1000 + i * 50;
      compass(-session.yaw + declination(origin.latitude, origin.longitude));
      session.frame();
    }
    expect(geo.state).toBe('ready');
    // Levelled: the world turned under it, and no fix comes again.
    session.levelled = false;
    session.frame();
    session.levelled = true;
    for (let i = 60; i < 120; i += 1) {
      clock = 1000 + i * 50;
      compass(-session.yaw + declination(origin.latitude, origin.longitude));
      session.frame();
    }
    expect(geo.state).toBe('ready');
    expect(geo.details.fixesKept).toBe(1);
    expect(geo.details.fixes).toBe(1);
    const here = geo.here!;
    expect(Math.abs(here.latitude - origin.latitude) * 111_250).toBeLessThan(1);
    // Begun again by the page: nothing carried over from before.
    geo.start();
    expect(geo.details.fixesKept).toBe(0);
    for (let i = 120; i < 180; i += 1) {
      clock = 1000 + i * 50;
      compass(-session.yaw + declination(origin.latitude, origin.longitude));
      session.frame();
    }
    expect(geo.state).toBe('asking');
    geo.close();
  });
});
