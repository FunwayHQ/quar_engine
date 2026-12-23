// The declarations of quar-face.js, built from sdk/src/modules/face by `npm run build:site` (in sdk/). Do not edit by hand.
import * as ThreeModule from 'three';
import { WebGLRenderer, Scene, PerspectiveCamera, Object3D, Mesh, Material, Group } from 'three';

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

/** How a photo is taken (`photo()`). */
interface ARPhotoOptions {
    /** 'image/jpeg' (the default), 'image/png' or 'image/webp', where the browser writes it. */
    type?: string;
    /** For JPEG and WebP: 0 to 1 (0.92). */
    quality?: number;
    /**
     * Its longer side at most, in pixels (1920). It is never larger than the
     * view as drawn (engine) or the camera's picture (WebXR).
     */
    longest?: number;
}
/** How a recording is made (`record()`). */
interface ARRecordingOptions {
    /** Its longer side at most, in pixels (1280). */
    longest?: number;
    /** Frames a second at most (30). */
    frameRate?: number;
    /** Bits a second, where the browser takes a hint (4 million). */
    bitsPerSecond?: number;
    /**
     * The kind of video, where the browser can make it: unless given, MP4
     * where it can (which phones play and keep in their galleries), else WebM.
     */
    type?: string;
}
/** A recording being made (`record()`). */
interface ARRecording {
    /** The kind of video it makes ('video/mp4', 'video/webm', ...). */
    readonly type: string;
    /** Seconds recorded so far. */
    readonly seconds: number;
    /** Whether it is still recording (it stops by itself when the session ends). */
    readonly recording: boolean;
    /** Stop, and get the video once the browser has finished it. Asking again gives the same video. */
    stop(): Promise<Blob>;
}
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
 * Where a face found by MediaPipe lies in the face session's world, and how
 * the session's camera has to see for what is drawn to line up with the
 * camera's picture.
 *
 * The world is the camera's own space, in metres: the camera at the origin
 * looking down -Z, Y up, X to the right of the picture as the camera takes
 * it (the session shows the picture mirrored, as a mirror would, but keeps
 * its world as the camera sees). MediaPipe works out a face's place from how
 * large it looks next to its mean face, with a camera that sees 63 degrees
 * from the top of its frame to the bottom; the session's camera sees the
 * same, so the drawing lines up whatever the real lens, and distances are
 * those of an average face.
 */
/** How far MediaPipe takes its camera to see from the top of its frame to the bottom, in degrees. */
declare const MEDIAPIPE_FIELD_OF_VIEW = 63;
type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
/** A point of the picture as the model gives it: x and y across and down the frame, 0 to 1. */
interface PicturePoint {
    x: number;
    y: number;
    z: number;
}
/** Where point `i` (0 to 467) of MediaPipe's mean face lies, in metres, in the face's own axes. */
declare function canonicalPoint(i: number): Vec3;
/**
 * Where point `i` (0 to 467) lies in MediaPipe's texture layout of the face,
 * [u, v]: u across (0 at the face's right, its left at 1, as a face looking
 * out of a picture has them), v down (0 at the top of the forehead). A
 * picture painted for the face (`FaceMesh`) is laid out so: the point's
 * place in it is u times its width across and v times its height down.
 */
declare function canonicalUv(i: number): [number, number];
/**
 * A face's pose from MediaPipe's matrix (column-major, centimetres): its
 * place in metres, its turn as a quaternion [x, y, z, w], and the matrix in
 * metres (for Three.js's `Matrix4.fromArray`). The turn is taken from the
 * matrix's columns made unit length, in case it carries a scale.
 */
declare function poseFromMatrix(m: ArrayLike<number>): {
    position: Vec3;
    rotation: Quat;
    matrix: Float32Array;
};
/**
 * The face's 478 points in the session's world, in metres (x, y, z for
 * each), from the model's points in the picture and the face's pose
 * (MediaPipe's matrix, centimetres).
 *
 * Each point lies on the line of sight through where the model saw it, at
 * the distance the same point of the mean face has once posed: exactly over
 * the picture, so that paint on the face stays on it whatever the face
 * does, and as deep as an average face. The irises (468 to 477) are as deep
 * as their eye's outline. `frameAspect` is the frame's width over its
 * height.
 */
declare function facePoints(landmarks: ArrayLike<PicturePoint>, matrix: ArrayLike<number>, frameAspect: number, fieldOfView?: number, into?: Float32Array): Float32Array;
/**
 * The field of view (degrees, from the top of the view to the bottom) for
 * the session's camera, for a camera frame of `frameWidth` by `frameHeight`
 * shown to cover a stage of `stageWidth` by `stageHeight`, cut at the sides
 * or at the top and bottom as it must be: MediaPipe's 63 degrees over the
 * frame's height, as much of it as the stage shows.
 */
declare function stageFieldOfView(frameWidth: number, frameHeight: number, stageWidth: number, stageHeight: number, fieldOfView?: number): number;
/**
 * The part of a camera frame a stage shows when the frame covers it: where
 * it starts and how much of the frame it takes each way, as a texture's
 * `offset` and `repeat` (texture coordinates, 0 to 1, from the bottom left).
 */
declare function coverCrop(frameWidth: number, frameHeight: number, stageWidth: number, stageHeight: number): {
    offset: [number, number];
    repeat: [number, number];
};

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
/** Whether this browser's WebAssembly has SIMD, which MediaPipe's runtime as hosted needs (Safari from 16.4, Chrome from 91). */
declare function hasWasmSimd(): Promise<boolean>;
/** Whether this browser draws with WebGL 2, which MediaPipe's graphics-chip path needs. */
declare function hasWebGL2(): boolean;
/** Told as the bytes of a file come in: how many so far, and of how many where that is known. */
type BytesProgress = (received: number, total: number | null) => void;

/**
 * Google's MediaPipe face landmarker, loaded from wherever the page hosts it.
 *
 * Nothing of MediaPipe is bundled into the face module: the page names its
 * three files (the module, the WebAssembly and its loader) and the model,
 * and they are fetched only when a face session is made. The site hosts
 * MediaPipe 0.10.35, the last release that sends Google no metrics from the
 * visitor's browser (from 1.0.0 on it does, and asks the page for its
 * visitors' consent).
 */

/** Where the model runs: on the graphics chip ('gpu') or the processor ('cpu'). */
type FaceDelegate = ModelDelegate;
/** A point of the picture as the model gives it: x and y across and down the frame, 0 to 1; z its depth, on x's scale. */
interface ModelPoint {
    x: number;
    y: number;
    z: number;
}
/** What the model says of a frame, as MediaPipe gives it (as far as it is used). */
interface ModelResult {
    faceLandmarks: ModelPoint[][];
    faceBlendshapes?: Array<{
        categories: Array<{
            categoryName: string;
            score: number;
        }>;
    }>;
    facialTransformationMatrixes?: Array<{
        data: ArrayLike<number>;
    }>;
}
/** A loaded face landmarker. */
interface Landmarker {
    readonly delegate: FaceDelegate;
    /** The faces in the video's frame as it is now; `timeMs` must grow from one call to the next. */
    detect(source: TexImageSource, timeMs: number): ModelResult;
    close(): void;
}
/** How the landmarker is made. */
interface LandmarkerOptions {
    files: MediaPipeFiles;
    /** The model's bytes. */
    model: Uint8Array;
    /** The WebAssembly's bytes, where they were fetched already (MediaPipe fetches `files.wasm` itself otherwise). */
    wasm?: Uint8Array;
    delegate: FaceDelegate;
    /** How many faces to follow at most. */
    faces: number;
    /** Whether to work out the expressions' weights. */
    expressions: boolean;
}
/** What makes a landmarker: MediaPipe's (`loadMediaPipe`), or a stand-in in tests. */
type LandmarkerFactory = (options: LandmarkerOptions) => Promise<Landmarker>;
/** MediaPipe's face landmarker, made from the page's copy of MediaPipe. */
declare const loadMediaPipe: LandmarkerFactory;

/**
 * What the face session reports, and how it is made.
 */

/**
 * A face found in the camera's picture, in the session's world: metres, the
 * camera at the origin looking down -Z, Y up, X to the right of the picture
 * as the camera takes it.
 *
 * Sizes and distances are those of an average face: MediaPipe fits its mean
 * face to what it sees, so a large face is taken to be nearer than it is,
 * and a small one further off. What is drawn lines up with the picture all
 * the same.
 */
interface Face {
    /** Which face, in the order the model gives them in this frame. */
    index: number;
    /**
     * Where the face is: the origin of MediaPipe's mean face, inside the head
     * about level with the tip of the nose and some 7.6 cm behind it.
     */
    position: Vec3;
    /**
     * How it is turned, as [x, y, z, w]: from the face's own axes (x towards
     * the face's left, y up, z out of the face) to the world's.
     */
    rotation: Quat;
    /** The same pose as a 4x4 matrix in metres, by columns (Three.js's `Matrix4.fromArray` takes it). */
    matrix: Float32Array;
    /**
     * The face's 478 points in the world, x, y and z of each in turn: 468 over
     * the face (MediaPipe's numbering) and 10 round the irises (468 to 472 the
     * right one, 473 to 477 the left, the middle first). Each lies on the line
     * of sight through where the model saw it, as deep as an average face.
     */
    points: Float32Array;
    /** The points as the model gave them: x and y across and down the camera's frame (0 to 1), z its depth on x's scale. */
    landmarks: Float32Array;
    /**
     * How much of each expression the face shows, 0 to 1, by MediaPipe's names
     * (`jawOpen`, `mouthSmileLeft`, `browInnerUp`, `eyeBlinkRight`, ... 52 in
     * all, and `_neutral`). Left and right are the face's own. Empty where the
     * session was made with `expressions: false`.
     */
    expressions: Record<string, number>;
}
/** Where a face session stands. */
type FaceState = 
/** Not started, or ended. */
'idle'
/** The camera runs; MediaPipe or its model is still on its way. */
 | 'loading'
/** Looking: no face in this frame. */
 | 'searching'
/** A face, or more, in this frame. */
 | 'found';
/** What is handed to `onFrame` with every frame drawn. */
interface FaceFrame {
    /** The time of the frame, on the page's clock (ms). */
    time: number;
    /** Since the frame before, in ms. */
    delta: number;
    /** Whether the faces are new in this frame (a camera frame was looked at); otherwise they are the last ones. */
    detected: boolean;
    /** The faces found in the camera's latest frame looked at. */
    faces: readonly Face[];
}
/** How the model is doing, for a page's readout. */
interface FaceDetails {
    /** Where the model runs: on the graphics chip ('gpu') or the processor ('cpu'); null while it loads. */
    delegate: FaceDelegate | null;
    /** How long the model took for a frame, on average over the last second, in ms. */
    modelMs: number;
    /** Camera frames the model looked at, a second. */
    fps: number;
    /** Camera frames that came, a second. */
    cameraFps: number;
    /** The camera's frame, in pixels; null before it comes. */
    frame: {
        width: number;
        height: number;
    } | null;
}
/**
 * How far MediaPipe's runtime and the face model have come (`FaceSession.loading`,
 * `onLoading`). They begin to load when the session is made.
 */
interface FaceLoading {
    /**
     * 'fetching': the runtime's WebAssembly and the model are on their way;
     * 'starting': both are here, and the model is being started;
     * 'ready': it looks at pictures;
     * 'failed': it cannot run here (`start()` says why).
     */
    stage: 'fetching' | 'starting' | 'ready' | 'failed';
    /** Bytes received so far, of the WebAssembly and the model together (15 MB in all at 0.10.35). */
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
/** What a face session can do here. */
interface FaceCapabilities {
    /** Photos (`photo()`). */
    photo: boolean;
    /** Videos (`record()`), where the browser can record. */
    video: boolean;
}
/** How a face session is made (`FaceSession.create`). */
interface FaceSessionOptions {
    /** The page's Three.js: the session makes the texture the camera's picture is drawn with, and nothing else. */
    THREE: typeof ThreeModule;
    /** The renderer that draws the scene; the session draws the camera's picture behind it. */
    renderer: WebGLRenderer;
    scene: Scene;
    /** The camera the scene is drawn from. The session stands it at the origin and sets its view. */
    camera: PerspectiveCamera;
    /** The element the view fills: the camera's video is put in it, behind the renderer's canvas (the canvas's parent unless given). */
    stage?: HTMLElement | null;
    /** Where the page hosts MediaPipe's runtime (needed unless `faces` is 0). */
    mediapipe?: MediaPipeFiles;
    /** Where the page hosts the face model, `face_landmarker.task` (needed unless `faces` is 0). */
    model?: string;
    /** The model's size in bytes, for `loading` where the server compresses it (as `MediaPipeFiles.wasmSize`). 3,758,596 for `face_landmarker.task`, float16, version 1. */
    modelSize?: number;
    /**
     * How many faces to follow at most (0 to 4; 1 unless given). With 0 no
     * model is loaded or run: the session is the front camera alone, with its
     * mirrored view, photos and videos, for a page that follows only hands
     * (the hands module rides on it).
     */
    faces?: number;
    /**
     * Where the model is to run: 'auto' (the graphics chip where the browser
     * has WebGL 2, else the processor, and the processor if the graphics chip
     * fails), 'gpu' or 'cpu'.
     */
    delegate?: 'auto' | FaceDelegate;
    /** Whether to work out the expressions' weights (true unless given). */
    expressions?: boolean;
    /** Which camera: the front ('user', the default) or the back ('environment'). */
    facing?: 'user' | 'environment';
    /**
     * Whether the view is shown mirrored, as a mirror would show it (true for
     * the front camera unless given). Photos and videos are saved as others
     * see the face, never mirrored.
     */
    mirror?: boolean;
    /** Photos and videos (`photo()`, `record()`); off unless asked for. */
    capture?: boolean;
    /**
     * 'session' (the default): the session runs the frame loop and draws.
     * 'page': the page does, calling `beforeDraw` and `afterDraw` around its
     * own drawing (A-Frame does this through `quar-face`).
     */
    loop?: 'session' | 'page';
    /** What makes the landmarker (MediaPipe's, unless given: for tests). */
    landmarker?: LandmarkerFactory;
}

/**
 * A face session: the front camera's picture, mirrored, with the faces in it
 * found by Google's MediaPipe, and a Three.js scene drawn over them.
 *
 * Shaped like the AR session (`ARSession`): made before the tap, started
 * from it, `onFrame` with every frame drawn, `end()`, photos and videos. It
 * runs the same on every browser: MediaPipe's model runs in the page, on the
 * graphics chip where it can, else on the processor. The camera's picture is
 * looked at in the page and goes nowhere.
 *
 * Its world is the camera's space, in metres (see `geometry.ts`): the camera
 * at the origin looking down -Z, Y up. The view is shown mirrored, as a
 * mirror would show it, by turning the drawing over on the screen; the world
 * and everything in it stay as the camera sees, so a thing put on the left
 * eye is on the left eye.
 *
 * The camera's picture is drawn by the renderer, as the scene's background,
 * in the same frame as the faces that were found in it: what is drawn on a
 * face stays on it however the face moves, a frame later than the camera
 * if the model is slow, never beside it.
 */

/** Where a thing attached to a face goes (`attach`). */
interface FaceAttachment {
    /** Which face (0 unless given). */
    face?: number;
    /** A point of the face to stand at (0 to 477), instead of the face's own origin. */
    point?: number | null;
}
/** The most faces the session follows. */
declare const MOST_FACES = 4;
declare class FaceSession {
    /**
     * Make a session before the tap that starts it. MediaPipe's runtime and
     * its model begin to load at once (15 MB the first time, about 7 MB over
     * the wire where the server compresses the WebAssembly), so that they are
     * likely there by the time the camera has been allowed.
     */
    static create(options: FaceSessionOptions): Promise<FaceSession>;
    /** Whether the view is shown mirrored. */
    readonly mirrored: boolean;
    /** What can be taken here. */
    readonly can: FaceCapabilities;
    private readonly THREE;
    private readonly renderer;
    private readonly scene;
    private readonly camera;
    private readonly stage;
    private readonly options;
    private readonly facing;
    private readonly pageLoop;
    private readonly most;
    private readonly factory;
    /** MediaPipe and the face model on their way; null where no faces are looked for (`faces: 0`). */
    private readonly load;
    private current;
    private isRunning;
    private starting;
    private found;
    private landmarker;
    /** The landmarker on its way, from when `prepare` began it. */
    private coming;
    private loadError;
    /** While the processor is being tried after the graphics chip failed. */
    private switching;
    /** The end was asked for while the camera was being asked for (`end`), or the session is closed. */
    private endAsked;
    private closed;
    private video;
    private stream;
    private picture;
    private frameAspect;
    private stops;
    private restore;
    /** A camera frame came that has not been looked at, and when it was captured. */
    private fresh;
    private freshAt;
    private lastLook;
    private lastFrame;
    /** The camera's frame looked at in the frame being drawn, for modules (`cameraFrame`). */
    private frameNow;
    private readonly looks;
    private readonly cameraFrames;
    private readonly capture;
    private readonly attached;
    private readonly frames;
    private readonly ends;
    private readonly errors;
    private constructor();
    /**
     * Load MediaPipe and the model, if that has not begun yet (`create`
     * begins it). Resolves once the model is ready to look at faces.
     */
    prepare(): Promise<void>;
    /** Whether the model is ready (always, where no faces are looked for). */
    get loaded(): boolean;
    /**
     * How far MediaPipe's runtime and the model have come: they begin to load
     * when the session is made, and the camera can be started before they are
     * here (the state is then 'loading'). Where no faces are looked for
     * (`faces: 0`), nothing loads, and it is 'ready' from the start.
     */
    get loading(): FaceLoading;
    /**
     * Called at once with how loading stands (`loading`), then whenever that
     * changes, until it is 'ready' or 'failed': for a page that shows how far
     * it has come. Returns a function that stops it.
     */
    onLoading(callback: (loading: FaceLoading) => void): () => void;
    /** The model failed on a frame: on the graphics chip, chosen by the session, the processor is tried; otherwise the session stops. */
    private modelFailed;
    /** Where the session stands. */
    get state(): FaceState;
    get running(): boolean;
    /**
     * Start the camera and the looking for faces. Call it from a tap: the
     * camera is asked for first, before anything else is waited for. Rejects
     * with a message for the person holding the phone (`ARSessionError`) where
     * the camera is refused or the model cannot run here.
     */
    start(): Promise<void>;
    private begin;
    /** Size the drawing to the stage, and the camera's view to the picture as shown. */
    private fit;
    /**
     * Stop the camera; the model stays loaded for another start (`close` lets
     * it go too). While the camera is still being asked for, it is stopped as
     * soon as it is granted, and `start()` rejects.
     */
    end(): Promise<void>;
    /** Stop for good: the camera, and the model with the memory it takes. A page that goes on without the session calls this. */
    close(): Promise<void>;
    private stopLoop;
    private fail;
    private loop;
    /**
     * For a page that runs the frame loop itself (`loop: 'page'`): call this
     * every frame before drawing the scene. The faces are looked for in the
     * camera's new frame, if one came, what is attached to them is moved, and
     * `onFrame` is called. False while the session is not running.
     */
    beforeDraw(time: number): boolean;
    /** For a page that runs the frame loop itself: call this every frame once the scene is drawn. Photos and videos are taken from it. */
    afterDraw(time: number): void;
    private mustRunOnPage;
    private frameBegins;
    private frameEnds;
    /** The camera's frame as MediaPipe's camera sees it: 63 degrees over its height, from the origin. */
    private frameOf;
    /**
     * The camera's new frame, for a module that looks at it beside the faces
     * (the hands module): in a frame drawn in which a new camera frame came,
     * from `onFrame` (or between `beforeDraw` and drawing); null in the
     * others. The camera stands at the world's origin, and sees as MediaPipe's
     * does: 63 degrees from the top of the frame to the bottom.
     */
    cameraFrame(): ARCameraFrame | null;
    /** The faces in what the model said of a frame. */
    private facesFrom;
    /** The faces found in the camera's latest frame looked at. */
    get faces(): readonly Face[];
    /** A face found in the latest frame looked at (the first unless given), or null. */
    face(index?: number): Face | null;
    /** How the model is doing. */
    get details(): FaceDetails;
    /**
     * Keep `object` on a face (the first unless given), or on one of its
     * points, turned as the face is, in every frame. It is shown while that
     * face is found and hidden otherwise, so attach a group and show or hide
     * what is in it as the page wants. It must be a child of the scene itself
     * (its position is taken for its place in the world). Its children are in
     * the face's own axes, in metres: x towards the face's left, y up, z out of
     * the face, from the face's origin (see `Face.position`) or the point.
     */
    attach(object: Object3D, { face, point }?: FaceAttachment): void;
    /** Stop keeping `object` on a face; it stays where it was. */
    detach(object: Object3D): void;
    /** Whether `object` is kept on a face. */
    attaches(object: Object3D): boolean;
    private follow;
    /**
     * A photo of the view as the next frame is drawn: the camera's picture and
     * the scene, as others see the face (not mirrored). Needs the session made
     * with `capture: true`.
     */
    photo(options?: ARPhotoOptions): Promise<Blob>;
    /** Start recording the view as a video (as `photo`, frame by frame), until `stop()` on what is returned or the end of the session. */
    record(options?: ARRecordingOptions): ARRecording;
    /** The recording being made, or null. */
    get recording(): ARRecording | null;
    /** The drawing as it stands, straight after it was drawn, scaled to `longest` at most. */
    private readonly compose;
    /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback: (frame: FaceFrame) => void): () => void;
    /** Called when the session ends, by `end()` or by an error. */
    onEnd(callback: () => void): () => void;
    /** Called when the session stops after an error (the camera lost, the model failing). */
    onError(callback: (err: unknown) => void): () => void;
}

/**
 * What a page draws a face with: the face's own mesh, to paint (make-up, a
 * mask), and what hides the parts of things that are behind the head (the
 * arms of a pair of glasses, the back of a hat's brim).
 *
 * Three.js is passed in (`new FaceMesh(THREE)`), so that these are made by
 * the page's own copy of it; the module imports none.
 */

type Three = typeof ThreeModule;
interface FaceMeshOptions {
    /**
     * What it is drawn with. Its map is laid on the face by MediaPipe's own
     * texture layout (the mean face's texture coordinates: the forehead at the
     * top of the picture, the chin at the bottom, the face's right on the
     * left, as a face looking out of the picture has it). A plain white
     * `MeshBasicMaterial` unless given.
     */
    material?: Material;
    /** Whether the eyes are covered over (false unless given: the real eyes show through). */
    closeEyes?: boolean;
    /** Whether the mouth is covered over (false unless given: the real mouth shows through). */
    closeMouth?: boolean;
    /** How far it stands out from the face, in metres (0 unless given): a mask a few millimetres off the skin. */
    lift?: number;
}
/**
 * The face's own surface: 468 points and the triangles between them, moved
 * with the face in every frame (`update`), so that whatever is painted on it
 * stays on the skin as the face talks, smiles and frowns. Add `object` to
 * the scene itself, and call `update(session.face())` from `onFrame`; it is
 * hidden while there is no face.
 */
declare class FaceMesh {
    readonly object: Mesh;
    private readonly geometry;
    private readonly positions;
    private readonly lift;
    /** The points it was last laid on: a face followed between two camera frames has the same ones. */
    private laidOn;
    /** The material, where it is the mesh's own. */
    private readonly own;
    constructor(THREE: Three, { material, closeEyes, closeMouth, lift }?: FaceMeshOptions);
    /** Lay the mesh on `face` (hidden if it is null). */
    update(face: Face | null): void;
    dispose(): void;
}
/**
 * The rest of an average head, as far as it hides things: an ellipsoid in
 * the face's own axes, in metres, 15 cm wide, its top 12.5 cm above the
 * face's origin and its back 12.5 cm behind it, kept at least 4.8 mm behind
 * every point of MediaPipe's mean face (which hides what is in front).
 */
declare const HEAD_SHAPE: {
    centre: readonly [0, 0.02, -0.045];
    radii: readonly [0.074, 0.105, 0.08];
};
interface FaceOccluderOptions {
    /** Whether the face's own surface hides what is behind it (true unless given). */
    face?: boolean;
    /** Whether the rest of the head does (true unless given): an ellipsoid the size of an average head. */
    head?: boolean;
}
/**
 * What hides the parts of things that are behind the head: the face's own
 * surface, and an ellipsoid the size of an average head, drawn into the
 * depth only (nothing of them is seen) and before everything else. Add
 * `object` to the scene itself, and call `update(session.face())` from
 * `onFrame`.
 */
declare class FaceOccluder {
    readonly object: Group;
    private readonly surface;
    private readonly head;
    constructor(THREE: Three, { face, head }?: FaceOccluderOptions);
    /** Put it on `face` (hidden if it is null). */
    update(face: Face | null): void;
    dispose(): void;
}

/** The face's points (not the irises): 468. */
declare const FACE_POINTS = 468;
/** With the irises (a middle and four round each): 478, as the landmarker gives them. */
declare const FACE_POINTS_WITH_IRISES = 478;
/** The triangles of the face, its eyes and mouth left open: three points each, facing out of the face. */
declare const FACE_TRIANGLES: readonly number[];
/** The triangles that close the eyes, right then left. */
declare const EYE_TRIANGLES: readonly number[];
/** The triangles that close the mouth, between the lips. */
declare const MOUTH_TRIANGLES: readonly number[];
/**
 * Outlines of the face's parts, as MediaPipe names them: closed ones are
 * listed once round (the first point is not repeated at the end). Left and
 * right are the face's own, as MediaPipe has them: the right eye is on the
 * left of a picture of someone facing the camera.
 */
declare const FACE_PARTS: {
    /** The lips' outer edge, closed. */
    readonly lipsOuter: readonly [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
    /** Where the lips meet, closed: the mouth's opening. */
    readonly lipsInner: readonly [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
    readonly rightEye: readonly [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
    readonly leftEye: readonly [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
    /** A brow's upper and lower edge, each from the end nearer the nose. */
    readonly rightBrowUpper: readonly [107, 66, 105, 63, 70];
    readonly rightBrowLower: readonly [55, 65, 52, 53, 46];
    readonly leftBrowUpper: readonly [336, 296, 334, 293, 300];
    readonly leftBrowLower: readonly [285, 295, 282, 283, 276];
    /** Round each iris (its middle is 468 for the right, 473 for the left). */
    readonly rightIris: readonly [469, 470, 471, 472];
    readonly leftIris: readonly [474, 475, 476, 477];
    /** The face's outline. */
    readonly oval: readonly [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
};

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
 * The face session in an A-Frame scene (tried with A-Frame 1.8). Four
 * components:
 *
 * - `quar-face`, on `<a-scene>`: makes the face session from the scene's
 *   renderer, scene and camera, and drives it from A-Frame's tick (before the
 *   scene is drawn) and tock (after). The camera stands at the origin, where
 *   the camera that took the picture is, without look-controls or
 *   wasd-controls. A scene has either `quar-face` or the AR session's
 *   `quar-ar`, never both.
 * - `quar-face-anchor`: keeps its entity on a face, or on a point of it,
 *   turned as the face is, and shows it only while that face is found. Its
 *   children are in the face's own axes, in metres (x towards the face's
 *   left, y up, z out of the face).
 * - `quar-face-paint`: the face's own surface, painted with a picture laid
 *   out as MediaPipe's mean face's texture (make-up, a mask).
 * - `quar-face-occluder`: hides what is behind the head (the arms of a pair
 *   of glasses), drawing nothing itself.
 *
 * Every one of them goes on an entity that is a child of the scene itself;
 * `quar-face-paint` and `quar-face-occluder` on one left at the origin,
 * unturned (their surfaces are laid in the world).
 *
 * Register them once, before A-Frame starts the scene: from a module script,
 * before anything is awaited. Then wait for the session
 * (`aframeFaceSession`), and start it from a tap.
 *
 * @example
 * ```html
 * <a-scene embedded quar-face xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-face-anchor="point: 4"><a-sphere radius="0.012" color="red"></a-sphere></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerFaceAFrame(AFRAME, { mediapipe, model });
 *   const session = await aframeFaceSession(document.querySelector('a-scene'));
 *   button.onclick = () => session.start(); // from a tap
 * </script>
 * ```
 */

/**
 * The face session's options, for every scene with `quar-face`: where
 * MediaPipe and the model are hosted, at least. The renderer, the scene and
 * the camera are the scene's own; the stage is the scene's parent element
 * unless given.
 */
type AFrameFaceOptions = Omit<FaceSessionOptions, 'THREE' | 'renderer' | 'scene' | 'camera' | 'loop'>;
/** The components' names. */
declare const FACE_AFRAME_COMPONENTS: readonly ["quar-face", "quar-face-anchor", "quar-face-paint", "quar-face-occluder"];
/**
 * The face session of a scene with `quar-face`, once it is made (A-Frame has
 * started the scene). Wait for it before the tap, so that the tap can start
 * it at once.
 */
declare function aframeFaceSession(scene: Element): Promise<FaceSession>;
/**
 * Register the components with A-Frame (`AFRAME`), with the face session's
 * options for every scene that has `quar-face` (its own attributes `faces`,
 * `delegate`, `capture`, `facing` and `stage` come first). Call it once,
 * before A-Frame starts the scene; a second call changes nothing.
 */
declare function registerFaceAFrame(aframe: AFrameLike, options: AFrameFaceOptions): void;

export { ARSessionError, EYE_TRIANGLES, FACE_AFRAME_COMPONENTS, FACE_PARTS, FACE_POINTS, FACE_POINTS_WITH_IRISES, FACE_TRIANGLES, FaceMesh, FaceOccluder, FaceSession, HEAD_SHAPE, MEDIAPIPE_FIELD_OF_VIEW, MOST_FACES, MOUTH_TRIANGLES, aframeFaceSession, canonicalPoint, canonicalUv, coverCrop, facePoints, hasWasmSimd, hasWebGL2, loadMediaPipe, poseFromMatrix, registerFaceAFrame, stageFieldOfView };
export type { AFrameFaceOptions, ARPhotoOptions, ARRecording, ARRecordingOptions, BytesProgress, Face, FaceAttachment, FaceCapabilities, FaceDelegate, FaceDetails, FaceFrame, FaceLoading, FaceMeshOptions, FaceOccluderOptions, FaceSessionOptions, FaceState, Landmarker, LandmarkerFactory, LandmarkerOptions, MediaPipeFiles, ModelPoint, ModelResult, PicturePoint, Quat, Vec3 };
