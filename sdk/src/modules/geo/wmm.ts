/**
 * Magnetic declination: how far magnetic north lies from true north, from
 * the World Magnetic Model 2025 (WMM2025) of NOAA's National Centers for
 * Environmental Information and the British Geological Survey, valid from
 * 2025.0 to 2030.0. A compass gives magnetic north; places on a map are
 * laid out by true north, and in some places the two are 20 degrees apart.
 *
 * NOAA: "The WMM source code is in the public domain and not licensed or
 * under copyright. The information and software may be used freely by the
 * public." (https://www.ncei.noaa.gov/products/world-magnetic-model). The
 * coefficients below are its WMM.COF for WMM2025 (released 17 December
 * 2024), written into this file by a script; the unit tests reproduce
 * NOAA's own test values for it (`WMM2025_TEST_VALUES.txt`).
 */

/** The year the coefficients are given for, and the last year they hold. */
export const WMM_EPOCH = 2025.0;
export const WMM_UNTIL = 2030.0;

/** The geomagnetic reference radius, in metres. */
const REFERENCE_RADIUS = 6371200;
/** WGS 84. */
const A = 6378137;
const FLATTENING = 1 / 298.257223563;
const E2 = FLATTENING * (2 - FLATTENING);
/** The model's highest degree. */
const DEGREES = 12;

/** n, m, g, h (nT), and their yearly change (nT a year), as WMM.COF gives them. */
const COEFFICIENTS = `
1 0 -29351.8 0.0 12.0 0.0
1 1 -1410.8 4545.4 9.7 -21.5
2 0 -2556.6 0.0 -11.6 0.0
2 1 2951.1 -3133.6 -5.2 -27.7
2 2 1649.3 -815.1 -8.0 -12.1
3 0 1361.0 0.0 -1.3 0.0
3 1 -2404.1 -56.6 -4.2 4.0
3 2 1243.8 237.5 0.4 -0.3
3 3 453.6 -549.5 -15.6 -4.1
4 0 895.0 0.0 -1.6 0.0
4 1 799.5 278.6 -2.4 -1.1
4 2 55.7 -133.9 -6.0 4.1
4 3 -281.1 212.0 5.6 1.6
4 4 12.1 -375.6 -7.0 -4.4
5 0 -233.2 0.0 0.6 0.0
5 1 368.9 45.4 1.4 -0.5
5 2 187.2 220.2 0.0 2.2
5 3 -138.7 -122.9 0.6 0.4
5 4 -142.0 43.0 2.2 1.7
5 5 20.9 106.1 0.9 1.9
6 0 64.4 0.0 -0.2 0.0
6 1 63.8 -18.4 -0.4 0.3
6 2 76.9 16.8 0.9 -1.6
6 3 -115.7 48.8 1.2 -0.4
6 4 -40.9 -59.8 -0.9 0.9
6 5 14.9 10.9 0.3 0.7
6 6 -60.7 72.7 0.9 0.9
7 0 79.5 0.0 -0.0 0.0
7 1 -77.0 -48.9 -0.1 0.6
7 2 -8.8 -14.4 -0.1 0.5
7 3 59.3 -1.0 0.5 -0.8
7 4 15.8 23.4 -0.1 0.0
7 5 2.5 -7.4 -0.8 -1.0
7 6 -11.1 -25.1 -0.8 0.6
7 7 14.2 -2.3 0.8 -0.2
8 0 23.2 0.0 -0.1 0.0
8 1 10.8 7.1 0.2 -0.2
8 2 -17.5 -12.6 0.0 0.5
8 3 2.0 11.4 0.5 -0.4
8 4 -21.7 -9.7 -0.1 0.4
8 5 16.9 12.7 0.3 -0.5
8 6 15.0 0.7 0.2 -0.6
8 7 -16.8 -5.2 -0.0 0.3
8 8 0.9 3.9 0.2 0.2
9 0 4.6 0.0 -0.0 0.0
9 1 7.8 -24.8 -0.1 -0.3
9 2 3.0 12.2 0.1 0.3
9 3 -0.2 8.3 0.3 -0.3
9 4 -2.5 -3.3 -0.3 0.3
9 5 -13.1 -5.2 0.0 0.2
9 6 2.4 7.2 0.3 -0.1
9 7 8.6 -0.6 -0.1 -0.2
9 8 -8.7 0.8 0.1 0.4
9 9 -12.9 10.0 -0.1 0.1
10 0 -1.3 0.0 0.1 0.0
10 1 -6.4 3.3 0.0 0.0
10 2 0.2 0.0 0.1 -0.0
10 3 2.0 2.4 0.1 -0.2
10 4 -1.0 5.3 -0.0 0.1
10 5 -0.6 -9.1 -0.3 -0.1
10 6 -0.9 0.4 0.0 0.1
10 7 1.5 -4.2 -0.1 0.0
10 8 0.9 -3.8 -0.1 -0.1
10 9 -2.7 0.9 -0.0 0.2
10 10 -3.9 -9.1 -0.0 -0.0
11 0 2.9 0.0 0.0 0.0
11 1 -1.5 0.0 -0.0 -0.0
11 2 -2.5 2.9 0.0 0.1
11 3 2.4 -0.6 0.0 -0.0
11 4 -0.6 0.2 0.0 0.1
11 5 -0.1 0.5 -0.1 -0.0
11 6 -0.6 -0.3 0.0 -0.0
11 7 -0.1 -1.2 -0.0 0.1
11 8 1.1 -1.7 -0.1 -0.0
11 9 -1.0 -2.9 -0.1 0.0
11 10 -0.2 -1.8 -0.1 0.0
11 11 2.6 -2.3 -0.1 0.0
12 0 -2.0 0.0 0.0 0.0
12 1 -0.2 -1.3 0.0 -0.0
12 2 0.3 0.7 -0.0 0.0
12 3 1.2 1.0 -0.0 -0.1
12 4 -1.3 -1.4 -0.0 0.1
12 5 0.6 -0.0 -0.0 -0.0
12 6 0.6 0.6 0.1 -0.0
12 7 0.5 -0.1 -0.0 -0.0
12 8 -0.1 0.8 0.0 0.0
12 9 -0.4 0.1 0.0 -0.0
12 10 -0.2 -1.0 -0.1 -0.0
12 11 -1.3 0.1 -0.0 0.0
12 12 -0.7 0.2 -0.1 -0.1
`;

interface Terms {
  g: number[][];
  h: number[][];
  gDot: number[][];
  hDot: number[][];
}

let terms: Terms | null = null;

function read(): Terms {
  if (terms) return terms;
  const square = (): number[][] => Array.from({ length: DEGREES + 1 }, () => new Array<number>(DEGREES + 1).fill(0));
  const t: Terms = { g: square(), h: square(), gDot: square(), hDot: square() };
  for (const line of COEFFICIENTS.trim().split('\n')) {
    const [n, m, g, h, gDot, hDot] = line.split(' ').map(Number);
    t.g[n][m] = g;
    t.h[n][m] = h;
    t.gDot[n][m] = gDot;
    t.hDot[n][m] = hDot;
  }
  terms = t;
  return t;
}

/** The field at a place, in nanotesla: north, east and down, along the WGS 84 ellipsoid's own directions there. */
export interface MagneticField {
  /** Northwards. */
  x: number;
  /** Eastwards. */
  y: number;
  /** Downwards. */
  z: number;
  /** Degrees east of true north that a compass's north lies. */
  declination: number;
  /** Degrees below the horizon that the field points. */
  inclination: number;
}

/** The year as a decimal, as the model counts time (2026.5 is the middle of 2026, near enough). */
export function decimalYear(date: Date): number {
  const year = date.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  return year + (date.getTime() - start) / (end - start);
}

/**
 * The Earth's main field by WMM2025 at a place (degrees of latitude and
 * longitude on WGS 84, metres above the ellipsoid) and a time (a decimal
 * year). Outside 2025 to 2030 the model is used as it stands, less right
 * the further out.
 */
export function magneticField(latitude: number, longitude: number, height = 0, year = decimalYear(new Date())): MagneticField {
  const { g, h, gDot, hDot } = read();
  const dt = year - WMM_EPOCH;
  const lat = (latitude * Math.PI) / 180;
  const lon = (longitude * Math.PI) / 180;
  // From the ellipsoid to a sphere: the geocentric latitude and distance.
  const sinLat = Math.sin(lat);
  const rc = A / Math.sqrt(1 - E2 * sinLat * sinLat);
  const p = (rc + height) * Math.cos(lat);
  const zc = (rc * (1 - E2) + height) * sinLat;
  const r = Math.hypot(p, zc);
  const latC = Math.asin(zc / r);
  // Associated Legendre functions of cos(colatitude), Schmidt
  // semi-normalised, and their change with the colatitude.
  const x = Math.sin(latC);
  const s = Math.max(Math.cos(latC), 1e-12);
  const P: number[][] = [];
  for (let n = 0; n <= DEGREES; n += 1) P.push(new Array<number>(DEGREES + 1).fill(0));
  P[0][0] = 1;
  for (let m = 1; m <= DEGREES; m += 1) P[m][m] = (2 * m - 1) * s * P[m - 1][m - 1];
  for (let m = 0; m < DEGREES; m += 1) P[m + 1][m] = (2 * m + 1) * x * P[m][m];
  for (let m = 0; m <= DEGREES; m += 1) {
    for (let n = m + 2; n <= DEGREES; n += 1) P[n][m] = ((2 * n - 1) * x * P[n - 1][m] - (n + m - 1) * P[n - 2][m]) / (n - m);
  }
  let north = 0;
  let east = 0;
  let down = 0;
  const ratio = REFERENCE_RADIUS / r;
  let power = ratio * ratio; // (a / r)^(n + 2), from n = 0
  for (let n = 1; n <= DEGREES; n += 1) {
    power *= ratio;
    // (n - m)! / (n + m)!, built up as m grows.
    let factorials = 1;
    for (let m = 0; m <= n; m += 1) {
      if (m > 0) factorials /= (n + m) * (n - m + 1);
      const schmidt = Math.sqrt((m === 0 ? 1 : 2) * factorials);
      const gt = g[n][m] + dt * gDot[n][m];
      const ht = h[n][m] + dt * hDot[n][m];
      const cos = Math.cos(m * lon);
      const sin = Math.sin(m * lon);
      const pnm = schmidt * P[n][m];
      const below = n - 1 >= m ? P[n - 1][m] : 0;
      const dpnm = (schmidt * (n * x * P[n][m] - (n + m) * below)) / s;
      north += power * (gt * cos + ht * sin) * dpnm;
      east += (power * m * (gt * sin - ht * cos) * pnm) / s;
      down -= power * (n + 1) * (gt * cos + ht * sin) * pnm;
    }
  }
  // From the sphere's directions back to the ellipsoid's.
  const tilt = latC - lat;
  const xg = north * Math.cos(tilt) - down * Math.sin(tilt);
  const zg = north * Math.sin(tilt) + down * Math.cos(tilt);
  const declination = (Math.atan2(east, xg) * 180) / Math.PI;
  const inclination = (Math.atan2(zg, Math.hypot(xg, east)) * 180) / Math.PI;
  return { x: xg, y: east, z: zg, declination, inclination };
}

/** Degrees east of true north that a compass's north lies, at a place and time (now unless given). */
export function declination(latitude: number, longitude: number, date: Date = new Date()): number {
  return magneticField(latitude, longitude, 0, decimalYear(date)).declination;
}
