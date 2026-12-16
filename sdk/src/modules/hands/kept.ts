/**
 * A hand kept after it is lost, while its arm is still there.
 *
 * The model finds a hand by its palm and fingers. Brought close to look at
 * what is worn on the wrist, the phone loses them from view, and the model
 * the hand, while the arm is still where it was. So a hand that is lost is
 * kept as it was last placed, and its arm is looked at now and then where
 * something worn on it would sit (`ARM_ALONG`, `ARM_ACROSS`): a dozen small
 * patches, compared with how the same places looked while the hand was
 * followed. While most of them look as they did, the arm is taken to be
 * still there. Their hue is compared, not their lightness: a phone brought
 * close shades the arm, and the camera's exposure changes with it. A sleeve
 * under the watch is compared as a sleeve: what is looked for is the arm as
 * it was seen, not skin.
 */

import type { ARCameraFrame } from '../../session/types';
import { hueApart, SKIN_APART, skinColour, type Forearm, type ForearmPicture } from './forearm';
import { turn, type Quat, type Vec3 } from './geometry';
import type { Hand } from './types';

/**
 * Where the arm is looked at: this far behind where its middle line passes
 * the wrist, in metres, under and behind a watch (its case sits 2 cm behind
 * the wrist in the demo)... Not nearer: where the model puts the wrist can
 * lie on the heel of the hand (on the drawn hands of the site tests, 2 cm
 * along the hand from the joint), which is gone with the hand.
 */
export const ARM_ALONG: readonly number[] = [0.02, 0.03, 0.04, 0.05];
/** ...and this far across it either side of its middle, in shares of its half-width (inside its outline however it is turned). */
export const ARM_ACROSS: readonly number[] = [-0.5, 0, 0.5];
/** Each patch's radius, a share of the arm's half-width as seen. */
const PATCH = 0.2;
/** The arm is read at about this many pixels from its middle to its edge: enough for a dozen colours. */
const READ_HALF = 12;

/** A followed hand's arm is looked at this often at most (milliseconds), for what to compare with once it is lost. */
export const LOOK_EVERY_MS = 300;
/** A lost hand is kept only if its arm was looked at this lately before (milliseconds). */
export const LOOK_FRESH_MS = 1000;
/** A kept hand's arm is compared with the picture this often (milliseconds)... */
export const CHECK_EVERY_MS = 250;
/** ...and this soon again once it was not seen there: an arm that has gone is let go the sooner. */
export const CHECK_AGAIN_MS = 100;
/** The share of the places seen both times that must look as they did... */
export const SAME_SHARE = 0.6;
/** ...of at least this many: with fewer in the picture, nothing is decided. */
export const LEAST_SEEN = 4;
/** A kept hand is let go once its arm has not been seen where it was in this many checks running. */
export const MISSES = 2;

/** How an arm looked where something worn on it would sit: a colour for each place (`skinColour`'s), null where it was out of the picture. */
export type ArmLook = Array<[number, number, number] | null>;

/**
 * Where a point of the session's world is seen in a camera frame: its
 * pixels across and down, and how far ahead of the camera it is; null
 * behind the camera or nearly beside it.
 */
export function seenInFrame(frame: Pick<ARCameraFrame, 'position' | 'rotation' | 'fx' | 'fy' | 'cx' | 'cy'>, p: readonly number[]): [number, number, number] | null {
  const back: Quat = [-frame.rotation[0], -frame.rotation[1], -frame.rotation[2], frame.rotation[3]];
  // In a Three.js camera's axes: x right, y up, looking along -z.
  const [x, y, z] = turn(back, [p[0] - frame.position[0], p[1] - frame.position[1], p[2] - frame.position[2]]);
  const ahead = -z;
  if (!(ahead > 0.01)) return null;
  return [frame.cx + (frame.fx * x) / ahead, frame.cy - (frame.fy * y) / ahead, ahead];
}

/**
 * How the arm of `forearm` (where it passes the wrist and how it runs, in
 * the session's world, and how wide it is) looks in `frame`, where
 * something worn on it would sit; null where none of it can be read.
 */
export function armLook(frame: ARCameraFrame, picture: ForearmPicture, forearm: Pick<Forearm, 'position' | 'rotation' | 'radii'>): ArmLook | null {
  // The arm's own axes: y along it towards the hand, x across.
  const toHand = turn(forearm.rotation, [0, 1, 0]);
  const across = turn(forearm.rotation, [1, 0, 0]);
  const half = forearm.radii[0];
  const focal = Math.sqrt(frame.fx * frame.fy);
  const places: Array<{ at: [number, number]; radius: number } | null> = [];
  let box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  let widest = 0;
  for (const along of ARM_ALONG) {
    for (const share of ARM_ACROSS) {
      const p: Vec3 = [0, 1, 2].map((k) => forearm.position[k] - toHand[k] * along + across[k] * share * half) as Vec3;
      const seen = seenInFrame(frame, p);
      if (!seen) {
        places.push(null);
        continue;
      }
      const halfSeen = (focal * half) / seen[2];
      const radius = Math.max(1, halfSeen * PATCH);
      places.push({ at: [seen[0], seen[1]], radius });
      widest = Math.max(widest, halfSeen);
      box = [Math.min(box[0], seen[0] - radius), Math.min(box[1], seen[1] - radius), Math.max(box[2], seen[0] + radius), Math.max(box[3], seen[1] + radius)];
    }
  }
  if (!(widest > 0) || box[2] < 0 || box[3] < 0 || box[0] > frame.width || box[1] > frame.height) return null;
  const read = picture.read(frame, box, Math.min(1, READ_HALF / widest));
  if (!read) return null;
  const { pixels, offset, scale } = read;
  return places.map((place) =>
    place ? skinColour(pixels, [(place.at[0] - offset[0]) * scale, (place.at[1] - offset[1]) * scale], Math.max(0.5, place.radius * scale)) : null
  );
}

/** How many places look as they did (`same`), of those seen both times (`seen`): by their hue, lightness aside. */
export function lookAlike(before: ArmLook, now: ArmLook): { same: number; seen: number } {
  let same = 0;
  let seen = 0;
  for (let i = 0; i < Math.min(before.length, now.length); i += 1) {
    const a = before[i];
    const b = now[i];
    if (!a || !b) continue;
    seen += 1;
    if (hueApart(a, b) <= SKIN_APART) same += 1;
  }
  return { same, seen };
}

/** How many places of a look were in the picture. */
export function placesSeen(look: ArmLook): number {
  return look.reduce((count, colour) => count + (colour ? 1 : 0), 0);
}

/**
 * A hand lost, as it was last placed, kept while its arm is still seen
 * where it was (`check`).
 */
export class KeptHand {
  /** When it was lost (the page's clock, milliseconds). */
  readonly since: number;
  private checked: number;
  private misses = 0;

  /** `hand` as it was last placed, lost at `now`; `look`, how its arm looked then (`armLook`). */
  constructor(
    readonly hand: Hand,
    private readonly look: ArmLook,
    now: number
  ) {
    this.since = now;
    this.checked = now;
  }

  /**
   * Whether it is still kept, after its arm has been compared with `frame`
   * (at most every `CHECK_EVERY_MS`, or `CHECK_AGAIN_MS` after a look that
   * did not see it): false once the arm has not been seen where it was in
   * `MISSES` checks running. Where the picture cannot tell (the arm's place
   * out of view, the picture unread), it is kept.
   */
  check(frame: ARCameraFrame, picture: ForearmPicture, now: number): boolean {
    if (now - this.checked < (this.misses > 0 ? CHECK_AGAIN_MS : CHECK_EVERY_MS)) return true;
    this.checked = now;
    const seen = armLook(frame, picture, this.hand.forearm);
    if (!seen) return true;
    const { same, seen: both } = lookAlike(this.look, seen);
    if (both < LEAST_SEEN) return true;
    if (same >= SAME_SHARE * both) {
      this.misses = 0;
      return true;
    }
    this.misses += 1;
    return this.misses < MISSES;
  }
}
