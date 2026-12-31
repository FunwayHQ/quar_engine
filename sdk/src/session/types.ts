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

import type { Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { Quat, Vec3 } from './world';
import type { EngineModule } from './engine/tracker';
import type { BackdropMode } from './engine/backdrop';
import type { WasmTracker6DoF } from '../ar/Tracker6DoF';

export type { Quat, Vec3 };

/**
 * Which back end runs the session: the engine, the browser's own AR, the
 * desktop preview's made-up room, or that room all round in a headset's VR
 * view ('vr': where the browser has VR but no AR, as on Apple Vision Pro).
 */
export type ARBackendName = 'engine' | 'webxr' | 'preview' | 'vr';

/**
 * Which back end to prefer: the browser's own AR where it has it ('auto'),
 * or one in particular. 'preview' is a made-up room for working on a page
 * at a desk, never chosen by 'auto'. 'vr' is that room in a headset's VR
 * view, chosen by 'auto' only in a WebKit browser with VR and no AR (Apple
 * Vision Pro's Safari).
 */
export type ARPreference = 'auto' | 'engine' | 'webxr' | 'preview' | 'vr';

/**
 * Where the engine's tracker runs: on the page's main thread, in a worker,
 * or 'auto' (in a worker on Chromium's browsers, where a worker script is
 * given; on the page elsewhere).
 */
export type EngineThread = 'auto' | 'page' | 'worker';

/** The engine's module, or a function that loads it (called only if the engine back end runs). */
export type EngineSource = EngineModule | (() => Promise<EngineModule>);

export interface ARSessionOptions {
  /** The renderer that draws the scene: made with `alpha: true`, its canvas in `stage`. */
  renderer: WebGLRenderer;
  scene: Scene;
  /** The camera the session moves: the phone's camera, in the session's world. */
  camera: PerspectiveCamera;
  /**
   * What the session puts where the phone's camera is, if not the camera
   * itself: something that holds the camera, which then stands at its
   * holder's origin. A-Frame's components give A-Frame's camera entity here,
   * since A-Frame's Three.js puts the browser's AR pose on that entity
   * itself; the entity's children then follow the view too.
   */
  poseTarget?: Object3D;
  /**
   * The element the AR view fills. On the engine the camera picture is put
   * in it, behind everything else; on WebXR it is shown over the browser's
   * AR view (its "DOM overlay"), so a page's readout and buttons stay in
   * sight. The renderer's canvas should fill it.
   */
  stage: HTMLElement;
  /** The engine, for the engine back end (a module as wasm-bindgen gives it, initialised, or a function that loads it). */
  engine?: EngineSource;
  /**
   * 'auto' (the default): WebXR where the browser offers AR; the made-up
   * room in VR where a WebKit browser offers VR and no AR (Apple Vision
   * Pro); the engine elsewhere. 'preview': the made-up room, at a desk.
   * 'vr': the made-up room in a headset's VR view (the preview where the
   * browser has none).
   */
  prefer?: ARPreference;
  /**
   * Engine: the camera's field of view along the longer side of the picture,
   * in degrees. Unless given (or set for this device with
   * `setCameraFieldOfView`), the engine finds it in the first seconds, from
   * the picture and the gyroscope, starting from the one it found on this
   * device before, or from 70. The session's camera follows.
   */
  fieldOfView?: number;
  /** Engine: the longer side of the frames given to the tracker, in pixels (640). */
  processingSize?: number;
  /**
   * Engine: the longer side of the picture asked of the camera, in pixels
   * (1280; the camera gives what it has nearest, at 16:9). Smaller makes
   * each frame cheaper to read, which counts on a slow phone, and makes the
   * picture on the screen and in photos softer.
   */
  cameraSize?: number;
  /**
   * Engine: how high the phone is held above the floor when the session
   * starts, in metres (about 1.2 to 1.4 for a person standing), for sizes
   * before the person has moved the phone side to side. Until the engine
   * has measured distances from that motion, the floor it finds sizes the
   * world: it is made larger or smaller (`onRescale`) so that the floor lies
   * this far below where the phone started, and again where another floor
   * is found later (the real one, where a table top was taken for it) or
   * the page changes the height (`phoneHeight`). `units` stays 'assumed' and
   * `scaleFrom` says 'height': sizes are as right as the height, and a table
   * top taken for the floor puts them out until the real floor is found.
   * Not given: the engine's own units, in which the typical point of the
   * scene is 1.5 away. The browser's AR and the desktop preview are in
   * metres, and leave it aside.
   */
  phoneHeight?: number;
  /**
   * Engine: a worker script that runs the tracker (one that loads the engine
   * and calls `serveTracker`), so that it can run off the page's main
   * thread. On a slow phone the engine takes most of every frame there, and
   * a browser hands a page that busy next to no motion sensor readings.
   * The script's address, or a function that starts the worker: a bundler
   * bundles a worker it sees made as `new Worker(new URL(...,
   * import.meta.url), { type: 'module' })`, so a page built with one hands
   * the session `() => new Worker(new URL('quar-engine/worker',
   * import.meta.url), { type: 'module' })`.
   */
  engineWorker?: string | URL | (() => Worker);
  /**
   * The name the things this page keeps for the next visit go by on the
   * device (`keep`); the page's path unless given. Pages that share their
   * kept things give the same name.
   */
  keepAs?: string;
  /**
   * Engine: where the tracker runs. 'auto' (the default): in the worker on
   * Chromium's browsers (Chrome, Samsung Internet, Edge), on the page
   * elsewhere (Safari, where the engine has always run fast enough on the
   * page). 'worker' needs `engineWorker`. If the worker cannot run the
   * tracker, the page does: read `details.thread`.
   */
  engineThread?: EngineThread;
  /**
   * Engine: how the camera's picture is shown. 'frame' (the default): the
   * frame the tracker was given, drawn on a canvas of the session's own just
   * above the camera's video, in the same frame as the scene is drawn with
   * that frame's pose, so that the two reach the screen together. 'video':
   * the camera's `<video>` as the browser plays it, as until version 0.6.0;
   * on an iPhone the picture then reached the screen about a frame before
   * what was drawn for it, and with every tremor of the hand the drawing
   * shook against the picture. Where the page cannot draw the picture, the
   * video shows (`details.backdrop`). The browser's AR draws its own picture.
   * `backdropFromAddress()` reads `?backdrop=frame|video`.
   */
  backdrop?: BackdropMode;
  /**
   * Whether the page reads the camera's picture (`cameraPicture()`), to look
   * for QR codes or pictures in it, or has a module look at the camera
   * (`cameraFrame()`, the hands): 'needed' (on 'auto', where the browser's
   * AR will not hand its picture over, the engine runs instead), 'wanted'
   * (read where it can be), or false (the default). On WebXR the browser is
   * asked for camera access, which it may ask the person about. On the
   * engine pictures are read only while the page asks for them: the first
   * `cameraPicture()` after a pause of a second and a half finds none, and
   * the next frame tracked has one.
   */
  cameraPicture?: false | 'wanted' | 'needed';
  /** The longer side of the camera's pictures, in pixels (960 unless given). */
  pictureSize?: number;
  /**
   * On WebXR with camera access: whether the session learns which way up the
   * browser hands its picture over, by reading a small copy of it now and
   * then as the phone turns (true unless false). Without it the picture is
   * read as WebGL draws, and a photo may come out upside down.
   */
  learnCameraWayUp?: boolean;
  /**
   * On WebXR: whether Three.js may draw through a projection layer where the
   * browser offers them (not unless true). The older single layer is the one
   * every browser's AR has offered from the start, and the one Chrome's
   * camera access was made for; Chrome's projection layers on Android have had
   * camera bugs of their own (three.js issue 33404). On 2026-12-14 an Android
   * phone's AR view went black, for any page as it turned out (`layers.ts`).
   */
  projectionLayers?: boolean;
  /**
   * Whether the page takes photos or recordings of the AR view (`photo()`,
   * `record()`). The engine can always take them. On WebXR the browser shows
   * the camera's picture itself and hands it to the page only with camera
   * access, which `capture` asks for (as an optional feature: the browser may
   * ask the person). Where it is refused there is nothing to put the scene
   * on, and `can.photo` is false.
   */
  capture?: boolean;
  /**
   * Who runs the frame loop and draws. 'session' (the default): the session,
   * through `renderer.setAnimationLoop`, as the browser's AR requires of
   * whatever draws. 'page': something else runs it, as A-Frame does, and
   * calls `beforeDraw` before it draws each frame and `afterDraw` after.
   */
  loop?: ARLoop;
}

/** Who runs the frame loop: the session, or the page (see `ARSessionOptions.loop`). */
export type ARLoop = 'session' | 'page';

/**
 * What the size of the session's world goes by: 'metres' (the browser's AR,
 * the desktop preview, and the engine once it has measured distances from
 * the phone's motion); 'height' (the engine, sized by the floor it found and
 * the height the page gave, `phoneHeight`); 'scene' (the engine's own units,
 * in which the typical point of the scene is 1.5 away).
 */
export type ARScaleFrom = 'metres' | 'height' | 'scene';

/** What the session's back end can do. */
export interface ARCapabilities {
  /** Floors, table tops and walls are reported (`surfaces`). */
  surfaces: boolean;
  /** Things held in place (`hold`) are kept on anchors that follow the world as it is put right. */
  anchors: boolean;
  /** The light in the room is estimated (`light`). */
  light: boolean;
  /**
   * The camera's picture can be read by the page (`cameraPicture()`): on the
   * engine when the page asked for it, on WebXR where the browser grants
   * camera access.
   */
  cameraPicture: boolean;
  /** The page's own elements (`stage`) are shown over the AR view, so its buttons work. */
  overlay: boolean;
  /**
   * The person points at things in the room rather than tapping a screen: a
   * headset, in the browser's AR (WebXR's `interactionMode` 'world-space').
   * Nothing of the page is shown there; `XRPanel` draws its controls in
   * the view.
   */
  worldSpace: boolean;
  /**
   * A photo of the AR view can be taken (`photo()`): the camera's picture
   * with the scene drawn over it. On the engine always; on WebXR where the
   * page asked for photos (`capture`) or for the camera's picture
   * (`cameraPicture`), and the browser granted camera access.
   */
  photo: boolean;
  /** The AR view can be recorded as a video (`record()`): as `photo`, where the browser can record a canvas. */
  video: boolean;
  /**
   * Solid things in the room are reported (`meshes()`): on a Meta Quest, the
   * furniture of its room setup, each a box, and a mesh of the whole room.
   * WebXR's `mesh-detection`, where the browser grants it.
   */
  meshes: boolean;
  /**
   * The browser can be asked to set the room up (`setUpRoom()`): on a Meta
   * Quest, its own room setup, started from inside the AR view, once a
   * session.
   */
  roomSetup: boolean;
  /**
   * Things held can be kept for the person's next visit (`keep`,
   * `bringBack`): on a Meta Quest, on its persistent anchors (eight a site at
   * most, by Meta's own limit).
   */
  keep: boolean;
}

/** How a photo is taken (`photo()`). */
export interface ARPhotoOptions {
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
export interface ARRecordingOptions {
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
export interface ARRecording {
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
 * How tracking stands: 'tracking'; 'limited' (it goes on, less surely: few
 * points in view, or only the orientation known); 'lost'; 'starting'
 * (nothing yet).
 */
export type ARTrackingState = 'starting' | 'tracking' | 'limited' | 'lost';

/** What a line of sight lands on. */
export interface ARHit {
  /** Where, in the session's world. */
  position: Vec3;
  /** The way the surface faces there: a unit vector. */
  normal: Vec3;
  /** Upright (a wall, a door) rather than level (a floor, a table top). */
  upright: boolean;
  /** How far from the camera, in the session's units. */
  distance: number;
  /**
   * 'surface': a surface the back end has found. 'points' (engine): mapped
   * points that are not a surface yet: they lie level together, or stand
   * where a wall would be carried on (`upright` then). 'beyond' (engine): a
   * floor or wall continued past what is mapped of it.
   */
  kind: 'surface' | 'points' | 'beyond';
  /**
   * The number of the surface it lands on (as `ARSession.surfaces` gives
   * them), or null: on WebXR, where the browser reports no planes, or the
   * hit is on none it reports; on the engine, a landing on points.
   */
  surface: number | null;
  /** How many mapped points bear the landing out (engine); null where the back end does not say. */
  points: number | null;
}

/**
 * Where a controller or a hand points: on a headset, in the browser's AR,
 * the one the person aims with (`ARSession.pointer`).
 */
export interface ARPointer {
  /** Where its ray starts, in the session's world. */
  origin: Vec3;
  /** The way it points: a unit vector in the world. */
  direction: Vec3;
  /** The hand it is held in or is: 'left', 'right', or 'none' where the browser does not say. */
  hand: 'left' | 'right' | 'none';
  /**
   * Which pointer it is: the same number for one controller or hand for as
   * long as the browser keeps it, and for one look-and-pinch from its start
   * to its end (`pointers()`, `takePresses`).
   */
  id: number;
  /**
   * A look-and-pinch's ray (WebXR's 'transient-pointer', as on Apple Vision
   * Pro): from where the eyes are, along where they looked as the fingers
   * met, then moving with the hand until they part. No ray is drawn for it.
   */
  transient?: boolean;
}

/**
 * Something drawn in the view that a pointer can press (a panel of the
 * page's controls, `XRPanel`): it is asked first whether a press is its
 * own, and the press then never reaches `onSelect`.
 */
export interface ARPressTaker {
  /**
   * How far along `ray` it is met, in the session's units, or null where the
   * ray passes it by. A ray that meets it nearer than anything in the room
   * aims at it: the drawn ray stops there (`metAlong`), and
   * `ARSession.hitTest()` keeps where it last aimed in the room.
   */
  meets?(ray: ARPointer): number | null;
  /**
   * A trigger pulled, a hand pinched, along `ray`: true to take the press
   * for itself, from now until it ends. A phone's tap comes here only where
   * the page is not shown over the AR view (`can.overlay`): elsewhere the
   * page hears the finger itself.
   */
  pressStart(ray: ARPointer): boolean;
  /**
   * A press it took has ended: let go (`completed`), or broken off (the
   * controller or hand lost, the session ended; `completed` false). `id` is
   * the pointer's number (`ARPointer.id`); `ray` is where it pointed then,
   * where the browser still says.
   */
  pressEnd(id: number, ray: ARPointer | null, completed: boolean): void;
}

/** A floor, a table top or a wall the back end has found. */
export interface ARSurface {
  /** Its number, which it keeps for as long as it is found. */
  id: number;
  /** Upright (a wall) or level (a floor, a table top). */
  upright: boolean;
  /** The floor: the lowest level surface found below the phone (or the one the browser calls the floor). */
  floor: boolean;
  /** Its middle. */
  centre: Vec3;
  /** The way it faces: a unit vector (up, for a floor). */
  normal: Vec3;
  /** Its outline: corners in order, flat `[x1, y1, z1, x2, ...]`. */
  outline: number[];
  /** The area inside the outline, in square units. */
  area: number;
  /** Changes whenever the surface changes in outline: redraw it when this is another number. */
  changed: number;
  /** What the browser takes it for ('floor', 'wall', 'table', ...), where it says. */
  label: string | null;
}

/** A box in the room: a thing the browser knows by its bounds (a table, a couch). */
export interface ARBox {
  /** Its middle, in the session's world. */
  centre: Vec3;
  /** How it is turned: from its own axes into the world's. */
  rotation: Quat;
  /** How large it is along its own x, y and z, in the session's units. */
  size: Vec3;
}

/**
 * Something solid in the room, as the browser's AR knows it: on a Meta
 * Quest, each piece of furniture of its room setup (a box with a label) and
 * the room's own mesh (walls, floor and everything in them, `room`).
 */
export interface ARMesh {
  /** Its number, which it keeps for as long as it is found. */
  id: number;
  /** What the browser takes it for ('table', 'couch', 'global mesh', ...), where it says. */
  label: string | null;
  /** The room's own mesh, rather than one thing in it. */
  room: boolean;
  /** Where its own axes stand in the session's world. */
  position: Vec3;
  /** How its own axes are turned in the session's world. */
  rotation: Quat;
  /** Its corners in its own axes, flat `[x1, y1, z1, x2, ...]`. */
  vertices: Float32Array;
  /** Its triangles: three corners each, by their number in `vertices`. */
  indices: Uint32Array;
  /** Where it is a box (a piece of furniture), the box; else null. */
  box: ARBox | null;
  /** Changes whenever it changes in shape or place: redraw it when this is another number. */
  changed: number;
}

/** A thing kept for the next visit (`ARSession.keptThings`): its name and what the page kept with it. */
export interface ARKeptThing {
  name: string;
  /** What the page gave `keep` to keep with it (its colour, its words, its size), as JSON gives it back. */
  data: unknown;
}

/** The light in the room, as the browser's AR estimates it. */
export interface ARLight {
  /** Towards the strongest light, a unit vector; null if none stands out. */
  direction: Vec3 | null;
  /** Its colour and strength (linear RGB). */
  intensity: Vec3;
  /** The light from everywhere else, as nine spherical harmonics coefficients of RGB (27 numbers), as Three.js's `LightProbe` takes them. */
  harmonics: number[] | null;
}

/** Passed to `onFrame` callbacks, once per frame that is drawn. */
export interface ARFrame {
  /** The time, in milliseconds on the page's clock. */
  time: number;
  /** Seconds since the last frame drawn (0 for the first). */
  delta: number;
  /**
   * Whether there is news since the last frame drawn: on WebXR every frame
   * is; on the engine, which tracks the camera's frames (30 a second, as a
   * rule) while the page draws at the screen's rate, only one after a camera
   * frame was tracked. Work that follows the tracker can skip the others.
   */
  tracked: boolean;
}

/** What the engine reports about itself, for a readout (engine back end only). */
export interface EngineDetails {
  /** Points followed in the last frame. */
  points: number;
  /** Milliseconds the engine took per frame, lately. */
  engineMs: number;
  /**
   * Milliseconds reading a frame out of the camera took, lately, and how it
   * is read: on the page through a canvas or through WebGL, or in the
   * tracker's worker from the camera's own frame ('worker').
   */
  grabMs: number;
  frameWay: 'canvas' | 'webgl' | 'worker';
  /** Frames tracked per second, lately. */
  fps: number;
  /** Frames the camera delivered per second, where the browser says; else null. */
  cameraFps: number | null;
  /** The gyroscope's status in words ('In use', 'Checking: ...', 'Left out', 'None'). */
  gyro: string;
  /**
   * How the gyroscope's readings have come in over the last two seconds:
   * how many a second, and the longest gap between two in milliseconds; null
   * if none came. A browser hands a busy page no readings, and the engine
   * cannot follow a turn across gaps longer than a tenth of a second.
   */
  sensorRate: { perSecond: number; longestGap: number } | null;
  /** Where up comes from: 'sensor', 'told' or 'assumed' (the top of the first picture). */
  up: string;
  /** Points in the map. */
  mapPoints: number;
  /** How far the typical point of the scene is, in the world's units: assumed (1.5 unless set) until measured. */
  scale: number;
  /** 'metres' once the engine has measured distances with the accelerometer, else 'assumed'. */
  units: 'metres' | 'assumed';
  /**
   * While the world is not in metres: what the measure waits for. 'readings'
   * (the accelerometer's do not come, or come too far apart), 'times'
   * (frames without their capture time), 'motion' (the phone has to be moved
   * about, side to side say, with something near enough in view), 'tracking'
   * (the pose was interrupted too often); '' while it measures, and once the
   * world is in metres.
   */
  metresWaitingFor: string;
  /** How far the measure has come: 0 to 1 (1 once the world is in metres). */
  metresProgress: number;
  /**
   * How many times, since the world was put in metres, the part of the map
   * the camera stood on was measured again and made larger or smaller,
   * having come away from metres (`onRescale` was called each time).
   */
  metresMeasuredAgain: number;
  /**
   * Metres per unit of the world, as the accelerometer has measured them so
   * far on the part of the map the camera is on; null before it has measured
   * anything. Before the world is put in metres, what it would be made larger
   * by; after, close to 1 for as long as that part keeps its size.
   */
  metresPerUnit: number | null;
  /** Where the tracker runs: on the page's main thread, or in a worker. */
  thread: 'page' | 'worker';
  /** The size of the frames given to the tracker (`processingSize` along the longer side), and of the camera's picture as it comes; null before the camera has started. */
  frameSize: { width: number; height: number } | null;
  videoSize: { width: number; height: number } | null;
  /**
   * How the camera's picture is shown: 'frame', the frame the tracker was
   * given, drawn in step with the scene; 'video', the browser's video as it
   * plays (asked for, or where the page cannot draw the picture).
   */
  backdrop: BackdropMode;
  /** The tracker itself, for anything more, where it runs on the page; null where it runs in a worker. */
  tracker: WasmTracker6DoF | null;
}

/**
 * The camera's picture of a frame, with what it takes to place what is found
 * in it: where the camera was, and its focal length and middle in the
 * picture's own pixels (what the engine's detectors' `set_intrinsics` takes).
 */
export interface ARCameraPicture {
  /** RGBA, four bytes a pixel, row by row from the top. Valid until the next picture is read. */
  data: Uint8Array;
  width: number;
  height: number;
  /** Focal lengths, in pixels. */
  fx: number;
  fy: number;
  /** Where the line of sight through the middle of the lens meets the picture, in pixels from its top left. */
  cx: number;
  cy: number;
  /** Where the camera was, in the session's world. */
  position: Vec3;
  /**
   * How it was turned: from the camera's own axes (X right, Y up, looking
   * along -Z, as a Three.js camera's) to the world's.
   */
  rotation: Quat;
  /**
   * Whether the picture is known to come the right way up. The engine reads
   * it from the camera itself: true. A browser's AR does not say which way up
   * it hands its picture over, so the picture is read as WebGL draws (its
   * first row the bottom of the picture): false. If nothing can be made out
   * in it, `turnedOver(picture)` may be the right way up; the focal length,
   * middle and pose are those of the picture as the camera saw it, whichever
   * way that is.
   */
  orientationKnown: boolean;
  /** Milliseconds reading it took. */
  readMs: number;
}

/**
 * A new frame of the camera's picture, for a module that looks at it (the
 * hands module), with what it takes to place what is found in it in the
 * session's world: `cameraFrame()`, from `onFrame`, in a frame drawn in which
 * a new camera frame came.
 */
export interface ARCameraFrame {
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

/** Anything that can be held in place: a Three.js object in the scene. */
export type Holdable = Object3D;

export type { EngineModule };
