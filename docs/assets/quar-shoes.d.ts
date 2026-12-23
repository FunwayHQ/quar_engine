// The declarations of quar-shoes.js, built from sdk/src/modules/shoes by `npm run build:site` (in sdk/). Do not edit by hand.
import * as ThreeModule from 'three';
import { Group } from 'three';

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

/** A turn, as a 3x3 matrix given row by row. */
type Turn = [number, number, number, number, number, number, number, number, number];

/**
 * The leg in front of a shoe, found in the camera's picture: where it hides
 * the shoe drawn over the one underneath.
 *
 * The shoe says where the leg can be: up out of its opening. What the leg
 * looks like is learnt from the picture itself, afresh at every look: the
 * colours seen where the leg must be, against those of the shoe's front and
 * of the floor round it. Every pixel near the ankle is then asked which it
 * looks like. Where trousers and shoe look alike, the place alone decides,
 * and the leg is an average one.
 */

/** A shoe as the picture was taken: its place and turn in the camera's space (X right, Y up, looking along -Z), and its size. */
interface ShoeInView {
    /** The middle of its sole, on the ground side. */
    position: Vec3;
    /** Its X, Y (up) and Z (towards the toe), as columns. */
    turn: Turn;
    length: number;
    width: number;
}
/** A rectangle of the picture, in its pixels. */
interface PictureRect {
    x: number;
    y: number;
    width: number;
    height: number;
}
/** What is kept of a foot's leg from one look to the next. */
interface LegMemory {
    /** Which way it leans, of `LEANS`. */
    lean: number;
    /** Which way it was seen to go, as slopes across and along the shoe. */
    slopes: [number, number];
    /** How well each way of leaning has explained the pictures. */
    scores: number[];
    /** How well the colours have told the leg from the rest. */
    told: number;
    /** How surely no heel shows beside it, on the one side and the other. */
    hidden: [number, number];
}
interface LegMask {
    width: number;
    height: number;
    /** How likely each pixel is to show the leg, 0 to 1, rows from the top. */
    leg: Float32Array;
    /** How far the leg's colours lie from the others', 0 (alike: the place alone decided) to 1. */
    told: number;
    /** Which way it goes up from the ankle, in the shoe's space, one long. */
    way: Vec3;
    /** Hand it to the next look at the same foot. */
    memory: LegMemory;
}

/**
 * Objectron at work on one picture after another, and the leg finder on the
 * same pictures: in a worker or in the page, the same either way.
 *
 * The model finds a shoe about three looks in four, and which look it misses
 * depends on how the shoe lies in the picture. So it is never handed the
 * whole picture but a part of it, in the shape it learnt from, which slides
 * from look to look. It is told one lens and keeps it (telling it another
 * costs more than half a second): where the part lay is put right here, by
 * placing the box afresh on the nine points it marked.
 */

/**
 * A shoe as the model gives it, in the camera's space (X right, Y up, the
 * camera looking along -Z). One picture does not say how large a thing is:
 * all lengths are to a scale of the model's own.
 */
interface RawShoe {
    /** Three rows of three: the columns are the shoe's own X, Y (up out of it) and Z (towards the toe). */
    rotation: ArrayLike<number>;
    /** The box's middle. */
    translation: ArrayLike<number>;
    /** How wide, high and long the box is. */
    scale: ArrayLike<number>;
}
/** The lens of a picture the model looks at: focal lengths and middle, in the picture's pixels. */
interface ShoeLens {
    width: number;
    height: number;
    fx: number;
    fy: number;
    cx: number;
    cy: number;
}

/**
 * Google's Objectron, which finds shoes in a picture and the box round each:
 * where it is, how it is turned and its proportions. It is one of MediaPipe's
 * first web packages (`@mediapipe/objectron`, Apache 2.0) and runs on the
 * graphics chip; the page hosts its files. Nothing it holds sends anything
 * anywhere.
 *
 * It learnt from films of shoes worn and unworn: it finds sneakers, boots
 * and most closed shoes, often slides and flip-flops, seldom fluffy slippers,
 * and no bare feet.
 */

/** What finds shoes. */
interface ShoeDetector {
    /** Whether it works beside the page (in a worker), so that looking holds nothing up. */
    readonly aside: boolean;
    /** The shoes in a part of a picture, at most four: a shoe may be among them twice. */
    look(picture: HTMLCanvasElement, lens: ShoeLens, cut: PictureRect): Promise<RawShoe[]>;
    /** The leg over a shoe in the picture last looked at: a part of it, looked at in the size given. */
    leg(rect: PictureRect, size: readonly [number, number], shoe: ShoeInView, memory: LegMemory | null): Promise<LegMask>;
    /** Forget what was followed from picture to picture. */
    reset(): void;
    close(): void;
}
interface ShoeDetectorOptions {
    /** The folder's address, ending in a slash. */
    folder: string;
    /** The large files, fetched already, by name. */
    bytes: ReadonlyMap<string, Uint8Array>;
    confidence: number;
    /** The worker's script (`quar-shoes-worker.js`), or what makes the worker; without it the page itself looks. */
    worker?: string | URL | (() => Worker) | null;
}
type ShoeDetectorFactory = (options: ShoeDetectorOptions) => Promise<ShoeDetector>;
/** The files worth counting while they load, with their sizes in version 0.4.1675468480. */
declare const OBJECTRON_FILES: ReadonlyArray<readonly [name: string, size: number, type: string]>;
/** Objectron, started: in the worker where there is one and it can, else in the page. */
declare const loadObjectron: ShoeDetectorFactory;

/**
 * What the shoes module reports, and how it is set up.
 */

/** Where the page hosts Google's Objectron (`@mediapipe/objectron`), all of its files in one folder. */
interface ObjectronFiles {
    /** The folder's address, with or without a slash at its end. */
    folder: string;
}
/** Which foot a shoe is on, by the way both point. */
type ShoeSide = 'left' | 'right';
/**
 * A session whose camera shoes are looked for in: the AR session (the back
 * camera, `ARSession`), or anything else with the first two members.
 */
interface ShoesCamera {
    /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback: (frame: unknown) => void): () => void;
    /** The camera's new frame in the frame being drawn, with its lens and where the camera was; null in the others. */
    cameraFrame(): ARCameraFrame | null;
    /** The floor, once one has been found (the AR session has it): shoes at rest stand on it, and are measured by it. */
    readonly floor?: {
        centre: Vec3;
    } | null;
    /** What a line of sight lands on (the AR session has it): asked for the floor round the feet until a floor has been found. */
    hitTest?(x: number, y: number): {
        position: Vec3;
        upright: boolean;
        kind: string;
    } | null;
    /** Called when tracking starts afresh and the world with it. */
    onReset?(callback: () => void): () => void;
    /** Called when the world is made larger or smaller about its origin. */
    onRescale?(callback: (factor: number) => void): () => void;
}
/** How shoes are looked for. */
interface ShoesOptions {
    /** The session (or sessions: one runs at a time) whose camera shoes are looked for in. */
    session: ShoesCamera | readonly ShoesCamera[];
    /** Where the page hosts Google's Objectron. */
    objectron: ObjectronFiles;
    /**
     * The worker's script (`quar-shoes-worker.js`, hosted beside the page), or
     * what makes the worker. With it the page draws on while the model looks,
     * and it looks more often; without it, or in a browser where it cannot
     * run there, the page itself looks.
     */
    worker?: string | URL | (() => Worker);
    /**
     * How long a shoe is taken to be until the floor has said it, in the
     * world's units (0.29 unless given, which is metres where the world is in
     * metres).
     */
    usualLength?: number;
    /** Whether to look for the legs too, which hide part of a shoe (yes unless told otherwise; `WornShoe` needs it). */
    legs?: boolean;
    /** How sure the model must be to take something for a shoe, 0 to 1 (0.15 unless given: dark shoes under trousers are found no surer than that). */
    confidence?: number;
    /**
     * The least time between the beginnings of two looks, in milliseconds.
     * Unless given: in a worker one look after another while a foot moves, and
     * half of the time while both stand; in the page no more than two thirds
     * and one third.
     */
    every?: number;
    /** What finds the shoes: Objectron, unless a test hands in a stand-in. */
    detector?: ShoeDetectorFactory;
}
/**
 * The leg in front of a shoe, as one look saw it: how likely each point of a
 * rectangle is to show the leg, the rectangle being given in the shoe's own
 * space (as `position` and `rotation` have it), so that it goes with the shoe.
 */
interface ShoeLeg {
    width: number;
    height: number;
    /** 0 (not the leg) to 1, rows from the top. */
    mask: Float32Array;
    /** The rectangle's corners in the shoe's space: top left, top right, bottom left, bottom right. */
    corners: readonly [Vec3, Vec3, Vec3, Vec3];
    /** Which way it goes up from the ankle, in the shoe's space, one long. */
    way: Vec3;
    /** How well its colours told it from the shoe, 0 (an average leg is given) to 1. */
    told: number;
}
/** A shoe on a foot, in the session's world. */
interface Shoe {
    side: ShoeSide;
    /** Whether it is there to be drawn: seen in the last looks, or out of the camera's view where it was last seen. */
    visible: boolean;
    /** Whether it stands still on the floor. */
    resting: boolean;
    /** The middle of its sole, on the ground side. */
    position: Vec3;
    /** How it is turned: X to the shoe's own left, Y up out of it, Z towards the toe. */
    rotation: Quat;
    /** How long, wide and high it is, in the world's units, steadied over many looks. */
    length: number;
    width: number;
    height: number;
    /** The leg over it, in the last look that saw it; a new object with every such look. */
    leg: ShoeLeg | null;
    /** When it was last seen (milliseconds on the page's clock). */
    seen: number;
}
/** A foot put down after it moved. */
interface ShoeStep {
    side: ShoeSide;
    /** Where the middle of the sole came down. */
    position: Vec3;
    /** How fast the foot went before, at its fastest, in the world's units a second. */
    speed: number;
}
/** What `Shoes.onFrame` is told, with every frame drawn. */
interface ShoesFrame {
    /** The frame's time (`performance.now()`). */
    time: number;
    /** Whether what the model saw in a new look was taken in before this frame. */
    looked: boolean;
    left: Shoe;
    right: Shoe;
}
/**
 * What there is to wait for before shoes are drawn: 'model' (still loading),
 * 'floor' (the session has not found it, and without it nobody knows how far
 * off the feet are: ask for a slow move from side to side), 'shoes' (none in
 * the picture), or null.
 */
type ShoesWaiting = 'model' | 'floor' | 'shoes' | null;
/** What the shoes report about themselves, for a readout. */
interface ShoesDetails {
    /** How long a look takes, in milliseconds, averaged over the last second. */
    modelMs: number;
    /** How many looks were made in the last second. */
    looksPerSecond: number;
    /** Whether the model runs in a worker, beside the page. */
    aside: boolean;
    /** How many shoes the last look found. */
    found: number;
    /**
     * How long the shoes are, by the floor they stand on, in the world's
     * units; null until enough looks at resting shoes agree. An estimate: one
     * camera and one model, a few per cent out either way.
     */
    length: number | null;
}

/**
 * The shoes on a person's feet, found by Google's Objectron in the camera's
 * picture of a session, and followed in that session's world.
 *
 * It rides on the session: a new camera frame is copied and looked at, in a
 * worker where the page names one, and what was found is put into the world
 * by where the camera was when it took that frame. Between looks a standing
 * shoe stays where it is in the world, however the phone moves.
 *
 * @example
 * ```ts
 * const shoes = await Shoes.create({ session, objectron: { folder: 'assets/vendor/objectron/0.4.1675468480/' }, worker: 'assets/quar-shoes-worker.js' });
 * const left = new WornShoe(THREE, shoes, 'left', { size: [0.1, 0.12, 0.3] });
 * left.object.add(myLeftShoe);
 * scene.add(left.object);
 * ```
 */

declare class Shoes {
    /**
     * Set the shoes up on a session, before the tap that starts it: Objectron
     * begins to load at once (22 MB the first time). Shoes are looked for
     * whenever the session runs, once it is ready.
     */
    static create(options: ShoesOptions): Promise<Shoes>;
    private readonly sessions;
    private lastSession;
    private readonly every;
    private readonly legs;
    private readonly load;
    private readonly feet;
    private detector;
    private coming;
    private failure;
    private closed;
    /** While a look is under way; what it finds is dropped if the world changed meanwhile. */
    private looking;
    private world;
    private failed;
    private lastLookAt;
    private lastSeen;
    private fresh;
    private found;
    private landings;
    /** How high the floor lay at the last look. */
    private level;
    private slide;
    private readonly looks;
    private canvas;
    private scratch;
    private readonly frames;
    private readonly steps;
    private readonly errors;
    private readonly stops;
    private now;
    private constructor();
    /** Load Objectron (begun by `create`). Rejects with a message for people. */
    prepare(): Promise<void>;
    /** Whether the model is ready, so that shoes are looked for whenever the session runs. */
    get ready(): boolean;
    /** Why shoes cannot be looked for (a message for people, `ARSessionError`), or null. */
    get error(): unknown;
    /** How far Objectron has come (see `FaceSession.loading`). */
    get loading(): ModelLoading;
    /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
    onLoading(callback: (loading: ModelLoading) => void): () => void;
    /** The shoe on the left foot. */
    get left(): Shoe;
    /** The shoe on the right foot. */
    get right(): Shoe;
    /** What there is to wait for before shoes are drawn, for words to the person. */
    get waitingFor(): ShoesWaiting;
    /** What the shoes report about themselves, for a readout. */
    get details(): ShoesDetails;
    /** Called with every frame drawn, once the shoes of that frame are known, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback: (frame: ShoesFrame) => void): () => void;
    /** Called when a foot is put down after it moved. Returns a function that stops it. */
    onStep(callback: (step: ShoeStep) => void): () => void;
    /** Called when the model cannot be loaded, or fails on frame after frame. */
    onError(callback: (err: unknown) => void): () => void;
    /** Forget the shoes seen so far (the world starts afresh, or other feet come). */
    forget(): void;
    /** Stop looking for shoes, and let the model go. */
    close(): void;
    private frame;
    /** How high the floor lies, or null: the one the session has found, or before that where lines of sight land. */
    private floorOf;
    private both;
    /** A place in the space of the camera as it took its last picture. */
    private inCamera;
    /** Whether a place lies well inside the camera's last picture. */
    private inView;
    private look;
    /** Take in what a look found, then look for the legs in the same picture. */
    private saw;
    /** Which part of the picture the model is to see next: round the feet known, else where feet mostly are, a little elsewhere every time. */
    private cut;
    /** The leg over a shoe the look at `time` saw, in the picture it was seen in. */
    private findLeg;
    /** The camera's picture on a canvas of its own: the video goes on while the model looks. */
    private copy;
    private giveUp;
}

/**
 * A model of a shoe put on over the shoe on a foot, and the leg that hides
 * part of it. Made with the page's own copy of Three.js; the module imports
 * none.
 *
 * Where the trousers or the leg lie over the shoe in the camera's picture,
 * the model is taken out of the page's canvas again, softly along the edge,
 * so that the picture under the canvas shows there: the real leg, to the
 * fold. That asks for a canvas that is transparent over the camera's picture,
 * as the session makes it.
 */

type Three = typeof ThreeModule;
/**
 * How the leg goes with the shoe: 'over' it, as trousers fall and as any leg
 * hides a low shoe, or 'inside', down into its opening: the shaft of a boot
 * then goes round the trousers, and the leg hides only what lies behind it
 * where it comes out.
 */
type LegWay = 'over' | 'inside';
/** Where the leg comes out of a model, in its units. */
interface ShoeOpening {
    /** How high its rim is above the ground. */
    high: number;
    /** How wide it is across. */
    wide: number;
    /** Its back and its front along the model. */
    back: number;
    front: number;
}
interface WornShoeOptions {
    /** The model's own width, height and length, in its units. It stands on its sole at the origin, its middle over it, its toe along +Z. */
    size: readonly [number, number, number];
    /** How much larger than the shoe underneath it is drawn, so as to cover it (1.08 unless given). What it is longer lies mostly ahead of the toe, where the shoe underneath shows first. */
    cover?: number;
    /** The leg: 'over' the shoe unless given, or null for none. */
    leg?: LegWay | null;
    /** Where the leg comes out of the model, for a leg 'inside' (an ankle boot's opening unless given). */
    opening?: ShoeOpening;
}
declare class WornShoe {
    private readonly shoes;
    private readonly side;
    /** Add this to the scene (never to a group that is moved), and the model to it. */
    readonly object: Group;
    private readonly stop;
    private readonly toe;
    private ahead;
    private readonly to;
    private readonly size;
    private readonly cover;
    private readonly over;
    private readonly inside;
    private readonly through;
    private readonly mask;
    private way;
    private leg;
    private last;
    constructor(THREE: Three, shoes: Shoes, side: ShoeSide, options: WornShoeOptions);
    /** How the leg goes with the shoe. */
    get legWay(): LegWay | null;
    set legWay(way: LegWay | null);
    /** Where the leg comes out of the model, in its units, for a leg 'inside'; null for an ankle boot's. */
    set opening(opening: ShoeOpening | null);
    private show;
    /** How much the model is made larger to cover the shoe underneath: across, up and along. */
    static scaleOver(shoe: Pick<Shoe, 'width' | 'length'>, size: readonly [number, number, number], cover: number): [number, number, number];
    private follow;
    /** Take a new look at the leg to the graphics chip. */
    private put;
    /** Stop following the foot, and let go of what was made for the leg. */
    dispose(): void;
}

export { ARSessionError, OBJECTRON_FILES, Shoes, WornShoe, loadObjectron };
export type { ARCameraFrame, LegWay, ModelLoading, ObjectronFiles, RawShoe, Shoe, ShoeDetector, ShoeDetectorFactory, ShoeDetectorOptions, ShoeLeg, ShoeLens, ShoeOpening, ShoeSide, ShoeStep, ShoesCamera, ShoesDetails, ShoesFrame, ShoesOptions, ShoesWaiting, WornShoeOptions };
