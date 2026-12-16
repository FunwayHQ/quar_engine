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

import type { ARCameraFrame } from '../../session/types';

/** The model's picture, upright: this many pixels across its shorter side... */
export const MODEL_SHORT = 144;
/** ...and this many along its longer side. */
export const MODEL_LONG = 256;

/** Quarter turns anticlockwise. */
export type Turn = 0 | 1 | 2 | 3;

/** A 3 by 3 matrix, row by row. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** An affine map of the plane, as a canvas's `setTransform` takes it: (x, y) to (a x + c y + e, b x + d y + f). */
export type Affine = readonly [number, number, number, number, number, number];

/**
 * How one frame became the model's picture: the frame's size and lens, the
 * quarter turns it was given, the model's picture, and where the camera was
 * turned in the world.
 */
export interface Framing {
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

/** A quaternion [x, y, z, w] as a rotation matrix, row by row. */
export function matrixOf([x, y, z, w]: readonly number[]): Mat3 {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

/** `a` transposed, then times `b`: from `b`'s axes to `a`'s, for two rotations into one world. */
export function relative(a: Mat3, b: Mat3): Mat3 {
  const out = new Array(9).fill(0) as Mat3;
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      out[r * 3 + c] = a[r] * b[c] + a[3 + r] * b[3 + c] + a[6 + r] * b[6 + c];
    }
  }
  return out;
}

/** The angle between two rotations, in radians. */
export function angleBetween(a: Mat3, b: Mat3): number {
  const m = relative(a, b);
  const cosine = (m[0] + m[4] + m[8] - 1) / 2;
  return Math.acos(Math.max(-1, Math.min(1, cosine)));
}

/** How far the world's up may be from straight ahead or behind, in the picture, before the picture's turn is trusted to it: within this of looking straight up or down the turn stays as it was. */
const LEAST_TILT = 0.2;

/** How far past the half-way mark (45 degrees) the world's up must turn before the picture's turn follows it. */
const TURN_MARGIN = (10 * Math.PI) / 180;

/**
 * The quarter turns that put the world's up at the top of the picture, for
 * a camera turned `rotation` (from its axes to the world's, Y up). The turn
 * changes only once up is clearly nearer another side, and not while the
 * camera looks nearly straight up or down, where up is no side of the
 * picture.
 */
export function uprightTurn(rotation: Mat3, before: Turn = 0): Turn {
  // Up in the camera's axes is the second row of the rotation.
  const right = rotation[3];
  const up = rotation[4];
  if (Math.hypot(right, up) < LEAST_TILT) return before;
  // From the picture's top towards its right.
  const angle = Math.atan2(right, up);
  const centre = (turn: Turn) => (turn === 3 ? -Math.PI / 2 : (turn * Math.PI) / 2);
  const off = (turn: Turn) => {
    let d = angle - centre(turn);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return Math.abs(d);
  };
  if (off(before) < Math.PI / 4 + TURN_MARGIN) return before;
  let best: Turn = 0;
  for (const turn of [1, 2, 3] as const) if (off(turn) < off(best)) best = turn;
  return best;
}

/** The frame's size once turned. */
export function turnedSize(width: number, height: number, turn: Turn): [number, number] {
  return turn % 2 ? [height, width] : [width, height];
}

/** How much a frame of another shape may be squeezed into the model's picture: beyond this, its middle is cut out. */
export const MOST_SQUEEZE = 1.35;

/**
 * From a frame's pixels to the model's: turned by `turn` quarter turns
 * anticlockwise, the middle of the turned frame cut out where its shape is
 * further than `squeeze` times from the model's picture's, then scaled to
 * `modelWidth` by `modelHeight`.
 */
export function frameToModel(width: number, height: number, turn: Turn, modelWidth: number, modelHeight: number, squeeze = MOST_SQUEEZE): Affine {
  const [turnedWidth, turnedHeight] = turnedSize(width, height, turn);
  const shape = modelWidth / modelHeight;
  let keptWidth = turnedWidth;
  let keptHeight = turnedHeight;
  if (turnedWidth / turnedHeight > shape * squeeze) keptWidth = turnedHeight * shape * squeeze;
  else if (turnedWidth / turnedHeight < shape / squeeze) keptHeight = (turnedWidth * squeeze) / shape;
  const sx = modelWidth / keptWidth;
  const sy = modelHeight / keptHeight;
  const ox = (-(turnedWidth - keptWidth) / 2) * sx;
  const oy = (-(turnedHeight - keptHeight) / 2) * sy;
  // The turned frame's (x', y') from the frame's (x, y), then (sx x' + ox, sy y' + oy).
  switch (turn) {
    case 0:
      return [sx, 0, 0, sy, ox, oy];
    case 1:
      // The frame's right side becomes the top: x' = y, y' = width - x.
      return [0, -sy, sx, 0, ox, sy * width + oy];
    case 2:
      return [-sx, 0, 0, -sy, sx * width + ox, sy * height + oy];
    default:
      // The frame's left side becomes the top: x' = height - y, y' = x.
      return [0, sy, -sx, 0, sx * height + ox, oy];
  }
}

/** The inverse of an affine map. */
export function inverted([a, b, c, d, e, f]: Affine): Affine {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** Where `map` takes the point (x, y). */
export function apply(map: Affine, x: number, y: number): [number, number] {
  return [map[0] * x + map[2] * y + map[4], map[1] * x + map[3] * y + map[5]];
}

/**
 * How a frame is to be shown to the model: its quarter turns (`upright`, the
 * turn that puts the world's up at the top), and the model's picture:
 * portrait (144 by 256), or laid out for landscape (256 by 144) for a wide
 * frame where `landscape` is ready. A wide frame without it has its middle
 * cut out for the portrait model.
 */
export function chooseFraming(frame: ARCameraFrame, rotation: Mat3, upright: Turn, landscape: boolean): Framing {
  const wide = wantsLandscape(frame, upright);
  const turn = upright;
  const modelWidth = wide && landscape ? MODEL_LONG : MODEL_SHORT;
  const modelHeight = wide && landscape ? MODEL_SHORT : MODEL_LONG;
  const toModel = frameToModel(frame.width, frame.height, turn, modelWidth, modelHeight);
  return {
    width: frame.width,
    height: frame.height,
    fx: frame.fx,
    fy: frame.fy,
    cx: frame.cx,
    cy: frame.cy,
    turn,
    modelWidth,
    modelHeight,
    toModel,
    toFrame: inverted(toModel),
    rotation,
  };
}

/** Whether a frame would be shown to the model as a wide picture: the model laid out for landscape is wanted. */
export function wantsLandscape(frame: { width: number; height: number }, upright: Turn): boolean {
  const [turnedWidth, turnedHeight] = turnedSize(frame.width, frame.height, upright);
  return turnedWidth > turnedHeight;
}

/** The line of sight through a point of the model's picture, in the camera's axes (not of unit length: its z is -1). */
export function sightThrough(framing: Framing, i: number, j: number): [number, number, number] {
  const [u, v] = apply(framing.toFrame, i, j);
  return [(u - framing.cx) / framing.fx, -(v - framing.cy) / framing.fy, -1];
}

/**
 * Where a direction in the camera's axes is seen in the model's picture
 * (pixels, their middles at +0.5), or null behind the camera.
 */
export function seenAt(framing: Framing, x: number, y: number, z: number): [number, number] | null {
  if (z > -1e-9) return null;
  const u = framing.cx + (framing.fx * x) / -z;
  const v = framing.cy - (framing.fy * y) / -z;
  return apply(framing.toModel, u, v);
}

/** Two framings that take the same pixels to the same places. */
export function sameFraming(a: Framing, b: Framing): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.fx === b.fx &&
    a.fy === b.fy &&
    a.cx === b.cx &&
    a.cy === b.cy &&
    a.turn === b.turn &&
    a.modelWidth === b.modelWidth &&
    a.modelHeight === b.modelHeight
  );
}

/**
 * The lines of sight through the middle of every pixel of the model's
 * picture, in the camera's axes, three numbers each, row by row.
 */
export function sightsOf(framing: Framing): Float32Array {
  const { modelWidth, modelHeight } = framing;
  const out = new Float32Array(modelWidth * modelHeight * 3);
  let k = 0;
  for (let j = 0; j < modelHeight; j += 1) {
    for (let i = 0; i < modelWidth; i += 1) {
      const [x, y, z] = sightThrough(framing, i + 0.5, j + 0.5);
      out[k] = x;
      out[k + 1] = y;
      out[k + 2] = z;
      k += 3;
    }
  }
  return out;
}

/**
 * Draw a frame into the model's picture (a canvas of the model's size), as
 * `framing` says. An `ImageData` is put on `scratch` first (a canvas the
 * size of the frame), since a canvas draws only images turned.
 */
export function drawForModel(
  context: CanvasRenderingContext2D,
  image: HTMLVideoElement | ImageData | CanvasImageSource,
  framing: Framing,
  scratch?: () => CanvasRenderingContext2D
): void {
  let source: CanvasImageSource;
  if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
    if (!scratch) throw new Error('A picture given as ImageData needs a canvas to be put on first.');
    const put = scratch();
    if (put.canvas.width !== image.width || put.canvas.height !== image.height) {
      put.canvas.width = image.width;
      put.canvas.height = image.height;
    }
    put.putImageData(image, 0, 0);
    source = put.canvas as CanvasImageSource;
  } else {
    source = image as CanvasImageSource;
  }
  const [a, b, c, d, e, f] = framing.toModel;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, framing.modelWidth, framing.modelHeight);
  context.setTransform(a, b, c, d, e, f);
  context.drawImage(source, 0, 0, framing.width, framing.height);
  context.setTransform(1, 0, 0, 1, 0, 0);
}
