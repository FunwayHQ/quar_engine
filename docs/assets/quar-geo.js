// Built from sdk/src/modules/geo by `npm run build:site` (in sdk/). Do not edit by hand.
/**
 * Places on the Earth: latitude and longitude on WGS 84 (as a phone's GPS
 * gives them), metres east, north and up about a place nearby, and the
 * distance and the way to a place far off.
 */
/** WGS 84. */
const A$1 = 6378137;
const FLATTENING$1 = 1 / 298.257223563;
const E2$1 = FLATTENING$1 * (2 - FLATTENING$1);
/** The Earth's mean radius, in metres, for distances along its surface. */
const EARTH_RADIUS = 6371008.8;
const RAD$4 = Math.PI / 180;
/** An angle in degrees, between -180 (not included) and 180. */
function wrap180(degrees) {
    const d = ((((degrees + 180) % 360) + 360) % 360) - 180;
    return d === -180 ? 180 : d;
}
/** An angle in degrees, from 0 to 360 (not included). */
function wrap360(degrees) {
    return ((degrees % 360) + 360) % 360;
}
/** A place and a height above the ellipsoid, as a point from the Earth's centre (metres). */
function toEarthCentred(latitude, longitude, height = 0) {
    const lat = latitude * RAD$4;
    const lon = longitude * RAD$4;
    const sin = Math.sin(lat);
    const n = A$1 / Math.sqrt(1 - E2$1 * sin * sin);
    return [(n + height) * Math.cos(lat) * Math.cos(lon), (n + height) * Math.cos(lat) * Math.sin(lon), (n * (1 - E2$1) + height) * sin];
}
/** A point from the Earth's centre as a place and a height above the ellipsoid. */
function fromEarthCentred(x, y, z) {
    const p = Math.hypot(x, y);
    const longitude = Math.atan2(y, x) / RAD$4;
    let lat = Math.atan2(z, p * (1 - E2$1));
    let height = 0;
    for (let i = 0; i < 6; i += 1) {
        const sin = Math.sin(lat);
        const n = A$1 / Math.sqrt(1 - E2$1 * sin * sin);
        height = Math.abs(Math.cos(lat)) > 1e-9 ? p / Math.cos(lat) - n : Math.abs(z) - n * (1 - E2$1);
        lat = Math.atan2(z, p * (1 - (E2$1 * n) / (n + height)));
    }
    return { latitude: lat / RAD$4, longitude, height };
}
/**
 * Metres east, north and up about a place: exact for places a few
 * kilometres apart, which is all it is used for (a city far off is given by
 * its distance and bearing, below).
 */
class LocalFrame {
    constructor(origin, height = 0) {
        this.origin = { latitude: origin.latitude, longitude: origin.longitude };
        this.centre = toEarthCentred(origin.latitude, origin.longitude, height);
        const lat = origin.latitude * RAD$4;
        const lon = origin.longitude * RAD$4;
        this.east = [-Math.sin(lon), Math.cos(lon), 0];
        this.north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
        this.up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    }
    /** A place (and its height above the ellipsoid) as metres east, north and up from the origin. */
    toLocal(place, height = 0) {
        const p = toEarthCentred(place.latitude, place.longitude, height);
        const d = [p[0] - this.centre[0], p[1] - this.centre[1], p[2] - this.centre[2]];
        const dot = (v) => v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
        return [dot(this.east), dot(this.north), dot(this.up)];
    }
    /** Metres east, north and up from the origin as a place. */
    toPlace(east, north, up = 0) {
        const c = this.centre;
        const at = (i) => c[i] + east * this.east[i] + north * this.north[i] + up * this.up[i];
        return fromEarthCentred(at(0), at(1), at(2));
    }
}
/** The distance between two places along the Earth's surface, in metres (on a sphere: within half a percent). */
function distanceBetween(from, to) {
    const f1 = from.latitude * RAD$4;
    const f2 = to.latitude * RAD$4;
    const df = f2 - f1;
    const dl = (to.longitude - from.longitude) * RAD$4;
    const a = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
    return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(a)));
}
/**
 * The way to set off from one place towards another along the shortest way
 * round the Earth: degrees clockwise from true north, 0 to 360.
 */
function bearingBetween(from, to) {
    const f1 = from.latitude * RAD$4;
    const f2 = to.latitude * RAD$4;
    const dl = (to.longitude - from.longitude) * RAD$4;
    const y = Math.sin(dl) * Math.cos(f2);
    const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    return wrap360(Math.atan2(y, x) / RAD$4);
}
/** The place reached by setting off from a place on a bearing (degrees from true north) for a distance (metres). */
function placeAlong(from, bearing, distance) {
    const f1 = from.latitude * RAD$4;
    const l1 = from.longitude * RAD$4;
    const b = bearing * RAD$4;
    const d = distance / EARTH_RADIUS;
    const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(b));
    const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2));
    return { latitude: f2 / RAD$4, longitude: wrap180(l2 / RAD$4) };
}

/**
 * How the session's world lies on the map: the heading of its -Z, where its
 * origin is, and how many metres one of its units is. Fitted to everything
 * known at once:
 *
 * - **The compass** says the heading, to within its spread.
 * - **GPS fixes**, each paired with where the camera was in the world when
 *   it was taken, say where the world is and, once the phone has travelled,
 *   which way it lies and how large it is: a walk of 30 m with fixes good to
 *   5 m gives the heading to within about 10 degrees, and better as it goes
 *   on. The tracking says how the phone moved between fixes far better than
 *   GPS can, so fixes are never used to move the camera, only to lay the
 *   whole walk on the map.
 * - **The session's own measure**: one unit is a metre on the browser's AR,
 *   and on QUAR's engine once it has measured metres (to within about a
 *   tenth); sized by the phone's height, less certain; otherwise unknown.
 *
 * A least-squares fit of the four (heading, east, north and the logarithm of
 * the size) with each fix weighed by its accuracy, fixes far off the others
 * counting for less (Huber), and older fixes fading over five minutes (the
 * tracking drifts on a long walk, and GPS errors come and go). Where the
 * walk alone says the heading well, and the compass plainly disagrees with
 * it (a steel bridge, a car parked beside the phone), the compass is left
 * out.
 */
const RAD$3 = Math.PI / 180;
/** Fixes fade over this long. */
const FIX_MEMORY_MS = 300000;
/** A fix is kept for the fit this long after the last kept, or once the camera has gone this far (metres) since; others only stand in for a worse one. */
const FIX_EVERY_MS = 4000;
const FIX_EVERY_M = 2;
/** At most this many fixes are kept. */
const MOST_FIXES = 240;
/** A fix is taken to be this far out at least (metres), whatever the browser says of it. */
const FIX_LEAST_SPREAD_M = 2;
/** Fixes further out than this many times their spread count for less. */
const HUBER = 2.5;
/** The walk alone must give the heading this well (degrees) before it can overrule the compass. */
const WALK_OVERRULES_DEG = 12;
function solve4(h, b) {
    const m = h.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < 4; c += 1) {
        let pivot = c;
        for (let r = c + 1; r < 4; r += 1)
            if (Math.abs(m[r][c]) > Math.abs(m[pivot][c]))
                pivot = r;
        if (!(Math.abs(m[pivot][c]) > 1e-300))
            return null;
        [m[c], m[pivot]] = [m[pivot], m[c]];
        for (let r = 0; r < 4; r += 1) {
            if (r === c)
                continue;
            const f = m[r][c] / m[c][c];
            for (let k = c; k < 5; k += 1)
                m[r][k] -= f * m[c][k];
        }
    }
    return m.map((row, i) => row[4] / row[i]);
}
function inverse4(h) {
    const out = [];
    for (let c = 0; c < 4; c += 1) {
        const e = [0, 0, 0, 0];
        e[c] = 1;
        const col = solve4(h, e);
        if (!col)
            return null;
        out.push(col);
    }
    // Symmetric: columns are rows.
    return out;
}
function wrapPi(a) {
    return Math.atan2(Math.sin(a), Math.cos(a));
}
class Alignment {
    constructor() {
        /** The map's frame: metres east and north of the first fix. */
        this.frame = null;
        this.kept = [];
        this.params = [0, 0, 0, 0];
        this.compass = null;
        this.scaleSpread = 1;
        this.solved = null;
    }
    /**
     * Lay the world on the map exactly: its origin at a place, its -Z at a
     * heading (degrees from true north), one unit a metre. For a stand-in
     * where there is neither GPS nor a compass (the desktop preview).
     */
    standIn(place, heading) {
        this.reset();
        this.frame = new LocalFrame(place);
        this.params = [heading * RAD$3, 0, 0, 0];
        this.solved = {
            heading: ((heading % 360) + 360) % 360, headingSpread: 0, east: 0, north: 0, placeSpread: 0,
            scale: 1, from: 'compass', compassOverruled: false, walked: 0,
        };
    }
    /** Begin again (a new world). */
    reset() {
        this.frame = null;
        this.kept = [];
        this.params = [0, 0, 0, 0];
        this.compass = null;
        this.solved = null;
    }
    /** The compass's word on the heading of the world's -Z (degrees from true north), or null for none. */
    setCompass(heading, spread = 10) {
        this.compass = heading === null ? null : { heading: heading * RAD$3, spread: spread * RAD$3 };
    }
    /** How sure the session is of its own size: the spread of the logarithm of metres per unit (0.02 for a tenth of a percent or so, 1 for nothing known). */
    setScaleSpread(spread) {
        this.scaleSpread = Math.max(spread, 1e-3);
    }
    /** The world was made `factor` times larger: what is kept goes with it. */
    rescale(factor) {
        if (!(factor > 0) || !Number.isFinite(factor))
            return;
        for (const k of this.kept) {
            k.x *= factor;
            k.z *= factor;
        }
        this.params[3] -= Math.log(factor);
    }
    /** Take in a fix. Returns whether it was kept for the fit. */
    addFix(fix) {
        if (!this.frame) {
            this.frame = new LocalFrame(fix.place);
            const s = Math.exp(this.params[3]);
            const [e, n] = this.rotate(fix.x, fix.z, this.params[0], s);
            this.params[1] = -e;
            this.params[2] = -n;
        }
        const [east, north] = this.frame.toLocal(fix.place);
        const spread = Math.max(FIX_LEAST_SPREAD_M, fix.accuracy / 2);
        const entry = { time: fix.time, east, north, spread, x: fix.x, z: fix.z };
        const last = this.kept[this.kept.length - 1];
        const metres = Math.exp(this.params[3]);
        if (last && fix.time - last.time < FIX_EVERY_MS && Math.hypot(fix.x - last.x, fix.z - last.z) * metres < FIX_EVERY_M) {
            if (spread < last.spread)
                this.kept[this.kept.length - 1] = entry;
            return false;
        }
        this.kept.push(entry);
        if (this.kept.length > MOST_FIXES)
            this.kept.shift();
        return true;
    }
    /** How many fixes the fit uses. */
    get fixes() {
        return this.kept.length;
    }
    /** The fit as it stands (solve first). */
    get lie() {
        return this.solved;
    }
    /**
     * Fit the world to the map with everything known now. Returns how it lies,
     * or null while nothing is known (no compass and no fix).
     */
    solve(now) {
        if (!this.frame && !this.compass)
            return (this.solved = null);
        const walked = this.walked();
        const withCompass = this.fit(now, true);
        let lie = withCompass;
        if (this.compass && this.kept.length >= 3) {
            const walk = this.fit(now, false);
            if (walk.headingSpread !== null && walk.headingSpread < WALK_OVERRULES_DEG) {
                const apart = Math.abs(((walk.heading - this.compass.heading / RAD$3 + 540) % 360) - 180);
                const allowed = 3 * Math.hypot(walk.headingSpread, this.compass.spread / RAD$3);
                if (apart > allowed)
                    lie = { ...walk, compassOverruled: true };
            }
        }
        this.params = [lie.heading * RAD$3, lie.east, lie.north, Math.log(lie.scale)];
        lie.walked = walked;
        return (this.solved = lie);
    }
    /** A place in the world (x and z across the floor) as metres east and north in the map's frame. */
    toMap(x, z) {
        const [phi, te, tn, ls] = this.params;
        const [e, n] = this.rotate(x, z, phi, Math.exp(ls));
        return [e + te, n + tn];
    }
    /** Metres east and north in the map's frame as a place in the world (x and z across the floor). */
    toWorld(east, north) {
        const [phi, te, tn, ls] = this.params;
        const s = Math.exp(ls);
        const de = east - te;
        const dn = north - tn;
        const x = (Math.cos(phi) * de - Math.sin(phi) * dn) / s;
        const y = (Math.sin(phi) * de + Math.cos(phi) * dn) / s;
        return [x, -y];
    }
    rotate(x, z, phi, s) {
        const y = -z;
        return [s * (x * Math.cos(phi) + y * Math.sin(phi)), s * (-x * Math.sin(phi) + y * Math.cos(phi))];
    }
    /** The rms distance of the kept fixes' camera places from their middle, in metres. */
    walked() {
        if (this.kept.length < 2)
            return 0;
        const s = Math.exp(this.params[3]);
        let mx = 0;
        let mz = 0;
        for (const k of this.kept) {
            mx += k.x;
            mz += k.z;
        }
        mx /= this.kept.length;
        mz /= this.kept.length;
        let sum = 0;
        for (const k of this.kept)
            sum += (k.x - mx) ** 2 + (k.z - mz) ** 2;
        return Math.sqrt(sum / this.kept.length) * s;
    }
    fit(now, useCompass) {
        const compass = useCompass ? this.compass : null;
        const q = [...this.params];
        // Without the compass, a start for the heading from the walk itself
        // (the rotation that best lays the camera's places on the fixes').
        if (!compass && this.kept.length >= 2) {
            const start = this.procrustes(now);
            if (start !== null)
                q[0] = start;
        }
        else if (compass && !this.solved)
            q[0] = compass.heading;
        if (this.frame && this.kept.length && !this.solved) {
            const k = this.kept[this.kept.length - 1];
            const [e, n] = this.rotate(k.x, k.z, q[0], Math.exp(q[3]));
            q[1] = k.east - e;
            q[2] = k.north - n;
        }
        let h = [];
        for (let round = 0; round < 10; round += 1) {
            h = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
            const b = [0, 0, 0, 0];
            const s = Math.exp(q[3]);
            for (const k of this.kept) {
                const fade = Math.exp(-Math.max(0, now - k.time) / FIX_MEMORY_MS);
                const [re, rn] = this.rotate(k.x, k.z, q[0], s);
                const pe = re + q[1];
                const pn = rn + q[2];
                const de = k.east - pe;
                const dn = k.north - pn;
                const off = Math.hypot(de, dn) / k.spread;
                let w = fade / (k.spread * k.spread);
                if (off > HUBER)
                    w *= HUBER / off;
                const rows = [
                    [[rn, 1, 0, re], de],
                    [[-re, 0, 1, rn], dn],
                ];
                for (const [j, r] of rows) {
                    for (let a = 0; a < 4; a += 1) {
                        b[a] += w * j[a] * r;
                        for (let c = 0; c < 4; c += 1)
                            h[a][c] += w * j[a] * j[c];
                    }
                }
            }
            if (compass) {
                const v = compass.spread * compass.spread;
                h[0][0] += 1 / v;
                b[0] += wrapPi(compass.heading - q[0]) / v;
            }
            const vs = this.scaleSpread * this.scaleSpread;
            h[3][3] += 1 / vs;
            b[3] += -q[3] / vs;
            // Keep the unknowns nothing speaks for where they are.
            h[0][0] += 1e-8;
            h[1][1] += 1e-10;
            h[2][2] += 1e-10;
            const step = solve4(h, b);
            if (!step)
                break;
            q[0] = wrapPi(q[0] + step[0]);
            q[1] += step[1];
            q[2] += step[2];
            q[3] += Math.max(-1, Math.min(1, step[3]));
            if (Math.abs(step[0]) < 1e-7 && Math.hypot(step[1], step[2]) < 1e-5 && Math.abs(step[3]) < 1e-7)
                break;
        }
        const cov = inverse4(h);
        const headingSpread = cov && cov[0][0] > 0 ? Math.sqrt(cov[0][0]) / RAD$3 : null;
        const known = (compass ? 1 : 0) + (headingSpread !== null && headingSpread < 45 ? 1 : 0);
        const walkSays = this.kept.length >= 2 && headingSpread !== null && (!compass || headingSpread < compass.spread / RAD$3 / 1.5);
        let from = 'none';
        if (compass && walkSays)
            from = 'both';
        else if (compass)
            from = 'compass';
        else if (walkSays && known)
            from = 'walk';
        let placeSpread = null;
        const last = this.kept[this.kept.length - 1];
        if (last && cov) {
            // How far the place of the camera at the last fix may be out, by the fit.
            const s = Math.exp(q[3]);
            const [re, rn] = this.rotate(last.x, last.z, q[0], s);
            const along = (j) => j.reduce((sum, a, i) => sum + a * j.reduce((t, b, k) => t + cov[i][k] * b, 0), 0);
            const fitted = Math.sqrt(Math.max(0, (along([rn, 1, 0, re]) + along([-re, 0, 1, rn])) / 2));
            // GPS errors hang together over minutes: no fit is better than half the best fix lately.
            const recent = this.kept.slice(-5).reduce((least, k) => Math.min(least, k.spread), Infinity);
            placeSpread = Math.max(fitted, recent / 2);
        }
        const heading = ((q[0] / RAD$3) % 360 + 360) % 360;
        return {
            heading,
            headingSpread: from === 'none' ? null : headingSpread,
            east: q[1],
            north: q[2],
            placeSpread,
            scale: Math.exp(q[3]),
            from,
            compassOverruled: false,
            walked: 0,
        };
    }
    /** The heading that best lays the camera's places on the fixes' (weighted), or null where they are all in one place. */
    procrustes(now) {
        let sw = 0;
        let mx = 0;
        let my = 0;
        let me = 0;
        let mn = 0;
        for (const k of this.kept) {
            const w = Math.exp(-Math.max(0, now - k.time) / FIX_MEMORY_MS) / (k.spread * k.spread);
            sw += w;
            mx += w * k.x;
            my += w * -k.z;
            me += w * k.east;
            mn += w * k.north;
        }
        if (!(sw > 0))
            return null;
        mx /= sw;
        my /= sw;
        me /= sw;
        mn /= sw;
        let cross = 0;
        let dot = 0;
        for (const k of this.kept) {
            const w = Math.exp(-Math.max(0, now - k.time) / FIX_MEMORY_MS) / (k.spread * k.spread);
            const px = k.x - mx;
            const py = -k.z - my;
            const ge = k.east - me;
            const gn = k.north - mn;
            cross += w * (px * gn - py * ge);
            dot += w * (px * ge + py * gn);
        }
        if (Math.hypot(cross, dot) < 1e-9)
            return null;
        // The fit's rotation turns the world the other way from the usual sense.
        return -Math.atan2(cross, dot);
    }
}

/**
 * The compass, as browsers hand it over, set against the session's own
 * orientation.
 *
 * Two ways of being told where north is:
 *
 * - **Absolute orientation** (`deviceorientationabsolute`, Chrome on
 *   Android, or a `deviceorientation` event marked `absolute`): the phone's
 *   whole orientation against the Earth (x east, y north, z up), from which
 *   the heading of any of its axes follows.
 * - **Safari's compass heading** (`webkitCompassHeading`, on an iPhone): one
 *   number, in degrees clockwise from magnetic north, with its own accuracy
 *   (`webkitCompassAccuracy`, -1 where the compass is not calibrated).
 *   Apple's documentation does not say which axis of the phone it is the
 *   heading of when the phone is not lying flat: most likely the back (where
 *   the camera looks) when the phone is held up, and the top when it lies
 *   flat. So every likely way of reading it is weighed against the session's
 *   own orientation as the phone turns, as the engine weighs the gyroscope,
 *   and the way whose readings agree best is used; the back unless another
 *   is clearly better.
 *
 * Either way a reading says how far the session's world is turned from
 * north: the heading of an axis of the phone (from the compass) less the
 * heading of the same axis in the session's world (from the tracking). That
 * difference should be the same in every reading; its scatter says how far
 * to trust it. Readings taken while the phone turns quickly count for less
 * (a compass lags), and so do readings of an axis that points up or down.
 */
const RAD$2 = Math.PI / 180;
/** How long a reading keeps counting: half its weight after about 20 s. */
const COMPASS_MEMORY_MS = 30000;
/** No compass is trusted to better than this, however many readings agree (a building's steel, a car, the phone's own case). */
const COMPASS_FLOOR_DEG = 5;
/** Turning faster than this (degrees a second) a reading counts for half. */
const COMPASS_TURNING_DEG_S = 45;
/** An accuracy this good (degrees) counts in full; worse counts for less. */
const GOOD_ACCURACY_DEG = 10;
/** Where Safari gives no accuracy, or says the compass is not calibrated. */
const UNKNOWN_ACCURACY_DEG = 30;
/** Readings' weight before the compass is believed at all (about six good ones). */
const LEAST_WEIGHT = 6;
/** How much more consistent another reading of Safari's heading must be than the back before it is used. */
const CLEARLY_BETTER = 0.03;
/** The phone's axes in the Earth's frame (east, north, up) from absolute alpha, beta and gamma. */
function axesOnEarth(alpha, beta, gamma) {
    const ca = Math.cos(alpha * RAD$2);
    const sa = Math.sin(alpha * RAD$2);
    const cb = Math.cos(beta * RAD$2);
    const sb = Math.sin(beta * RAD$2);
    const cg = Math.cos(gamma * RAD$2);
    const sg = Math.sin(gamma * RAD$2);
    // R = Rz(alpha) Rx(beta) Ry(gamma), from the phone's axes to the Earth's.
    const right = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
    const top = [-sa * cb, ca * cb, sb];
    const out = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
    return { back: [-out[0], -out[1], -out[2]], top, right };
}
/** Degrees clockwise from north of a vector on the Earth (east, north, up). */
function headingOnEarth(v) {
    return wrap360(Math.atan2(v[0], v[1]) / RAD$2);
}
/** Degrees clockwise from the world's -Z, seen from above, of a vector in the session's world (y up). */
function yawInWorld(v) {
    return wrap360(Math.atan2(v[0], -v[2]) / RAD$2);
}
/** How level a vector in the session's world lies: the square of its length across the floor (1 level, 0 straight up or down). */
function levelShare(v) {
    return v[0] * v[0] + v[2] * v[2];
}
/** The phone's top and right in the world, from the screen's up and right and how far the screen is turned (degrees). */
function phoneAxesFromScreen(screenUp, screenRight, screenAngle) {
    const a = screenAngle * RAD$2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return {
        top: [c * screenUp[0] - s * screenRight[0], c * screenUp[1] - s * screenRight[1], c * screenUp[2] - s * screenRight[2]],
        right: [c * screenRight[0] + s * screenUp[0], c * screenRight[1] + s * screenUp[1], c * screenRight[2] + s * screenUp[2]],
    };
}
/** One way of reading the compass, and its readings' running sums. */
class Way {
    constructor(name) {
        this.name = name;
        this.cos = 0;
        this.sin = 0;
        this.weight = 0;
        this.squares = 0;
        this.readings = 0;
        this.last = 0;
    }
    add(time, offset, weight) {
        if (this.last) {
            const keep = Math.exp(-Math.max(0, time - this.last) / COMPASS_MEMORY_MS);
            this.cos *= keep;
            this.sin *= keep;
            this.weight *= keep;
            this.squares *= keep * keep;
        }
        this.last = time;
        if (!(weight > 0))
            return;
        this.cos += weight * Math.cos(offset * RAD$2);
        this.sin += weight * Math.sin(offset * RAD$2);
        this.weight += weight;
        this.squares += weight * weight;
        this.readings += 1;
    }
    /** How closely the readings agree, 0 to 1 (1: all the same). */
    get agreement() {
        return this.weight > 0 ? Math.hypot(this.cos, this.sin) / this.weight : 0;
    }
    get offset() {
        return wrap360(Math.atan2(this.sin, this.cos) / RAD$2);
    }
    /** How far the mean offset may be out, in degrees: the readings' scatter over the root of how many count, and the floor. */
    get spread() {
        const r = Math.min(Math.max(this.agreement, 1e-9), 1);
        const scatter = Math.sqrt(-2 * Math.log(r)) / RAD$2;
        const count = this.squares > 0 ? (this.weight * this.weight) / this.squares : 0;
        const ofTheMean = count > 0 ? scatter / Math.sqrt(count) : 180;
        return Math.hypot(ofTheMean, COMPASS_FLOOR_DEG);
    }
}
/**
 * The compass's readings set against the phone's axes in the world, every
 * likely way of reading them kept apart.
 */
class CompassWeigher {
    constructor() {
        this.ways = new Map();
        this.source = null;
    }
    /** Forget everything (the session's world began again, or was turned). */
    reset() {
        this.ways.clear();
        this.source = null;
    }
    /** Take in a reading, with the phone's axes in the world at its time. */
    add(reading, axes) {
        if (this.source && this.source !== reading.kind) {
            // Absolute orientation wins over Safari's heading where both come.
            if (this.source === 'absolute')
                return;
            this.reset();
        }
        this.source = reading.kind;
        const turning = 1 / (1 + (axes.turning / COMPASS_TURNING_DEG_S) ** 2);
        if (reading.kind === 'absolute') {
            // The most level axis of the phone, on the Earth and in the world alike.
            const earth = axesOnEarth(reading.alpha, reading.beta, reading.gamma);
            let best = 'back';
            for (const axis of ['top', 'right'])
                if (levelShare(axes[axis]) > levelShare(axes[best]))
                    best = axis;
            const offset = headingOnEarth(earth[best]) - yawInWorld(axes[best]);
            this.way('absolute').add(reading.time, offset, levelShare(axes[best]) * turning);
            return;
        }
        const accuracy = reading.accuracy !== null && reading.accuracy > 0 ? reading.accuracy : UNKNOWN_ACCURACY_DEG;
        const trust = Math.min(1, (GOOD_ACCURACY_DEG / accuracy) ** 2) * turning;
        const either = levelShare(axes.back) >= levelShare(axes.top) ? axes.back : axes.top;
        for (const [name, axis] of [['back', axes.back], ['top', axes.top], ['either', either]]) {
            this.way(name).add(reading.time, reading.heading - yawInWorld(axis), levelShare(axis) * trust);
        }
    }
    /** What the compass says so far, or null while it has not said enough. */
    estimate() {
        if (!this.source)
            return null;
        let chosen;
        if (this.source === 'absolute')
            chosen = this.ways.get('absolute');
        else {
            chosen = this.ways.get('back');
            for (const name of ['either', 'top']) {
                const other = this.ways.get(name);
                if (other && chosen && other.weight >= LEAST_WEIGHT && other.agreement > chosen.agreement + CLEARLY_BETTER)
                    chosen = other;
            }
        }
        if (!chosen || chosen.weight < LEAST_WEIGHT)
            return null;
        return { offset: chosen.offset, spread: chosen.spread, source: this.source, reading: chosen.name, readings: chosen.readings };
    }
    /** Every way of reading the compass, for a readout: its offset, agreement and weight. */
    wayReadings() {
        return [...this.ways.values()].map((w) => ({ name: w.name, offset: wrap180(w.offset), agreement: w.agreement, weight: w.weight }));
    }
    way(name) {
        let way = this.ways.get(name);
        if (!way) {
            way = new Way(name);
            this.ways.set(name, way);
        }
        return way;
    }
}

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
const WMM_EPOCH = 2025.0;
const WMM_UNTIL = 2030.0;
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
let terms = null;
function read() {
    if (terms)
        return terms;
    const square = () => Array.from({ length: DEGREES + 1 }, () => new Array(DEGREES + 1).fill(0));
    const t = { g: square(), h: square(), gDot: square(), hDot: square() };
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
/** The year as a decimal, as the model counts time (2026.5 is the middle of 2026, near enough). */
function decimalYear(date) {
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
function magneticField(latitude, longitude, height = 0, year = decimalYear(new Date())) {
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
    const P = [];
    for (let n = 0; n <= DEGREES; n += 1)
        P.push(new Array(DEGREES + 1).fill(0));
    P[0][0] = 1;
    for (let m = 1; m <= DEGREES; m += 1)
        P[m][m] = (2 * m - 1) * s * P[m - 1][m - 1];
    for (let m = 0; m < DEGREES; m += 1)
        P[m + 1][m] = (2 * m + 1) * x * P[m][m];
    for (let m = 0; m <= DEGREES; m += 1) {
        for (let n = m + 2; n <= DEGREES; n += 1)
            P[n][m] = ((2 * n - 1) * x * P[n - 1][m] - (n + m - 1) * P[n - 2][m]) / (n - m);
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
            if (m > 0)
                factorials /= (n + m) * (n - m + 1);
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
function declination(latitude, longitude, date = new Date()) {
    return magneticField(latitude, longitude, 0, decimalYear(date)).declination;
}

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
const RAD$1 = Math.PI / 180;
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
const WORST_FIX_M = 100;
/** The phone is taken to be held this high above the ground where no floor is known (metres). */
const ASSUMED_PHONE_HEIGHT = 1.4;
/** Beyond this distance (metres), the way to a place is the great circle's, not the local map's. */
const LOCAL_REACH_M = 5000;
function sub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function unit(v) {
    const length = Math.hypot(v[0], v[1], v[2]);
    return length > 1e-9 ? [v[0] / length, v[1] / length, v[2] / length] : null;
}
function screenAngle() {
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number')
        return screen.orientation.angle;
    const legacy = typeof window !== 'undefined' ? window.orientation : undefined;
    return typeof legacy === 'number' ? legacy : 0;
}
/** A browser's event time (ms since the page's time origin), or now where it is not one. */
function eventTime(stamp) {
    const now = performance.now();
    return Number.isFinite(stamp) && stamp > 0 && Math.abs(stamp - now) < 60000 ? stamp : now;
}
class Placing {
    constructor(geo, thing, options, hide) {
        this.geo = geo;
        this.thing = thing;
        this.hide = hide;
        this.current = null;
        this.place = { latitude: options.latitude, longitude: options.longitude };
        this.above = options.above ?? 0;
    }
    moveTo(place, above = this.above) {
        this.place = { latitude: place.latitude, longitude: place.longitude };
        this.above = above;
    }
    remove() {
        this.geo.unplace(this);
    }
    update(dt, ease) {
        const target = this.geo.toWorld(this.place, { above: this.above });
        if (!target) {
            if (this.hide && 'visible' in this.thing)
                this.thing.visible = false;
            return;
        }
        if (this.hide && 'visible' in this.thing)
            this.thing.visible = true;
        if (!this.current || ease <= 0)
            this.current = target;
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
class Geo {
    constructor(options) {
        this.weigher = new CompassWeigher();
        this.alignment = new Alignment();
        this.history = [];
        this.compassQueue = [];
        this.fixQueue = [];
        /** The last fix heard, carried over when the world is forgotten. */
        this.lastFix = null;
        this.placings = new Set();
        this.listeners = new Set();
        this.stops = [];
        this.watchId = null;
        this.status = 'off';
        this.declinationDeg = null;
        this.lastSolve = 0;
        this.lastFrame = 0;
        this.levelledBefore = false;
        this.standingIn = false;
        this.fixesHeard = 0;
        this.lastAccuracy = null;
        this.lastError = null;
        this.solved = null;
        /** Fixes worse than this, in metres, are heard and left out: a place so roughly known puts nothing. */
        this.worstAccuracy = WORST_FIX_M;
        // -- Inside -----------------------------------------------------------------
        this.listening = [];
        this.session = options.session;
        this.standIn = options.standIn ?? null;
        this.ease = options.ease ?? 0.6;
        this.stops.push(this.session.onFrame(() => this.frame()), this.session.onReset(() => this.forget()), this.session.onRescale((factor) => this.rescaled(factor)), this.session.onEnd(() => this.stop()));
        // A session that stops on an error does not say it has ended.
        if (this.session.onError)
            this.stops.push(this.session.onError(() => this.stop()));
    }
    /** Made before the tap, as the session is. */
    static create(options) {
        return Promise.resolve(new Geo(options));
    }
    /**
     * Begin: from the tap that starts the session, after `session.start()` is
     * called (not awaited). The browser asks the person whether the page may
     * know where they are; the compass comes with the motion sensors the
     * session has asked for. In the desktop preview a stand-in, if given,
     * takes the place of both.
     */
    start() {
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
        this.watchId = geolocation.watchPosition((position) => this.heard(position), (error) => this.failed(error), { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    }
    /** Stop listening to the GPS and the compass (the session's end does this too). */
    stop() {
        if (this.watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation)
            navigator.geolocation.clearWatch(this.watchId);
        this.watchId = null;
        for (const stop of this.listening)
            stop();
        this.listening = [];
        if (this.status !== 'refused' && this.status !== 'unavailable')
            this.setState('off');
    }
    /** Stop for good, and let the session go. */
    close() {
        this.stop();
        for (const stop of this.stops)
            stop();
        this.stops = [];
        this.placings.clear();
        this.listeners.clear();
    }
    /** How far it has got. */
    get state() {
        return this.status;
    }
    /** Whether places can be put in the world: where it lies on the map, and north, are known. */
    get ready() {
        return this.status === 'ready';
    }
    /** Call `callback` whenever what is known changes (a few times a second at most). Returns a function that stops the calls. */
    onChange(callback) {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }
    /** Where the camera is on the map, and how far that may be out. */
    get here() {
        const pose = this.history[this.history.length - 1];
        if (!pose || !this.ready)
            return null;
        const place = this.toPlace(pose.position);
        if (!place)
            return null;
        return { ...place, accuracy: this.placeSpread ?? 0 };
    }
    /** Which way north is in the session's world: a level unit vector, or null while not known. */
    get north() {
        if (!this.knowsNorth)
            return null;
        const phi = this.headingOfWorld * RAD$1;
        return [-Math.sin(phi), 0, -Math.cos(phi)];
    }
    /** Degrees clockwise from true north that the session's -Z points (where the phone faced at the start), or null while not known. */
    get worldHeading() {
        return this.knowsNorth ? wrap360(this.headingOfWorld) : null;
    }
    /** A level unit vector in the session's world for a compass bearing (degrees clockwise from true north), or null while north is not known. */
    directionOf(bearing) {
        if (!this.knowsNorth)
            return null;
        const yaw = (bearing - this.headingOfWorld) * RAD$1;
        return [Math.sin(yaw), 0, -Math.cos(yaw)];
    }
    /** The compass bearing (degrees clockwise from true north) of a direction in the session's world, or null while north is not known. */
    bearingOf(direction) {
        if (!this.knowsNorth)
            return null;
        const [x, z] = Array.isArray(direction) ? [direction[0], direction[2]] : [direction.x, direction.z];
        if (!(Math.hypot(x, z) > 1e-9))
            return null;
        return wrap360(this.headingOfWorld + yawInWorld([x, 0, z]));
    }
    /** A turn about up that points a thing's -Z to true north (`object.quaternion.fromArray(geo.northTurn)`). */
    get northTurn() {
        if (!this.knowsNorth)
            return null;
        const half = (this.headingOfWorld * RAD$1) / 2;
        return [0, Math.sin(half), 0, Math.cos(half)];
    }
    /** Degrees clockwise from true north that the camera looks, or null while not known. */
    get heading() {
        const pose = this.history[this.history.length - 1];
        if (!pose || !this.knowsNorth)
            return null;
        return wrap360(this.headingOfWorld + yawInWorld(pose.back));
    }
    /** How far north may be out, in degrees. */
    get headingSpread() {
        if (this.standingIn)
            return 0;
        return this.solved?.headingSpread ?? null;
    }
    /** How far a place in the world may be out on the map, in metres. */
    get placeSpread() {
        if (this.standingIn)
            return 0;
        return this.solved?.placeSpread ?? null;
    }
    /** What says which way north is. */
    get headingFrom() {
        if (this.standingIn)
            return 'stand-in';
        return this.solved?.from ?? 'none';
    }
    /** Metres in one unit of the session's world, as the fit has it (1 in the made-up room and on the browser's AR). */
    get metresPerUnit() {
        return this.solved?.scale ?? 1;
    }
    /** A place nearby in the session's world, `above` metres over the ground there; null while not ready. */
    toWorld(place, { above = 0 } = {}) {
        const frame = this.alignment.frame;
        if (!this.ready || !frame)
            return null;
        const [east, north] = frame.toLocal(place);
        const [x, z] = this.alignment.toWorld(east, north);
        return [x, this.ground() + above / this.metresPerUnit, z];
    }
    /** A place in the session's world on the map; null while not ready. */
    toPlace(position) {
        const frame = this.alignment.frame;
        if (!this.ready || !frame)
            return null;
        const [x, , z] = Array.isArray(position) ? position : [position.x, position.y, position.z];
        const [east, north] = this.alignment.toMap(x, z);
        const place = frame.toPlace(east, north);
        return { latitude: place.latitude, longitude: place.longitude };
    }
    /** How far a place is from the camera, along the ground, in metres. */
    distanceTo(place) {
        const here = this.here;
        return here ? distanceBetween(here, place) : null;
    }
    /** The way to set off for a place: degrees clockwise from true north. */
    bearingTo(place) {
        const here = this.here;
        return here ? bearingBetween(here, place) : null;
    }
    /**
     * The way to a place from the camera, across the floor: a level unit
     * vector in the session's world (the shortest way round the Earth for a
     * place far off), or null while not ready.
     */
    directionTo(place) {
        const here = this.here;
        const pose = this.history[this.history.length - 1];
        if (!here || !pose)
            return null;
        if (distanceBetween(here, place) < LOCAL_REACH_M) {
            const there = this.toWorld(place);
            if (there) {
                const way = unit([there[0] - pose.position[0], 0, there[2] - pose.position[2]]);
                if (way)
                    return way;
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
    place(thing, options) {
        const placing = new Placing(this, thing, options, (options.whenUnknown ?? 'hide') === 'hide');
        this.placings.add(placing);
        placing.update(0, 0);
        return placing;
    }
    /** @internal */
    unplace(placing) {
        this.placings.delete(placing);
    }
    /** What it is doing, for a readout. */
    get details() {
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
    get knowsNorth() {
        if (this.standingIn)
            return this.status === 'ready';
        const lie = this.solved;
        return !!lie && lie.from !== 'none' && lie.headingSpread !== null && this.declinationDeg !== null;
    }
    /** The heading of the world's -Z: degrees from true north. */
    get headingOfWorld() {
        return this.solved?.heading ?? 0;
    }
    listen() {
        if (typeof window === 'undefined')
            return;
        const hasAbsolute = 'ondeviceorientationabsolute' in window;
        const absolute = (event) => {
            const e = event;
            if (e.alpha === null || e.beta === null || e.gamma === null)
                return;
            this.queue({ kind: 'absolute', time: eventTime(e.timeStamp), alpha: e.alpha, beta: e.beta, gamma: e.gamma });
        };
        const orientation = (event) => {
            const e = event;
            if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading) && e.webkitCompassHeading >= 0) {
                const accuracy = typeof e.webkitCompassAccuracy === 'number' && e.webkitCompassAccuracy >= 0 ? e.webkitCompassAccuracy : null;
                this.queue({ kind: 'webkit', time: eventTime(e.timeStamp), heading: e.webkitCompassHeading, accuracy });
            }
            else if (!hasAbsolute && e.absolute)
                absolute(event);
        };
        if (hasAbsolute) {
            window.addEventListener('deviceorientationabsolute', absolute);
            this.listening.push(() => window.removeEventListener('deviceorientationabsolute', absolute));
        }
        window.addEventListener('deviceorientation', orientation);
        this.listening.push(() => window.removeEventListener('deviceorientation', orientation));
    }
    queue(reading) {
        this.compassQueue.push(reading);
        // Frames stop while the page is hidden; readings may not.
        if (this.compassQueue.length > 600)
            this.compassQueue.splice(0, this.compassQueue.length - 600);
    }
    heard(position) {
        const { latitude, longitude, accuracy } = position.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
            return;
        this.fixesHeard += 1;
        this.lastAccuracy = Number.isFinite(accuracy) ? accuracy : null;
        if (this.status === 'asking' || this.status === 'unavailable')
            this.setState('waiting');
        if (this.declinationDeg === null)
            this.declinationDeg = declination(latitude, longitude);
        if (!(accuracy <= WORST_FIX_M))
            return;
        const now = performance.now();
        const origin = performance.timeOrigin;
        let time = Number.isFinite(position.timestamp) && origin > 0 ? position.timestamp - origin : now;
        if (!(time <= now + 100 && time > now - 5000))
            time = now;
        const fix = { time, place: { latitude, longitude }, accuracy };
        this.lastFix = fix;
        this.fixQueue.push(fix);
    }
    failed(error) {
        this.lastError = error.message || null;
        if (error.code === 1)
            this.setState('refused');
        else if (error.code === 2 && this.fixesHeard === 0)
            this.setState('unavailable');
        // Out of time: allowed, and no fix yet. The browser goes on trying.
        else if (error.code === 3 && this.status === 'asking')
            this.setState('waiting');
    }
    setState(state) {
        if (state === this.status)
            return;
        this.status = state;
        this.tell();
    }
    tell() {
        for (const listener of [...this.listeners]) {
            try {
                listener();
            }
            catch (err) {
                console.error(err);
            }
        }
    }
    /** Begin again from nothing: the world has started afresh or been turned. */
    forget() {
        this.history = [];
        this.compassQueue = [];
        this.fixQueue = [];
        this.weigher.reset();
        this.alignment.reset();
        this.solved = null;
        this.lastSolve = 0;
        for (const placing of this.placings)
            placing.current = null;
        if (this.status === 'ready')
            this.setState('waiting');
        // The fixes heard so far were tied to the world forgotten. A phone held
        // still may not be told where it is again (a browser's GPS says nothing
        // until it moves), so the last fix is carried into the new world, paired
        // with its first pose, less sure by a slow walk for each second since.
        const last = this.lastFix;
        if (last && typeof performance !== 'undefined') {
            const now = performance.now();
            const age = Math.max(0, now - last.time) / 1000;
            if (age < CARRIED_FOR_S)
                this.fixQueue.push({ time: now, place: last.place, accuracy: last.accuracy + age * CARRIED_SPEED });
        }
    }
    rescaled(factor) {
        if (!(factor > 0) || !Number.isFinite(factor))
            return;
        for (const pose of this.history)
            pose.position = [pose.position[0] * factor, pose.position[1] * factor, pose.position[2] * factor];
        this.alignment.rescale(factor);
        if (this.solved)
            this.solved = { ...this.solved, scale: this.solved.scale / factor };
        for (const placing of this.placings)
            placing.current = null;
    }
    /** Where the ground is in the session's world: the floor found, else the phone's height below where it started. */
    ground() {
        const floor = this.session.floor;
        if (floor)
            return floor.centre[1];
        const height = this.session.phoneHeight ?? ASSUMED_PHONE_HEIGHT;
        return -height / this.metresPerUnit;
    }
    /** The camera's place and axes now, from the session's lines of sight. */
    pose(now) {
        const middle = this.session.lineOfSight(0.5, 0.5);
        const higher = this.session.lineOfSight(0.5, 0.25);
        const righter = this.session.lineOfSight(0.75, 0.5);
        if (!middle || !higher || !righter)
            return null;
        const back = middle.direction;
        const up = unit(sub(higher.direction, back.map((v) => v * dot(higher.direction, back))));
        const right = unit(sub(righter.direction, back.map((v) => v * dot(righter.direction, back))));
        if (!up || !right)
            return null;
        const { top, right: side } = phoneAxesFromScreen(up, right, screenAngle());
        let turning = this.session.turnRate;
        const before = this.history[this.history.length - 1];
        if (turning === null || !Number.isFinite(turning)) {
            turning = 0;
            if (before && now > before.time) {
                const angle = Math.acos(Math.max(-1, Math.min(1, dot(before.back, back)))) / RAD$1;
                turning = (angle * 1000) / (now - before.time);
            }
        }
        return { time: now, position: [...middle.origin], back: [...back], top, right: side, turning };
    }
    /** The pose nearest a time, if one is near enough. */
    poseAt(time, within) {
        let best = null;
        let gap = Infinity;
        for (let i = this.history.length - 1; i >= 0; i -= 1) {
            const pose = this.history[i];
            const d = Math.abs(pose.time - time);
            if (d < gap) {
                gap = d;
                best = pose;
            }
            if (pose.time < time - within)
                break;
        }
        return gap <= within ? best : null;
    }
    frame() {
        if (!this.session.running)
            return;
        const now = performance.now();
        const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
        this.lastFrame = now;
        if (this.session.levelled !== this.levelledBefore) {
            // The world is turned under everything as the engine levels it: what was
            // measured in it before means nothing now.
            if (this.session.levelled)
                this.forget();
            this.levelledBefore = this.session.levelled;
        }
        // Lost, the camera stands where it was last known to be, turned as it was
        // then: a compass that goes on turning says nothing against it.
        const lost = this.session.tracking === 'lost';
        if (lost)
            this.compassQueue = [];
        const pose = lost ? null : this.pose(now);
        if (pose) {
            this.history.push(pose);
            while (this.history.length && this.history[0].time < now - HISTORY_MS)
                this.history.shift();
        }
        if (this.standingIn)
            this.standIn_();
        else {
            for (const reading of this.compassQueue) {
                const at = this.poseAt(reading.time, PAIRED_WITHIN_MS);
                if (at)
                    this.weigher.add(reading, at);
            }
            this.compassQueue = [];
            const kept = [];
            for (const fix of this.fixQueue) {
                const at = this.poseAt(fix.time, HISTORY_MS);
                if (!at) {
                    if (fix.time > now - FIX_WAITS_MS)
                        kept.push(fix);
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
        for (const placing of this.placings)
            placing.update(dt, this.ease);
    }
    standIn_() {
        const standIn = this.standIn;
        if (!standIn || this.alignment.frame)
            return;
        this.alignment.standIn(standIn, standIn.heading);
        this.declinationDeg = declination(standIn.latitude, standIn.longitude);
        this.solved = this.alignment.lie;
        this.setState('ready');
    }
    solve(now) {
        const compass = this.weigher.estimate();
        if (compass && this.declinationDeg !== null)
            this.alignment.setCompass(compass.offset + this.declinationDeg, compass.spread);
        else
            this.alignment.setCompass(null);
        const session = this.session;
        const sure = session.backend === 'webxr' || session.backend === 'preview' || session.backend === 'vr'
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
        if (ready && this.status === 'waiting')
            this.setState('ready');
        else if (!ready && this.status === 'ready')
            this.setState('waiting');
        else if (this.solved && (!before || this.solved.heading !== before.heading || this.solved.east !== before.east))
            this.tell();
    }
}

/**
 * Where the Sun is in the sky, from a place and a time: NOAA's solar
 * calculator (after Jean Meeus's "Astronomical Algorithms"), good to about
 * a hundredth of a degree for years near our own. A page can show it, so
 * that whoever holds the phone can see at a glance whether north is right:
 * the real Sun should stand where it is drawn.
 */
const RAD = Math.PI / 180;
/** Where the Sun is seen from a place at a time (now unless given). */
function sunPosition(latitude, longitude, date = new Date()) {
    const jd = date.getTime() / 86400000 + 2440587.5;
    const t = (jd - 2451545) / 36525;
    const l0 = wrap360(280.46646 + t * (36000.76983 + 0.0003032 * t));
    const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const mr = m * RAD;
    const centre = Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * mr) * (0.019993 - 0.000101 * t) + Math.sin(3 * mr) * 0.000289;
    const omega = (125.04 - 1934.136 * t) * RAD;
    const lambda = (l0 + centre - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
    const epsilon0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
    const epsilon = (epsilon0 + 0.00256 * Math.cos(omega)) * RAD;
    const declination = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
    const y = Math.tan(epsilon / 2) ** 2;
    const l0r = l0 * RAD;
    // The equation of time, in minutes.
    const equation = (4 / RAD) *
        (y * Math.sin(2 * l0r) - 2 * e * Math.sin(mr) + 4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) - 0.5 * y * y * Math.sin(4 * l0r) - 1.25 * e * e * Math.sin(2 * mr));
    const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
    const solarTime = ((minutes + equation + 4 * longitude) % 1440 + 1440) % 1440;
    const hourAngle = (solarTime / 4 - 180) * RAD;
    const lat = latitude * RAD;
    const cosZenith = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
    const zenith = Math.acos(Math.max(-1, Math.min(1, cosZenith)));
    const azimuth = wrap360(Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(lat) - Math.tan(declination) * Math.cos(lat)) / RAD + 180);
    let elevation = 90 - zenith / RAD;
    // The air lifts the Sun near the horizon (Bennett's formula, in minutes of arc).
    if (elevation > -1)
        elevation += 1 / 60 / Math.tan((elevation + 7.31 / (elevation + 4.4)) * RAD);
    return { azimuth, elevation };
}

export { ASSUMED_PHONE_HEIGHT, Alignment, COMPASS_FLOOR_DEG, CompassWeigher, EARTH_RADIUS, FIX_MEMORY_MS, Geo, LocalFrame, WALK_OVERRULES_DEG, WMM_EPOCH, WMM_UNTIL, WORST_FIX_M, axesOnEarth, bearingBetween, decimalYear, declination, distanceBetween, fromEarthCentred, headingOnEarth, magneticField, phoneAxesFromScreen, placeAlong, sunPosition, toEarthCentred, wrap180, wrap360, yawInWorld };
