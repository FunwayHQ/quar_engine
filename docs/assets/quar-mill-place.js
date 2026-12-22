/**
 * Where the Red Mill stands and how it is laid over the real one: its place on
 * the map, three points of it to aim at, the place worked out from the lines
 * of sight through them, and the sun over it. No Three.js: Node runs it.
 *
 * A place is `{ position: [x, y, z], yaw }` in the session's world, in metres:
 * the middle of the mill's foot, and the turn about up (0 has its front, the
 * side with the tower, face +z).
 */

/** From OpenStreetMap (© OpenStreetMap contributors, ODbL): the middle of the tall block, and the bearing its front faces. */
export const MILL_AT = { latitude: 47.034494, longitude: 28.838136, front: 52.7 };
/** As near as this, in metres, one stands at the mill. */
export const NEAR_M = 160;

/** What to aim at, in the mill's own metres: from the street, and from the yard behind. */
export const MARKS = {
  front: [
    { id: 'left', at: [-7.78, 16.05, 5.48] },
    { id: 'tower', at: [0, 17.72, 6.64] },
    { id: 'right', at: [7.78, 16.05, 5.48] },
  ],
  back: [
    { id: 'left', at: [7.78, 16.05, -5.48] },
    { id: 'right', at: [-7.78, 16.05, -5.48] },
    { id: 'ledge', at: [8.15, 6.67, -5.85] },
  ],
};

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a) => Math.hypot(...a);
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** A point of the mill in the world, for a place. */
export function inWorld(place, [x, y, z]) {
  const [s, c] = [Math.sin(place.yaw), Math.cos(place.yaw)];
  const [px, py, pz] = place.position;
  return [px + x * c + z * s, py + y, pz - x * s + z * c];
}

/** A point of the world in the mill's own metres. */
export function inMill(place, point) {
  const [s, c] = [Math.sin(place.yaw), Math.cos(place.yaw)];
  const [dx, dy, dz] = point.map((v, i) => v - place.position[i]);
  return [dx * c - dz * s, dy, dx * s + dz * c];
}

/** Which marks are to be seen from where the eye is. */
export const sideSeen = (place, eye) => (inMill(place, eye)[2] >= 0 ? 'front' : 'back');

/**
 * The place at which the marks lie on the lines of sight they were seen
 * along: `sights` are `{ origin, direction, mark: [x, y, z] }`, two at least.
 * Least squares on the angles, begun from every eighth of a turn and several
 * distances, so that a poor first guess does no harm. Returns the place with
 * `off`, how far the worst line is from its mark in degrees, or null.
 */
export function placeFrom(sights, { near = 6, far = 140 } = {}) {
  if (sights.length < 2) return null;
  const lines = sights.map(({ origin, direction, mark }) => { const l = length(direction); return { origin, d: direction.map((v) => v / l), mark }; });
  const misses = (p) => {
    const place = { position: [p[0], p[1], p[2]], yaw: p[3] };
    const out = [];
    for (const { origin, d, mark } of lines) {
      const q = inWorld(place, mark).map((v, i) => v - origin[i]);
      const l = length(q) || 1e-9;
      const k = dot(q, d) / l;
      // The angle between them, as a vector across the line; behind the eye it grows on.
      const across = q.map((v, i) => v / l - d[i] * k);
      const grow = k > 0 ? 1 : 3 - k;
      out.push(...across.map((v) => v * grow));
    }
    return out;
  };
  const cost = (r) => r.reduce((sum, v) => sum + v * v, 0);
  const middle = lines[0].origin;
  const way = lines.reduce((sum, { d }) => sum.map((v, i) => v + d[i]), [0, 0, 0]);
  const level = Math.hypot(way[0], way[2]) || 1;
  const high = lines.reduce((sum, { mark }) => sum + mark[1], 0) / lines.length;
  let best = null;
  for (const distance of [12, 24, 48]) for (let k = 0; k < 8; k += 1) {
    let p = [middle[0] + (way[0] / level) * distance, middle[1] + (way[1] / level) * distance - high, middle[2] + (way[2] / level) * distance, (k * Math.PI) / 4];
    let r = misses(p);
    let c = cost(r);
    let held = 1e-3;
    for (let round = 0; round < 60; round += 1) {
      const J = p.map((v, j) => { const h = j === 3 ? 1e-5 : 1e-4; const q = [...p]; q[j] += h; return misses(q).map((m, i) => (m - r[i]) / h); });
      const A = J.map((a, i) => J.map((b, j) => a.reduce((sum, v, n) => sum + v * b[n], 0) * (i === j ? 1 + held : 1) + (i === j ? 1e-12 : 0)));
      const g = J.map((a) => -a.reduce((sum, v, n) => sum + v * r[n], 0));
      const step = solve(A, g);
      if (!step) break;
      const next = p.map((v, i) => v + step[i]);
      const nr = misses(next);
      const nc = cost(nr);
      if (nc < c) {
        const done = c - nc < 1e-14;
        [p, r, c, held] = [next, nr, nc, Math.max(1e-9, held * 0.3)];
        if (done) break;
      } else {
        held *= 6;
        if (held > 1e9) break;
      }
    }
    const far0 = Math.hypot(p[0] - middle[0], p[2] - middle[2]);
    if (far0 < near || far0 > far) continue;
    if (!best || c < best.c) best = { p, c };
  }
  if (!best) return null;
  const place = { position: best.p.slice(0, 3), yaw: wrap(best.p[3]) };
  let off = 0;
  for (const { origin, d, mark } of lines) {
    const q = inWorld(place, mark).map((v, i) => v - origin[i]);
    off = Math.max(off, (Math.acos(Math.min(1, dot(q, d) / length(q))) * 180) / Math.PI);
  }
  return { ...place, off };
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i += 1) {
    let k = i;
    for (let j = i + 1; j < n; j += 1) if (Math.abs(M[j][i]) > Math.abs(M[k][i])) k = j;
    if (Math.abs(M[k][i]) < 1e-18) return null;
    [M[i], M[k]] = [M[k], M[i]];
    for (let j = 0; j < n; j += 1) if (j !== i) { const f = M[j][i] / M[i][i]; for (let c = i; c <= n; c += 1) M[j][c] -= f * M[i][c]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * The mill moved as it is seen, from the eye: `across` turns it round the eye
 * (radians, to the right as seen), `up` raises it (metres), `closer` brings it
 * that many times nearer along the ground, `spin` turns it on its own foot
 * (radians, anticlockwise from above).
 */
export function nudged(place, eye, { across = 0, up = 0, closer = 1, spin = 0 }) {
  const [dx, dz] = [place.position[0] - eye[0], place.position[2] - eye[2]];
  const [s, c] = [Math.sin(-across), Math.cos(-across)];
  const k = 1 / closer;
  return { position: [eye[0] + (dx * c + dz * s) * k, place.position[1] + up, eye[2] + (-dx * s + dz * c) * k], yaw: wrap(place.yaw - across + spin) };
}

/** Part of the way from one place to another, the short way round. */
export function between(a, b, share) {
  return { position: a.position.map((v, i) => v + (b.position[i] - v) * share), yaw: a.yaw + wrap(b.yaw - a.yaw) * share };
}

/** The place for a middle in the world and the way north lies there (level): the front turned to its bearing. */
export function placeByMap(middle, frontWay) {
  return { position: [...middle], yaw: Math.atan2(frontWay[0], frontWay[2]) };
}

const HOUR = 3600e3;
/** When the sun stands highest over the mill, near enough: 10:05 by universal time. */
const NOON = (12 - MILL_AT.longitude / 15) * HOUR;

/**
 * The mill's day from its light to its dusk. `sun` is the location module's
 * `sunPosition`. At the mill (`today`) it begins with the sun as it is now, or
 * two hours before noon where it is down; on a table it is a midsummer's day
 * from the morning, when the sun is on the front.
 */
export function dayOf(sun, now = new Date(), { today = false } = {}) {
  const at = (time) => { const { azimuth, elevation } = sun(MILL_AT.latitude, MILL_AT.longitude, new Date(time)); return { azimuth, elevation, time: new Date(time) }; };
  const base = today ? now.getTime() : Date.UTC(now.getUTCFullYear(), 5, 21, 10, 5);
  const noon = Math.round((base - NOON) / (24 * HOUR)) * 24 * HOUR + NOON;
  let dusk = noon + 2 * HOUR;
  while (at(dusk).elevation > -6 && dusk < noon + 11 * HOUR) dusk += 60e3;
  let from = noon - 5.2 * HOUR;
  if (today) from = at(now.getTime()).elevation > 6 && now.getTime() < dusk ? now.getTime() : noon - 2 * HOUR;
  return { from: new Date(from), dusk: new Date(dusk), at: (share) => at(from + (dusk - from) * Math.min(1, Math.max(0, share))) };
}

/** The time on the mill's own clock, in a language. */
export function clockAt(time, language = 'en') {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, { timeZone: 'Europe/Chisinau', hour: '2-digit', minute: '2-digit' }).format(time);
}
