/**
 * Moving, turning and sizing what was placed, with the fingers.
 *
 * - **One finger on the thing** drags it along what it stands on: the
 *   session's hit test where the finger is, on the same kind of surface
 *   (level for something standing, upright for something hung); where that
 *   says nothing, a surface found there; failing both, the plane it stood
 *   on, continued. Something standing slides on along its own plane over
 *   places found a little higher or lower (`SAME_LEVEL`), and steps up or
 *   down only where the difference is clear.
 * - **Two fingers anywhere on the view** turn it (about up, or about the
 *   wall's normal for something hung: clockwise on the screen is clockwise
 *   as seen) and, pinched, make it smaller or larger about its origin, which
 *   should be its base.
 * - **With a mouse** (the desktop preview): a drag that starts on the thing
 *   moves it, and one that starts elsewhere still turns the view; Shift and
 *   a drag on it turns it (a drag across the whole view is a whole turn);
 *   the wheel over it, or a trackpad's pinch anywhere on the view, sizes it.
 *
 * Sizes are shares of the thing's real size. Where the session knows sizes
 * (`scaleFrom` 'metres', or on the engine 'height': by how high the phone is
 * held) 1 is its real size; before that, on the engine, it is a guess, and
 * `sizeFrom` says so. A pinch that passes real size stops at it for a while
 * (`SIZE_CATCH`); a pinch goes no smaller than `SIZE_LEAST` and no larger
 * than `SIZE_MOST`. The share chosen outlives a change of the world's units
 * (`onRescale`): a thing pinched to half its guessed size before the engine
 * knew sizes is half its real size afterwards, and grows or shrinks into it
 * over `GROW_MS` rather than jumping (option `grow`).
 *
 * - **A headset's controller** (or a hand, in the browser's AR on a headset,
 *   where no page lies over the view): its trigger held on the thing drags
 *   it along what its ray lands on, as one finger does, the thing keeping
 *   where it was grabbed under the ray (`ARSession.takePresses`: such a
 *   press never reaches `onSelect`). Turning and sizing there are the
 *   buttons' (below), on the panel in the view (`XRPanel`).
 * - **Buttons of the page's own** can do what two fingers do, for those who
 *   cannot pinch or twist: `sizeBy` a step (stopping at real size on the
 *   way, as a pinch does) and `turnBy` some degrees. To move it without a
 *   drag, a page takes it up (`drop`) and places it again where the person
 *   points.
 *
 * A tap stays a tap (`onSelect`). A press that became a drag or a pinch
 * never reaches `onSelect`, on any back end (`gate.ts`). The page's own
 * controls (buttons, links, fields, `[data-xr-ui]`) are left alone.
 *
 * What is moved stays held (`hold`): let go while fingers turn or move it,
 * and held again where it is left (a new anchor on the engine, the
 * browser's own on WebXR).
 *
 * Nothing here imports Three.js: the thing's position, turn and scale are
 * set through its own methods, and the camera is the session's.
 */

import type { Object3D } from 'three';
import type { ARBackendName, ARFrame, ARHit, ARPointer, ARPressTaker, ARScaleFrom, ARSurface } from './types';
import type { ARSightLine } from './sight';
import { GESTURE_QUIET_MS, selectGate, takeEvent } from './gate';
import { conjugate, cross, dot, multiply, normalizeQuat, outsideOutline, rotate, type Quat, type Vec3 } from './world';

/** A tap: a press that moves less than this many pixels, and lifts within this long. As the preview's click. */
export const TAP_PX = 6;
export const TAP_MS = 500;
/**
 * How small and how large a pinch makes a thing, as shares of its real
 * size: a tenth and ten times. Smaller, most things are smaller than a
 * fingertip on the screen at arm's length, and can be neither seen nor
 * taken again; larger, they are larger than a room, and the camera ends up
 * inside them.
 */
export const SIZE_LEAST = 0.1;
export const SIZE_MOST = 10;
/**
 * How far a pinch passing real size goes on before the size leaves it: 7%
 * of the fingers' distance either way (as a natural logarithm). Enough to
 * feel, and to stop at on purpose; little enough not to hold up a pinch.
 */
export const SIZE_CATCH = Math.log(1.07);
/**
 * Two fingers turn the thing only once they have turned this much (in
 * degrees), and size it only once their distance has changed this much (as
 * a natural logarithm: 4%): a pinch does not turn it, nor a twist size it.
 */
export const TWIST_DEAD_DEG = 5;
export const PINCH_DEAD = Math.log(1.04);
/** How far round the thing, on the screen, a press still takes it, in pixels. */
export const GRAB_MARGIN_PX = 24;
/** A controller's ray takes the thing within this angle of its box (degrees): a pointer held out at arm's length shakes. */
export const GRAB_MARGIN_DEG = 1.5;
export { GESTURE_QUIET_MS };

/** The wheel's turns within this long of each other are one gesture, in milliseconds. */
const WHEEL_GESTURE_MS = 250;
/**
 * How long a thing takes to grow or shrink into its new size when the
 * world's units change under it (`onRescale`), in milliseconds: sizes
 * known at last, or measured again. Made at once, it jumped.
 */
export const GROW_MS = 800;
/** A change of size smaller than this (a natural log) is made at once. */
const GROW_FROM = 0.01;
/** How much the wheel sizes for each pixel it turns: a mouse's notch (100) about a fifth; a trackpad's pinch (Ctrl) more. */
const WHEEL_PER_PIXEL = 0.002;
const PINCH_WHEEL_PER_PIXEL = 0.01;
/** A plane met at less than this (the sine of 3 degrees) is met too far away to say where. */
const GRAZING = 0.05;
/** How far a drag may take the thing: this many times as far as it was. */
const FARTHEST = 10;
/** How far outside a found surface's outline a line of sight may meet it, in the world's units. */
const NEAR_OUTLINE = 0.05;
/** A level surface faces up within this (the cosine of 45 degrees). */
const LEVEL_ENOUGH = 0.7;
/**
 * A level place under the finger that lies no further above or below the
 * plane the thing stands on than this share of its distance is that plane:
 * the thing slides on along it. What the engine finds level under a finger
 * lies a little above or below the floor it belongs to (in the site tests'
 * made-up room, once a tenth of a unit below it, 0.7 along), and a thing
 * dragged across such places stepped up and down with them. A table top (75 cm up, a metre
 * or two away) is clearly another level; a step lower than a tenth of its
 * distance is not.
 */
const SAME_LEVEL = 0.1;
/** Elements a press on which is the page's, not the view's: as the browser's AR and the preview have them. */
const THE_PAGES = 'button, a, input, select, textarea, label, details, summary, [role="button"], [contenteditable], [data-xr-ui]';

/** What the helper asks of the session (`ARSession` has it all). */
export interface GestureSession {
  readonly backend: ARBackendName;
  readonly running: boolean;
  readonly scaleFrom: ARScaleFrom;
  readonly up: Vec3;
  readonly surfaces: ARSurface[];
  readonly stage: HTMLElement;
  hitTest(x?: number, y?: number): ARHit | null;
  lineOfSight(x: number, y: number): ARSightLine | null;
  seenAt(position: ArrayLike<number>): [number, number] | null;
  hold(object: Object3D): boolean;
  release(object: Object3D): void;
  holds(object: Object3D): boolean;
  onFrame(callback: (frame: ARFrame) => void): () => void;
  onRescale(callback: (factor: number) => void): () => void;
  onReset(callback: () => void): () => void;
  onEnd(callback: () => void): () => void;
  /** A headset's controllers and hands (`ARSession.pointers`): without them, only fingers and the mouse. */
  pointers?(): ARPointer[];
  /** The one aimed with (`ARSession.pointer`). */
  pointer?(): ARPointer | null;
  /** Presses along a pointer's ray offered first to what takes them (`ARSession.takePresses`). */
  takePresses?(taker: ARPressTaker): () => void;
}

export interface GestureOptions {
  /**
   * What things stand on: 'level' (a floor, a table top; turned about up)
   * or 'upright' (hung on a wall, their +Z out of it; turned about the
   * wall's normal, and turned to face another wall they are dragged onto).
   */
  on?: 'level' | 'upright';
  /** The thing's scale at its real size, where sizes are known: 1 unless given. */
  realScale?: number;
  /**
   * Its scale at what is taken for its real size while sizes are guessed
   * (the engine, before it knows them): unless given, the scale it has when
   * it is taken. A function is asked each time a thing is taken.
   */
  guessScale?: number | (() => number);
  /** The smallest and largest share of its real size a pinch makes it (`SIZE_LEAST`, `SIZE_MOST`). */
  least?: number;
  most?: number;
  /** How far its origin stands off what it is moved onto, along the surface's normal (0: on it). */
  gap?: number;
  /**
   * How long, in milliseconds, it takes to grow or shrink into its new size
   * when the world's units change under it (`onRescale`), eased: `GROW_MS`
   * unless given, 0 for at once. At once where less motion is asked for, and
   * while fingers have it.
   */
  grow?: number;
}

/**
 * How large a thing is, as a box in its own axes and units before its
 * scale (`Gestures.take`, `Gestures.measure`): what a press must meet to
 * take it.
 */
export interface ThingBox {
  min: Vec3;
  max: Vec3;
}

/** A box as Three.js gives one (`Box3`). */
interface Box3Like {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** What fingers did: moved it (one finger, a mouse drag), turned and sized it (two), turned it (Shift and a drag, `turnBy`), sized it (the wheel, `setShare`, `sizeBy`). */
export type GestureKind = 'move' | 'pinch' | 'turn' | 'size';
/** What sizes go by: metres; the phone's height (the engine, until it has measured distances); or a guess. */
export type GestureSizeFrom = 'metres' | 'height' | 'guess';

export interface GestureChange {
  /** 'start': fingers took the thing; 'change': it moved, turned or changed size; 'end': it was let go, and is held where it is. */
  phase: 'start' | 'change' | 'end';
  kind: GestureKind;
  object: Object3D;
  /** Its size as a share of its real size (1: its real size). */
  share: number;
  /** Whether it is at its real size: a pinch passing it stops there for a while. */
  caught: boolean;
  sizeFrom: GestureSizeFrom;
  /**
   * For a move: what its new place was found on, 'surface' (a hit test or
   * a surface found) or 'plane' (the plane it stood on, continued); null
   * where nothing was in reach (it stayed), and for the other kinds.
   */
  along: 'surface' | 'plane' | null;
}

/** Whether a press that moved `moved` pixels and lifted after `ms` milliseconds is a tap. */
export function isTap(moved: number, ms: number): boolean {
  return moved < TAP_PX && ms < TAP_MS;
}

/** The turn from the angle `from` to the angle `to`, the short way round (radians, -pi to pi). */
export function turnBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** From one finger to the other on the screen: the angle (radians, clockwise, since the screen's y goes down) and the distance. */
export function between(a: { x: number; y: number }, b: { x: number; y: number }): { angle: number; distance: number } {
  return { angle: Math.atan2(b.y - a.y, b.x - a.x), distance: Math.hypot(b.x - a.x, b.y - a.y) };
}

/** Is an element the page's own control, a press on which is not the view's? */
export function isThePages(target: EventTarget | null): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && Boolean(target.closest(THE_PAGES));
}

/**
 * The share of real size that `start` becomes when sized by `ratio` (how
 * many times further apart the fingers are than when the pinch began). The
 * pinch is followed on a scale with a stretch `hold` long either side of
 * real size, all of which is real size: a pinch passing it stops there until
 * it has gone `hold` further, then goes on from it without a jump. The share
 * is kept between `least` and `most`.
 */
export function sizedShare(
  start: number,
  ratio: number,
  { least = SIZE_LEAST, most = SIZE_MOST, hold = SIZE_CATCH }: { least?: number; most?: number; hold?: number } = {}
): { share: number; caught: boolean } {
  const s = Math.log(start);
  const at = Math.abs(s) < 1e-9 ? 0 : s > 0 ? s + hold : s - hold;
  const pinched = at + Math.log(ratio);
  let out = Math.abs(pinched) <= hold ? 0 : pinched - Math.sign(pinched) * hold;
  out = Math.min(Math.log(most), Math.max(Math.log(least), out));
  return out === 0 ? { share: 1, caught: true } : { share: Math.exp(out), caught: false };
}

/** The turn by `angle` radians about the unit vector `axis`. */
function about(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

/** The shortest turn from the unit vector `a` to the unit vector `b` (half a turn about `fallback` where they are opposite). */
function turnFromTo(a: Vec3, b: Vec3, fallback: Vec3): Quat {
  const d = dot(a, b);
  if (d < -0.999999) return about(fallback, Math.PI);
  const c = cross(a, b);
  return normalizeQuat([c[0], c[1], c[2], 1 + d]);
}

/** Where a line of sight meets a plane, how far along it; null behind it, or met at too shallow an angle to say. */
function meet(sight: ARSightLine, point: Vec3, normal: Vec3): number | null {
  const across = dot(sight.direction, normal);
  if (Math.abs(across) < GRAZING) return null;
  const t = ((point[0] - sight.origin[0]) * normal[0] + (point[1] - sight.origin[1]) * normal[1] + (point[2] - sight.origin[2]) * normal[2]) / across;
  return t > 0 ? t : null;
}

function along(sight: ARSightLine, t: number): Vec3 {
  return [sight.origin[0] + sight.direction[0] * t, sight.origin[1] + sight.direction[1] * t, sight.origin[2] + sight.direction[2] * t];
}

/** Whether a line from `o` along `d` meets the box from `min` to `max` ahead of `o`. */
function meetsBox(o: Vec3, d: Vec3, min: Vec3, max: Vec3): boolean {
  return entersBox(o, d, min, max) !== null;
}

/** How far along `d` (in its own lengths) a line from `o` comes into the box from `min` to `max`: 0 from inside it, null where it misses it or the box lies behind. */
function entersBox(o: Vec3, d: Vec3, min: Vec3, max: Vec3): number | null {
  let near = -Infinity;
  let far = Infinity;
  for (let i = 0; i < 3; i += 1) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < min[i] || o[i] > max[i]) return null;
      continue;
    }
    let t0 = (min[i] - o[i]) / d[i];
    let t1 = (max[i] - o[i]) / d[i];
    if (t0 > t1) [t0, t1] = [t1, t0];
    near = Math.max(near, t0);
    far = Math.min(far, t1);
    if (near > far) return null;
  }
  return far >= 0 ? Math.max(0, near) : null;
}

interface Finger {
  id: number;
  x: number;
  y: number;
  x0: number;
  y0: number;
  at: number;
}

/** A surface a moved thing could stand on, as a line of sight found it. */
interface Landing {
  point: Vec3;
  /** The way the surface faces, towards the camera. */
  normal: Vec3;
  along: 'surface' | 'plane';
}

/** A move by a controller's ray: its pointer's number, and where the thing's base is from where the ray meets its plane. */
interface RayHold {
  id: number;
  offset: Vec3;
}

type Gesture =
  | { kind: 'move'; id: number; offset: [number, number]; plane: { point: Vec3; normal: Vec3 }; reach: number; ray?: RayHold }
  | { kind: 'turn'; id: number; x0: number; q0: Quat; axis: Vec3; sign: number }
  | { kind: 'pinch'; ids: [number, number]; last: number; twist: number; turning: number | null; distance0: number; sizing: number | null; share0: number; q0: Quat; axis: Vec3 }
  | { kind: 'size'; share0: number; log: number; last: number };

/**
 * One finger moves it, two turn and size it; in the desktop preview a mouse
 * does the same. Make one for the session (before or after it starts), and
 * `take` what was placed.
 *
 * @example
 * ```typescript
 * const gestures = new Gestures(session);
 * session.hold(chair);
 * gestures.take(chair);
 * gestures.onGesture((change) => {
 *   hint.textContent = change.caught ? 'Real size' : `${Math.round(change.share * 100)}% of its real size`;
 * });
 * realSize.onclick = () => gestures.setShare(1);
 * // The same without a pinch or a twist: a step for each press.
 * larger.onclick = () => gestures.sizeBy(1.25);
 * turnLeft.onclick = () => gestures.turnBy(15);
 * ```
 */
export class Gestures {
  private thing: Object3D | null = null;
  private chosen = 1;
  private guess = 1;
  /** The thing's box, in its own axes before its scale: what a press must meet to take it. */
  private box: { min: Vec3; max: Vec3 } | null = null;
  private readonly fingers = new Map<number, Finger>();
  /** The first finger's press, where it went down on the thing. */
  private press: { id: number; shift: boolean } | null = null;
  private gesture: Gesture | null = null;
  /** Its size changing to the one chosen in new units: scales from and to, when it began, and the scale last set. */
  private growing: { from: number; to: number; start: number; last: number } | null = null;
  /** Whether the session's selects are held back until the fingers lift, and whether what they did was a tap. */
  private holdingSelects = false;
  private tapped = false;
  private readonly listeners = new Set<(change: GestureChange) => void>();
  private readonly stops: Array<() => void> = [];
  private readonly touchAction: string;
  private readonly options: Required<Omit<GestureOptions, 'guessScale'>> & { guessScale?: GestureOptions['guessScale'] };

  constructor(private readonly session: GestureSession, options: GestureOptions = {}) {
    this.options = {
      on: options.on ?? 'level',
      realScale: options.realScale ?? 1,
      guessScale: options.guessScale,
      least: options.least ?? SIZE_LEAST,
      most: options.most ?? SIZE_MOST,
      gap: options.gap ?? 0,
      grow: options.grow ?? GROW_MS,
    };
    const stage = session.stage;
    // Listened to as events come down, before the preview's own controls
    // (on the stage, as they go back up) see them.
    stage.addEventListener('pointerdown', this.down, true);
    stage.addEventListener('pointermove', this.moved, true);
    stage.addEventListener('pointerup', this.up, true);
    stage.addEventListener('pointercancel', this.up, true);
    stage.addEventListener('wheel', this.wheel, { capture: true, passive: false });
    // Safari's own pinch, which would zoom the page.
    stage.addEventListener('gesturestart', this.noZoom);
    stage.addEventListener('gesturechange', this.noZoom);
    // The browser neither scrolls nor zooms for fingers on the view: they
    // are the page's (scrolling inside the page's own panels still works).
    this.touchAction = stage.style.touchAction;
    stage.style.touchAction = 'none';
    // The world starting afresh, or the session ending: nothing is held any
    // more, and the thing means nothing where it stood.
    const forget = () => {
      this.cancel(false);
      this.growing = null;
      this.thing = null;
      this.box = null;
    };
    this.stops.push(
      session.onFrame(() => this.frame()),
      session.onRescale((factor) => this.rescaled(factor)),
      session.onReset(forget),
      session.onEnd(forget)
    );
    // A headset's trigger held on the thing drags it.
    if (typeof session.takePresses === 'function') this.stops.push(session.takePresses(this.presses));
  }

  /** What the fingers move, turn and size: one thing at a time. */
  get object(): Object3D | null {
    return this.thing;
  }

  /** The gesture in progress, or null. */
  get active(): GestureKind | null {
    return this.gesture ? this.gesture.kind : null;
  }

  /** Its size as a share of its real size (1: its real size; while `sizeFrom` is 'guess', of what is taken for it). */
  get share(): number {
    return this.chosen;
  }

  /** Whether it is at its real size. */
  get caught(): boolean {
    return this.chosen === 1;
  }

  /** What sizes go by now: 'metres', 'height' (the engine, by how high the phone is held) or 'guess'. */
  get sizeFrom(): GestureSizeFrom {
    const from = this.session.scaleFrom;
    return from === 'metres' ? 'metres' : from === 'height' ? 'height' : 'guess';
  }

  /**
   * Take `object` to be moved, turned and sized (the one taken before is
   * let go, and stays where it is). It must stand in the scene itself, its
   * origin at its base (its back, for something hung), as for `hold`; it is
   * held if it is not yet. Its share is worked out from its scale as it is.
   * `box`, if given, is how large it is, as `measure` takes it.
   */
  take(object: Object3D, box?: ThingBox): void {
    if (this.thing !== object) {
      this.drop();
      this.thing = object;
      const given = this.options.guessScale;
      this.guess = typeof given === 'function' ? given() : given ?? (this.sizeFrom === 'guess' ? object.scale.x : this.options.realScale);
      if (!(this.guess > 0)) this.guess = this.options.realScale;
      this.chosen = object.scale.x / this.base();
    }
    // Taken again (its model changed, say): measured again, its size as chosen.
    this.measure(box);
    if (this.session.running && !this.session.holds(object)) this.session.hold(object);
  }

  /** Let go of the thing taken: it stays where it is, held as it is (at its new size, if it was growing into it). */
  drop(): void {
    this.cancel();
    this.grown();
    this.thing = null;
    this.box = null;
  }

  /** Make it `share` times its real size (1: its real size), about its origin, within the limits. */
  setShare(share: number): void {
    if (!this.thing || !(share > 0)) return;
    this.cancel();
    this.applyShare(Math.min(this.options.most, Math.max(this.options.least, share)));
    this.tell('change', 'size');
  }

  /**
   * Make it `ratio` times larger (below 1, smaller) about its origin, within
   * the limits: a step, for a button that does what a pinch does. A step
   * that would pass its real size stops at it, as a pinch does, and the next
   * goes on from it. The page is told as for `setShare` (`kind` 'size').
   */
  sizeBy(ratio: number): void {
    if (!this.thing || !(ratio > 0) || !Number.isFinite(ratio)) return;
    const from = Math.log(this.chosen);
    const at = Math.abs(from) < 1e-6 ? 0 : from;
    let to = at + Math.log(ratio);
    if (at !== 0 && (Math.sign(to) !== Math.sign(at) || Math.abs(to) < 1e-6)) to = 0;
    this.setShare(to === 0 ? 1 : Math.exp(to));
  }

  /**
   * Turn it by `degrees` about up (about the wall's normal, for something
   * hung), as seen from where the camera is: anticlockwise for a positive
   * angle, clockwise for a negative one. For a button that does what two
   * fingers' twist does. It is held again as it now is, and the page is told
   * (`kind` 'turn').
   */
  turnBy(degrees: number): void {
    const object = this.thing;
    if (!object || !Number.isFinite(degrees) || degrees === 0) return;
    this.cancel();
    const sight = this.session.lineOfSight(0.5, 0.5);
    const axis = this.axisTowards(object, sight ? sight.origin : [0, 0, 0]);
    const q = normalizeQuat(multiply(about(axis, (degrees * Math.PI) / 180), [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]));
    object.quaternion.set(q[0], q[1], q[2], q[3]);
    // The session keeps what it holds turned as it was when it was held.
    if (this.session.running) this.session.hold(object);
    this.tell('change', 'turn');
  }

  /**
   * Measure the thing again, for what a press must meet (after its model
   * was changed, say). Done when it is taken.
   *
   * Given `box` (in the thing's own axes and units, before its scale), that
   * is how large it is: for a page that knows better, such as one that has
   * left a splat's stray splats out. Otherwise its meshes are measured, and
   * anything in it that says how large it is (`getBoundingBox()`, as
   * Spark's `SplatMesh` does, by the middles of its splats).
   */
  measure(box?: ThingBox): void {
    const object = this.thing;
    this.box = null;
    if (!object) return;
    if (box) {
      if ([...box.min, ...box.max].every(Number.isFinite)) this.box = { min: [...box.min], max: [...box.max] };
      return;
    }
    object.updateWorldMatrix(true, true);
    const at: Vec3 = [object.position.x, object.position.y, object.position.z];
    const back = conjugate([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]);
    const scale: Vec3 = [object.scale.x || 1, object.scale.y || 1, object.scale.z || 1];
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    /** A part's own box, its corners taken into the thing's own axes. */
    const include = (part: Object3D, own: Box3Like) => {
      const m = part.matrixWorld.elements;
      for (const x of [own.min.x, own.max.x]) {
        for (const y of [own.min.y, own.max.y]) {
          for (const z of [own.min.z, own.max.z]) {
            const world: Vec3 = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
            const inThing = rotate(back, [world[0] - at[0], world[1] - at[1], world[2] - at[2]]);
            for (let i = 0; i < 3; i += 1) {
              const v = inThing[i] / scale[i];
              min[i] = Math.min(min[i], v);
              max[i] = Math.max(max[i], v);
            }
          }
        }
      }
    };
    object.traverseVisible((part) => {
      const mesh = part as Object3D & {
        isMesh?: boolean;
        geometry?: { boundingBox: Box3Like | null; computeBoundingBox(): void };
        material?: unknown;
        getBoundingBox?: (centresOnly?: boolean) => Box3Like;
      };
      if (!mesh.isMesh && typeof mesh.getBoundingBox === 'function') {
        // A splat (Spark's SplatMesh), measured by its splats' middles: it
        // throws before it has loaded, and is then not measured.
        let own: Box3Like | null = null;
        try {
          own = mesh.getBoundingBox(true);
        } catch {
          own = null;
        }
        if (own && [own.min.x, own.min.y, own.min.z, own.max.x, own.max.y, own.max.z].every(Number.isFinite)) include(part, own);
        return;
      }
      if (!mesh.isMesh || !mesh.geometry) return;
      const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Array<{ isShadowMaterial?: boolean; colorWrite?: boolean } | undefined>;
      // The floor its shadow falls on, and what only hides what is behind it, are not the thing.
      if (materials.every((material) => !material || material.isShadowMaterial || material.colorWrite === false)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const own = mesh.geometry.boundingBox;
      if (own) include(part, own);
    });
    if (min.every(Number.isFinite) && max.every(Number.isFinite)) this.box = { min, max };
  }

  /** Call `callback` when a gesture starts, changes the thing, and ends. Returns a function that stops the calls. */
  onGesture(callback: (change: GestureChange) => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  /** Stop: the stage is the page's again, and the session's callbacks are let go. */
  detach(): void {
    this.drop();
    const stage = this.session.stage;
    stage.removeEventListener('pointerdown', this.down, true);
    stage.removeEventListener('pointermove', this.moved, true);
    stage.removeEventListener('pointerup', this.up, true);
    stage.removeEventListener('pointercancel', this.up, true);
    stage.removeEventListener('wheel', this.wheel, true);
    stage.removeEventListener('gesturestart', this.noZoom);
    stage.removeEventListener('gesturechange', this.noZoom);
    stage.style.touchAction = this.touchAction;
    for (const stop of this.stops.splice(0)) stop();
    this.listeners.clear();
  }

  /** The scale at which the thing is the size it is taken to be at a share of 1. */
  private base(): number {
    return this.sizeFrom === 'guess' ? this.guess : this.options.realScale;
  }

  private applyShare(share: number): void {
    this.growing = null;
    this.chosen = share;
    this.thing?.scale.setScalar(share * this.base());
  }

  private tell(phase: GestureChange['phase'], kind: GestureKind, at: GestureChange['along'] = null): void {
    const object = this.thing;
    if (!object) return;
    const change: GestureChange = { phase, kind, object, share: this.chosen, caught: this.chosen === 1, sizeFrom: this.sizeFrom, along: at };
    for (const listener of [...this.listeners]) listener(change);
  }

  /** A point of the stage, 0 to 1 across and down, from the page's coordinates. */
  private fraction(x: number, y: number): [number, number] {
    const rect = this.session.stage.getBoundingClientRect();
    return [(x - rect.left) / Math.max(1, rect.width), (y - rect.top) / Math.max(1, rect.height)];
  }

  /** Whether a press at the point (`x`, `y`) of the stage is on the thing (or within `GRAB_MARGIN_PX` of it). */
  private onTheThing(x: number, y: number): boolean {
    const object = this.thing;
    const box = this.box;
    if (!object || !box || !object.parent) return false;
    const sight = this.session.lineOfSight(x, y);
    if (!sight) return false;
    const height = Math.max(1, this.session.stage.getBoundingClientRect().height);
    const beside = this.session.lineOfSight(x, y + 1 / height);
    const perPixel = beside ? Math.acos(Math.min(1, dot(sight.direction, beside.direction))) : 0.002;
    const q: Quat = [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w];
    const scale: Vec3 = [object.scale.x || 1, object.scale.y || 1, object.scale.z || 1];
    const at: Vec3 = [object.position.x, object.position.y, object.position.z];
    const middle = rotate(q, [0, 1, 2].map((i) => ((box.min[i] + box.max[i]) / 2) * scale[i]) as Vec3);
    const distance = Math.hypot(at[0] + middle[0] - sight.origin[0], at[1] + middle[1] - sight.origin[1], at[2] + middle[2] - sight.origin[2]);
    const margin = distance * Math.tan(Math.min(0.5, GRAB_MARGIN_PX * perPixel));
    // The line of sight in the thing's own axes, before its scale.
    const back = conjugate(q);
    const o = rotate(back, [sight.origin[0] - at[0], sight.origin[1] - at[1], sight.origin[2] - at[2]]);
    const d = rotate(back, sight.direction);
    const own = (v: Vec3): Vec3 => [v[0] / scale[0], v[1] / scale[1], v[2] / scale[2]];
    const grown = (v: Vec3, sign: number): Vec3 => [0, 1, 2].map((i) => v[i] + (sign * margin) / Math.abs(scale[i])) as Vec3;
    return meetsBox(own(o), own(d), grown(box.min, -1), grown(box.max, 1));
  }

  /** The way out of what the thing stands on: up for something standing, its +Z for something hung. */
  private normalOfThing(object: Object3D): Vec3 {
    if (this.options.on === 'level') return this.session.up;
    return rotate([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w], [0, 0, 1]);
  }

  /** The axis to turn about, pointing at the camera. */
  private axisTowards(object: Object3D, eye: Vec3): Vec3 {
    const axis = this.normalOfThing(object);
    const toEye: Vec3 = [eye[0] - object.position.x, eye[1] - object.position.y, eye[2] - object.position.z];
    return dot(axis, toEye) >= 0 ? axis : [-axis[0], -axis[1], -axis[2]];
  }

  /** Whether a surface of this kind and facing is one the thing may stand on. */
  private fits(upright: boolean, normal: Vec3): boolean {
    if (this.options.on === 'upright') return upright;
    return !upright && dot(normal, this.session.up) > LEVEL_ENOUGH;
  }

  private readonly noZoom = (event: Event): void => {
    if (this.thing) event.preventDefault();
  };

  private readonly down = (event: PointerEvent): void => {
    const object = this.thing;
    if (!object || !this.session.running) return;
    if (event.button !== 0 || isThePages(event.target)) return;
    // A new press with no other: whatever was left of the last is gone.
    if (event.isPrimary && this.fingers.size) this.cancel();
    if (this.fingers.size >= 2) return;
    const now = performance.now();
    this.fingers.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, at: now });
    if (this.fingers.size === 1) {
      const [x, y] = this.fraction(event.clientX, event.clientY);
      if (!this.onTheThing(x, y)) return;
      this.press = { id: event.pointerId, shift: event.shiftKey };
      this.tapped = true;
    } else {
      this.beginPinch();
      this.tapped = false;
    }
    takeEvent(event);
    this.holdSelects();
    try {
      this.session.stage.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that has already gone: the gesture ends with it.
    }
  };

  private readonly moved = (event: PointerEvent): void => {
    const finger = this.fingers.get(event.pointerId);
    if (!finger) return;
    finger.x = event.clientX;
    finger.y = event.clientY;
    const gesture = this.gesture;
    if (gesture?.kind === 'pinch') {
      if (gesture.ids.includes(event.pointerId)) this.pinched(gesture);
      takeEvent(event);
      return;
    }
    const press = this.press;
    if (!press || press.id !== event.pointerId) return;
    takeEvent(event);
    if (!gesture) {
      if (Math.hypot(finger.x - finger.x0, finger.y - finger.y0) < TAP_PX) return;
      this.tapped = false;
      if (press.shift) this.beginTurn(finger);
      else this.beginMove(finger);
      return;
    }
    if (gesture.kind === 'turn') this.turned(gesture, finger);
    // A move follows the finger with each frame drawn, from where the camera is then.
  };

  private readonly up = (event: PointerEvent): void => {
    const finger = this.fingers.get(event.pointerId);
    if (!finger) return;
    const gesture = this.gesture;
    // A move ends where the finger lifts, though no frame came since it last moved.
    // (Not where the browser took the pointer away: it may say nothing of where.)
    if (gesture?.kind === 'move' && gesture.id === event.pointerId && event.type === 'pointerup') {
      finger.x = event.clientX;
      finger.y = event.clientY;
      this.follow();
    }
    this.fingers.delete(event.pointerId);
    const now = performance.now();
    if (gesture?.kind === 'pinch' && gesture.ids.includes(event.pointerId)) this.end();
    else if (this.press?.id === event.pointerId) {
      if (gesture) this.end();
      // A tap on the thing is a select like any other; a press held long is neither.
      else if (event.type !== 'pointerup' || !isTap(Math.hypot(finger.x - finger.x0, finger.y - finger.y0), now - finger.at)) this.tapped = false;
      this.press = null;
    }
    if (this.fingers.size === 0) this.freeSelects(now);
  };

  private readonly wheel = (event: WheelEvent): void => {
    const object = this.thing;
    if (!object || !this.session.running || isThePages(event.target)) return;
    const [x, y] = this.fraction(event.clientX, event.clientY);
    // Over the thing, or a trackpad's pinch (the browser gives it as the wheel with Ctrl) anywhere.
    if (!event.ctrlKey && !this.onTheThing(x, y)) return;
    event.preventDefault();
    takeEvent(event);
    const now = performance.now();
    let gesture = this.gesture;
    if (gesture && gesture.kind !== 'size') return;
    if (!gesture) {
      gesture = { kind: 'size', share0: this.chosen, log: 0, last: now };
      this.gesture = gesture;
      this.tell('start', 'size');
    }
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
    gesture.log -= pixels * (event.ctrlKey ? PINCH_WHEEL_PER_PIXEL : WHEEL_PER_PIXEL);
    gesture.last = now;
    const { share } = sizedShare(gesture.share0, Math.exp(gesture.log), this.options);
    this.applyShare(share);
    this.tell('change', 'size');
  };

  private holdSelects(): void {
    if (this.holdingSelects) return;
    this.holdingSelects = true;
    selectGate(this.session).hold();
  }

  private freeSelects(now: number): void {
    if (!this.holdingSelects) return;
    this.holdingSelects = false;
    selectGate(this.session).free(now, this.tapped ? 0 : GESTURE_QUIET_MS);
    this.tapped = false;
  }

  /** Let go of the thing while fingers have it: the session would put it back where its anchor is with every frame. */
  private loosen(object: Object3D): void {
    if (this.session.holds(object)) this.session.release(object);
  }

  private beginMove(finger: Finger): void {
    const object = this.thing;
    if (!object) return;
    const at: Vec3 = [object.position.x, object.position.y, object.position.z];
    const [x0, y0] = this.fraction(finger.x0, finger.y0);
    const seen = this.session.seenAt(at);
    const sight = this.session.lineOfSight(x0, y0);
    const normal = this.normalOfThing(object);
    const gap = this.options.gap;
    const distance = sight ? Math.hypot(at[0] - sight.origin[0], at[1] - sight.origin[1], at[2] - sight.origin[2]) : 1;
    this.gesture = {
      kind: 'move',
      id: finger.id,
      // Where the thing's base is seen from where the finger went down: kept as the finger moves.
      offset: seen ? [seen[0] - x0, seen[1] - y0] : [0, 0],
      plane: { point: [at[0] - normal[0] * gap, at[1] - normal[1] * gap, at[2] - normal[2] * gap], normal },
      reach: Math.max(1, FARTHEST * distance),
    };
    this.loosen(object);
    this.tell('start', 'move');
    this.follow();
  }

  private beginTurn(finger: Finger): void {
    const object = this.thing;
    if (!object) return;
    const sight = this.session.lineOfSight(0.5, 0.5);
    const eye: Vec3 = sight ? sight.origin : [0, 0, 0];
    this.gesture = {
      kind: 'turn',
      id: finger.id,
      x0: finger.x,
      q0: [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w],
      axis: this.axisTowards(object, eye),
      // Standing, its near side follows the mouse; hung, its top does.
      sign: this.options.on === 'level' ? 1 : -1,
    };
    this.loosen(object);
    this.tell('start', 'turn');
  }

  private turned(gesture: Extract<Gesture, { kind: 'turn' }>, finger: Finger): void {
    const object = this.thing;
    if (!object) return;
    const width = Math.max(1, this.session.stage.getBoundingClientRect().width);
    const angle = (gesture.sign * 2 * Math.PI * (finger.x - gesture.x0)) / width;
    const q = normalizeQuat(multiply(about(gesture.axis, angle), gesture.q0));
    object.quaternion.set(q[0], q[1], q[2], q[3]);
    this.tell('change', 'turn');
  }

  private beginPinch(): void {
    const object = this.thing;
    const [a, b] = [...this.fingers.values()];
    if (!object || !a || !b) return;
    // A move or a turn by the first finger ends where the second comes.
    if (this.gesture && this.gesture.kind !== 'pinch') this.tell('end', this.gesture.kind);
    this.press = null;
    const sight = this.session.lineOfSight(0.5, 0.5);
    const { angle, distance } = between(a, b);
    this.gesture = {
      kind: 'pinch',
      ids: [a.id, b.id],
      last: angle,
      twist: 0,
      turning: null,
      distance0: Math.max(1, distance),
      sizing: null,
      share0: this.chosen,
      q0: [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w],
      axis: this.axisTowards(object, sight ? sight.origin : [0, 0, 0]),
    };
    this.loosen(object);
    this.tell('start', 'pinch');
  }

  private pinched(gesture: Extract<Gesture, { kind: 'pinch' }>): void {
    const object = this.thing;
    const a = this.fingers.get(gesture.ids[0]);
    const b = this.fingers.get(gesture.ids[1]);
    if (!object || !a || !b) return;
    const { angle, distance } = between(a, b);
    gesture.twist += turnBetween(gesture.last, angle);
    gesture.last = angle;
    const dead = (TWIST_DEAD_DEG * Math.PI) / 180;
    if (gesture.turning === null && Math.abs(gesture.twist) > dead) gesture.turning = Math.sign(gesture.twist) * dead;
    const twisted = gesture.turning === null ? 0 : gesture.twist - gesture.turning;
    const spread = Math.log(Math.max(1, distance) / gesture.distance0);
    if (gesture.sizing === null && Math.abs(spread) > PINCH_DEAD) gesture.sizing = Math.sign(spread) * PINCH_DEAD;
    const sized = gesture.sizing === null ? 0 : spread - gesture.sizing;
    // Clockwise on the screen is clockwise as seen: the other way about an axis that points at the eye.
    const q = normalizeQuat(multiply(about(gesture.axis, -twisted), gesture.q0));
    object.quaternion.set(q[0], q[1], q[2], q[3]);
    this.applyShare(sizedShare(gesture.share0, Math.exp(sized), this.options).share);
    this.tell('change', 'pinch');
  }

  /**
   * Where the finger (and the base, as it was seen from it) now points the
   * thing should stand; or, held by a controller's trigger, where its ray
   * lands (the base kept where it was from the place the ray grabbed).
   */
  private follow(): void {
    const gesture = this.gesture;
    const object = this.thing;
    if (gesture?.kind !== 'move' || !object) return;
    let landing: Landing | null;
    if (gesture.ray) {
      const ray = gesture.ray;
      const pointer = this.session.pointers?.().find((one) => one.id === ray.id);
      if (!pointer) return;
      landing = this.landingAlong(pointer, this.aimedAlong(pointer), gesture);
    } else {
      const finger = this.fingers.get(gesture.id);
      if (!finger) return;
      const [fx, fy] = this.fraction(finger.x, finger.y);
      const x = Math.min(1, Math.max(0, fx + gesture.offset[0]));
      const y = Math.min(1, Math.max(0, fy + gesture.offset[1]));
      const sight = this.session.lineOfSight(x, y);
      landing = sight ? this.landingAlong(sight, this.session.hitTest(x, y), gesture) : null;
    }
    if (!landing) return;
    const gap = this.options.gap;
    if (this.options.on === 'upright') {
      // Onto another wall: turned to face out of it, plumb as before.
      const out = this.normalOfThing(object);
      if (dot(out, landing.normal) < 0.9998) {
        const q = normalizeQuat(multiply(turnFromTo(out, landing.normal, this.session.up), [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]));
        object.quaternion.set(q[0], q[1], q[2], q[3]);
        // Grabbed off its middle, it would stand off the new wall: grabbed by its base from here on.
        if (gesture.ray) gesture.ray.offset = [0, 0, 0];
      }
    }
    const normal = this.options.on === 'level' ? this.session.up : landing.normal;
    const shift = gesture.ray ? gesture.ray.offset : [0, 0, 0];
    object.position.set(landing.point[0] + shift[0] + normal[0] * gap, landing.point[1] + shift[1] + normal[1] * gap, landing.point[2] + shift[2] + normal[2] * gap);
    gesture.plane = { point: landing.point, normal };
    this.tell('change', 'move', landing.along);
  }

  /**
   * The session's hit test along a controller's ray, where that pointer is
   * the one aimed with and the hit lies on its ray (while the ray meets a
   * panel in the view, the session gives where it last aimed in the room).
   */
  private aimedAlong(pointer: ARPointer): ARHit | null {
    if (this.session.pointer?.()?.id !== pointer.id) return null;
    const hit = this.session.hitTest();
    if (!hit) return null;
    const v: Vec3 = [hit.position[0] - pointer.origin[0], hit.position[1] - pointer.origin[1], hit.position[2] - pointer.origin[2]];
    const t = dot(v, pointer.direction);
    const off = Math.hypot(v[0] - pointer.direction[0] * t, v[1] - pointer.direction[1] * t, v[2] - pointer.direction[2] * t);
    return t > 0 && off <= 0.01 * Math.max(1, t) ? hit : null;
  }

  /** What a line of sight (or a controller's ray) lands on that the thing could stand on, within reach; `hit` is the session's hit test along it, where there is one. */
  private landingAlong(sight: ARSightLine, hit: ARHit | null, gesture: Extract<Gesture, { kind: 'move' }>): Landing | null {
    const towardsEye = (n: Vec3): Vec3 => (dot(n, sight.direction) > 0 ? [-n[0], -n[1], -n[2]] : n);
    const inReach = (p: Vec3) => Math.hypot(p[0] - sight.origin[0], p[1] - sight.origin[1], p[2] - sight.origin[2]) <= gesture.reach;
    // What the session's hit test says there.
    if (hit && this.fits(hit.upright, towardsEye(hit.normal)) && inReach(hit.position)) {
      return this.sameLevel({ point: [...hit.position] as Vec3, normal: towardsEye(hit.normal), along: 'surface' }, sight, gesture);
    }
    // A surface found that the line of sight meets, within its outline.
    let best: { t: number; landing: Landing } | null = null;
    for (const surface of this.session.surfaces) {
      const normal = towardsEye(surface.normal);
      if (!this.fits(surface.upright, normal)) continue;
      const t = meet(sight, surface.centre, surface.normal);
      if (t === null || t > gesture.reach || (best && t >= best.t)) continue;
      const point = along(sight, t);
      if (outsideOutline(surface.outline, surface.normal, point) > NEAR_OUTLINE) continue;
      best = { t, landing: { point, normal, along: 'surface' } };
    }
    if (best) return this.sameLevel(best.landing, sight, gesture);
    // The plane it stood on, continued.
    const t = meet(sight, gesture.plane.point, gesture.plane.normal);
    if (t === null || t > gesture.reach) return null;
    return { point: along(sight, t), normal: towardsEye(gesture.plane.normal), along: 'plane' };
  }

  /**
   * For something standing: a landing within `SAME_LEVEL` of its distance
   * above or below the plane it stands on is taken on that plane, where the
   * line of sight meets it, so that it slides on rather than stepping up and
   * down with every place found a little higher or lower.
   */
  private sameLevel(landing: Landing, sight: ARSightLine, gesture: Extract<Gesture, { kind: 'move' }>): Landing {
    if (this.options.on !== 'level') return landing;
    const { point, normal } = gesture.plane;
    const rise = dot([landing.point[0] - point[0], landing.point[1] - point[1], landing.point[2] - point[2]], normal);
    const distance = Math.hypot(landing.point[0] - sight.origin[0], landing.point[1] - sight.origin[1], landing.point[2] - sight.origin[2]);
    if (Math.abs(rise) > SAME_LEVEL * distance) return landing;
    const t = meet(sight, point, normal);
    if (t === null || t > gesture.reach) return landing;
    return { point: along(sight, t), normal: landing.normal, along: landing.along };
  }

  /** What the session offers a headset's presses to: the thing, under a controller's ray. */
  private readonly presses: ARPressTaker = {
    meets: (ray) => this.metBy(ray),
    pressStart: (ray) => this.rayPressStart(ray),
    pressEnd: (id) => {
      if (this.gesture?.kind === 'move' && this.gesture.ray?.id === id) this.end();
    },
  };

  /**
   * How far along a controller's ray the thing is met (within
   * `GRAB_MARGIN_DEG`), or null; null too while something moves it, and
   * where the ray starts inside it: a controller held within a thing (a
   * person standing in a virtual armchair beside them) points past it, at
   * whatever else is there, such as the panel in the view.
   */
  private metBy(ray: ARPointer): number | null {
    const object = this.thing;
    const box = this.box;
    if (!object || !box || !object.parent || !this.session.running || this.gesture || this.fingers.size) return null;
    const q: Quat = [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w];
    const scale: Vec3 = [object.scale.x || 1, object.scale.y || 1, object.scale.z || 1];
    const at: Vec3 = [object.position.x, object.position.y, object.position.z];
    const middle = rotate(q, [0, 1, 2].map((i) => ((box.min[i] + box.max[i]) / 2) * scale[i]) as Vec3);
    const distance = Math.hypot(at[0] + middle[0] - ray.origin[0], at[1] + middle[1] - ray.origin[1], at[2] + middle[2] - ray.origin[2]);
    const margin = distance * Math.tan((GRAB_MARGIN_DEG * Math.PI) / 180);
    // The ray in the thing's own axes, before its scale; its direction keeps its length, so that what is met is a distance in the world.
    const back = conjugate(q);
    const o = rotate(back, [ray.origin[0] - at[0], ray.origin[1] - at[1], ray.origin[2] - at[2]]);
    const d = rotate(back, ray.direction);
    const scaled = (v: Vec3, sign: number): Vec3 => [0, 1, 2].map((i) => v[i] * Math.abs(scale[i]) + sign * margin) as Vec3;
    const met = entersBox(o, d, scaled(box.min, -1), scaled(box.max, 1));
    return met === 0 ? null : met;
  }

  /** A trigger pulled with the ray on the thing: it is dragged where the ray lands until the trigger is let go. */
  private rayPressStart(ray: ARPointer): boolean {
    const object = this.thing;
    const t = this.metBy(ray);
    if (!object || t === null) return false;
    const at: Vec3 = [object.position.x, object.position.y, object.position.z];
    const normal = this.normalOfThing(object);
    const gap = this.options.gap;
    const base: Vec3 = [at[0] - normal[0] * gap, at[1] - normal[1] * gap, at[2] - normal[2] * gap];
    // Where the ray meets the plane the thing stands on, or failing that,
    // where it met the thing brought down onto that plane: the base is kept
    // where it is from there.
    const across = meet(ray, base, normal);
    const met = across !== null ? along(ray, across) : along(ray, t);
    const rise = dot([met[0] - base[0], met[1] - base[1], met[2] - base[2]], normal);
    const grabbed: Vec3 = [met[0] - normal[0] * rise, met[1] - normal[1] * rise, met[2] - normal[2] * rise];
    const distance = Math.hypot(base[0] - ray.origin[0], base[1] - ray.origin[1], base[2] - ray.origin[2]);
    this.gesture = {
      kind: 'move',
      id: -1,
      offset: [0, 0],
      plane: { point: base, normal },
      reach: Math.max(1, FARTHEST * distance),
      ray: { id: ray.id, offset: [base[0] - grabbed[0], base[1] - grabbed[1], base[2] - grabbed[2]] },
    };
    this.loosen(object);
    this.tell('start', 'move');
    return true;
  }

  private frame(): void {
    this.grow();
    const gesture = this.gesture;
    if (!gesture) return;
    if (gesture.kind === 'move') this.follow();
    else if (gesture.kind === 'size' && performance.now() - gesture.last > WHEEL_GESTURE_MS) this.end();
  }

  /** The gesture in progress ends: the thing is held where it is (unless `hold` is false: the world has gone). */
  private end(hold = true): void {
    const gesture = this.gesture;
    const object = this.thing;
    this.gesture = null;
    if (!gesture || !object) return;
    if (hold && this.session.running && !this.session.holds(object)) this.session.hold(object);
    this.tell('end', gesture.kind);
  }

  /** Whatever fingers were doing stops, and the session's selects are free again. */
  private cancel(hold = true): void {
    this.end(hold);
    this.press = null;
    this.fingers.clear();
    this.freeSelects(performance.now());
  }

  private rescaled(factor: number): void {
    const object = this.thing;
    if (!object) return;
    const gesture = this.gesture;
    // Let go while fingers have it, it was not carried along with the world: carry it.
    if (gesture && !this.session.holds(object)) object.position.multiplyScalar(factor);
    if (gesture?.kind === 'move') {
      const p = gesture.plane.point;
      gesture.plane.point = [p[0] * factor, p[1] * factor, p[2] * factor];
      gesture.reach *= factor;
    }
    // The size chosen, in the new units: the session made it `factor` times
    // larger with the world, and it grows or shrinks into the size chosen
    // over `grow` (from where it stands now, if it was growing already).
    const carried = object.scale.x;
    this.applyShare(this.chosen);
    const to = object.scale.x;
    if (gesture || !(carried > 0) || !(to > 0) || this.options.grow <= 0 || lessMotion()) return;
    if (Math.abs(Math.log(to / carried)) < GROW_FROM) return;
    object.scale.setScalar(carried);
    this.growing = { from: carried, to, start: performance.now(), last: carried };
  }

  /** A step of growing into its new size, each frame drawn: eased, and even on a log scale. */
  private grow(): void {
    const growing = this.growing;
    const object = this.thing;
    if (!growing || !object) {
      this.growing = null;
      return;
    }
    // Made larger with the world meanwhile without a word (a part of the map
    // carried over at another scale moves its anchor): carried along.
    const now = object.scale.x;
    if (now > 0 && Math.abs(now / growing.last - 1) > 1e-9) {
      growing.from *= now / growing.last;
      growing.to *= now / growing.last;
    }
    const t = Math.min(1, Math.max(0, (performance.now() - growing.start) / this.options.grow));
    const eased = t * t * (3 - 2 * t);
    const scale = t >= 1 ? growing.to : growing.from * Math.pow(growing.to / growing.from, eased);
    object.scale.setScalar(scale);
    growing.last = scale;
    if (t >= 1) this.growing = null;
  }

  /** Growing into its new size ends there at once. */
  private grown(): void {
    const growing = this.growing;
    this.growing = null;
    if (!growing || !this.thing) return;
    const now = this.thing.scale.x;
    this.thing.scale.setScalar(now > 0 ? growing.to * (now / growing.last) : growing.to);
  }
}

/** Whether the person has asked for less motion. */
function lessMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
