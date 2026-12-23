import type { GeoPlace } from './earth';

export type { GeoPlace } from './earth';

/** A vector in the session's world (y up), or a place in it. */
export type Vec3 = [number, number, number];
/** A turn, as a quaternion: x, y, z, w. */
export type Quat = [number, number, number, number];

/** A line of sight, as the AR session gives it. */
export interface GeoSightLine {
  origin: Vec3;
  direction: Vec3;
}

/**
 * What the location module needs of the AR session (`ARSession` has all of
 * it): its frames, its world starting afresh or growing, and lines of sight
 * through the view, which say where the camera is and which way it looks.
 */
export interface GeoSession {
  readonly backend: string;
  readonly running: boolean;
  readonly levelled: boolean;
  readonly units: 'metres' | 'assumed';
  readonly scaleFrom: 'metres' | 'height' | 'scene';
  readonly phoneHeight: number | null;
  readonly turnRate: number | null;
  /** How tracking stands: while it is 'lost' the camera's place and turn are the last known, and nothing is measured against them. */
  readonly tracking?: string;
  readonly floor: { centre: Vec3 } | null;
  onFrame(callback: (frame: { tracked: boolean }) => void): () => void;
  onReset(callback: () => void): () => void;
  onRescale(callback: (factor: number) => void): () => void;
  onEnd(callback: () => void): () => void;
  onError?(callback: (err: unknown) => void): () => void;
  lineOfSight(x: number, y: number): GeoSightLine | null;
}

/** A place to stand in for the phone's own, where there is no GPS and no compass (the desktop preview's made-up room). */
export interface GeoStandIn extends GeoPlace {
  /** Degrees clockwise from true north that the world's -Z (where the view faced at the start) points. */
  heading: number;
  /** Use it on every back end, not only in the made-up room (for trying a page at a desk with the browser's own location turned off). */
  always?: boolean;
}

export interface GeoOptions {
  session: GeoSession;
  /** A place and heading to pretend to be at in the desktop preview, which has neither GPS nor a compass. */
  standIn?: GeoStandIn;
  /** How long a thing placed at a place takes to move to where a better fit puts it, in seconds (0.6 unless given). */
  ease?: number;
}

/**
 * How far the module has got:
 * - 'off': not started.
 * - 'asking': the browser is asking the person whether the page may know where they are.
 * - 'waiting': allowed, and waiting for the first GPS fix or for the compass.
 * - 'ready': where the world is on the map is known, and which way north is.
 * - 'refused': the person, or the browser, said no.
 * - 'unavailable': this browser or device cannot say where it is.
 */
export type GeoState = 'off' | 'asking' | 'waiting' | 'ready' | 'refused' | 'unavailable';

/** What says which way north is. */
export type GeoHeadingFrom = 'compass' | 'walk' | 'both' | 'stand-in' | 'none';

/** Where the camera is on the map. */
export interface GeoHere extends GeoPlace {
  /** How far it may be out, in metres. */
  accuracy: number;
}

/** A thing kept at a place on the map. */
export interface GeoPlacing {
  /** Where it is meant to be. */
  readonly place: GeoPlace;
  /** Move it to another place. */
  moveTo(place: GeoPlace, above?: number): void;
  /** Stop keeping it there (it stays where it was last put). */
  remove(): void;
}

/** What the module is doing, for a readout. */
export interface GeoDetails {
  state: GeoState;
  /** Which compass is heard from: Chrome's absolute orientation, Safari's heading, or none (yet). */
  compass: 'absolute' | 'webkit' | null;
  /** For Safari's heading, which of the phone's axes it is taken to be the heading of. */
  compassReading: string | null;
  /** How far the compass may be out, in degrees, once it has said enough. */
  compassSpread: number | null;
  /** The compass's readings that counted. */
  compassReadings: number;
  /** Magnetic north's angle east of true north here, in degrees (null before a fix). */
  declination: number | null;
  /** GPS fixes heard, and kept for the fit. */
  fixes: number;
  fixesKept: number;
  /** The last fix's accuracy, as the browser gave it, in metres. */
  lastAccuracy: number | null;
  /** What says which way north is. */
  headingFrom: GeoHeadingFrom;
  /** How far the heading may be out, in degrees. */
  headingSpread: number | null;
  /** How far the camera's place may be out, in metres. */
  placeSpread: number | null;
  /** Whether the compass was left out because the walk plainly says otherwise. */
  compassOverruled: boolean;
  /** How far the phone has gone over the fixes kept, in metres. */
  walked: number;
  /** Metres in one of the world's units, as fitted. */
  metresPerUnit: number;
  /** The last error the browser gave for the location, in its words. */
  error: string | null;
}
