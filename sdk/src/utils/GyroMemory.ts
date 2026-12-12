/**
 * Keeping how the engine reads a device's gyroscope from one visit to the
 * next.
 *
 * Browsers disagree about which axis each of the three rotation rates
 * belongs to, and devices about how late a camera frame is stamped, so the
 * engine works both out from the picture. That takes the first second or so
 * of a session, and it is a fact about the device, not about the session:
 * what was found once can be handed to the next tracker
 * (`Tracker6DoFOptions.gyroReading`), which then has the gyroscope from its
 * first frame. The reading stays on trial there, so a stale one does no
 * lasting harm.
 */

import type { GyroReading } from '../ar/Tracker6DoF';

/** Where the reading is kept in `localStorage`. */
export const GYRO_READING_KEY = 'quar-gyro-reading';

/**
 * The reading kept on this device, or null if there is none (or no storage,
 * or nothing sensible in it).
 */
export function loadGyroReading(): GyroReading | null {
  try {
    const text = globalThis.localStorage?.getItem(GYRO_READING_KEY);
    if (!text) return null;
    const stored: unknown = JSON.parse(text);
    if (typeof stored !== 'object' || stored === null) return null;
    const { order, delay } = stored as { order?: unknown; delay?: unknown };
    if ((order === 'standard' || order === 'webkit') && typeof delay === 'number' && delay >= -20 && delay <= 150) {
      return { axisOrder: order, delayMs: delay };
    }
  } catch {
    // No storage here, or it is not ours to read: the engine works it out.
  }
  return null;
}

/**
 * Keep a reading for the next visit.
 * @returns whether it could be kept
 */
export function saveGyroReading(reading: GyroReading): boolean {
  try {
    const storage = globalThis.localStorage;
    if (!storage || !Number.isFinite(reading.delayMs)) return false;
    storage.setItem(
      GYRO_READING_KEY,
      JSON.stringify({ order: reading.axisOrder, delay: Math.round(reading.delayMs * 10) / 10 })
    );
    return true;
  } catch {
    return false;
  }
}

/** Forget the reading kept on this device (the engine has dropped it). */
export function forgetGyroReading(): void {
  try {
    globalThis.localStorage?.removeItem(GYRO_READING_KEY);
  } catch {
    // Nothing was kept.
  }
}
