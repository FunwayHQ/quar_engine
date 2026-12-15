/**
 * Pictures of a forearm, for the tests of how wide it is seen: a straight
 * band of skin, shaded darker towards its edges as a rounded arm is, from a
 * hand (a disc of skin) back across the picture, on a background, perhaps
 * in a sleeve.
 */

import type { ForearmLine, Pixels } from '../../modules/hands/forearm';

export type Colour = [number, number, number];

export interface DrawnArm {
  /** A point on the arm's middle, and the way along it away from the hand (a unit vector), in pixels. */
  centre: [number, number];
  along: [number, number];
  /** Its half-width, in pixels. */
  half: number;
  /** Where along it the arm begins, from `centre` (negative: towards the hand). */
  from?: number;
  skin?: Colour;
  /** The background's colour at each pixel. */
  background?: (x: number, y: number) => Colour;
  /** The hand: a disc of skin. */
  hand?: { centre: [number, number]; radius: number };
  /** A sleeve over the arm from this far along it, this colour, this much wider than the arm. */
  sleeve?: { from: number; colour: Colour; wider: number };
}

export const SKIN: Colour = [214, 160, 138];

/** A picture `width` by `height` of `arm`. */
export function drawArm(width: number, height: number, arm: DrawnArm): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  const skin = arm.skin ?? SKIN;
  const background = arm.background ?? (() => [92, 104, 120] as Colour);
  const [ax, ay] = arm.along;
  const across: [number, number] = [-ay, ax];
  const from = arm.from ?? -arm.half * 4;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x + 0.5 - arm.centre[0];
      const dy = y + 0.5 - arm.centre[1];
      const t = dx * ax + dy * ay;
      const s = dx * across[0] + dy * across[1];
      let colour = background(x, y);
      const onArm = t >= from && Math.abs(s) <= arm.half;
      const onHand = arm.hand && Math.hypot(x + 0.5 - arm.hand.centre[0], y + 0.5 - arm.hand.centre[1]) <= arm.hand.radius;
      if (onArm || onHand) {
        // Rounded: darker towards the edges.
        const shade = onArm ? 1 - 0.35 * (s / arm.half) ** 2 : 1;
        colour = [skin[0] * shade, skin[1] * shade, skin[2] * shade];
      }
      if (arm.sleeve && t >= arm.sleeve.from && Math.abs(s) <= arm.half * arm.sleeve.wider) colour = arm.sleeve.colour;
      const i = (y * width + x) * 4;
      data[i] = colour[0];
      data[i + 1] = colour[1];
      data[i + 2] = colour[2];
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** A drawn arm `ratio` times as wide as the average arm the lines look for, along their middle. */
export function armAlong(lines: readonly ForearmLine[], ratio: number, extra: Partial<DrawnArm> = {}): DrawnArm {
  const first = lines[0];
  return {
    centre: first.centre,
    along: first.along,
    half: first.half * ratio,
    ...extra,
  };
}

/** A grain of noise, the same for the same pixel. */
export function grain(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}
