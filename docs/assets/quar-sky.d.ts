// The declarations of quar-sky.js, built from sdk/src/modules/sky by `npm run build:site` (in sdk/). Do not edit by hand.
import * as ThreeModule from 'three';
import { Mesh, ShaderMaterial, DataTexture, Matrix3, Vector4, Vector2, Material } from 'three';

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
type Vec3 = [number, number, number];
/** A rotation, as a unit quaternion `[x, y, z, w]`. */
type Quat = [number, number, number, number];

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
    position: Vec3;
    /** How it was turned: from the camera's own axes (X right, Y up, looking along -Z, as a Three.js camera's) to the world's. */
    rotation: Quat;
    /** When it was taken, in milliseconds on the page's clock; later for each new frame. */
    time: number;
}

/**
 * The camera's frame as the sky model sees it, and the way back.
 *
 * The model looks at an upright picture, the sky at its top: one 144 pixels
 * wide and 256 high (`MODEL_SHORT` by `MODEL_LONG`). A frame is turned by
 * quarter turns until the world's up is at its top (by the camera's turn in
 * the world, so a phone held sideways with its screen locked upright still
 * shows the model an upright picture), then scaled to the model's picture.
 * An upright picture wider than it is high goes to the model laid out for
 * landscape pictures (256 by 144, see `segmenter.ts`).
 *
 * A frame of another shape is squeezed into the model's, up to 1.35 times
 * (`MOST_SQUEEZE`: a 3:4 frame into 9:16), and its middle is cut out beyond
 * that. Measured on 213 views of three real panoramas (CC0, Poly Haven),
 * against what the model says of the same directions looking at them
 * upright in its own shape: 3:4 frames squeezed agreed at 0.98 (intersection
 * over union of the sky), 9:20 frames 0.99, landscape frames through the
 * model laid out for landscape 0.97, and turned on their side for the
 * portrait model 0.49 to 0.55, some views at 0. So a wide frame is never
 * turned on its side: until the landscape model is ready its middle is cut
 * out (0.94 on that middle), and the map fills the sides.
 *
 * Pixels are counted from the top left; a pixel's middle is at +0.5. A
 * frame's lens is in its own pixels (`ARCameraFrame`), and the camera's axes
 * are a Three.js camera's: X right, Y up, looking along -Z.
 */

/** The model's picture, upright: this many pixels across its shorter side... */
declare const MODEL_SHORT = 144;
/** ...and this many along its longer side. */
declare const MODEL_LONG = 256;
/** Quarter turns anticlockwise. */
type Turn = 0 | 1 | 2 | 3;
/** A 3 by 3 matrix, row by row. */
type Mat3 = [number, number, number, number, number, number, number, number, number];
/** An affine map of the plane, as a canvas's `setTransform` takes it: (x, y) to (a x + c y + e, b x + d y + f). */
type Affine = readonly [number, number, number, number, number, number];
/**
 * How one frame became the model's picture: the frame's size and lens, the
 * quarter turns it was given, the model's picture, and where the camera was
 * turned in the world.
 */
interface Framing {
    /** The frame's size, in its pixels. */
    width: number;
    height: number;
    /** Its lens, in its pixels. */
    fx: number;
    fy: number;
    cx: number;
    cy: number;
    /** Quarter turns anticlockwise given to the frame. */
    turn: Turn;
    /** The model's picture: 144 by 256, or 256 by 144 for the model laid out for landscape. */
    modelWidth: number;
    modelHeight: number;
    /** From the frame's pixels to the model's. */
    toModel: Affine;
    /** From the model's pixels to the frame's. */
    toFrame: Affine;
    /** From the camera's axes to the world's (row by row). */
    rotation: Mat3;
}
/**
 * The quarter turns that put the world's up at the top of the picture, for
 * a camera turned `rotation` (from its axes to the world's, Y up). The turn
 * changes only once up is clearly nearer another side, and not while the
 * camera looks nearly straight up or down, where up is no side of the
 * picture.
 */
declare function uprightTurn(rotation: Mat3, before?: Turn): Turn;
/** How much a frame of another shape may be squeezed into the model's picture: beyond this, its middle is cut out. */
declare const MOST_SQUEEZE = 1.35;
/**
 * How a frame is to be shown to the model: its quarter turns (`upright`, the
 * turn that puts the world's up at the top), and the model's picture:
 * portrait (144 by 256), or laid out for landscape (256 by 144) for a wide
 * frame where `landscape` is ready. A wide frame without it has its middle
 * cut out for the portrait model.
 */
declare function chooseFraming(frame: ARCameraFrame, rotation: Mat3, upright: Turn, landscape: boolean): Framing;

/**
 * The sky model, run by Google's MediaPipe image segmenter, loaded from
 * wherever the page hosts it (see `../mediapipe.ts`).
 *
 * The model is 8th Wall's (MIT): a picture 144 pixels wide and 256 high in,
 * twenty classes out, the sky first. It is a network of convolutions only,
 * so the same network looks at a picture 256 wide and 144 high once the
 * sizes written into the file are swapped (`landscapeModel`): every
 * picture-sized tensor's height and width, and the four sizes its resizes go
 * to. That copy is made in memory from the bytes fetched, for upright
 * pictures wider than they are high.
 */

/** What one look gives: how likely each pixel is sky, and the class of each, row by row from the top. */
interface SkySegmentation {
    sky: Float32Array;
    classes: Uint8Array | null;
    width: number;
    height: number;
}
/** A loaded sky model. */
interface SkySegmenter {
    readonly delegate: ModelDelegate;
    /** The picture it looks at: width and height. */
    readonly size: readonly [number, number];
    /** Look at a picture of the model's size; `timeMs` must grow from one call to the next. */
    segment(source: TexImageSource, timeMs: number): SkySegmentation;
    close(): void;
}
/** How a segmenter is made. */
interface SkySegmenterOptions {
    files: MediaPipeFiles;
    /** The model's bytes (portrait, or laid out for landscape). */
    model: Uint8Array;
    /** The WebAssembly's bytes, where they were fetched already (MediaPipe fetches `files.wasm` itself otherwise). */
    wasm?: Uint8Array;
    delegate: ModelDelegate;
}
/** What makes a segmenter: MediaPipe's (`loadSkySegmenter`), or a stand-in in tests. */
type SkySegmenterFactory = (options: SkySegmenterOptions) => Promise<SkySegmenter>;
/** MediaPipe's image segmenter with the sky model, made from the page's copy of MediaPipe. */
declare const loadSkySegmenter: SkySegmenterFactory;
/** The picture a model looks at: its width and height, from its input's shape [1, height, width, 3]. */
declare function modelPictureSize(bytes: Uint8Array): [number, number];
/**
 * The model laid out for pictures as wide as it was high, and as high as it
 * was wide: a copy of `bytes` in which every picture-sized tensor [1, H, W,
 * C] (one not held in the file: the weights are left alone) is [1, W, H,
 * C], and each bilinear resize goes to the swapped size. The convolutions
 * are the same, so the network looks at an upright landscape picture as it
 * looks at an upright portrait one. Refuses a model it would break: one with
 * an operator that depends on the picture's shape otherwise (a reshape), or
 * a resize to a size that is not a constant.
 */
declare function landscapeModel(bytes: Uint8Array): Uint8Array;

/**
 * What the sky module reports, and how it is set up.
 */

/**
 * A session whose camera the sky is looked for in: the AR session (the back
 * camera, `ARSession`), or anything else with these two members (a face
 * session without faces gives the front camera's).
 */
interface SkyCamera {
    /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback: (frame: unknown) => void): () => void;
    /** The camera's new frame in the frame being drawn, with its lens and where the camera was; null in the others. */
    cameraFrame(): ARCameraFrame | null;
    /** Called when tracking starts afresh and the world with it (the AR session has it). */
    onReset?(callback: () => void): () => void;
    /**
     * Whether the world has been levelled by the phone's sense of gravity (the
     * AR session has it). On the engine the world is turned when it is, by as
     * much as the phone was tilted at the start, and the sky seen before is
     * then let go: it lies in the old world's directions.
     */
    readonly levelled?: boolean;
}
/** How the sky is looked for. */
interface SkyOptions {
    /** The session (or sessions: one runs at a time) whose camera the sky is looked for in. */
    session: SkyCamera | readonly SkyCamera[];
    /** Where the page hosts MediaPipe's runtime (shared with the face and hands modules). */
    mediapipe: MediaPipeFiles;
    /** Where the page hosts the sky model (`sky_segmenter-8thwall-float16-1.tflite`). */
    model: string;
    /** The model's size in bytes, for telling how far loading has come where the server compresses it: 2,528,624. */
    modelSize?: number;
    /** Where the model runs: 'auto' (the graphics chip where the browser has WebGL 2, else the processor), 'gpu' or 'cpu'. */
    delegate?: 'auto' | ModelDelegate;
    /**
     * How much the mask is steadied from one look to the next, 0 to 1 (0.5
     * unless given): at 0 each look is taken as it is; higher, its edges
     * flicker less and follow what moves in front of the sky later.
     */
    smoothing?: number;
    /**
     * The least time between two looks, in milliseconds. Unless given, the
     * model looks at every new camera frame while it takes little time, and
     * less often where it takes long: never more than a third of the time.
     */
    every?: number;
    /** What makes the segmenter: MediaPipe's, unless a test hands in a stand-in. */
    segmenter?: SkySegmenterFactory;
}
/**
 * The sky as the model saw it in its last look: one value per pixel of the
 * picture it looked at (`width` by `height` of the view: 144 by 256, or 256
 * by 144 for a picture wider than high; rows from the top), steadied from
 * look to look.
 */
interface SkyLook {
    /** How likely each pixel is to be sky, 0 to 1. */
    sky: Float32Array;
    /** How likely each pixel is to be ground (a road, grass, sand, a floor...), 0 to 1. */
    ground: Float32Array;
    /** The class the model gave each pixel in this look (`SKY_CLASSES` names them). */
    classes: Uint8Array;
    /** How much of the picture is sky: the share of its pixels more likely sky than not. */
    share: number;
    /** When the camera took the picture (milliseconds on the page's clock). */
    time: number;
}
/** What `Sky.onFrame` is told, with every frame drawn. */
interface SkyFrame {
    /** The frame's time (`performance.now()`). */
    time: number;
    /** Whether the model looked at a new camera frame in this frame. */
    looked: boolean;
    /** How much of the camera's view was sky in the last look, 0 to 1. */
    share: number;
}
/** What the sky reports about itself, for a readout. */
interface SkyDetails {
    /** Where the model runs, once it does. */
    delegate: ModelDelegate | null;
    /** How long a look takes the model, in milliseconds, averaged over the last second. */
    modelMs: number;
    /** How many camera frames the model looked at in the last second. */
    looksPerSecond: number;
    /** How much of the view was sky in the last look, 0 to 1. */
    share: number;
    /**
     * How the camera's picture was turned for the model, which looks at
     * pictures with the sky at the top: quarter turns anticlockwise (0 to 3),
     * by which way is up in the world.
     */
    turn: number;
}

/**
 * The sky in the camera's view, steadied from look to look.
 *
 * Each look gives, for every pixel of the model's picture, how likely it is
 * to be sky. From one look to the next the camera turns, so the last look's
 * values are first carried to where the same lines of sight fall in the new
 * picture (the sky is so far off that only the camera's turn moves it), then
 * the new look is mixed in. A pixel whose line of sight the last look did not
 * see takes the new look's value as it is. What moves in front of the sky
 * (a bird, a branch in the wind) is followed a look or two late; the edges
 * flicker less.
 *
 * The ground is kept the same way, from the class the model gives each pixel
 * (a road, grass, sand...). It is not so far off, so carried over by the turn
 * alone it is placed as well as the camera holds still between two looks: a
 * thirtieth of a second, mostly.
 */

/**
 * The model's classes, in the order of its outputs (8th Wall's names for
 * them, `reality/engine/semantics/semantics-classifier.cc`).
 */
declare const SKY_CLASSES: readonly ["sky", "ground", "natural_ground", "artificial_ground", "water", "person", "building", "flower", "foliage", "tree_trunk", "pet", "sand", "grass", "tv", "dirt", "vehicle", "road", "food", "loungeable", "snow"];
/** The classes counted as ground: what a person stands on out of doors (not water). */
declare const GROUND_CLASSES: readonly number[];
/** What one look gave: how likely each pixel is sky, the class of each (if the model gave them), and how the frame became the picture. */
interface Look {
    sky: Float32Array;
    classes: Uint8Array | null;
    framing: Framing;
    time: number;
}
/** The sky (and the ground) of the last look, steadied. */
declare class SkyView implements SkyLook {
    sky: Float32Array<ArrayBuffer>;
    ground: Float32Array<ArrayBuffer>;
    classes: Uint8Array<ArrayBuffer>;
    share: number;
    time: number;
    /** How the last look's frame became the model's picture; null before the first look. */
    framing: Framing | null;
    /** Bumped with every look, so that what is drawn from the view knows when to change. */
    version: number;
    private sights;
    private sightsFor;
    /** The model's picture's size in the last look. */
    get width(): number;
    get height(): number;
    /** Forget what was seen: the next look is taken as it is. */
    forget(): void;
    /** Take a look in: mixed with the last one, carried over by the camera's turn between them. */
    take(look: Look, smoothing: number): void;
    /** How likely the line of sight `direction` (in the world, any length) is sky, as the last look saw it: null where it did not see it. */
    skyAlong(direction: readonly [number, number, number]): number | null;
}

/**
 * Where the sky has been seen, all round: a map of the world's directions
 * (a degree of latitude and longitude each), each with how likely it is sky
 * and how lately it was seen.
 *
 * The sky is so far off that only the direction counts, so every look is
 * written into the map by the camera's turn, and the map tells where the sky
 * is in directions the last look did not see: the edge of the view that came
 * in while the camera turned since, or the sky behind the person. What is not
 * seen again fades in some seconds, since the world's directions drift a
 * little as tracking goes on.
 *
 * What is drawn from the map (`pack`) also guesses the directions not seen
 * lately, from what was seen beside them at the same height and below them:
 * at a turn's leading edge, what comes into view before the model has looked
 * at it is drawn as the sky beside it, not left as the day showing through a
 * night. A guess is never taken for a sight: `skyAt` says nothing of it.
 *
 * Directions: longitude from straight ahead at the session's start (-Z)
 * towards +X, latitude up from the horizon. Row 0 is straight up, column 0
 * straight behind.
 */

/** The map's columns (longitude) and rows (latitude): a degree each. */
declare const MAP_WIDTH = 360;
declare const MAP_HEIGHT = 180;
declare class SkyMap {
    /** How likely each direction is sky, 0 to 1, row by row. */
    readonly sky: Float32Array<ArrayBuffer>;
    /** How lately each direction was seen: 1 in the last look, fading towards 0. */
    readonly seen: Float32Array<ArrayBuffer>;
    /** Bumped with every change, so that what is drawn from the map knows when to change. */
    version: number;
    private time;
    /** The most any cell of each row is trusted (or a little more): rows trusted no more than `NOTHING` are not guessed along. */
    private readonly rowTrust;
    /**
     * The map as drawn: how far each direction is trusted (seen or guessed),
     * and how likely it is sky times that trust (so that the blend weighs it).
     */
    private readonly drawnTrust;
    private readonly drawnWeighed;
    /** Rows of the blend, blended across (how likely sky weighed, then how far trusted), and the sky carried up each column. */
    private readonly rowAbove;
    private readonly rowHere;
    private readonly rowBelow;
    private readonly carried;
    /** Forget everything seen. */
    forget(): void;
    /** Write the view's last look into the map. */
    take(view: SkyView): void;
    /** How likely a direction is sky, where it was seen lately; null where it was not. */
    skyAt(direction: readonly [number, number, number], trusted?: number): number | null;
    /**
     * The map as it is drawn, two bytes a direction (how likely sky, and how
     * far that is trusted), row by row, into `into` (MAP_WIDTH * MAP_HEIGHT * 2
     * bytes). Where a direction was seen, what was seen, as lately as it was;
     * where it was not seen lately, what its neighbours say (`guess`), trusted
     * as far as they are and less with the distance from them. Each cell is
     * then blended with its neighbours (`blend`), so that the edges between
     * what is sky and what is not, and between what was seen and what is
     * guessed, do not show the map's degree steps.
     */
    pack(into: Uint8Array): void;
    /**
     * What each direction of the first `rows` rows is likely to be, and how far
     * that is trusted (`drawnWeighed`, `drawnTrust`): what was seen there, and
     * where it was not seen lately, what was seen beside it at the same height
     * (both ways round, the nearest first) and below it (sky goes on up;
     * nothing else does, and what is seen not to be sky stops it). A guess is
     * trusted as far as what it comes from, by e less over `GUESS_REACH_DEG`,
     * so it fades as the map does.
     */
    private guess;
    /**
     * The first `rows` rows blended, [1 2 1] across (the row's ends meeting)
     * and down (the top row with itself beyond the pole, and nothing below
     * the last row drawn), how likely sky weighed by how far it is trusted,
     * so that what is not trusted does not darken what is. Each row is
     * blended across as it is reached, and written once the row below it has
     * been.
     */
    private blend;
    /** A row blended [1 2 1] across, its ends meeting, into `out`: how likely sky weighed, then how far trusted. */
    private across;
    /** Let what was seen fade, by the time since the last look. */
    private fade;
}

/**
 * The sky, found by 8th Wall's sky model (run by Google's MediaPipe) in the
 * camera's picture of a session, and kept in that session's world.
 *
 * The sky rides on the session: every frame drawn in which a new camera
 * frame came, the model looks at it (on the page, before the scene is
 * drawn) unless it looked a moment ago, turned so that the sky is at the top
 * whichever way the phone is held. What it saw is steadied from look to look
 * (`view.ts`) and written into a map of the world's directions (`map.ts`),
 * which says where the sky is beyond the edge of the last look. `SkyMask`
 * (`shader.ts`) hands both to Three.js, so that a new sky, or anything far
 * off, is drawn only where the real sky is, behind roofs and trees.
 *
 * @example
 * ```ts
 * const sky = await Sky.create({ session, mediapipe, model });
 * const mask = new SkyMask(THREE, sky);
 * scene.add(new SkyLayer(THREE, mask, { fragment: NIGHT }).object);
 * mask.apply(balloon.material);
 * ```
 */

declare class Sky {
    /**
     * Set the sky up on a session, before the tap that starts it: MediaPipe's
     * runtime and the sky model begin to load at once (14 MB the first time,
     * about 6 MB over the wire where the server compresses the WebAssembly;
     * the runtime is shared with the face and hands modules). The sky is
     * looked for whenever the session runs, once the model is ready.
     */
    static create(options: SkyOptions): Promise<Sky>;
    /** The sky as the last look saw it, steadied. */
    readonly view: SkyView;
    /** Where the sky has been seen, all round. */
    readonly map: SkyMap;
    private readonly sessions;
    private lastSession;
    /** Whether each session's world was levelled at the last frame drawn. */
    private readonly levelledBefore;
    private readonly smoothing;
    private readonly every;
    private readonly factory;
    private readonly load;
    private readonly files;
    /** The model's bytes as fetched, for the copy laid out for landscape. */
    private modelBytes;
    private portrait;
    /** The model laid out for landscape pictures, made the first time one is wanted. */
    private wide;
    private wideComing;
    private coming;
    private failure;
    /** While the processor is being tried after the graphics chip failed. */
    private switching;
    private closed;
    private turn;
    private lastLook;
    /** When the last look began (page time). */
    private lastLookAt;
    /** Whether the model has looked at all where it runs now. */
    private warm;
    /** Whether where the model runs was left to the module (`delegate: 'auto'`). */
    private readonly chosen;
    /** When the last camera frame came (page time), to let go of the view when frames stop. */
    private lastCameraFrame;
    private readonly looks;
    private readonly canvases;
    private scratch;
    private readonly frames;
    private readonly errors;
    private readonly stops;
    private constructor();
    /** Load MediaPipe and the model (begun by `create`). Rejects with a message for people. */
    prepare(): Promise<void>;
    /** Whether the model is ready, so that the sky is looked for whenever the session runs. */
    get ready(): boolean;
    /** Why the sky cannot be looked for (a message for people, `ARSessionError`), or null. */
    get error(): unknown;
    /** How far MediaPipe's runtime and the sky model have come (see `FaceSession.loading`). */
    get loading(): ModelLoading;
    /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
    onLoading(callback: (loading: ModelLoading) => void): () => void;
    /** How much of the camera's view was sky in the last look, 0 to 1. */
    get share(): number;
    /**
     * How likely a direction in the world is sky (any length): as the last look
     * saw it, or where it did not see it, as the map remembers it; null where
     * neither knows.
     */
    skyAt(direction: readonly [number, number, number]): number | null;
    /** What the sky reports about itself, for a readout. */
    get details(): SkyDetails;
    /** Called with every frame drawn, once the sky of that frame is known, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback: (frame: SkyFrame) => void): () => void;
    /** Called when the model cannot be loaded, or fails on a frame. */
    onError(callback: (err: unknown) => void): () => void;
    /** Forget the sky seen so far (the world starts afresh, or another camera runs). */
    forget(): void;
    /** Stop looking for the sky, and let the model go. */
    close(): void;
    private frame;
    /** Whether the model may look again: not while it would take more than its share of the time. */
    private due;
    /** Look at a camera frame. */
    private look;
    /** Make the model laid out for landscape pictures, where it runs now. */
    private makeWide;
    /** The model failed on a frame: on the graphics chip, chosen here, the processor is tried; otherwise the sky is given up. */
    private modelFailed;
    /** Stop looking for the sky, saying why. */
    private giveUp;
    private tell;
    /** A canvas of the model's picture's size. */
    private canvas;
    /** A canvas the size of a frame, for one given as `ImageData`. */
    private scratchCanvas;
}

/**
 * The sky handed to Three.js: a mask any material can be drawn through, and
 * a layer that draws a new sky where the real one is. Made with the page's
 * own copy of Three.js; the module imports none.
 *
 * The mask is two textures and a few uniforms (`SkyMask`): the last look,
 * steadied, with how it was taken (so that a direction in the world is
 * looked up where that look saw it, exactly where the camera's picture shows
 * it), and the map of where the sky has been seen all round, for directions
 * outside that look (and where it was not seen lately, what was seen beside
 * it at the same height says: `SkyMap.pack`). `SKY_GLSL` holds the
 * functions that read them: `quarSkyAt(direction)` is how much a direction
 * in the world is sky, 0 to 1.
 *
 * `SkyLayer` is drawn before anything else, all over the view: where the sky
 * is, the page's new sky; elsewhere, what the page lays over the rest of the
 * picture (a dark blue for night, say), or nothing. Things far off are given
 * the mask (`SkyMask.apply`) so that they show only where the sky is, behind
 * roofs and trees.
 */

type Three = typeof ThreeModule;
/**
 * GLSL for reading the sky (the uniforms of `SkyMask.uniforms`):
 * `quarSkyMasks(direction)` gives, for a direction in the world (any
 * length), how much it is sky (x) and ground (y), each 0 to 1, and how much
 * of it the last look saw (z); `quarSkyAt(direction)` the first alone.
 */
declare const SKY_GLSL: string;
/** The uniforms `SKY_GLSL` reads. */
interface SkyUniforms {
    quarSkyView: {
        value: DataTexture;
    };
    quarSkyMap: {
        value: DataTexture;
    };
    quarSkyCamera: {
        value: Matrix3;
    };
    quarSkyLens: {
        value: Vector4;
    };
    quarSkyToView: {
        value: Matrix3;
    };
    quarSkyViewSize: {
        value: Vector2;
    };
    quarSkyFresh: {
        value: number;
    };
    quarSkyEdges: {
        value: Vector2;
    };
    [name: string]: {
        value: unknown;
    };
}
/** How the mask passes from what is not sky to what is. */
interface SkyMaskOptions {
    /**
     * The model's likelihood of sky below which nothing of the new sky shows,
     * and above which all of it does ([0.35, 0.65] unless given): closer
     * together, harder edges; further apart, softer ones.
     */
    edges?: readonly [number, number];
}
/**
 * The sky as textures and uniforms for Three.js, kept up to date with every
 * look. One mask serves every material drawn through it.
 */
declare class SkyMask {
    private readonly THREE;
    private readonly sky;
    /** The uniforms `SKY_GLSL` reads: add them to a `ShaderMaterial`'s own. */
    readonly uniforms: SkyUniforms;
    /** The GLSL that reads them (`SKY_GLSL`). */
    readonly glsl: string;
    private readonly viewData;
    private readonly mapData;
    private viewVersion;
    /** The materials drawn through it already. */
    private readonly masked;
    private mapVersion;
    private shape;
    private readonly stop;
    constructor(THREE: Three, sky: Sky, options?: SkyMaskOptions);
    /** Bring the textures and uniforms up to date with the sky's last look (done with every frame the sky is told of). */
    update(): void;
    /**
     * Draw a material only where the sky is: its alpha is multiplied by how
     * much the direction from the camera to each of its points is sky, so that
     * what it covers shows behind roofs and trees. For Three.js's own materials
     * (a `ShaderMaterial` includes `SKY_GLSL` and multiplies by `quarSkyAt`
     * itself). The material is made transparent.
     */
    apply(material: Material): void;
    /** Stop following the sky, and let the textures go. */
    dispose(): void;
}
/** What a `SkyLayer` draws. */
interface SkyLayerOptions {
    /**
     * GLSL defining `vec4 skyColour(vec3 direction)`: the colour of the new
     * sky in a direction of the world (of unit length), premultiplied by its
     * alpha (an alpha below 1 lets the real sky show through); and, if the
     * layer lays anything over the rest of the picture,
     * `vec4 groundColour(vec3 direction, float ground)`, premultiplied too,
     * with how much that direction is ground (0 to 1). Colours are written as
     * they are shown, without tone mapping or conversion: the camera's picture
     * under them is shown as it is. Each is worked out only where it shows:
     * `skyColour` where the mask finds some sky, `groundColour` where it
     * finds something else.
     */
    fragment: string;
    /** Uniforms the fragment reads (a time, a picture), beside the mask's. */
    uniforms?: Record<string, {
        value: unknown;
    }>;
}
/**
 * A new sky, drawn all over the view before anything else: the page's sky
 * where the real sky is, and what it lays over the rest of the picture
 * elsewhere. It goes in the scene like anything else (`object`); it keeps
 * itself round the camera.
 */
declare class SkyLayer {
    readonly object: Mesh;
    readonly material: ShaderMaterial;
    constructor(THREE: Three, mask: SkyMask, options: SkyLayerOptions);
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
 * The sky in an A-Frame scene (tried with A-Frame 1.8), on the scene's AR
 * session (`quar-ar`, the back camera). Three components:
 *
 * - `quar-sky`, on `<a-scene>` beside `quar-ar`: looks for the sky in the
 *   session's camera.
 * - `quar-sky-layer`: draws a new sky where the real one is, from a picture
 *   (`src`, an equirectangular panorama, as `a-sky` takes) or from two
 *   colours (`top` and `horizon`), and darkens the rest of the picture by
 *   `dim` (0 to 1, in `dimColour`). Put it on an entity of its own.
 * - `quar-sky-mask`: draws its entity's meshes (and its children's) only
 *   where the sky is, so that what is far off shows behind roofs and trees.
 *
 * Register them once, before A-Frame starts the scene (from a module script,
 * before anything is awaited), after or before the session's own.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar quar-sky xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera="far: 3000"></a-entity>
 *   <a-entity quar-sky-layer="top: #0b1030; horizon: #3b3f7a; dim: 0.4"></a-entity>
 *   <a-sphere quar-sky-mask position="0 300 -800" radius="60" color="#f4ecd8"></a-sphere>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   registerSkyAFrame(AFRAME, { mediapipe, model });
 * </script>
 * ```
 */

/** The sky's options, for every scene with `quar-sky`: where MediaPipe and the model are hosted, at least. */
type AFrameSkyOptions = Omit<SkyOptions, 'session'>;
/** The components' names. */
declare const SKY_AFRAME_COMPONENTS: readonly ["quar-sky", "quar-sky-layer", "quar-sky-mask"];
/** The sky of a scene with `quar-sky`, once its session is made. */
declare function aframeSky(scene: Element): Promise<Sky>;
/** The mask of a scene's sky, for materials of the page's own (`SkyMask.apply`, or its uniforms and GLSL). */
declare function aframeSkyMask(scene: Element): Promise<SkyMask>;
/**
 * Register the components with A-Frame (`AFRAME`), with the sky's options for
 * every scene that has `quar-sky` (its own attributes `delegate` and
 * `smoothing` come first). Call it once, before A-Frame starts the scene; a
 * second call changes nothing.
 */
declare function registerSkyAFrame(aframe: AFrameLike, options: AFrameSkyOptions): void;

export { ARSessionError, GROUND_CLASSES, MAP_HEIGHT, MAP_WIDTH, MODEL_LONG, MODEL_SHORT, MOST_SQUEEZE, SKY_AFRAME_COMPONENTS, SKY_CLASSES, SKY_GLSL, Sky, SkyLayer, SkyMap, SkyMask, SkyView, aframeSky, aframeSkyMask, chooseFraming, fetchBytes, hasWasmSimd, hasWebGL2, landscapeModel, lengthToRead, loadSkySegmenter, modelPictureSize, registerSkyAFrame, uprightTurn };
export type { AFrameSkyOptions, ARCameraFrame, BytesProgress, Framing, MediaPipeFiles, ModelDelegate, ModelLoading, SkyCamera, SkyDetails, SkyFrame, SkyLayerOptions, SkyLook, SkyMaskOptions, SkyOptions, SkySegmentation, SkySegmenter, SkySegmenterFactory, SkySegmenterOptions, SkyUniforms, Turn };
