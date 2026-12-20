/**
 * Where the Sun is in the sky, from a place and a time: NOAA's solar
 * calculator (after Jean Meeus's "Astronomical Algorithms"), good to about
 * a hundredth of a degree for years near our own. A page can show it, so
 * that whoever holds the phone can see at a glance whether north is right:
 * the real Sun should stand where it is drawn.
 */

import { wrap360 } from './earth';

const RAD = Math.PI / 180;

/** Where the Sun is seen from a place. */
export interface SunPosition {
  /** Degrees clockwise from true north. */
  azimuth: number;
  /** Degrees above the horizon (negative below it), with the air's bending of light near the horizon. */
  elevation: number;
}

/** Where the Sun is seen from a place at a time (now unless given). */
export function sunPosition(latitude: number, longitude: number, date: Date = new Date()): SunPosition {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = wrap360(280.46646 + t * (36000.76983 + 0.0003032 * t));
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mr = m * RAD;
  const centre =
    Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * mr) * (0.019993 - 0.000101 * t) + Math.sin(3 * mr) * 0.000289;
  const omega = (125.04 - 1934.136 * t) * RAD;
  const lambda = (l0 + centre - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
  const epsilon0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const epsilon = (epsilon0 + 0.00256 * Math.cos(omega)) * RAD;
  const declination = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
  const y = Math.tan(epsilon / 2) ** 2;
  const l0r = l0 * RAD;
  // The equation of time, in minutes.
  const equation =
    (4 / RAD) *
    (y * Math.sin(2 * l0r) - 2 * e * Math.sin(mr) + 4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) - 0.5 * y * y * Math.sin(4 * l0r) - 1.25 * e * e * Math.sin(2 * mr));
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
  const solarTime = ((minutes + equation + 4 * longitude) % 1440 + 1440) % 1440;
  const hourAngle = (solarTime / 4 - 180) * RAD;
  const lat = latitude * RAD;
  const cosZenith = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  const zenith = Math.acos(Math.max(-1, Math.min(1, cosZenith)));
  const azimuth = wrap360(
    Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(lat) - Math.tan(declination) * Math.cos(lat)) / RAD + 180,
  );
  let elevation = 90 - zenith / RAD;
  // The air lifts the Sun near the horizon (Bennett's formula, in minutes of arc).
  if (elevation > -1) elevation += 1 / 60 / Math.tan((elevation + 7.31 / (elevation + 4.4)) * RAD);
  return { azimuth, elevation };
}
