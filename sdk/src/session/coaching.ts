/**
 * Coaching: what the person holding the phone should do next, from how the
 * session stands.
 *
 * One piece of advice at a time, the most pressing first: a picture smeared
 * by a phone turning too fast shows nothing at all, the tracker needs
 * something to hold on to before anything placed can be found again, a map
 * before surfaces, and surfaces before distances are worth measuring. Advice
 * is shown only once it has been wanted for a moment, and stays a moment
 * once shown, so that it neither flickers nor lingers.
 */

import type { Object3D } from 'three';
import type { ARBackendName, ARCapabilities, ARPointer, ARSurface, ARTrackingState, EngineDetails } from './types';
import { tooFastFor } from './turning';

/**
 * What coaching can ask for.
 * - `tooFast`: the phone turns faster than the picture can be followed,
 *   held for a fifth of a second: on the engine 3 degrees for each frame it
 *   keeps up with a second (`tooFastFor`), at most 90 degrees a second; on
 *   the browser's AR, 90 (`TOO_FAST_DEG_PER_S`). Asked first: whatever
 *   else the tracker lacks, a picture smeared by the motion, or moved
 *   further than the tracker follows it, is the cause, and pointing it
 *   elsewhere would not help.
 * - `detail`: the tracker has too little to hold on to (a plain wall, the
 *   dark, a hand over the lens).
 * - `slowly`: the browser's AR has not found its footing yet.
 * - `lookBack`: something placed is not located now. On the engine, the
 *   tracker stands on a part of its map that it has not tied to the part the
 *   thing was placed on (after the picture was lost, or a swing smeared
 *   it); on WebXR, the browser has lost the thing's anchor.
 * - `depth`: the engine has no map yet. One camera sees depth only once it
 *   has moved, so it takes a little travel to begin one.
 * - `surfaces`: the page places things on a kind of surface, and none of
 *   that kind has been found yet.
 * - `room`: in its place on a headset whose room seems not to be set up
 *   (`ARSession.roomEmpty`: nothing reported in its first four seconds),
 *   so that it will report no floor, table or wall, however it is aimed.
 * - `metres`: the engine waits for the phone to be moved side to side, to
 *   measure distances with the accelerometer, or is measuring them.
 */
export type CoachingTopic = 'tooFast' | 'detail' | 'slowly' | 'lookBack' | 'depth' | 'surfaces' | 'room' | 'metres';

/** One piece of advice. */
export interface CoachingAdvice {
  topic: CoachingTopic;
  /** What to do, as a sentence for the person. */
  words: string;
  /** How far it has come, 0 to 1, where that is known (distances being measured); else null. */
  progress: number | null;
}

/** What a page wants coaching to ask for, besides what the tracker needs. */
export interface CoachingOptions {
  /**
   * The kind of surface the page places things on: level ones (floors,
   * table tops), upright ones (walls) or any. Until one of that kind is
   * found, the person is asked to look for one. None by default.
   */
  surfaces?: 'level' | 'upright' | 'any' | null;
  /**
   * Whether the page wants distances in metres. On the engine the person is
   * then asked to move the phone side to side until they are measured. Off
   * by default.
   */
  metres?: boolean;
  /** Ask for a little travel while the engine has no map. On by default. */
  depth?: boolean;
  /** The page's own words for a topic, in place of the usual ones. */
  words?: Partial<Record<CoachingTopic, string>>;
}

/** What coaching goes by: a session as it stands (`coachingState`). */
export interface CoachingState {
  backend: ARBackendName;
  tracking: ARTrackingState;
  /** Points in the engine's map; null on WebXR (the browser maps by itself). */
  mapPoints: number | null;
  /** Things held in place, and how many of them are not located now. */
  held: number;
  unlocated: number;
  /**
   * Whether the back end reports surfaces at all (the browser's AR may not
   * hand them out, and hit tests then land on walls none of which is
   * reported), and those found: level ones and upright ones.
   */
  surfacesReported: boolean;
  level: number;
  upright: number;
  units: 'metres' | 'assumed';
  /** On the engine: what the measure of distances waits for ('' while it measures); '' elsewhere. */
  metresWaitingFor: string;
  /** How far the measure of distances has come, 0 to 1. */
  metresProgress: number;
  /**
   * How fast the phone has turned over the last fifth of a second, in
   * degrees a second (`ARSession.turnRate`), or null where that is not
   * known.
   */
  turnRate: number | null;
  /**
   * On the engine, how many frames a second its tracker keeps up with
   * lately (`ARSession.trackingRate`), which says how fast is too fast; null
   * (or left out) where that is not known, and on the browser's AR, where
   * too fast is 90 degrees a second whatever this says.
   */
  trackingRate?: number | null;
  /**
   * Whether the view is a headset's (`ARCapabilities.worldSpace`): it is
   * aimed with a controller or a hand, and its own tracking follows a turn
   * of the head, so that coaching never asks to slow down there, and speaks
   * of looking and pointing rather than of a phone. False where left out.
   */
  worldSpace?: boolean;
  /**
   * A headset aimed by looking and pinching, with no controller: the made-up
   * room in VR (Apple Vision Pro's way). Coaching then speaks of looking
   * rather than of pointing a controller. False where left out.
   */
  gaze?: boolean;
  /** A headset whose room seems not to be set up (`ARSession.roomEmpty`). False where left out. */
  roomEmpty?: boolean;
}

/** What coaching reads of a session. An `ARSession` has all of it. */
export interface CoachedSession {
  readonly running: boolean;
  readonly backend: ARBackendName;
  readonly tracking: ARTrackingState;
  readonly can: Pick<ARCapabilities, 'surfaces'> & Partial<Pick<ARCapabilities, 'worldSpace'>>;
  readonly details: Pick<EngineDetails, 'mapPoints' | 'metresWaitingFor' | 'metresProgress'> | null;
  readonly units: 'metres' | 'assumed';
  readonly surfaces: ReadonlyArray<Pick<ARSurface, 'upright'>>;
  readonly held: readonly Object3D[];
  located(object: Object3D): boolean;
  /** How fast the phone turns (`ARSession.turnRate`); without it, coaching never asks to slow down. */
  readonly turnRate?: number | null;
  /** The frames a second the engine's tracker keeps up with (`ARSession.trackingRate`); without it, too fast is 90 degrees a second. */
  readonly trackingRate?: number | null;
  /** A headset's room seems not to be set up (`ARSession.roomEmpty`); without it, never. */
  readonly roomEmpty?: boolean;
  /** The controller or hand aimed with (`ARSession.pointer`): in VR without one, coaching speaks of looking. */
  pointer?(): ARPointer | null;
}

/** The usual words for each topic. */
export const COACHING_WORDS: Readonly<Record<CoachingTopic, string>> = {
  tooFast: 'Slow down: the phone is moving too fast to follow.',
  detail: 'Point the camera at something with more detail, in good light.',
  slowly: 'Move the phone slowly to look around the room.',
  lookBack: 'Point the camera back at where you placed things.',
  depth: 'Move the phone a little to one side, keeping the same things in view.',
  surfaces: 'Point at a floor, a table or a wall, and move the phone a little to one side.',
  room: 'This headset has no room set up: set it up, and its floor, tables and walls are known.',
  metres: 'Move the phone side to side, a hand\'s width each way, to measure distances.',
};

/**
 * The usual words on a headset (`CoachingState.worldSpace`), where nothing
 * is held in the hand but a controller: for the topics that can come up
 * there (never `tooFast`; `depth` and `metres` are the engine's).
 */
export const HEADSET_COACHING_WORDS: Readonly<Partial<Record<CoachingTopic, string>>> = {
  detail: 'Look at something with more detail, in good light.',
  slowly: 'Look slowly round the room.',
  lookBack: 'Look back at where you placed things.',
  room: COACHING_WORDS.room,
};

/** The usual words on a headset for the surfaces wanted, by kind. */
const HEADSET_SURFACE_WORDS = {
  level: 'Point a controller at the floor or a table.',
  upright: 'Point a controller at a wall.',
  any: 'Point a controller at a floor, a table or a wall.',
} as const;

/** The usual words for the surfaces wanted, by kind, on a headset aimed by looking (`CoachingState.gaze`). */
const GAZE_SURFACE_WORDS = {
  level: 'Look at the floor or a table.',
  upright: 'Look at a wall.',
  any: 'Look at a floor, a table or a wall.',
} as const;

/** The usual words for the surfaces wanted, by kind. */
const SURFACE_WORDS = {
  level: 'Point at the floor or a table, and move the phone a little to one side.',
  upright: 'Point at a wall with something on it, and take a step sideways.',
  any: COACHING_WORDS.surfaces,
} as const;

/** On WebXR the browser's AR finds its footing by being moved slowly over something with detail. */
const LIMITED_IN_XR = 'Point the camera at something with more detail, and move the phone slowly.';

/**
 * How long each topic must have been wanted, without a break, before it is
 * shown (ms). A moment of few points is no reason to speak; a map takes the
 * tracker a moment of looking even when the phone moves; the browser's AR
 * takes a moment to start.
 */
export const COACHING_SETTLE_MS: Readonly<Record<CoachingTopic, number>> = {
  // At once: the turn has already been held a fifth of a second
  // (`TURN_HELD_MS`), and a swing is over in half a second.
  tooFast: 0,
  detail: 1000,
  slowly: 1500,
  lookBack: 800,
  depth: 2000,
  surfaces: 2500,
  // The session has waited four seconds already (`ROOM_EMPTY_AFTER_MS`).
  room: 0,
  metres: 1000,
};

/** Advice once shown stays at least this long (ms)... */
export const COACHING_SHOWN_AT_LEAST_MS = 2000;
/**
 * ...and until it has not been wanted for this long (ms), unless other
 * advice has settled: from the first update that no longer wanted it, so
 * that a page held up between two updates is not taken for time unwanted.
 */
export const COACHING_GONE_AFTER_MS = 700;

/** A session as coaching sees it. */
export function coachingState(session: CoachedSession): CoachingState {
  const { details, held } = session;
  let level = 0;
  let upright = 0;
  for (const surface of session.surfaces) {
    if (surface.upright) upright += 1;
    else level += 1;
  }
  let unlocated = 0;
  for (const object of held) if (!session.located(object)) unlocated += 1;
  const ray = session.backend === 'vr' ? session.pointer?.() ?? null : null;
  return {
    backend: session.backend,
    tracking: session.tracking,
    mapPoints: details ? details.mapPoints : null,
    held: held.length,
    unlocated,
    surfacesReported: session.can.surfaces,
    level,
    upright,
    units: session.units,
    metresWaitingFor: details ? details.metresWaitingFor : '',
    metresProgress: details ? details.metresProgress : 0,
    turnRate: session.turnRate ?? null,
    trackingRate: session.trackingRate ?? null,
    worldSpace: session.can.worldSpace ?? false,
    gaze: session.backend === 'vr' && (!ray || ray.transient === true),
    roomEmpty: session.roomEmpty ?? false,
  };
}

/** What the advice to slow down goes by, besides the turn rate. */
export interface SlowDownOptions {
  /**
   * How many frames a second the tracker keeps up with (as
   * `ARSession.trackingRate` or a `FrameRate` give it): too fast is then 3
   * degrees a frame, at most 90 degrees a second (`tooFastFor`). Left out
   * or null, 90.
   */
  framesPerSecond?: number | null;
  /** The page's own words, in place of the usual ones. */
  words?: string;
}

/**
 * The advice to slow down where the phone turns too fast for the picture
 * to be followed (`turnRate` in degrees a second, as `ARSession.turnRate`
 * or `MotionWatcher.turning` give it), else null: from 90 degrees a second,
 * or, given the frames a second the tracker keeps up with, from 3 degrees a
 * frame. For pages that drive the engine themselves; `adviceFor` asks it
 * first. The second argument may be the words alone, as before.
 */
export function slowDownAdvice(turnRate: number | null | undefined, options: SlowDownOptions | string = {}): CoachingAdvice | null {
  const { framesPerSecond = null, words = COACHING_WORDS.tooFast } = typeof options === 'string' ? { words: options } : options;
  return typeof turnRate === 'number' && turnRate >= tooFastFor(framesPerSecond) ? { topic: 'tooFast', words, progress: null } : null;
}

/**
 * The most pressing advice for a session as it stands, or null where there
 * is nothing to ask for; with no settling in time (`Coaching` does that).
 */
export function adviceFor(state: CoachingState, options: CoachingOptions = {}): CoachingAdvice | null {
  const advice = (topic: CoachingTopic, usual: string, progress: number | null = null): CoachingAdvice => ({
    topic,
    words: options.words?.[topic] ?? usual,
    progress,
  });
  const engine = state.backend === 'engine';
  const headset = !engine && state.worldSpace === true;

  // A picture smeared by the motion first: nothing else can be seen in it.
  // On the engine, too fast goes by the frames its tracker keeps up with.
  // A headset follows a turn of the head by itself: never there.
  const slowDown = headset
    ? null
    : slowDownAdvice(state.turnRate, {
        framesPerSecond: engine ? state.trackingRate : null,
        words: options.words?.tooFast,
      });
  if (slowDown) return slowDown;

  // The tracker next: without something to hold on to, nothing else holds.
  if (engine) {
    if (state.tracking === 'lost' || state.tracking === 'limited') return advice('detail', COACHING_WORDS.detail);
  } else if (state.tracking === 'starting' || state.tracking === 'lost') {
    return advice('slowly', headset ? HEADSET_COACHING_WORDS.slowly! : COACHING_WORDS.slowly);
  } else if (state.tracking === 'limited' && state.backend !== 'vr') {
    // (In VR, limited is a headset that follows turns and not steps: the
    // room is made up, and more detail would change nothing.)
    return advice('detail', headset ? HEADSET_COACHING_WORDS.detail! : LIMITED_IN_XR);
  }

  // Something placed is drawn at a best guess until its surroundings are seen again.
  if (state.unlocated > 0) return advice('lookBack', headset ? HEADSET_COACHING_WORDS.lookBack! : COACHING_WORDS.lookBack);

  // The engine's map: what surfaces and distances are found in.
  if (engine && options.depth !== false && state.mapPoints === 0) return advice('depth', COACHING_WORDS.depth);

  const kind = options.surfaces;
  // A headset without its room set up reports none, however it is aimed.
  if (kind && headset && state.roomEmpty) return advice('room', HEADSET_COACHING_WORDS.room!);
  if (kind && state.surfacesReported) {
    const found = kind === 'level' ? state.level : kind === 'upright' ? state.upright : state.level + state.upright;
    if (found === 0) return advice('surfaces', (headset ? (state.gaze ? GAZE_SURFACE_WORDS : HEADSET_SURFACE_WORDS) : SURFACE_WORDS)[kind]);
  }

  // Distances: only while the engine waits for the motion or measures. Where
  // its readings do not come at all, nothing the person does will help.
  if (
    engine &&
    options.metres &&
    state.units !== 'metres' &&
    (state.metresWaitingFor === 'motion' || state.metresWaitingFor === '')
  ) {
    return advice('metres', COACHING_WORDS.metres, Math.max(0, Math.min(1, state.metresProgress)));
  }
  return null;
}

/**
 * Advice settled in time, so that it neither flickers nor lingers: advice
 * is shown once it has been wanted for its topic's settling time
 * (`COACHING_SETTLE_MS`), and stays at least `COACHING_SHOWN_AT_LEAST_MS`
 * and until it has not been wanted for `COACHING_GONE_AFTER_MS`, counted
 * from the first update that no longer wanted it. (Counted from the last
 * that did, a page held up for 0.7 s let the advice to slow down go at the
 * first frame after, while the phone still turned: the turn meter had no
 * fresh reading yet.) `Coaching` settles a session's advice this way; a
 * page that drives the engine itself can settle its own (`slowDownAdvice`):
 *
 * ```ts
 * const settled = new SettledAdvice();
 * const advice = settled.settle(slowDownAdvice(motion.turning()), performance.now());
 * ```
 */
export class SettledAdvice {
  private wantedTopic: CoachingTopic | null = null;
  private wantedSince = 0;
  private shownTopic: CoachingTopic | null = null;
  private shownSince = 0;
  /** The first update since it was last wanted that did not want what is shown. */
  private shownUnwantedSince: number | null = null;
  private shown: CoachingAdvice | null = null;

  /** The advice the last `settle` (or `update`) gave. */
  get advice(): CoachingAdvice | null {
    return this.shown;
  }

  /** Begin afresh, as though nothing had been wanted or shown. */
  reset(): void {
    this.wantedTopic = null;
    this.shownTopic = null;
    this.shown = null;
    this.shownUnwantedSince = null;
  }

  /** From the advice wanted at `now` to the advice shown. */
  settle(wanted: CoachingAdvice | null, now: number): CoachingAdvice | null {
    const topic = wanted ? wanted.topic : null;
    if (topic !== this.wantedTopic) {
      this.wantedTopic = topic;
      this.wantedSince = now;
    }
    // What is shown and still wanted stays, as it now stands (its progress).
    if (wanted && topic === this.shownTopic) {
      this.shownUnwantedSince = null;
      this.shown = wanted;
      return wanted;
    }
    // Other advice that has been wanted long enough takes its place.
    if (wanted && now - this.wantedSince >= COACHING_SETTLE_MS[wanted.topic]) {
      this.shownTopic = wanted.topic;
      this.shownSince = now;
      this.shownUnwantedSince = null;
      this.shown = wanted;
      return wanted;
    }
    // Otherwise what is shown stays a moment, then goes.
    if (this.shown) {
      if (this.shownUnwantedSince === null) this.shownUnwantedSince = now;
      if (now - this.shownSince < COACHING_SHOWN_AT_LEAST_MS || now - this.shownUnwantedSince < COACHING_GONE_AFTER_MS) {
        return this.shown;
      }
    }
    this.shownTopic = null;
    this.shown = null;
    this.shownUnwantedSince = null;
    return null;
  }
}

/**
 * Advice for the person holding the phone, settled in time: call `update`
 * once a frame (from the session's `onFrame`) and show what it gives, or
 * nothing where it gives null.
 *
 * ```ts
 * const coaching = new Coaching(session, { surfaces: 'level', metres: true });
 * session.onFrame(() => {
 *   const advice = coaching.update();
 *   hint.hidden = !advice;
 *   if (advice) hint.textContent = advice.words;
 * });
 * ```
 */
export class Coaching extends SettledAdvice {
  /**
   * `options` says what the page wants besides what the tracker needs. It
   * may be changed at any time (a page that no longer needs surfaces once
   * its thing is placed, say).
   */
  constructor(
    private readonly session: CoachedSession,
    public options: CoachingOptions = {},
  ) {
    super();
  }

  /** The advice to show now, or null. `now` in milliseconds, as `performance.now()`. */
  update(now: number = performance.now()): CoachingAdvice | null {
    if (!this.session.running) {
      this.reset();
      return null;
    }
    return this.settle(adviceFor(coachingState(this.session), this.options), now);
  }
}
