// The declarations of quar-hands.js, built from sdk/src/modules/hands by `npm run build:site` (in sdk/). Do not edit by hand.
import * as ThreeModule from 'three';
import { Object3D, Group } from 'three';

/**
 * What the optional modules (faces, hands) share of Google's MediaPipe:
 * where the page hosts it, what the browser needs to run it, and fetching
 * its WebAssembly and a model while saying how far they have come.
 *
 * Nothing of MediaPipe is bundled into a module: the page names its three
 * files (the module, the WebAssembly and its loader) and the model, and they
 * are fetched only when a module is made. The site hosts MediaPipe 0.10.35,
 * the last release that sends Google no metrics from the visitor's browser
 * (from 1.0.0 on it does, and asks the page for its visitors' consent).
 */
/** Where the page hosts MediaPipe's runtime. */
interface MediaPipeFiles {
    /** Its module, `vision_bundle.mjs` in MediaPipe's package (the site hosts it as `vision_bundle.js`). */
    bundle: string;
    /** The WebAssembly's loader, `vision_wasm_internal.js`. */
    loader: string;
    /** The WebAssembly, `vision_wasm_internal.wasm` (the build that needs WebAssembly's SIMD). */
    wasm: string;
    /**
     * The WebAssembly's size in bytes, for telling how far loading has come
     * (`loading`) where the server compresses it: the length a server gives
     * for a compressed file is the compressed one, and what the page reads
     * cannot be measured against it. 11,153,617 at 0.10.35.
     */
    wasmSize?: number;
}
/** Where a model runs: on the graphics chip ('gpu') or the processor ('cpu'). */
type ModelDelegate = 'gpu' | 'cpu';
/**
 * How far MediaPipe's runtime and a model have come. They begin to load
 * when the session (or the hands) is made.
 */
interface ModelLoading {
    /**
     * 'fetching': the runtime's WebAssembly and the model are on their way;
     * 'starting': both are here, and the model is being started;
     * 'ready': it looks at pictures;
     * 'failed': it cannot run here (`start()` says why).
     */
    stage: 'fetching' | 'starting' | 'ready' | 'failed';
    /** Bytes received so far, of the WebAssembly and the model together. */
    received: number;
    /**
     * How many bytes they come to, where that is known: given by the page
     * (`MediaPipeFiles.wasmSize`, `modelSize`), or said by a server that does
     * not compress them. Null otherwise.
     */
    total: number | null;
    /** How much of them has come, 0 to 1, where the total is known; null otherwise. 1 from 'starting' on. */
    share: number | null;
}
/** Whether this browser's WebAssembly has SIMD, which MediaPipe's runtime as hosted needs (Safari from 16.4, Chrome from 91). */
declare function hasWasmSimd(): Promise<boolean>;
/** Whether this browser draws with WebGL 2, which MediaPipe's graphics-chip path needs. */
declare function hasWebGL2(): boolean;
/** Told as the bytes of a file come in: how many so far, and of how many where that is known. */
type BytesProgress = (received: number, total: number | null) => void;
/**
 * The length of what the page will read from `response`, where the server
 * says it: not where it compressed what it sent, since its length is then
 * the compressed one.
 */
declare function lengthToRead(response: Response): number | null;
/**
 * Fetch a file's bytes, telling `progress` as they come. `what` names the
 * file in the message for people where it cannot be fetched; `size` is its
 * length where the page knows it (see `MediaPipeFiles.wasmSize`).
 */
declare function fetchBytes(address: string, what: string, { size, progress }?: {
    size?: number;
    progress?: BytesProgress;
}): Promise<Uint8Array>;

/**
 * The session's world, and the arithmetic that puts things into it.
 *
 * Both back ends describe one world: Y points up (against gravity), the
 * origin is where the phone was when the session started, and -Z is the way
 * it faced then, levelled. On the browser's own AR (WebXR) that is the
 * "local" reference space as the browser gives it. On the engine it has to
 * be made: the engine's world is the first camera frame in computer-vision
 * axes (X right, Y down, Z forward), aligned with the screen however the
 * phone was held, and the engine learns from the orientation sensor which
 * way is really up in it. `Levelling` turns the one into the other.
 *
 * Vectors are `[x, y, z]`, quaternions `[x, y, z, w]`, as the engine and
 * WebXR both hand them out. Nothing here needs Three.js.
 */
/** A point or a direction, `[x, y, z]`. */
type Vec3$1 = [number, number, number];
/** A rotation, as a unit quaternion `[x, y, z, w]`. */
type Quat$1 = [number, number, number, number];

/**
 * An error whose message is written for the person holding the phone: it
 * says what happened and what to do, and can be shown as it is.
 */
declare class ARSessionError extends Error {
    /** What went wrong underneath, if anything did. */
    readonly cause?: unknown;
    constructor(message: string, cause?: unknown);
}

/**
 * What an AR session reports, the same on both back ends.
 *
 * Everything is in the session's world (see `world.ts`): Y up, the origin
 * where the phone was when the session started, -Z the way it faced then.
 * On WebXR the units are metres. On the engine they start as the tracker's
 * own: one camera cannot measure distance, so the typical point of the
 * scene is taken to be 1.5 units away, which makes them roughly metres. The
 * engine measures distances with the accelerometer once the phone has been
 * moved about for a few seconds, and then makes its world larger or smaller
 * to put it in metres (`ARSession.units`, `onRescale`). Until then a known
 * length (the floor's distance below the phone, a QR code of known size)
 * says how many units make a metre.
 */

/**
 * A new frame of the camera's picture, for a module that looks at it (the
 * hands module), with what it takes to place what is found in it in the
 * session's world: `cameraFrame()`, from `onFrame`, in a frame drawn in which
 * a new camera frame came.
 */
interface ARCameraFrame {
    /**
     * The picture: the camera's video as it is now (the engine, and the face
     * session: the video is drawn behind the scene in this frame), or the
     * camera's picture read out of the browser's AR, the right way up. Look
     * at it before the frame is drawn: the video goes on to its next frame.
     */
    image: HTMLVideoElement | ImageData;
    /** Its size, in pixels. */
    width: number;
    height: number;
    /** Focal lengths, in its pixels. */
    fx: number;
    fy: number;
    /** Where the line of sight through the middle of the lens meets it, in pixels from its top left. */
    cx: number;
    cy: number;
    /** Where the camera was, in the session's world. */
    position: Vec3$1;
    /** How it was turned: from the camera's own axes (X right, Y up, looking along -Z, as a Three.js camera's) to the world's. */
    rotation: Quat$1;
    /** When it was taken, in milliseconds on the page's clock; later for each new frame. */
    time: number;
}

/**
 * Where a hand found by MediaPipe lies in front of the camera, and in the
 * session's world.
 *
 * MediaPipe gives each hand's 21 points twice: where it saw them in the
 * picture, and in metres about the hand's middle, in its own axes (x to the
 * right of the picture, y down it, z away from the camera). The points in
 * the picture are good (a few per cent of the palm's length on drawn hands);
 * the shape in metres is the model's guess, and it is least sure of depth:
 * a hand lying tilted away from the camera comes out turned towards it, and
 * flattened. `handInCamera` therefore trusts the picture and an average
 * palm more than the model's shape (see there). Each point is then put on
 * its own line of sight at the depth found for it, so that what is drawn on
 * a hand lies exactly over the picture, at the distance of an average hand.
 */

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
/** How many points MediaPipe gives a hand. */
declare const HAND_POINTS = 21;
/**
 * MediaPipe's 21 points of a hand, in its order: the wrist, then each
 * finger from where it joins the hand to its tip (the thumb from its base,
 * by the wrist).
 */
declare const HAND_JOINT_NAMES: readonly ["wrist", "thumbBase", "thumbKnuckle", "thumbJoint", "thumbTip", "indexKnuckle", "indexMiddle", "indexEnd", "indexTip", "middleKnuckle", "middleMiddle", "middleEnd", "middleTip", "ringKnuckle", "ringMiddle", "ringEnd", "ringTip", "littleKnuckle", "littleMiddle", "littleEnd", "littleTip"];
type HandJointName = (typeof HAND_JOINT_NAMES)[number];
/** The fingertips: thumb, index, middle, ring and little finger. */
declare const FINGERTIPS: readonly number[];
/**
 * How large a hand is taken to be: the four bones of its palm, from the
 * wrist to each knuckle, this long on average, in metres. It is the size
 * MediaPipe's model gives a hand it sees well (9.6 to 10.3 cm on a drawn
 * hand held palm on, turned, tilted and further off, 2026-12-15), and the
 * generic hands' of the WebXR input profiles from joint to joint. Seen from
 * the back, the same drawn hand came out half that size, which put it at
 * half its distance: a hand does not change size, so the model's points
 * are made one size before they are placed, that of the average palm as
 * the model marks it (`PALM_SHAPE`, 0.932 times this).
 */
declare const HAND_SIZE = 0.098;
/** How large the hand of these points is: the average length of the four bones of its palm, from the wrist to each knuckle. */
declare function handSize(points: ArrayLike<HandModelPoint>): number;
/**
 * The palm of an average right hand as the model marks it, its wrist and
 * four knuckles (`PALM`), in the hand's own axes as `handAxes` gives them
 * (x across, towards the thumb; y from the wrist to the middle finger's
 * knuckle; z out of the palm), in metres. A left hand's palm is its mirror
 * image (x the other way). The palm bends little, so its shape is known
 * better than the model's guess of it.
 *
 * Made from the mean of the generic hands of the WebXR input profiles
 * (`@webxr-input-profiles/assets` 1.0.20, MIT; the left one mirrored),
 * `HAND_SIZE` large, with each point moved to where MediaPipe 0.10.35 marks
 * it on them: read off 770 looks at 44 poses of the drawn hands of the site
 * tests (2026-12-16), each mark taken back onto the palm's plane, weighed
 * by how squarely the palm faced the camera. The model marks the wrist
 * about 1.7 cm along the hand from the joint and the knuckles about 1 cm
 * towards the fingers, so the palm it sees is 7% smaller than its joints
 * (`HAND_SIZE` times 0.932) and shorter for its width: 1.37 times as long
 * from the wrist to the middle knuckle as the knuckles are wide, against
 * the joints' 1.50.
 *
 * Fitted to the joints' palm, the drawn hands came out 7% too far typically
 * (15% at the 90th percentile; a real hand photographed beside a card of
 * known size, 6%); fitted to this one, 2.8% (8%), and 3 to 4% at poses left
 * out of the reading. The palm's facing came out 8.2 degrees off typically,
 * against 9.2: 2 degrees nearer on hands tilted, 6 to 7 on hands turned
 * aside and on hands both tilted and turned (whose 90th percentile fell from
 * 26 to 15), 1 further on hands facing the camera or seen from the back. A
 * right hand turned 50 degrees aside is now read turned the other way, as
 * the left one was already (see `handPlacements`): the 90th percentile over
 * all the poses rose from 26 to 32 degrees by it.
 */
declare const PALM_SHAPE: readonly Vec3[];
/** A point as the model gives it. */
interface HandModelPoint {
    x: number;
    y: number;
    z: number;
}
/** The camera's lens, in the pixels of the picture the model looked at. */
interface Lens {
    width: number;
    height: number;
    fx: number;
    fy: number;
    cx: number;
    cy: number;
}
/** A hand in front of the camera, in the camera's own axes (x right, y down, z ahead; metres). */
interface HandInCamera {
    /** The 21 points, x, y and z of each in turn. */
    points: Float64Array;
    /** How far ahead the palm's middle is (along the camera's line of sight), in metres; the hand's middle, where it was only moved. */
    depth: number;
    /** How far the placed palm (or the whole hand, where its palm could not be placed) falls from where its points were seen: the root mean square, in pixels. */
    misfit: number;
    /** How the hand was placed: by its palm (`palm`), by the model's whole hand turned to fit (`hand`), or only moved (`moved`). */
    by: 'palm' | 'hand' | 'moved';
    /** The palm's turn as it was fitted, from the hand's own axes (as `handAxes` gives them) to the camera's; null where the hand was not placed by its palm. */
    turn: Quat | null;
}
/**
 * The hand's points in front of the camera, from where the model saw them
 * (`landmarks`, 0 to 1 across and down the picture) and how they lie about
 * the hand's middle (`world`, metres, made the size of the average palm as
 * the model marks it first, `PALM_SHAPE`), for a hand
 * of `side`. Null where the hand would be behind the camera or the points
 * say nothing (too few of them, or all in one place).
 *
 * In three steps:
 * 1. The model's shape, seen as from along the line of sight to the palm
 *    (the model looks at the hand alone, as if it were straight ahead), is
 *    turned and moved to fall where the points were seen: how far off the
 *    hand is, roughly.
 * 2. An average palm (`PALM_SHAPE`), turned at first as the model's own
 *    palm is seen, is turned and moved to fall where the wrist and the four
 *    knuckles were seen, kept a little to the model's turn (`PALM_HELD`).
 *    The picture says how far the palm is tilted and how far off it is; the
 *    model says which way, where a palm, nearly flat, could be read as
 *    tilted one way or the other about as well. The model's shape alone
 *    came out turned 30 degrees towards the camera from a drawn hand that
 *    lay tilted away (76 at worst), and up to 55% too far.
 * 3. Each finger is hung from where it joins the palm (the thumb from the
 *    wrist), lying against the palm as it does in the model's shape, and
 *    turned with the palm as step 2 found it. Hung as step 1 turned the
 *    whole shape, the fingers of a drawn hand lying palm up once bent back
 *    away from the camera (step 1 had found the shape's mirror image), and
 *    their points came out 32% of the distance astray, the palm's 6%.
 * Each point is then put on its own line of sight at the depth found for it.
 */
declare function handInCamera(landmarks: ArrayLike<HandModelPoint>, world: ArrayLike<HandModelPoint>, lens: Lens, side: HandSide): HandInCamera | null;
/** `q` (x, y, z, w) turning `v`. */
declare function turn(q: Quat, v: Vec3): Vec3;
/**
 * The hand's points in the session's world, from where they lie in front of
 * the camera (its own axes, as `handInCamera` gives them) and where the
 * camera was (`frame.position`, `frame.rotation`: from a Three.js camera's
 * axes, X right, Y up, looking along -Z, to the world's).
 */
declare function handInWorld(inCamera: Float64Array, frame: Pick<ARCameraFrame, 'position' | 'rotation'>, into?: Float32Array<ArrayBuffer>): Float32Array;
/**
 * How far apart two of a hand's points are (`a` and `b`, by number), in
 * metres, as on an average hand: across, where the picture shows them, at
 * the distance they were placed at (`points`, in the camera's axes, each
 * on its line of sight, as `handInCamera` gives them); in depth, as the
 * model's own shape (`world`) has them, along the line of sight to the palm
 * (which the model's shape is seen along). The tips of the thumb and the
 * index finger touching read as touching, which the placed points alone
 * need not say: each finger hangs from its own place on the palm, and the
 * palm is an average one.
 */
declare function pointsApart(points: ArrayLike<number>, world: ArrayLike<HandModelPoint>, a: number, b: number): number;
/** Which hand: the model's word for it. */
type HandSide = 'left' | 'right';
/**
 * The hand's own axes, as a quaternion [x, y, z, w] from them to the
 * world's: y along the hand, from the wrist to the middle finger's knuckle;
 * z out of the palm; x across, y times z (towards the thumb on a right hand,
 * the little finger on a left one). Null where the points do not say (a hand
 * seen edge on, its knuckles in one line with the wrist).
 */
declare function handAxes(points: ArrayLike<number>, side: HandSide): Quat | null;
/** Where the palm's middle is: the middle of the wrist and the four knuckles. */
declare function palmMiddle(points: ArrayLike<number>): Vec3;
/** How long the hand is from the wrist to the middle finger's knuckle (the palm's length), in the points' units. */
declare function palmLength(points: ArrayLike<number>): number;
/** The quaternion [x, y, z, w] of the rotation whose columns are `x`, `y` and `z`. */
declare function quaternionFromAxes(x: Vec3, y: Vec3, z: Vec3): Quat;

/**
 * The forearm as the camera's picture shows it, so that what goes round it
 * (a watch's strap) and what hides behind it (the hand's hider) are as wide
 * as the arm in the picture.
 *
 * A hand is placed as an average hand would be (`HAND_SIZE`), and an
 * average forearm drawn at its wrist is as wide as an average arm would be
 * seen there. A person's hand and arm are not an average's, and a hand's
 * tilt is read from the picture less well than its place in it (see
 * `geometry.ts`): on a phone's video of one person's left hand, held palm
 * up, the arm in the picture was 1.2 to 1.35 times as wide as the average
 * arm drawn at the wrist.
 *
 * So the arm's two edges are looked for in the picture, along seven lines
 * across it from 1.5 to 4.5 cm behind the wrist, where an average arm would
 * be seen (`forearmLines`, `linesAlong`). Each edge has to run straight
 * through at least four of the lines, the two have to run nearly side by
 * side, and what lies between them has to be the colour of the palm: a
 * sleeve is not an arm (`measureForearm`). How far apart they are, against
 * the average arm's width, says how much wider or narrower to make the arm.
 * A hand's readings are weighed over the last two seconds (`ForearmGauge`).
 *
 * The arm need not go straight on from the hand: a wrist bends, and the
 * model's wrist point need not lie on the arm's middle line (on a drawn hand
 * lying palm up, the arm in the picture ran a half-width beside it). So
 * where the arm runs is found in the picture first (`findForearm`): the run
 * of the palm's colour on each line, a straight line through the middles of
 * the runs that agree (`locateForearm`), turned either way where nothing is
 * found straight on; the arm's line in space is then the one on the plane
 * through the camera and that line, bent from the hand's length as little
 * as the picture allows (`axisThrough`). The arm is measured along it, and
 * its line is taken again from the middle of its two edges. A hand's arm
 * line is followed in the hand's own axes from look to look (`ArmFollower`),
 * also once its width is set.
 */

/**
 * The forearm's half-width across the hand and half-thickness out of the
 * palm, in metres: an average arm's, a little behind the wrist.
 */
declare const FOREARM_RADII: readonly [number, number];
/** A line across the forearm, in the picture's pixels. */
interface ForearmLine {
    /** Where the line through the middle of an average arm crosses it. */
    centre: [number, number];
    /** Across the arm, a unit vector: an edge lies on either side of the middle along it. */
    across: [number, number];
    /** Along the arm, away from the hand, a unit vector. */
    along: [number, number];
    /** How far from the middle an average arm's edge would be seen, in pixels. */
    half: number;
    /** How far behind the wrist joint, in metres. */
    at: number;
}
/** A picture's pixels: RGBA, rows from the top. */
interface Pixels {
    data: Uint8ClampedArray | Uint8Array;
    width: number;
    height: number;
}
/** A straight line in a picture: a point on it, and the way along it (a unit vector), in its pixels. */
interface PictureLine {
    point: [number, number];
    direction: [number, number];
}
/** What `measureForearm` found. */
interface ForearmReading {
    /** How wide the arm is seen, against an average arm where the hand is placed: the mean of its two half-widths over the average's. */
    ratio: number;
    /** Each edge's distance from the average arm's middle at `WIDTH_AT`, in shares of its half-width: the edge on the `-across` side, then the other. */
    edges: [number, number];
    /** How many of the lines each edge runs through. */
    lines: [number, number];
    /** The arm's middle line in the picture, halfway between its two edges as fitted, running away from the hand (null where it cannot be drawn). */
    middle: PictureLine | null;
}
/**
 * The forearm's own line, in the camera's axes (x right, y down, z ahead),
 * in metres, and its cross-section's axes: the hand's own x and z, turned
 * as the arm is turned from the hand's length.
 */
interface ArmAxis {
    /** On the arm's middle line, where it passes the wrist joint as seen, at the wrist's depth. */
    origin: Vec3;
    /** Along the arm, away from the hand: a unit vector. */
    direction: Vec3;
    /** Across the arm, as the hand's x runs across the hand (a unit vector). */
    x: Vec3;
    /** Out of the arm on the palm's side, as the hand's z runs out of the palm (a unit vector). */
    z: Vec3;
}
/** How wide a forearm is drawn (`ForearmGauge.forearm`). */
interface ForearmWidth {
    /** Its half-width across the hand and half-thickness out of the palm, in metres. */
    radii: [number, number];
    /** Whether `radii` come from the arm seen in the picture rather than an average arm. */
    measured: boolean;
}
/** The forearm as a hand reports it. */
interface Forearm {
    /**
     * Its half-width across the hand and half-thickness out of the palm, in
     * metres, at the hand's distance as placed: wide enough to cover the arm
     * in the picture where it was measured, otherwise an average arm's
     * (`FOREARM_RADII`).
     */
    radii: [number, number];
    /** Whether `radii` come from this hand's arm seen in the picture rather than an average arm. */
    measured: boolean;
    /**
     * Where the arm's middle line passes the wrist, in the session's world: the
     * wrist itself until the arm has been seen in the picture (`seen`).
     */
    position: Vec3;
    /**
     * The arm's own axes, as a quaternion [x, y, z, w] from them to the
     * world's: y along the arm towards the hand, z out of it on the palm's
     * side, x across, as the hand's axes are on the hand. They are the hand's
     * own (`Hand.wrist.rotation`) until the arm has been seen running another
     * way: a bent wrist. Put what goes round the arm on these.
     */
    rotation: Quat;
    /**
     * Whether `position` and `rotation` come from the arm seen in the picture,
     * lately (the last two seconds), rather than straight on from the hand.
     */
    seen: boolean;
}
type Vec2 = [number, number];
/**
 * The forearm taken to run straight on from a hand, along its length: from
 * its wrist joint at `wrist`, the hand's own axes (in the camera's) being
 * `handTurn`.
 */
declare function straightArm(wrist: Vec3, handTurn: Quat): ArmAxis;
/**
 * Lines across the forearm, where an arm of `radii` (an average arm unless
 * given) would be seen behind the wrist of a hand at `points` (in the
 * camera's axes, x right, y down, z ahead, as `handInCamera` gives them):
 * the arm taken to run straight on from the hand, along its length. Null
 * where the hand's axes cannot be told; lines that would lie behind the
 * camera, or that look along the arm, are left out.
 */
declare function forearmLines(points: ArrayLike<number>, lens: Lens, side: HandSide, radii?: readonly [number, number]): ForearmLine[] | null;
/**
 * Lines across a forearm of `radii` (an average arm unless given) running
 * along `axis`, where they would be seen through `lens`: seven, from 1.5 to
 * 4.5 cm along it from where it passes the wrist. Lines that would lie
 * behind the camera, or that look along the arm, are left out.
 */
declare function linesAlong(axis: ArmAxis, lens: Lens, radii?: readonly [number, number]): ForearmLine[];
/**
 * The palm's colour: what `feature` makes of the average colour in a disc
 * about `centre` of `radius` pixels. Null where the disc is out of the
 * picture.
 */
declare function skinColour(pixels: Pixels, centre: Vec2, radius: number): [number, number, number] | null;
/**
 * The forearm's width in `pixels`, against an average arm's, along `lines`
 * (from `forearmLines`, in the same pixels), the palm's colour being
 * `skin` (`skinColour`). Null where the arm's two edges cannot both be
 * found running straight through at least four lines, side by side about
 * the middle, with skin between them.
 */
declare function measureForearm(pixels: Pixels, lines: readonly ForearmLine[], skin: readonly number[]): ForearmReading | null;
/**
 * Where the forearm runs in the picture, roughly, looked for along `lines`
 * (laid across where an arm might be, in the pixels of `pixels`), the
 * palm's colour being `skin`: on each line, the run of the palm's colour
 * at least an arm's width that holds the line's middle, or else lies
 * nearest it, both its ends inside the line; then the straight line
 * through the middles of the runs that most agree, at least four. Null
 * where fewer agree. A run's middle lies on the arm's middle line whatever
 * the slant at which the line crosses it.
 */
declare function locateForearm(pixels: Pixels, lines: readonly ForearmLine[], skin: readonly number[]): PictureLine | null;
/** What `findForearm` found: how wide the arm is, and where it runs. */
interface ForearmFound extends ForearmReading {
    /** The forearm's own line, in the camera's axes, along which it was measured. */
    axis: ArmAxis;
}
/**
 * The forearm in `pixels` (seen through `lens`), for a hand whose arm
 * would run as `straight` has it straight on, the palm's colour being
 * `skin`: where it runs (`locateForearm`), looked for straight on from the
 * hand, then turned 35 degrees either way in the picture, each line found
 * measured along (`measureForearm`) until one is, then measured once more
 * along its middle as its edges have it, where that differs; failing all
 * of them, measured straight on from the hand. Null where it cannot be
 * measured.
 */
declare function findForearm(pixels: Pixels, lens: Lens, straight: ArmAxis, skin: readonly number[], radii?: readonly [number, number]): ForearmFound | null;
/** Where a forearm runs, in the hand's own axes: its middle line. */
interface ArmLine {
    /** Where the arm's middle line passes the wrist, from the wrist joint, in metres. */
    offset: Vec3;
    /** Along the arm, away from the hand (a unit vector; straight on is [0, -1, 0]). */
    along: Vec3;
}
/**
 * Where one hand's forearm runs, followed in the hand's own axes from
 * reading to reading (a wrist bends, and the arm with it). A reading is
 * taken only where one of the two before it, from the last second, agrees
 * with it (10 degrees, 1 cm): one alone could be anything that looks like
 * an arm once, such as a stretch of skin and a rug the colour of skin.
 * The two together are then taken in by half, or whole where they are far
 * from the line kept (12 degrees, or 2 cm), and the line goes over to it
 * in a quarter of a second rather than at once. Kept two seconds after
 * the arm was last seen, then let go back to straight on from the hand
 * over a second. It goes on being read once the arm's width is set.
 */
declare class ArmFollower {
    private kept;
    /** The line as it was shown when `kept` last changed: it goes over from there to `kept` (null: straight on). */
    private from;
    /** The last readings, with their times, which the next is compared with. */
    private recent;
    private seenAt;
    private lastTry;
    /** Whether it is time to look for the arm again (`every` ms after the last try). */
    due(time: number, every?: number): boolean;
    /** A look for the arm at `time` ms: where it was found (in the hand's axes), or null where it was not. */
    note(line: ArmLine | null, time: number): void;
    /**
     * The arm's line at `time` ms, in the hand's axes, and whether it was seen
     * lately (rather than going back to straight on); null where it is taken
     * to go straight on from the hand.
     */
    line(time: number): (ArmLine & {
        seen: boolean;
    }) | null;
    /** A new line kept from `time` on, gone over to from the line shown then. */
    private keep;
    /** The line shown: going over from where it was to the line kept, and faded back towards straight on once it has not been seen for a while. */
    private shown;
    /** The line kept, faded back towards straight on once it has not been seen for a while; null once it has gone. */
    private faded;
}

/**
 * Google's MediaPipe hand landmarker, loaded from wherever the page hosts
 * it (see `../mediapipe.ts`).
 */

/** One of the model's guesses at which hand it is. */
interface HandCategory {
    /** 'Left' or 'Right'. */
    categoryName: string;
    score: number;
}
/** What the model says of a frame, as MediaPipe gives it (as far as it is used). */
interface HandModelResult {
    /** Each hand's 21 points: x and y across and down the picture (0 to 1), z its depth on x's scale. */
    landmarks: HandModelPoint[][];
    /** The same points in metres, about the hand's middle, in the camera's axes (x right, y down, z away). */
    worldLandmarks: HandModelPoint[][];
    /** Which hand each is, the likeliest first. */
    handedness: HandCategory[][];
}
/** A loaded hand landmarker. */
interface HandLandmarker {
    readonly delegate: ModelDelegate;
    /** The hands in the picture; `timeMs` must grow from one call to the next. */
    detect(source: TexImageSource, timeMs: number): HandModelResult;
    close(): void;
}
/** How the landmarker is made. */
interface HandLandmarkerOptions {
    files: MediaPipeFiles;
    /** The model's bytes. */
    model: Uint8Array;
    /** The WebAssembly's bytes, where they were fetched already (MediaPipe fetches `files.wasm` itself otherwise). */
    wasm?: Uint8Array;
    delegate: ModelDelegate;
    /** How many hands to follow at most. */
    hands: number;
}
/** What makes a hand landmarker: MediaPipe's (`loadHandLandmarker`), or a stand-in in tests. */
type HandLandmarkerFactory = (options: HandLandmarkerOptions) => Promise<HandLandmarker>;
/** MediaPipe's hand landmarker, made from the page's copy of MediaPipe. */
declare const loadHandLandmarker: HandLandmarkerFactory;

/**
 * What the hands module reports, and how it is set up.
 */

/**
 * A session whose camera the hands are looked for in: the AR session (the
 * back camera, `ARSession`) or the face session (the front camera,
 * `FaceSession`, which can run without faces: `faces: 0`). Anything with
 * these two members will do.
 */
interface HandsCamera {
    /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback: (frame: unknown) => void): () => void;
    /** The camera's new frame in the frame being drawn, with its lens and where the camera was; null in the others. */
    cameraFrame(): ARCameraFrame | null;
    /** Called when the session's world begins afresh (the AR session has it): hands kept after they were lost are let go. */
    onReset?(callback: () => void): () => void;
    /** Whether the world has been levelled by the phone's sense of gravity (the AR session has it): hands kept from before are let go when it is. */
    readonly levelled?: boolean;
}
/** A hand found in the camera's picture. */
interface Hand {
    /**
     * A number that stays with the hand while it is followed from frame to
     * frame (a hand lost and found again gets a new one).
     */
    id: number;
    /**
     * Which hand it is: the person's own left or right, as the model tells,
     * its word weighed over the last second or so while the hand is followed
     * (the model's word can turn for a moment while a hand turns over).
     */
    side: HandSide;
    /** How sure the model is of `side`, 0.5 to 1 (its score in a hand's first look; then its scores weighed as `side` is). */
    sideScore: number;
    /**
     * The 21 points of the hand in the session's world, x, y and z of each in
     * turn (`HAND_JOINT_NAMES` gives their order: the wrist, then each finger
     * from its base to its tip). In metres from the camera, as for an average
     * hand (`HAND_SIZE`).
     */
    joints: Float32Array;
    /**
     * The wrist, and the hand's own axes there, as a quaternion [x, y, z, w]
     * from them to the world's: y along the hand towards the middle finger, z
     * out of the palm, x across (towards the thumb on a right hand, the little
     * finger on a left one).
     */
    wrist: {
        position: Vec3;
        rotation: Quat;
    };
    /** The middle of the palm (of the wrist and the four knuckles), with the same axes. */
    palm: {
        position: Vec3;
        rotation: Quat;
    };
    /** How far the middle of the palm is from the camera, along its line of sight, in metres, as for an average hand. */
    distance: number;
    /** How open the hand is: 0 a fist, 1 every finger stretched out. */
    openness: number;
    /** How far apart the tips of the thumb and the index finger are, in metres, as on an average hand. */
    pinch: number;
    /**
     * The forearm, at the hand's distance as placed. How wide: as the arm seen
     * in the picture behind the wrist, once it has been measured (`measured`),
     * otherwise an average arm's (`FOREARM_RADII`). Its width is measured once
     * and then stays as it is while the hand is followed (and when it is found
     * again where it was lost, within three seconds), and it is kept between
     * 0.8 and 1.25 times an average arm's width. Where it runs: as seen in the
     * picture lately (`seen`), followed as the wrist bends, otherwise straight
     * on from the hand. Make what goes round the wrist (a strap, a bracelet)
     * round it, on `position` and `rotation` (or attach it `at: 'forearm'`): as
     * many times wider as `radii[0]` is than `FOREARM_RADII[0]`. A watch's case
     * stays its own size.
     */
    forearm: Forearm;
    /** Where the model saw each point: 0 to 1 across and down the picture it looked at. */
    landmarks: readonly HandModelPoint[];
    /** The points as the model gives them: metres, about the hand's middle, in the camera's axes (x right, y down, z away). */
    worldLandmarks: readonly HandModelPoint[];
}
/** What `onFrame` callbacks are given. */
interface HandsFrame {
    /** The frame's time, in milliseconds (the page's clock). */
    time: number;
    /** Whether the hands were looked for in this frame (a new camera frame came); otherwise they are those of the last look. */
    looked: boolean;
    /** The hands found, at most `hands` of them. */
    hands: readonly Hand[];
}
/** What the hands report about themselves, for a readout. */
interface HandsDetails {
    /** Where the model runs: 'gpu' (the graphics chip), 'cpu', or null before it has started. */
    delegate: ModelDelegate | null;
    /** The model's time a frame, in milliseconds (averaged over the last second). */
    modelMs: number;
    /** Camera frames looked at in the last second. */
    looksPerSecond: number;
    /** How many hands were found in the last look. */
    found: number;
}
/** How the hands are set up (`Hands.create`). */
interface HandsOptions {
    /**
     * The session whose camera they are looked for in (see `HandsCamera`), or
     * several, for a page that offers both cameras: the hands are looked for
     * in whichever of them runs.
     */
    session: HandsCamera | readonly HandsCamera[];
    /** Where the page hosts MediaPipe's runtime. */
    mediapipe: MediaPipeFiles;
    /** Where the page hosts the hand model (`hand_landmarker.task`). */
    model: string;
    /**
     * The model's size in bytes, where the server compresses it (see
     * `MediaPipeFiles.wasmSize`). 7,819,105 for MediaPipe's float16 model 1.
     */
    modelSize?: number;
    /** How many hands to follow at most (1 or 2; 2 unless given). */
    hands?: number;
    /** Where the model runs: 'auto' (the graphics chip where the browser has WebGL 2, else the processor, and the processor if the graphics chip fails), 'gpu' or 'cpu'. */
    delegate?: 'auto' | ModelDelegate;
    /**
     * The least time between two looks, in milliseconds. Unless given, the
     * model looks at every new camera frame while it takes little time, and
     * less often where it takes long: never more than two thirds of the time.
     */
    every?: number;
    /**
     * How much a hand is steadied from look to look, 0 to 1 (0.5 unless
     * given): its wrist and its turn by a Kalman filter that trusts where the
     * wrist is seen across the picture far more than how far off it is and
     * how it is tilted, and most while the hand is still; its other points by
     * a speed-adaptive low-pass ("1 euro"). 0 gives each look as it is placed.
     * Whatever it is, a hand is kept to the reading of its picture it has been
     * placed by (see `steady.ts`).
     */
    smoothing?: number;
    /**
     * Whether each hand's forearm is measured in the camera's picture (`Hand.forearm`;
     * true unless given). It reads a small part of the picture about five
     * times a second for each hand, less often where that is slow, until the
     * width is set.
     */
    forearm?: boolean;
    /** Instead of MediaPipe's landmarker (tests). */
    landmarker?: HandLandmarkerFactory;
}
/** Where a thing attached to a hand goes (`attach`). */
interface HandAttachment {
    /** Which hand: 'left', 'right', or 'any' (the first found; unless given). */
    hand?: HandSide | 'any';
    /**
     * Where on it: 'wrist', 'palm' (unless given), 'forearm' (where the arm's
     * middle line passes the wrist, turned as the arm runs: see
     * `Hand.forearm`), or one of its 21 points (by name or number).
     */
    at?: 'wrist' | 'palm' | 'forearm' | HandJointName | number;
    /**
     * When the hand is lost: 'hide' it (unless given), or 'stay' where it was
     * for as long as the hand is kept, while the camera's picture still shows
     * its arm there (see `Hands.keptHand`). For what is worn on the wrist,
     * which a person brings the phone close to look at: the fingers then
     * leave the view, and the model loses the hand.
     */
    whenLost?: 'hide' | 'stay';
}

/**
 * Hands, found by Google's MediaPipe in the camera's picture of a session
 * (the AR session's back camera, or the face session's front camera), and
 * placed in that session's world.
 *
 * The hands ride on the session: every frame drawn in which a new camera
 * frame came, the model looks at it (on the page, before the scene is
 * drawn), and each hand's 21 points are put on their lines of sight at the
 * distance an average hand would be (see `geometry.ts`). What is drawn on a
 * hand therefore lies over the picture of it; its distance and size are
 * those of an average hand. From look to look a hand is kept to the way
 * its picture was read and its pose is steadied (see `steady.ts`). Its
 * forearm is measured in the picture once, so that what goes round it can
 * be made as wide as the arm seen (see `forearm.ts`). A hand lost while its
 * arm is still in view (the phone brought close to the wrist) can be kept
 * where it was, with what is worn on it (see `kept.ts`).
 *
 * @example
 * ```ts
 * const hands = await Hands.create({ session, mediapipe, model });
 * hands.attach(watch, { hand: 'left', at: 'wrist' });
 * hands.onFrame(({ hands: found }) => {
 *   for (const hand of found) if (hand.pinch < 0.02) sparkle(hand.joints);
 * });
 * ```
 */

/** The most hands followed. */
declare const MOST_HANDS = 2;
declare class Hands {
    /**
     * Set the hands up on a session, before the tap that starts it: MediaPipe's
     * runtime and the hand model begin to load at once (19 MB the first time,
     * about 11 MB over the wire where the server compresses the WebAssembly;
     * the runtime is shared with the face module). The hands are looked for
     * whenever the session runs, once the model is ready.
     */
    static create(options: HandsOptions): Promise<Hands>;
    private readonly sessions;
    /** The session the last camera frame came from: hands are not followed from one camera to another. */
    private lastSession;
    private readonly most;
    private readonly smoothing;
    private readonly fitArms;
    private readonly factory;
    private readonly load;
    private landmarker;
    private coming;
    private failure;
    /** While the processor is being tried after the graphics chip failed. */
    private switching;
    private closed;
    private followed;
    private lost;
    private found;
    /** Hands lost lately, as they were last placed, kept while their arms are still seen there (`keptHand`), by side. */
    private kept;
    /** When `keptHand` was last asked for (the page's clock). */
    private keepAsked;
    /** Whether each session's world was levelled at the last frame drawn: a world levelled since has turned under what is kept. */
    private readonly levelledBefore;
    /** What the forearm is read from, and how long the last measure took (milliseconds), to measure less often where it is slow. */
    private readonly armPicture;
    private armMs;
    private nextId;
    private lastLook;
    /** When the last look began (page time), and whether the model has looked at all where it runs now. */
    private lastLookAt;
    private warm;
    /** The least time between two looks, in milliseconds, where the page gives one. */
    private readonly every;
    /** Whether where the model runs was left to the module (`delegate: 'auto'`). */
    private readonly chosen;
    /** When the last camera frame came (page time), to let go of hands when frames stop. */
    private lastCameraFrame;
    private readonly looks;
    private readonly attached;
    private readonly frames;
    private readonly errors;
    private readonly stopFrames;
    private constructor();
    /** Load MediaPipe and the model (begun by `create`). Rejects with a message for people. */
    prepare(): Promise<void>;
    /** Whether the model is ready, so that hands are looked for whenever the session runs. */
    get ready(): boolean;
    /** Why the hands cannot be looked for (a message for people, `ARSessionError`), or null. */
    get error(): unknown;
    /** How far MediaPipe's runtime and the hand model have come (see `FaceSession.loading`). */
    get loading(): ModelLoading;
    /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
    onLoading(callback: (loading: ModelLoading) => void): () => void;
    /** The hands found in the last look, the one followed longest first. */
    get hands(): readonly Hand[];
    /** A hand: the left, the right (the likelier one, where the model says two are), or the one followed longest ('any', unless given). */
    hand(which?: HandSide | 'any'): Hand | null;
    /**
     * A hand lost lately, as it was when last placed, kept while the camera's
     * picture still shows its arm where it was: the left, the right, or the
     * one lost last ('any', unless given). The model finds a hand by its palm
     * and fingers, and loses it when they leave the view, as when the phone
     * is brought close to the wrist; its arm is compared with the picture
     * four times a second where something worn on it would sit (see
     * `kept.ts`). Null while that hand is found (`hand`), and once its arm is
     * no longer seen there. Hands are kept only while something is attached
     * with `whenLost: 'stay'`, or while this is asked for (each frame).
     */
    keptHand(which?: HandSide | 'any'): Hand | null;
    private keptOf;
    /** Whether lost hands are kept: while something attached asks to stay, or `keptHand` is asked for. */
    private get keeping();
    /** What the hands report about themselves, for a readout. */
    get details(): HandsDetails;
    /**
     * Keep `object` on a hand: on its wrist, the middle of its palm or one of
     * its points, turned as the hand is (y along the hand towards the fingers,
     * z out of the palm), in every frame. It is shown while that hand is found
     * and, when the hand is lost, hidden, or with `whenLost: 'stay'` left
     * where it was for as long as the hand is kept (`keptHand`). It must be a
     * child of the scene itself; its children are in the hand's own axes, in
     * metres.
     */
    attach(object: Object3D, { hand, at, whenLost }?: HandAttachment): void;
    /** Stop keeping `object` on a hand; it stays where it was. */
    detach(object: Object3D): void;
    /** Whether `object` is kept on a hand. */
    attaches(object: Object3D): boolean;
    /** Called with every frame drawn, once the hands of that frame are known, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback: (frame: HandsFrame) => void): () => void;
    /** Called when the model cannot be loaded, or fails on a frame. */
    onError(callback: (err: unknown) => void): () => void;
    /** Stop looking for hands, and let the model go. Whatever is attached stays where it is, hidden. */
    close(): void;
    private frame;
    /** Whether the model may look again: not while it would take more than its share of the page's time. */
    private due;
    /** The model failed on a frame: on the graphics chip, chosen here, the processor is tried; otherwise the hands are given up. */
    private modelFailed;
    /** No hand is found from here on: what was on one is let go, and the page is told why. */
    private giveUp;
    private tell;
    /** The hands of a look (at `time`, as the model was told; `now` on the page's clock), each followed on from the last look where it can be. */
    private take;
    /** A followed hand lost at `now`: kept as it was, where something asks for that and its arm was looked at lately. */
    private keep;
    /** Each kept hand's arm compared with `frame` now and then (at `now`, the page's clock): let go once it is no longer seen where it was. */
    private checkKept;
    /** The hand lost lately nearest to where a hand is seen now, taken from those lost; null where none is near enough. */
    private lostNear;
    private follow;
}
/** How open a hand is, 0 to 1, from how straight its four fingers are. */
declare function opennessOf(world: readonly HandModelPoint[]): number;

/**
 * A hand drawn into the depth only, so that what lies behind the real hand
 * in the picture is hidden by it: the face of a watch on the back of the
 * wrist while the palm is turned to the camera, a flame in the palm while
 * its back is. Made with the page's own copy of Three.js; the module
 * imports none.
 *
 * Its shape is an average hand's: rounded bones between the 21 points, a
 * slab for the palm, and the forearm as an elliptic cylinder from the wrist,
 * as wide as the hand's forearm was measured (`Hand.forearm`).
 */

type Three = typeof ThreeModule;
interface HandOccluderOptions {
    /** Added to every radius, in metres (0 unless given): a little more hides more of what is behind an edge, and also what is just in front of it. */
    grow?: number;
    /** How far the forearm reaches back from the wrist, in metres (0.25 unless given; 0 for none). */
    forearm?: number;
}
declare class HandOccluder {
    /** Add it to the scene, left at the origin, unturned: it is laid in the world. */
    readonly object: Group;
    private readonly bones;
    private readonly ends;
    private readonly palm;
    private readonly forearm;
    private readonly palmPositions;
    private readonly grow;
    private readonly reach;
    private readonly matrix;
    private readonly turn;
    private readonly at;
    private readonly size;
    private readonly up;
    private readonly along;
    constructor(THREE: Three, { grow, forearm }?: HandOccluderOptions);
    /** Put it on `hand` (hidden if it is null). */
    update(hand: Hand | null): void;
    dispose(): void;
}

/**
 * What the A-Frame components of the AR session and of the optional modules
 * (faces) share: what they need of A-Frame, and how a scene is readied for a
 * session that moves its camera and draws in its frame loop.
 */

/** What the components need of A-Frame (the `AFRAME` the page has). */
interface AFrameLike {
    registerComponent(name: string, definition: object): unknown;
    /** The components registered so far, by name. */
    components: Record<string, unknown>;
    /** The copy of Three.js A-Frame draws with. */
    THREE: typeof ThreeModule;
}

/**
 * Hands in an A-Frame scene (tried with A-Frame 1.8), on the scene's own
 * session: the AR session's (`quar-ar`, the back camera) or the face
 * session's (`quar-face`, the front camera). Three components:
 *
 * - `quar-hands`, on `<a-scene>` beside `quar-ar` or `quar-face`: looks for
 *   hands in that session's camera.
 * - `quar-hand`: keeps its entity on a hand (`hand`: left, right or any), at
 *   its wrist, the middle of its palm or one of its 21 points (`at`), turned
 *   as the hand is, and shows it only while that hand is found. Its children
 *   are in the hand's own axes, in metres (y along the hand towards the
 *   fingers, z out of the palm).
 * - `quar-hand-occluder`: hides what is behind the hand and the forearm,
 *   drawing nothing itself; on an entity left at the origin, unturned.
 *
 * Register them once, before A-Frame starts the scene (from a module script,
 * before anything is awaited), after or before the session's own.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar quar-hands xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-hand="hand: any; at: indexTip"><a-sphere radius="0.01" color="gold"></a-sphere></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   registerHandsAFrame(AFRAME, { mediapipe, model });
 * </script>
 * ```
 */

/** The hands' options, for every scene with `quar-hands`: where MediaPipe and the model are hosted, at least. */
type AFrameHandsOptions = Omit<HandsOptions, 'session'>;
/** The components' names. */
declare const HANDS_AFRAME_COMPONENTS: readonly ["quar-hands", "quar-hand", "quar-hand-occluder"];
/** The hands of a scene with `quar-hands`, once its session is made. */
declare function aframeHands(scene: Element): Promise<Hands>;
/**
 * Register the components with A-Frame (`AFRAME`), with the hands' options
 * for every scene that has `quar-hands` (its own attributes `hands`,
 * `delegate` and `smoothing` come first). Call it once, before A-Frame
 * starts the scene; a second call changes nothing.
 */
declare function registerHandsAFrame(aframe: AFrameLike, options: AFrameHandsOptions): void;

export { ARSessionError, ArmFollower, FINGERTIPS, FOREARM_RADII, HANDS_AFRAME_COMPONENTS, HAND_JOINT_NAMES, HAND_POINTS, HAND_SIZE, HandOccluder, Hands, MOST_HANDS, PALM_SHAPE, aframeHands, fetchBytes, findForearm, forearmLines, handAxes, handInCamera, handInWorld, handSize, hasWasmSimd, hasWebGL2, lengthToRead, linesAlong, loadHandLandmarker, locateForearm, measureForearm, opennessOf, palmLength, palmMiddle, pointsApart, quaternionFromAxes, registerHandsAFrame, skinColour, straightArm, turn };
export type { AFrameHandsOptions, ARCameraFrame, ArmAxis, ArmLine, BytesProgress, Forearm, ForearmFound, ForearmLine, ForearmReading, ForearmWidth, Hand, HandAttachment, HandCategory, HandInCamera, HandJointName, HandLandmarker, HandLandmarkerFactory, HandLandmarkerOptions, HandModelPoint, HandModelResult, HandOccluderOptions, HandSide, HandsCamera, HandsDetails, HandsFrame, ModelLoading as HandsLoading, HandsOptions, Lens, MediaPipeFiles, ModelDelegate, ModelLoading, PictureLine, Pixels, Quat, Vec3 };
