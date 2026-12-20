/**
 * QUAR's location module: things at places on a map, in the AR session's
 * world. Built into `docs/assets/quar-geo.js` by `npm run build:site`; a
 * page that shows nothing at places never loads it, nor asks where the
 * person is.
 */

export { Geo, ASSUMED_PHONE_HEIGHT, WORST_FIX_M } from './Geo';
export type { GeoThing, GeoPlaceOptions } from './Geo';
export { Alignment, FIX_MEMORY_MS, WALK_OVERRULES_DEG } from './align';
export type { Lie, PairedFix } from './align';
export {
  CompassWeigher, axesOnEarth, headingOnEarth, yawInWorld, phoneAxesFromScreen, COMPASS_FLOOR_DEG,
} from './compass';
export type { CompassReading, CompassEstimate, PhoneAxes } from './compass';
export {
  LocalFrame, distanceBetween, bearingBetween, placeAlong, toEarthCentred, fromEarthCentred, wrap180, wrap360, EARTH_RADIUS,
} from './earth';
export { magneticField, declination, decimalYear, WMM_EPOCH, WMM_UNTIL } from './wmm';
export type { MagneticField } from './wmm';
export { sunPosition } from './sun';
export type { SunPosition } from './sun';
export type {
  GeoPlace, GeoOptions, GeoState, GeoHere, GeoPlacing, GeoDetails, GeoHeadingFrom, GeoSession, GeoStandIn, Vec3, Quat,
} from './types';
