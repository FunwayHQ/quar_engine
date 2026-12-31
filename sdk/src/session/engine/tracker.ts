/**
 * Making the engine's tracker and handing it frames, the way that has
 * worked on a phone: told the camera's field of view, told how this device's
 * gyroscope was read last time, fed the motion sensors, given each frame with
 * its capture time.
 */

import type { WasmTracker6DoF } from '../../ar/Tracker6DoF';
import { currentMotionWatcher, currentOrientationWatcher } from './sensors';
import { frameTime, type VideoFrameInfo } from './camera';

/** The engine's module, as far as the session uses it. */
export interface EngineModule {
  Tracker6DoFHandle: new (width: number, height: number) => WasmTracker6DoF;
  version?: () => string;
}

/** Whether this engine's tracker keeps its world when its frames come turned by a quarter (from 0.7.7 on; the ones before begin again). */
export function keepsItsWorld(engine: EngineModule): boolean {
  return typeof engine.Tracker6DoFHandle.prototype?.frames_turned === 'function';
}

/**
 * Field of view of a phone's main camera along the longer side of the
 * frame, in degrees. Measured on an iPhone: its camera and its gyroscope
 * agree at about 70. It is also the engine's own default.
 */
export const DEFAULT_FIELD_OF_VIEW = 70;

/** Where the field of view set for this device is kept in `localStorage`. */
export const FIELD_OF_VIEW_KEY = 'quar.fieldOfView';

/** Where the lens the engine found on this device is kept. */
const LENS_KEY = 'quar.lensFound';

/** How far a lens that is only guessed may be from the guess, as a share of its focal length. */
const LENS_GUESSED = 0.05;

/** How far one found before may be from it, whatever it was said to be: now and then it is 5% off where the engine says 1. */
const LENS_KEPT = 0.02;

/** A lens the engine has found: its field of view in degrees, and how far that may be wrong, as a share of the focal length. */
interface KeptLens {
  degrees: number;
  doubt: number;
}

const isALens = (degrees: number): boolean => degrees >= 30 && degrees <= 120;

/** What is kept on this device under a key; null without storage (private browsing, or a worker). */
function kept(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** The field of view set for this device, or null. */
function fieldOfViewSet(): number | null {
  const degrees = Number(kept(FIELD_OF_VIEW_KEY));
  return isALens(degrees) ? degrees : null;
}

/** The lens the engine found on this device before, or null. */
function lensFound(): KeptLens | null {
  try {
    const { degrees, doubt } = JSON.parse(kept(LENS_KEY) ?? '{}') as KeptLens;
    return isALens(degrees) && doubt > 0 ? { degrees, doubt } : null;
  } catch {
    return null;
  }
}

/**
 * The field of view this device's camera is taken to have: the one set with
 * `setCameraFieldOfView`, or else the one the engine found here before, or
 * else 70. Assuming a lens ten degrees too narrow makes the pose several
 * times shakier.
 */
export function cameraFieldOfView(): number {
  return fieldOfViewSet() ?? lensFound()?.degrees ?? DEFAULT_FIELD_OF_VIEW;
}

/**
 * How far from that the engine is to look for the lens, as a share of its
 * focal length: not at all where one was set, as far as it may be wrong where
 * the engine found it before (2% at the least, so that a lens found wrongly is
 * put right on the next visits), and further where it is only guessed.
 */
export function lensMayBeOff(): number {
  if (fieldOfViewSet()) return 0;
  return Math.max(lensFound()?.doubt ?? LENS_GUESSED, LENS_KEPT);
}

/** Remember another field of view for this device's camera. */
export function setCameraFieldOfView(degrees: number): void {
  try {
    globalThis.localStorage?.setItem(FIELD_OF_VIEW_KEY, String(degrees));
  } catch (err) {
    console.warn('The field of view could not be saved on this device.', err);
  }
}

/** What `noteLens` reads of a tracker. */
export interface LensSource {
  get_field_of_view(): number;
  /** (Engine builds before 0.7.2 have none.) */
  lens_doubt?(): number;
}

/** The frames since a tracker's lens was looked at, and what was last kept of it. */
const lensNotes = new WeakMap<object, { frames: number; kept: string }>();

/**
 * Keep the lens a tracker has found, once it has, for the next tracker on
 * this device to begin with. Call it after a frame; `trackFrame` does.
 */
export function noteLens(tracker: LensSource): void {
  const note = lensNotes.get(tracker) ?? { frames: 0, kept: '' };
  lensNotes.set(tracker, note);
  note.frames += 1;
  if (note.frames % 30 !== 0) return;
  const doubt = tracker.lens_doubt?.() ?? NaN;
  const degrees = tracker.get_field_of_view();
  if (!(doubt > 0) || !isALens(degrees)) return;
  const found = JSON.stringify({ degrees: Number(degrees.toFixed(2)), doubt: Number(doubt.toFixed(4)) });
  if (found === note.kept) return;
  note.kept = found;
  try {
    globalThis.localStorage?.setItem(LENS_KEY, found);
  } catch {
    // No storage: every session then finds it for itself.
  }
}

/** Where the gyroscope's reading is kept in `localStorage` (the same key as `GYRO_READING_KEY`). */
const GYRO_KEY = 'quar-gyro-reading';

/** How a device's gyroscope is read: axis order and delay, as kept between visits. */
export interface KeptGyroReading {
  order: 'standard' | 'webkit';
  delay: number;
}

/**
 * How the engine read this device's gyroscope the last time it worked that
 * out (`{ order, delay }`: which axis each rate belongs to, and how many
 * milliseconds after the motion it shows a frame is stamped), or null.
 */
export function rememberedGyroReading(): KeptGyroReading | null {
  try {
    const text = globalThis.localStorage?.getItem(GYRO_KEY);
    const stored = text ? (JSON.parse(text) as { order?: unknown; delay?: unknown }) : null;
    const known = stored && (stored.order === 'standard' || stored.order === 'webkit');
    if (known && typeof stored.delay === 'number' && Number.isFinite(stored.delay) && stored.delay >= -20 && stored.delay <= 150) {
      return { order: stored.order as KeptGyroReading['order'], delay: stored.delay };
    }
  } catch {
    // No storage, or nothing sensible in it: the engine works it out afresh.
  }
  return null;
}

/** What each tracker was told about the gyroscope when it was made, and what it has said since. */
const gyroReadingsGiven = new WeakMap<object, KeptGyroReading>();
const gyroNotes = new WeakMap<object, { frames: number; status: string; kept: KeptGyroReading | null }>();

/** The reading a tracker made by `newTracker` was given to begin with, or null. */
export function gyroReadingGiven(tracker: object): KeptGyroReading | null {
  return gyroReadingsGiven.get(tracker) || null;
}

/** What `noteGyroReading` reads of a tracker. */
export interface GyroReadingSource {
  gyro_status(): string;
  gyro_axis_order(): string;
  gyro_delay_ms(): number;
}

/**
 * Keep up with how a tracker reads the gyroscope, so that the next tracker
 * (on this page or on the next visit) can begin where this one got to. Call
 * it after a frame; `trackFrame` does. Working out how to read the gyroscope
 * takes the engine the first second or so of a session, and until it has, a
 * camera carried past a floor takes its own travel for turning. A reading
 * the engine has dropped again is forgotten here too.
 */
export function noteGyroReading(tracker: GyroReadingSource): void {
  const note = gyroNotes.get(tracker) || { frames: 0, status: 'none', kept: null };
  gyroNotes.set(tracker, note);
  note.frames += 1;
  if (note.frames % 30 !== 0) return;
  const status = tracker.gyro_status();
  try {
    const storage = globalThis.localStorage;
    if (status === 'used') {
      const order = tracker.gyro_axis_order() === 'webkit' ? 'webkit' : 'standard';
      const reading: KeptGyroReading = { order, delay: Math.round(tracker.gyro_delay_ms() * 10) / 10 };
      const changed = !note.kept || note.kept.order !== reading.order || Math.abs(note.kept.delay - reading.delay) >= 1;
      if (changed && Number.isFinite(reading.delay) && storage) {
        storage.setItem(GYRO_KEY, JSON.stringify(reading));
        note.kept = reading;
      }
    } else if (note.status === 'used' && storage) {
      storage.removeItem(GYRO_KEY);
      note.kept = null;
    }
  } catch {
    // No storage: every session then works the reading out for itself.
  }
  note.status = status;
}

/**
 * A 6DoF tracker for frames of this size, told the field of view of this
 * device's camera (`fieldOfView`, or the one remembered here) and, if the
 * engine has worked it out on this device before, how to read its
 * gyroscope. Where the page watches the motion sensors (`watchMotion`,
 * `watchOrientation`), the new tracker is fed their readings.
 *
 * With `lensWithin` over 0 it goes on to find the lens itself, that share of
 * the focal length from what it is told at the most (`lensMayBeOff()`): the
 * page then has to draw through `get_field_of_view()` as it is after each
 * frame.
 */
export function newTracker(engine: EngineModule, width: number, height: number, fieldOfView?: number, lensWithin = 0): WasmTracker6DoF {
  const tracker = new engine.Tracker6DoFHandle(width, height);
  tracker.set_field_of_view(fieldOfView ?? cameraFieldOfView());
  if (lensWithin > 0 && typeof tracker.set_finding_the_lens === 'function') tracker.set_finding_the_lens(lensWithin);
  const reading = rememberedGyroReading();
  if (reading && typeof tracker.set_gyro_reading === 'function' && tracker.set_gyro_reading(reading.order, reading.delay)) {
    gyroReadingsGiven.set(tracker, reading);
  }
  const motion = currentMotionWatcher();
  if (motion) motion.feed(tracker);
  const orientation = currentOrientationWatcher();
  if (orientation) orientation.feed(tracker);
  return tracker;
}

/** Stop feeding a tracker the sensors' readings (before it is freed). */
export function unfeedTracker(tracker: WasmTracker6DoF): void {
  currentMotionWatcher()?.unfeed(tracker);
  currentOrientationWatcher()?.unfeed(tracker);
}

/** A frame as the tracker takes it. */
export interface RgbaFrame {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/**
 * Give a tracker a frame together with the time it was captured, and return
 * the pose. Use this instead of `tracker.process_frame`: without the time
 * the engine cannot use the gyroscope.
 */
export function trackFrame(tracker: WasmTracker6DoF, frame: RgbaFrame, at: number, metadata?: VideoFrameInfo | null) {
  const pose = tracker.process_frame_at(frame.data, frame.width, frame.height, frameTime(at, metadata));
  noteGyroReading(tracker);
  noteLens(tracker);
  return pose;
}

/**
 * Focal length, in pixels of the processed frame, for a field of view (the
 * one this device's camera is taken to have, unless given).
 */
export function engineFocal(frameWidth: number, frameHeight: number, fieldOfView = cameraFieldOfView()): number {
  const halfAngle = (fieldOfView * Math.PI) / 360;
  return Math.max(frameWidth, frameHeight) / 2 / Math.tan(halfAngle);
}
