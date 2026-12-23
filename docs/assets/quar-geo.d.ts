// The declarations of quar-geo.js, built from sdk/src/modules/geo by `npm run build:site` (in sdk/). Do not edit by hand.
/**
 * Places on the Earth: latitude and longitude on WGS 84 (as a phone's GPS
 * gives them), metres east, north and up about a place nearby, and the
 * distance and the way to a place far off.
 */
/** A place on the Earth, in degrees on WGS 84 (north and east positive). */
interface GeoPlace {
    latitude: number;
    longitude: number;
}
/** The Earth's mean radius, in metres, for distances along its surface. */
declare const EARTH_RADIUS = 6371008.8;
/** An angle in degrees, between -180 (not included) and 180. */
declare function wrap180(degrees: number): number;
/** An angle in degrees, from 0 to 360 (not included). */
declare function wrap360(degrees: number): number;
/** A place and a height above the ellipsoid, as a point from the Earth's centre (metres). */
declare function toEarthCentred(latitude: number, longitude: number, height?: number): [number, number, number];
/** A point from the Earth's centre as a place and a height above the ellipsoid. */
declare function fromEarthCentred(x: number, y: number, z: number): GeoPlace & {
    height: number;
};
/**
 * Metres east, north and up about a place: exact for places a few
 * kilometres apart, which is all it is used for (a city far off is given by
 * its distance and bearing, below).
 */
declare class LocalFrame {
    readonly origin: GeoPlace;
    private readonly centre;
    private readonly east;
    private readonly north;
    private readonly up;
    constructor(origin: GeoPlace, height?: number);
    /** A place (and its height above the ellipsoid) as metres east, north and up from the origin. */
    toLocal(place: GeoPlace, height?: number): [number, number, number];
    /** Metres east, north and up from the origin as a place. */
    toPlace(east: number, north: number, up?: number): GeoPlace & {
        height: number;
    };
}
/** The distance between two places along the Earth's surface, in metres (on a sphere: within half a percent). */
declare function distanceBetween(from: GeoPlace, to: GeoPlace): number;
/**
 * The way to set off from one place towards another along the shortest way
 * round the Earth: degrees clockwise from true north, 0 to 360.
 */
declare function bearingBetween(from: GeoPlace, to: GeoPlace): number;
/** The place reached by setting off from a place on a bearing (degrees from true north) for a distance (metres). */
declare function placeAlong(from: GeoPlace, bearing: number, distance: number): GeoPlace;

/** A vector in the session's world (y up), or a place in it. */
type Vec3$1 = [number, number, number];
/** A turn, as a quaternion: x, y, z, w. */
type Quat = [number, number, number, number];
/** A line of sight, as the AR session gives it. */
interface GeoSightLine {
    origin: Vec3$1;
    direction: Vec3$1;
}
/**
 * What the location module needs of the AR session (`ARSession` has all of
 * it): its frames, its world starting afresh or growing, and lines of sight
 * through the view, which say where the camera is and which way it looks.
 */
interface GeoSession {
    readonly backend: string;
    readonly running: boolean;
    readonly levelled: boolean;
    readonly units: 'metres' | 'assumed';
    readonly scaleFrom: 'metres' | 'height' | 'scene';
    readonly phoneHeight: number | null;
    readonly turnRate: number | null;
    /** How tracking stands: while it is 'lost' the camera's place and turn are the last known, and nothing is measured against them. */
    readonly tracking?: string;
    readonly floor: {
        centre: Vec3$1;
    } | null;
    onFrame(callback: (frame: {
        tracked: boolean;
    }) => void): () => void;
    onReset(callback: () => void): () => void;
    onRescale(callback: (factor: number) => void): () => void;
    onEnd(callback: () => void): () => void;
    onError?(callback: (err: unknown) => void): () => void;
    lineOfSight(x: number, y: number): GeoSightLine | null;
}
/** A place to stand in for the phone's own, where there is no GPS and no compass (the desktop preview's made-up room). */
interface GeoStandIn extends GeoPlace {
    /** Degrees clockwise from true north that the world's -Z (where the view faced at the start) points. */
    heading: number;
    /** Use it on every back end, not only in the made-up room (for trying a page at a desk with the browser's own location turned off). */
    always?: boolean;
}
interface GeoOptions {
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
type GeoState = 'off' | 'asking' | 'waiting' | 'ready' | 'refused' | 'unavailable';
/** What says which way north is. */
type GeoHeadingFrom = 'compass' | 'walk' | 'both' | 'stand-in' | 'none';
/** Where the camera is on the map. */
interface GeoHere extends GeoPlace {
    /** How far it may be out, in metres. */
    accuracy: number;
}
/** A thing kept at a place on the map. */
interface GeoPlacing {
    /** Where it is meant to be. */
    readonly place: GeoPlace;
    /** Move it to another place. */
    moveTo(place: GeoPlace, above?: number): void;
    /** Stop keeping it there (it stays where it was last put). */
    remove(): void;
}
/** What the module is doing, for a readout. */
interface GeoDetails {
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

/** Fixes less accurate than this (metres, as the browser says) are let go: a place from the mobile network alone. */
declare const WORST_FIX_M = 100;
/** The phone is taken to be held this high above the ground where no floor is known (metres). */
declare const ASSUMED_PHONE_HEIGHT = 1.4;
/** What a placed thing must have: a position, and perhaps a visibility. */
interface GeoThing {
    position: {
        x: number;
        y: number;
        z: number;
        set(x: number, y: number, z: number): unknown;
    };
    visible?: boolean;
}
interface GeoPlaceOptions extends GeoPlace {
    /** How high above the ground, in metres (0 unless given). */
    above?: number;
    /** Hidden while where it goes is not known (the default), or left where it is. */
    whenUnknown?: 'hide' | 'stay';
}
declare class Geo {
    private readonly session;
    private readonly standIn;
    private readonly ease;
    private readonly weigher;
    private readonly alignment;
    private history;
    private compassQueue;
    private fixQueue;
    /** The last fix heard, carried over when the world is forgotten. */
    private lastFix;
    private placings;
    private listeners;
    private stops;
    private watchId;
    private status;
    private declinationDeg;
    private lastSolve;
    private lastFrame;
    private levelledBefore;
    private standingIn;
    private fixesHeard;
    private lastAccuracy;
    private lastError;
    private solved;
    constructor(options: GeoOptions);
    /** Made before the tap, as the session is. */
    static create(options: GeoOptions): Promise<Geo>;
    /**
     * Begin: from the tap that starts the session, after `session.start()` is
     * called (not awaited). The browser asks the person whether the page may
     * know where they are; the compass comes with the motion sensors the
     * session has asked for. In the desktop preview a stand-in, if given,
     * takes the place of both.
     */
    start(): void;
    /** Stop listening to the GPS and the compass (the session's end does this too). */
    stop(): void;
    /** Stop for good, and let the session go. */
    close(): void;
    /** How far it has got. */
    get state(): GeoState;
    /** Fixes worse than this, in metres, are heard and left out: a place so roughly known puts nothing. */
    readonly worstAccuracy = 100;
    /** Whether places can be put in the world: where it lies on the map, and north, are known. */
    get ready(): boolean;
    /** Call `callback` whenever what is known changes (a few times a second at most). Returns a function that stops the calls. */
    onChange(callback: () => void): () => void;
    /** Where the camera is on the map, and how far that may be out. */
    get here(): GeoHere | null;
    /** Which way north is in the session's world: a level unit vector, or null while not known. */
    get north(): Vec3$1 | null;
    /** Degrees clockwise from true north that the session's -Z points (where the phone faced at the start), or null while not known. */
    get worldHeading(): number | null;
    /** A level unit vector in the session's world for a compass bearing (degrees clockwise from true north), or null while north is not known. */
    directionOf(bearing: number): Vec3$1 | null;
    /** The compass bearing (degrees clockwise from true north) of a direction in the session's world, or null while north is not known. */
    bearingOf(direction: Vec3$1 | {
        x: number;
        z: number;
    }): number | null;
    /** A turn about up that points a thing's -Z to true north (`object.quaternion.fromArray(geo.northTurn)`). */
    get northTurn(): Quat | null;
    /** Degrees clockwise from true north that the camera looks, or null while not known. */
    get heading(): number | null;
    /** How far north may be out, in degrees. */
    get headingSpread(): number | null;
    /** How far a place in the world may be out on the map, in metres. */
    get placeSpread(): number | null;
    /** What says which way north is. */
    get headingFrom(): GeoHeadingFrom;
    /** Metres in one unit of the session's world, as the fit has it (1 in the made-up room and on the browser's AR). */
    get metresPerUnit(): number;
    /** A place nearby in the session's world, `above` metres over the ground there; null while not ready. */
    toWorld(place: GeoPlace, { above }?: {
        above?: number;
    }): Vec3$1 | null;
    /** A place in the session's world on the map; null while not ready. */
    toPlace(position: Vec3$1 | {
        x: number;
        y: number;
        z: number;
    }): GeoPlace | null;
    /** How far a place is from the camera, along the ground, in metres. */
    distanceTo(place: GeoPlace): number | null;
    /** The way to set off for a place: degrees clockwise from true north. */
    bearingTo(place: GeoPlace): number | null;
    /**
     * The way to a place from the camera, across the floor: a level unit
     * vector in the session's world (the shortest way round the Earth for a
     * place far off), or null while not ready.
     */
    directionTo(place: GeoPlace): Vec3$1 | null;
    /**
     * Keep a thing at a place: moved there each frame as the fit gets better
     * (eased, so that it glides rather than jumps), hidden while the place is
     * not known unless asked otherwise. Not for something put down in the
     * session (hold that with the session, and note its place with
     * `toPlace`): the session keeps that against the room better than the map
     * can.
     */
    place(thing: GeoThing, options: GeoPlaceOptions): GeoPlacing;
    /** @internal */
    unplace(placing: GeoPlacing): void;
    /** What it is doing, for a readout. */
    get details(): GeoDetails;
    private listening;
    private get knowsNorth();
    /** The heading of the world's -Z: degrees from true north. */
    private get headingOfWorld();
    private listen;
    private queue;
    private heard;
    private failed;
    private setState;
    private tell;
    /** Begin again from nothing: the world has started afresh or been turned. */
    private forget;
    private rescaled;
    /** Where the ground is in the session's world: the floor found, else the phone's height below where it started. */
    private ground;
    /** The camera's place and axes now, from the session's lines of sight. */
    private pose;
    /** The pose nearest a time, if one is near enough. */
    private poseAt;
    private frame;
    private standIn_;
    private solve;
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

/** Fixes fade over this long. */
declare const FIX_MEMORY_MS = 300000;
/** The walk alone must give the heading this well (degrees) before it can overrule the compass. */
declare const WALK_OVERRULES_DEG = 12;
/** A GPS fix, with where the camera was in the session's world when it was taken. */
interface PairedFix {
    time: number;
    place: GeoPlace;
    /** The browser's accuracy, in metres. */
    accuracy: number;
    /** The camera's place in the world, across the floor: x and z. */
    x: number;
    z: number;
}
/** How the world lies on the map, and how well that is known. */
interface Lie {
    /** The heading of the world's -Z, degrees clockwise from true north. */
    heading: number;
    /** How far the heading may be out, in degrees; null while nothing says. */
    headingSpread: number | null;
    /** Metres east and north of the local frame's origin of the world's origin. */
    east: number;
    north: number;
    /** How far the world's place may be out, in metres; null before a fix. */
    placeSpread: number | null;
    /** Metres in one unit of the world. */
    scale: number;
    /** What says the heading. */
    from: 'compass' | 'walk' | 'both' | 'none';
    /** Whether the compass was left out for disagreeing with the walk. */
    compassOverruled: boolean;
    /** How far the camera has gone across the floor over the fixes kept (the spread of their places), in metres. */
    walked: number;
}
declare class Alignment {
    /** The map's frame: metres east and north of the first fix. */
    frame: LocalFrame | null;
    private kept;
    private params;
    private compass;
    private scaleSpread;
    private solved;
    /**
     * Lay the world on the map exactly: its origin at a place, its -Z at a
     * heading (degrees from true north), one unit a metre. For a stand-in
     * where there is neither GPS nor a compass (the desktop preview).
     */
    standIn(place: GeoPlace, heading: number): void;
    /** Begin again (a new world). */
    reset(): void;
    /** The compass's word on the heading of the world's -Z (degrees from true north), or null for none. */
    setCompass(heading: number | null, spread?: number): void;
    /** How sure the session is of its own size: the spread of the logarithm of metres per unit (0.02 for a tenth of a percent or so, 1 for nothing known). */
    setScaleSpread(spread: number): void;
    /** The world was made `factor` times larger: what is kept goes with it. */
    rescale(factor: number): void;
    /** Take in a fix. Returns whether it was kept for the fit. */
    addFix(fix: PairedFix): boolean;
    /** How many fixes the fit uses. */
    get fixes(): number;
    /** The fit as it stands (solve first). */
    get lie(): Lie | null;
    /**
     * Fit the world to the map with everything known now. Returns how it lies,
     * or null while nothing is known (no compass and no fix).
     */
    solve(now: number): Lie | null;
    /** A place in the world (x and z across the floor) as metres east and north in the map's frame. */
    toMap(x: number, z: number): [number, number];
    /** Metres east and north in the map's frame as a place in the world (x and z across the floor). */
    toWorld(east: number, north: number): [number, number];
    private rotate;
    /** The rms distance of the kept fixes' camera places from their middle, in metres. */
    private walked;
    private fit;
    /** The heading that best lays the camera's places on the fixes' (weighted), or null where they are all in one place. */
    private procrustes;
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
/** A vector in the session's world, or the Earth's (east, north, up). */
type Vec3 = [number, number, number];
/** No compass is trusted to better than this, however many readings agree (a building's steel, a car, the phone's own case). */
declare const COMPASS_FLOOR_DEG = 5;
/** A compass reading as it came. */
type CompassReading = {
    kind: 'absolute';
    time: number;
    alpha: number;
    beta: number;
    gamma: number;
} | {
    kind: 'webkit';
    time: number;
    heading: number;
    accuracy: number | null;
};
/** The phone's axes in the session's world when a reading came. */
interface PhoneAxes {
    /** Out of the back, where the camera looks. */
    back: Vec3;
    /** Towards the top of the phone. */
    top: Vec3;
    /** Towards its right side. */
    right: Vec3;
    /** How fast the phone was turning, in degrees a second. */
    turning: number;
}
/** The phone's axes in the Earth's frame (east, north, up) from absolute alpha, beta and gamma. */
declare function axesOnEarth(alpha: number, beta: number, gamma: number): {
    back: Vec3;
    top: Vec3;
    right: Vec3;
};
/** Degrees clockwise from north of a vector on the Earth (east, north, up). */
declare function headingOnEarth(v: Vec3): number;
/** Degrees clockwise from the world's -Z, seen from above, of a vector in the session's world (y up). */
declare function yawInWorld(v: Vec3): number;
/** The phone's top and right in the world, from the screen's up and right and how far the screen is turned (degrees). */
declare function phoneAxesFromScreen(screenUp: Vec3, screenRight: Vec3, screenAngle: number): {
    top: Vec3;
    right: Vec3;
};
/** What the compass says of the session's world. */
interface CompassEstimate {
    /** The heading of the world's -Z by the compass: degrees clockwise from magnetic north. */
    offset: number;
    /** How far it may be out, in degrees. */
    spread: number;
    /** Which compass: Chrome's absolute orientation, or Safari's heading. */
    source: 'absolute' | 'webkit';
    /** Which way of reading it is used: 'absolute', or for Safari's heading 'back', 'top' or 'either'. */
    reading: string;
    /** Readings that counted. */
    readings: number;
}
/**
 * The compass's readings set against the phone's axes in the world, every
 * likely way of reading them kept apart.
 */
declare class CompassWeigher {
    private readonly ways;
    private source;
    /** Forget everything (the session's world began again, or was turned). */
    reset(): void;
    /** Take in a reading, with the phone's axes in the world at its time. */
    add(reading: CompassReading, axes: PhoneAxes): void;
    /** What the compass says so far, or null while it has not said enough. */
    estimate(): CompassEstimate | null;
    /** Every way of reading the compass, for a readout: its offset, agreement and weight. */
    wayReadings(): {
        name: string;
        offset: number;
        agreement: number;
        weight: number;
    }[];
    private way;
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
declare const WMM_EPOCH = 2025;
declare const WMM_UNTIL = 2030;
/** The field at a place, in nanotesla: north, east and down, along the WGS 84 ellipsoid's own directions there. */
interface MagneticField {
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
declare function decimalYear(date: Date): number;
/**
 * The Earth's main field by WMM2025 at a place (degrees of latitude and
 * longitude on WGS 84, metres above the ellipsoid) and a time (a decimal
 * year). Outside 2025 to 2030 the model is used as it stands, less right
 * the further out.
 */
declare function magneticField(latitude: number, longitude: number, height?: number, year?: number): MagneticField;
/** Degrees east of true north that a compass's north lies, at a place and time (now unless given). */
declare function declination(latitude: number, longitude: number, date?: Date): number;

/**
 * Where the Sun is in the sky, from a place and a time: NOAA's solar
 * calculator (after Jean Meeus's "Astronomical Algorithms"), good to about
 * a hundredth of a degree for years near our own. A page can show it, so
 * that whoever holds the phone can see at a glance whether north is right:
 * the real Sun should stand where it is drawn.
 */
/** Where the Sun is seen from a place. */
interface SunPosition {
    /** Degrees clockwise from true north. */
    azimuth: number;
    /** Degrees above the horizon (negative below it), with the air's bending of light near the horizon. */
    elevation: number;
}
/** Where the Sun is seen from a place at a time (now unless given). */
declare function sunPosition(latitude: number, longitude: number, date?: Date): SunPosition;

export { ASSUMED_PHONE_HEIGHT, Alignment, COMPASS_FLOOR_DEG, CompassWeigher, EARTH_RADIUS, FIX_MEMORY_MS, Geo, LocalFrame, WALK_OVERRULES_DEG, WMM_EPOCH, WMM_UNTIL, WORST_FIX_M, axesOnEarth, bearingBetween, decimalYear, declination, distanceBetween, fromEarthCentred, headingOnEarth, magneticField, phoneAxesFromScreen, placeAlong, sunPosition, toEarthCentred, wrap180, wrap360, yawInWorld };
export type { CompassEstimate, CompassReading, GeoDetails, GeoHeadingFrom, GeoHere, GeoOptions, GeoPlace, GeoPlaceOptions, GeoPlacing, GeoSession, GeoStandIn, GeoState, GeoThing, Lie, MagneticField, PairedFix, PhoneAxes, Quat, SunPosition, Vec3$1 as Vec3 };
