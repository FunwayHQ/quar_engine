/**
 * Places on the map in the AR session's world.
 *
 * The session tracks the phone in a world of its own: its origin where the
 * phone was at the start, -Z the way it faced then. To stand something at a
 * place given by latitude and longitude, that world has to be laid on the
 * map: which way north is in it, and where on the Earth its origin is. The
 * phone says both, roughly: its compass (magnetic north, put right to true
 * north with the World Magnetic Model) and its GPS (a few metres out at
 * best out of doors, tens of metres indoors). `Geo` lays the session's
 * world on the map with both, and with the walk the session tracks, which
 * says how the phone moved between two fixes far better than GPS can; the
 * more the phone has walked, the better north is known (see `Alignment`).
 *
 * What it gives: where the camera is (`here`), which way north is
 * (`north`, `northTurn`), any place nearby in the world (`toWorld`), any
 * place in the world on the map (`toPlace`), the way and distance to a
 * place far off (`directionTo`, `bearingTo`, `distanceTo`), and things kept
 * at places (`place`), moved smoothly as the fit gets better.
 *
 * Made before the tap, like the session; `start()` from the tap, beside
 * the session's own `start()` (the browser asks the person whether the page
 * may know where they are).
 */

import { Alignment, type Lie } from './align';
import { CompassWeigher, phoneAxesFromScreen, yawInWorld, type CompassReading, type PhoneAxes } from './compass';
import { bearingBetween, distanceBetween, wrap360, type GeoPlace } from './earth';
import { declination } from './wmm';
import type {
  GeoDetails, GeoHeadingFrom, GeoHere, GeoOptions, GeoPlacing, GeoSession, GeoStandIn, GeoState, Quat, Vec3,
} from './types';

const RAD = Math.PI / 180;

/** The fit is worked out again this often (ms). */
const SOLVE_EVERY_MS = 250;
/** Poses kept to pair readings with, ms. */
const HISTORY_MS = 12000;
/** A compass reading further than this from any pose (ms) is let go. */
const PAIRED_WITHIN_MS = 250;
/**
 * How long a GPS fix waits for the tracking's first pose. A phone held still
 * may hear one fix only (Safari's GPS says nothing more until it moves), and
 * the engine's first pose can come seconds after it.
 */
const FIX_WAITS_MS = 10000;
/** How long the last fix is carried into a world begun afresh, and how much less sure it is for each second since (metres). */
const CARRIED_FOR_S = 30;
const CARRIED_SPEED = 0.5;
/** Fixes less accurate than this (metres, as the browser says) are let go: a place from the mobile network alone. */
export const WORST_FIX_M = 100;
/** The phone is taken to be held this high above the ground where no floor is known (metres). */
export const ASSUMED_PHONE_HEIGHT = 1.4;
/** Beyond this distance (metres), the way to a place is the great circle's, not the local map's. */
const LOCAL_REACH_M = 5000;

interface Pose extends PhoneAxes {
  time: number;
  position: Vec3;
}

interface Fix {
  time: number;
  place: GeoPlace;
  accuracy: number;
}

/** What a placed thing must have: a position, and perhaps a visibility. */
export interface GeoThing {
  position: { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown };
  visible?: boolean;
}

export interface GeoPlaceOptions extends GeoPlace {
  /** How high above the ground, in metres (0 unless given). */
  above?: number;
  /** Hidden while where it goes is not known (the default), or left where it is. */
  whenUnknown?: 'hide' | 'stay';
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function unit(v: Vec3): Vec3 | null {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 1e-9 ? [v[0] / length, v[1] / length, v[2] / length] : null;
}

function screenAngle(): number {
  if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  const legacy = typeof window !== 'undefined' ? (window as unknown as { orientation?: number }).orientation : undefined;
  return typeof legacy === 'number' ? legacy : 0;
}

/** A browser's event time (ms since the page's time origin), or now where it is not one. */
function eventTime(stamp: number): number {
  const now = performance.now();
  return Number.isFinite(stamp) && stamp > 0 && Math.abs(stamp - now) < 60000 ? stamp : now;
}

class Placing implements GeoPlacing {
  place: GeoPlace;
  above: number;
  current: Vec3 | null = null;

  constructor(
    private readonly geo: Geo,
    readonly thing: GeoThing,
    options: GeoPlaceOptions,
    private readonly hide: boolean,
  ) {
    this.place = { latitude: options.latitude, longitude: options.longitude };
    this.above = options.above ?? 0;
  }

  moveTo(place: GeoPlace, above = this.above): void {
    this.place = { latitude: place.latitude, longitude: place.longitude };
    this.above = above;
  }

  remove(): void {
    this.geo.unplace(this);
  }

  update(dt: number, ease: number): void {
    const target = this.geo.toWorld(this.place, { above: this.above });
    if (!target) {
      if (this.hide && 'visible' in this.thing) this.thing.visible = false;
      return;
    }
    if (this.hide && 'visible' in this.thing) this.thing.visible = true;
    if (!this.current || ease <= 0) this.current = target;
    else {
      const k = 1 - Math.exp(-Math.max(0, dt) / ease);
      this.current = [
        this.current[0] + (target[0] - this.current[0]) * k,
        this.current[1] + (target[1] - this.current[1]) * k,
        this.current[2] + (target[2] - this.current[2]) * k,
      ];
    }
    this.thing.position.set(this.current[0], this.current[1], this.current[2]);
  }
}

export class Geo {
  private readonly session: GeoSession;
  private readonly standIn: GeoStandIn | null;
  private readonly ease: number;
  private readonly weigher = new CompassWeigher();
  private readonly alignment = new Alignment();
  private history: Pose[] = [];
  private compassQueue: CompassReading[] = [];
  private fixQueue: Fix[] = [];
  /** The last fix heard, carried over when the world is forgotten. */
  private lastFix: Fix | null = null;
  private placings = new Set<Placing>();
  private listeners = new Set<() => void>();
  private stops: (() => void)[] = [];
  private watchId: number | null = null;
  private status: GeoState = 'off';
  private declinationDeg: number | null = null;
  private lastSolve = 0;
  private lastFrame = 0;
  private levelledBefore = false;
  private standingIn = false;
  private fixesHeard = 0;
  private lastAccuracy: number | null = null;
  private lastError: string | null = null;
  private solved: Lie | null = null;

  constructor(options: GeoOptions) {
    this.session = options.session;
    this.standIn = options.standIn ?? null;
    this.ease = options.ease ?? 0.6;
    this.stops.push(
      this.session.onFrame(() => this.frame()),
      this.session.onReset(() => this.forget()),
      this.session.onRescale((factor) => this.rescaled(factor)),
      this.session.onEnd(() => this.stop()),
    );
    // A session that stops on an error does not say it has ended.
    if (this.session.onError) this.stops.push(this.session.onError(() => this.stop()));
  }

  /** Made before the tap, as the session is. */
  static create(options: GeoOptions): Promise<Geo> {
    return Promise.resolve(new Geo(options));
  }

  /**
   * Begin: from the tap that starts the session, after `session.start()` is
   * called (not awaited). The browser asks the person whether the page may
   * know where they are; the compass comes with the motion sensors the
   * session has asked for. In the desktop preview a stand-in, if given,
   * takes the place of both.
   */
  start(): void {
    this.stop();
    this.lastFix = null;
    this.forget();
    this.lastError = null;
    const standIn = this.standIn && (this.standIn.always || this.session.backend === 'preview' || this.session.backend === 'vr');
    this.standingIn = !!standIn;
    if (this.standingIn) {
      this.setState('waiting');
      return;
    }
    this.listen();
    const geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geolocation) {
      this.lastError = 'This browser cannot say where it is.';
      this.setState('unavailable');
      return;
    }
    this.setState('asking');
    this.watchId = geolocation.watchPosition(
      (position) => this.heard(position),
      (error) => this.failed(error),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
  }

  /** Stop listening to the GPS and the compass (the session's end does this too). */
  stop(): void {
    if (this.watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    for (const stop of this.listening) stop();
    this.listening = [];
    if (this.status !== 'refused' && this.status !== 'unavailable') this.setState('off');
  }

  /** Stop for good, and let the session go. */
  close(): void {
    this.stop();
    for (const stop of this.stops) stop();
    this.stops = [];
    this.placings.clear();
    this.listeners.clear();
  }

  /** How far it has got. */
  get state(): GeoState {
    return this.status;
  }

  /** Fixes worse than this, in metres, are heard and left out: a place so roughly known puts nothing. */
  readonly worstAccuracy = WORST_FIX_M;

  /** Whether places can be put in the world: where it lies on the map, and north, are known. */
  get ready(): boolean {
    return this.status === 'ready';
  }

  /** Call `callback` whenever what is known changes (a few times a second at most). Returns a function that stops the calls. */
  onChange(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  /** Where the camera is on the map, and how far that may be out. */
  get here(): GeoHere | null {
    const pose = this.history[this.history.length - 1];
    if (!pose || !this.ready) return null;
    const place = this.toPlace(pose.position);
    if (!place) return null;
    return { ...place, accuracy: this.placeSpread ?? 0 };
  }

  /** Which way north is in the session's world: a level unit vector, or null while not known. */
  get north(): Vec3 | null {
    if (!this.knowsNorth) return null;
    const phi = this.headingOfWorld * RAD;
    return [-Math.sin(phi), 0, -Math.cos(phi)];
  }

  /** Degrees clockwise from true north that the session's -Z points (where the phone faced at the start), or null while not known. */
  get worldHeading(): number | null {
    return this.knowsNorth ? wrap360(this.headingOfWorld) : null;
  }

  /** A level unit vector in the session's world for a compass bearing (degrees clockwise from true north), or null while north is not known. */
  directionOf(bearing: number): Vec3 | null {
    if (!this.knowsNorth) return null;
    const yaw = (bearing - this.headingOfWorld) * RAD;
    return [Math.sin(yaw), 0, -Math.cos(yaw)];
  }

  /** The compass bearing (degrees clockwise from true north) of a direction in the session's world, or null while north is not known. */
  bearingOf(direction: Vec3 | { x: number; z: number }): number | null {
    if (!this.knowsNorth) return null;
    const [x, z] = Array.isArray(direction) ? [direction[0], direction[2]] : [direction.x, direction.z];
    if (!(Math.hypot(x, z) > 1e-9)) return null;
    return wrap360(this.headingOfWorld + yawInWorld([x, 0, z]));
  }

  /** A turn about up that points a thing's -Z to true north (`object.quaternion.fromArray(geo.northTurn)`). */
  get northTurn(): Quat | null {
    if (!this.knowsNorth) return null;
    const half = (this.headingOfWorld * RAD) / 2;
    return [0, Math.sin(half), 0, Math.cos(half)];
  }

  /** Degrees clockwise from true north that the camera looks, or null while not known. */
  get heading(): number | null {
    const pose = this.history[this.history.length - 1];
    if (!pose || !this.knowsNorth) return null;
    return wrap360(this.headingOfWorld + yawInWorld(pose.back));
  }

  /** How far north may be out, in degrees. */
  get headingSpread(): number | null {
    if (this.standingIn) return 0;
    return this.solved?.headingSpread ?? null;
  }

  /** How far a place in the world may be out on the map, in metres. */
  get placeSpread(): number | null {
    if (this.standingIn) return 0;
    return this.solved?.placeSpread ?? null;
  }

  /** What says which way north is. */
  get headingFrom(): GeoHeadingFrom {
    if (this.standingIn) return 'stand-in';
    return this.solved?.from ?? 'none';
  }

  /** Metres in one unit of the session's world, as the fit has it (1 in the made-up room and on the browser's AR). */
  get metresPerUnit(): number {
    return this.solved?.scale ?? 1;
  }

  /** A place nearby in the session's world, `above` metres over the ground there; null while not ready. */
  toWorld(place: GeoPlace, { above = 0 }: { above?: number } = {}): Vec3 | null {
    const frame = this.alignment.frame;
    if (!this.ready || !frame) return null;
    const [east, north] = frame.toLocal(place);
    const [x, z] = this.alignment.toWorld(east, north);
    return [x, this.ground() + above / this.metresPerUnit, z];
  }

  /** A place in the session's world on the map; null while not ready. */
  toPlace(position: Vec3 | { x: number; y: number; z: number }): GeoPlace | null {
    const frame = this.alignment.frame;
    if (!this.ready || !frame) return null;
    const [x, , z] = Array.isArray(position) ? position : [position.x, position.y, position.z];
    const [east, north] = this.alignment.toMap(x, z);
    const place = frame.toPlace(east, north);
    return { latitude: place.latitude, longitude: place.longitude };
  }

  /** How far a place is from the camera, along the ground, in metres. */
  distanceTo(place: GeoPlace): number | null {
    const here = this.here;
    return here ? distanceBetween(here, place) : null;
  }

  /** The way to set off for a place: degrees clockwise from true north. */
  bearingTo(place: GeoPlace): number | null {
    const here = this.here;
    return here ? bearingBetween(here, place) : null;
  }

  /**
   * The way to a place from the camera, across the floor: a level unit
   * vector in the session's world (the shortest way round the Earth for a
   * place far off), or null while not ready.
   */
  directionTo(place: GeoPlace): Vec3 | null {
    const here = this.here;
    const pose = this.history[this.history.length - 1];
    if (!here || !pose) return null;
    if (distanceBetween(here, place) < LOCAL_REACH_M) {
      const there = this.toWorld(place);
      if (there) {
        const way = unit([there[0] - pose.position[0], 0, there[2] - pose.position[2]]);
        if (way) return way;
      }
    }
    return this.directionOf(bearingBetween(here, place));
  }

  /**
   * Keep a thing at a place: moved there each frame as the fit gets better
   * (eased, so that it glides rather than jumps), hidden while the place is
   * not known unless asked otherwise. Not for something put down in the
   * session (hold that with the session, and note its place with
   * `toPlace`): the session keeps that against the room better than the map
   * can.
   */
  place(thing: GeoThing, options: GeoPlaceOptions): GeoPlacing {
    const placing = new Placing(this, thing, options, (options.whenUnknown ?? 'hide') === 'hide');
    this.placings.add(placing);
    placing.update(0, 0);
    return placing;
  }

  /** @internal */
  unplace(placing: GeoPlacing): void {
    this.placings.delete(placing as Placing);
  }

  /** What it is doing, for a readout. */
  get details(): GeoDetails {
    const compass = this.weigher.estimate();
    const lie = this.solved;
    return {
      state: this.status,
      compass: compass?.source ?? null,
      compassReading: compass ? compass.reading : null,
      compassSpread: compass?.spread ?? null,
      compassReadings: compass?.readings ?? 0,
      declination: this.declinationDeg,
      fixes: this.fixesHeard,
      fixesKept: this.alignment.fixes,
      lastAccuracy: this.lastAccuracy,
      headingFrom: this.headingFrom,
      headingSpread: this.headingSpread,
      placeSpread: this.placeSpread,
      compassOverruled: lie?.compassOverruled ?? false,
      walked: lie?.walked ?? 0,
      metresPerUnit: this.metresPerUnit,
      error: this.lastError,
    };
  }

  // -- Inside -----------------------------------------------------------------

  private listening: (() => void)[] = [];

  private get knowsNorth(): boolean {
    if (this.standingIn) return this.status === 'ready';
    const lie = this.solved;
    return !!lie && lie.from !== 'none' && lie.headingSpread !== null && this.declinationDeg !== null;
  }

  /** The heading of the world's -Z: degrees from true north. */
  private get headingOfWorld(): number {
    return this.solved?.heading ?? 0;
  }

  private listen(): void {
    if (typeof window === 'undefined') return;
    const hasAbsolute = 'ondeviceorientationabsolute' in window;
    const absolute = (event: Event) => {
      const e = event as DeviceOrientationEvent;
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      this.queue({ kind: 'absolute', time: eventTime(e.timeStamp), alpha: e.alpha, beta: e.beta, gamma: e.gamma });
    };
    const orientation = (event: Event) => {
      const e = event as DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };
      if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading) && e.webkitCompassHeading >= 0) {
        const accuracy = typeof e.webkitCompassAccuracy === 'number' && e.webkitCompassAccuracy >= 0 ? e.webkitCompassAccuracy : null;
        this.queue({ kind: 'webkit', time: eventTime(e.timeStamp), heading: e.webkitCompassHeading, accuracy });
      } else if (!hasAbsolute && e.absolute) absolute(event);
    };
    if (hasAbsolute) {
      window.addEventListener('deviceorientationabsolute', absolute);
      this.listening.push(() => window.removeEventListener('deviceorientationabsolute', absolute));
    }
    window.addEventListener('deviceorientation', orientation);
    this.listening.push(() => window.removeEventListener('deviceorientation', orientation));
  }

  private queue(reading: CompassReading): void {
    this.compassQueue.push(reading);
    // Frames stop while the page is hidden; readings may not.
    if (this.compassQueue.length > 600) this.compassQueue.splice(0, this.compassQueue.length - 600);
  }

  private heard(position: GeolocationPosition): void {
    const { latitude, longitude, accuracy } = position.coords;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    this.fixesHeard += 1;
    this.lastAccuracy = Number.isFinite(accuracy) ? accuracy : null;
    if (this.status === 'asking' || this.status === 'unavailable') this.setState('waiting');
    if (this.declinationDeg === null) this.declinationDeg = declination(latitude, longitude);
    if (!(accuracy <= WORST_FIX_M)) return;
    const now = performance.now();
    const origin = performance.timeOrigin;
    let time = Number.isFinite(position.timestamp) && origin > 0 ? position.timestamp - origin : now;
    if (!(time <= now + 100 && time > now - 5000)) time = now;
    const fix = { time, place: { latitude, longitude }, accuracy };
    this.lastFix = fix;
    this.fixQueue.push(fix);
  }

  private failed(error: GeolocationPositionError): void {
    this.lastError = error.message || null;
    if (error.code === 1) this.setState('refused');
    else if (error.code === 2 && this.fixesHeard === 0) this.setState('unavailable');
    // Out of time: allowed, and no fix yet. The browser goes on trying.
    else if (error.code === 3 && this.status === 'asking') this.setState('waiting');
  }

  private setState(state: GeoState): void {
    if (state === this.status) return;
    this.status = state;
    this.tell();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (err) {
        console.error(err);
      }
    }
  }

  /** Begin again from nothing: the world has started afresh or been turned. */
  private forget(): void {
    this.history = [];
    this.compassQueue = [];
    this.fixQueue = [];
    this.weigher.reset();
    this.alignment.reset();
    this.solved = null;
    this.lastSolve = 0;
    for (const placing of this.placings) placing.current = null;
    if (this.status === 'ready') this.setState('waiting');
    // The fixes heard so far were tied to the world forgotten. A phone held
    // still may not be told where it is again (a browser's GPS says nothing
    // until it moves), so the last fix is carried into the new world, paired
    // with its first pose, less sure by a slow walk for each second since.
    const last = this.lastFix;
    if (last && typeof performance !== 'undefined') {
      const now = performance.now();
      const age = Math.max(0, now - last.time) / 1000;
      if (age < CARRIED_FOR_S) this.fixQueue.push({ time: now, place: last.place, accuracy: last.accuracy + age * CARRIED_SPEED });
    }
  }

  private rescaled(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    for (const pose of this.history) pose.position = [pose.position[0] * factor, pose.position[1] * factor, pose.position[2] * factor];
    this.alignment.rescale(factor);
    if (this.solved) this.solved = { ...this.solved, scale: this.solved.scale / factor };
    for (const placing of this.placings) placing.current = null;
  }

  /** Where the ground is in the session's world: the floor found, else the phone's height below where it started. */
  private ground(): number {
    const floor = this.session.floor;
    if (floor) return floor.centre[1];
    const height = this.session.phoneHeight ?? ASSUMED_PHONE_HEIGHT;
    return -height / this.metresPerUnit;
  }

  /** The camera's place and axes now, from the session's lines of sight. */
  private pose(now: number): Pose | null {
    const middle = this.session.lineOfSight(0.5, 0.5);
    const higher = this.session.lineOfSight(0.5, 0.25);
    const righter = this.session.lineOfSight(0.75, 0.5);
    if (!middle || !higher || !righter) return null;
    const back = middle.direction;
    const up = unit(sub(higher.direction, back.map((v) => v * dot(higher.direction, back)) as Vec3));
    const right = unit(sub(righter.direction, back.map((v) => v * dot(righter.direction, back)) as Vec3));
    if (!up || !right) return null;
    const { top, right: side } = phoneAxesFromScreen(up, right, screenAngle());
    let turning = this.session.turnRate;
    const before = this.history[this.history.length - 1];
    if (turning === null || !Number.isFinite(turning)) {
      turning = 0;
      if (before && now > before.time) {
        const angle = Math.acos(Math.max(-1, Math.min(1, dot(before.back, back)))) / RAD;
        turning = (angle * 1000) / (now - before.time);
      }
    }
    return { time: now, position: [...middle.origin] as Vec3, back: [...back] as Vec3, top, right: side, turning };
  }

  /** The pose nearest a time, if one is near enough. */
  private poseAt(time: number, within: number): Pose | null {
    let best: Pose | null = null;
    let gap = Infinity;
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      const pose = this.history[i];
      const d = Math.abs(pose.time - time);
      if (d < gap) {
        gap = d;
        best = pose;
      }
      if (pose.time < time - within) break;
    }
    return gap <= within ? best : null;
  }

  private frame(): void {
    if (!this.session.running) return;
    const now = performance.now();
    const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    if (this.session.levelled !== this.levelledBefore) {
      // The world is turned under everything as the engine levels it: what was
      // measured in it before means nothing now.
      if (this.session.levelled) this.forget();
      this.levelledBefore = this.session.levelled;
    }
    // Lost, the camera stands where it was last known to be, turned as it was
    // then: a compass that goes on turning says nothing against it.
    const lost = this.session.tracking === 'lost';
    if (lost) this.compassQueue = [];
    const pose = lost ? null : this.pose(now);
    if (pose) {
      this.history.push(pose);
      while (this.history.length && this.history[0].time < now - HISTORY_MS) this.history.shift();
    }
    if (this.standingIn) this.standIn_();
    else {
      for (const reading of this.compassQueue) {
        const at = this.poseAt(reading.time, PAIRED_WITHIN_MS);
        if (at) this.weigher.add(reading, at);
      }
      this.compassQueue = [];
      const kept: Fix[] = [];
      for (const fix of this.fixQueue) {
        const at = this.poseAt(fix.time, HISTORY_MS);
        if (!at) {
          if (fix.time > now - FIX_WAITS_MS) kept.push(fix);
          continue;
        }
        this.alignment.addFix({ time: fix.time, place: fix.place, accuracy: fix.accuracy, x: at.position[0], z: at.position[2] });
      }
      this.fixQueue = kept;
      if (now - this.lastSolve >= SOLVE_EVERY_MS) {
        this.lastSolve = now;
        this.solve(now);
      }
    }
    for (const placing of this.placings) placing.update(dt, this.ease);
  }

  private standIn_(): void {
    const standIn = this.standIn;
    if (!standIn || this.alignment.frame) return;
    this.alignment.standIn(standIn, standIn.heading);
    this.declinationDeg = declination(standIn.latitude, standIn.longitude);
    this.solved = this.alignment.lie;
    this.setState('ready');
  }

  private solve(now: number): void {
    const compass = this.weigher.estimate();
    if (compass && this.declinationDeg !== null) this.alignment.setCompass(compass.offset + this.declinationDeg, compass.spread);
    else this.alignment.setCompass(null);
    const session = this.session;
    const sure =
      session.backend === 'webxr' || session.backend === 'preview' || session.backend === 'vr'
        ? 0.01
        : session.units === 'metres'
          ? 0.1
          : session.scaleFrom === 'height'
            ? 0.2
            : 0.7;
    this.alignment.setScaleSpread(sure);
    const before = this.solved;
    this.solved = this.alignment.solve(now);
    const ready = this.knowsNorth && this.alignment.frame !== null;
    if (ready && this.status === 'waiting') this.setState('ready');
    else if (!ready && this.status === 'ready') this.setState('waiting');
    else if (this.solved && (!before || this.solved.heading !== before.heading || this.solved.east !== before.east)) this.tell();
  }
}
