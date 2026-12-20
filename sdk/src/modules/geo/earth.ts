/**
 * Places on the Earth: latitude and longitude on WGS 84 (as a phone's GPS
 * gives them), metres east, north and up about a place nearby, and the
 * distance and the way to a place far off.
 */

/** A place on the Earth, in degrees on WGS 84 (north and east positive). */
export interface GeoPlace {
  latitude: number;
  longitude: number;
}

/** WGS 84. */
const A = 6378137;
const FLATTENING = 1 / 298.257223563;
const E2 = FLATTENING * (2 - FLATTENING);

/** The Earth's mean radius, in metres, for distances along its surface. */
export const EARTH_RADIUS = 6371008.8;

const RAD = Math.PI / 180;

/** An angle in degrees, between -180 (not included) and 180. */
export function wrap180(degrees: number): number {
  const d = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return d === -180 ? 180 : d;
}

/** An angle in degrees, from 0 to 360 (not included). */
export function wrap360(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** A place and a height above the ellipsoid, as a point from the Earth's centre (metres). */
export function toEarthCentred(latitude: number, longitude: number, height = 0): [number, number, number] {
  const lat = latitude * RAD;
  const lon = longitude * RAD;
  const sin = Math.sin(lat);
  const n = A / Math.sqrt(1 - E2 * sin * sin);
  return [(n + height) * Math.cos(lat) * Math.cos(lon), (n + height) * Math.cos(lat) * Math.sin(lon), (n * (1 - E2) + height) * sin];
}

/** A point from the Earth's centre as a place and a height above the ellipsoid. */
export function fromEarthCentred(x: number, y: number, z: number): GeoPlace & { height: number } {
  const p = Math.hypot(x, y);
  const longitude = Math.atan2(y, x) / RAD;
  let lat = Math.atan2(z, p * (1 - E2));
  let height = 0;
  for (let i = 0; i < 6; i += 1) {
    const sin = Math.sin(lat);
    const n = A / Math.sqrt(1 - E2 * sin * sin);
    height = Math.abs(Math.cos(lat)) > 1e-9 ? p / Math.cos(lat) - n : Math.abs(z) - n * (1 - E2);
    lat = Math.atan2(z, p * (1 - (E2 * n) / (n + height)));
  }
  return { latitude: lat / RAD, longitude, height };
}

/**
 * Metres east, north and up about a place: exact for places a few
 * kilometres apart, which is all it is used for (a city far off is given by
 * its distance and bearing, below).
 */
export class LocalFrame {
  readonly origin: GeoPlace;
  private readonly centre: [number, number, number];
  private readonly east: [number, number, number];
  private readonly north: [number, number, number];
  private readonly up: [number, number, number];

  constructor(origin: GeoPlace, height = 0) {
    this.origin = { latitude: origin.latitude, longitude: origin.longitude };
    this.centre = toEarthCentred(origin.latitude, origin.longitude, height);
    const lat = origin.latitude * RAD;
    const lon = origin.longitude * RAD;
    this.east = [-Math.sin(lon), Math.cos(lon), 0];
    this.north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    this.up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  }

  /** A place (and its height above the ellipsoid) as metres east, north and up from the origin. */
  toLocal(place: GeoPlace, height = 0): [number, number, number] {
    const p = toEarthCentred(place.latitude, place.longitude, height);
    const d = [p[0] - this.centre[0], p[1] - this.centre[1], p[2] - this.centre[2]];
    const dot = (v: number[]): number => v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
    return [dot(this.east), dot(this.north), dot(this.up)];
  }

  /** Metres east, north and up from the origin as a place. */
  toPlace(east: number, north: number, up = 0): GeoPlace & { height: number } {
    const c = this.centre;
    const at = (i: number): number => c[i] + east * this.east[i] + north * this.north[i] + up * this.up[i];
    return fromEarthCentred(at(0), at(1), at(2));
  }
}

/** The distance between two places along the Earth's surface, in metres (on a sphere: within half a percent). */
export function distanceBetween(from: GeoPlace, to: GeoPlace): number {
  const f1 = from.latitude * RAD;
  const f2 = to.latitude * RAD;
  const df = f2 - f1;
  const dl = (to.longitude - from.longitude) * RAD;
  const a = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * The way to set off from one place towards another along the shortest way
 * round the Earth: degrees clockwise from true north, 0 to 360.
 */
export function bearingBetween(from: GeoPlace, to: GeoPlace): number {
  const f1 = from.latitude * RAD;
  const f2 = to.latitude * RAD;
  const dl = (to.longitude - from.longitude) * RAD;
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return wrap360(Math.atan2(y, x) / RAD);
}

/** The place reached by setting off from a place on a bearing (degrees from true north) for a distance (metres). */
export function placeAlong(from: GeoPlace, bearing: number, distance: number): GeoPlace {
  const f1 = from.latitude * RAD;
  const l1 = from.longitude * RAD;
  const b = bearing * RAD;
  const d = distance / EARTH_RADIUS;
  const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2));
  return { latitude: f2 / RAD, longitude: wrap180(l2 / RAD) };
}
