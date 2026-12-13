/**
 * The camera's pictures as the session hands them over (`cameraPicture()`):
 * the size they are read at, the camera's focal length and middle in their
 * pixels, and turning one over.
 */

import type { ARCameraPicture } from './types';

/**
 * The size a picture of `width` x `height` is read at: its longer side
 * `longest` at most, the same shape, and never larger than it is.
 */
export function pictureSizeFor(width: number, height: number, longest: number): { width: number; height: number } {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The focal lengths and the middle of a picture `width` x `height` that
 * shows exactly what a view with this projection shows (a WebXR camera
 * picture is "aligned" with its view: the same pose, the same frustum), in
 * the picture's pixels from its top left.
 *
 * A point in the view's own axes (X right, Y up, looking along -Z) at
 * `(x, y, z)` lands on the screen at `ndc = (P[0] x / -z - P[8], P[5] y / -z - P[9])`
 * (column order, `P[8]` and `P[9]` the frustum's lean); the picture's pixels
 * run from the left and from the top.
 */
export function intrinsicsFrom(projection: ArrayLike<number>, width: number, height: number): { fx: number; fy: number; cx: number; cy: number } {
  return {
    fx: (projection[0] * width) / 2,
    fy: (projection[5] * height) / 2,
    cx: ((1 - projection[8]) * width) / 2,
    cy: ((1 + projection[9]) * height) / 2,
  };
}

/**
 * The picture the other way up, top to bottom: for a browser that hands its
 * picture over the other way up from the one it is read in. The focal
 * length, middle and pose stay: they are those of the picture as the camera
 * saw it.
 */
export function turnedOver(picture: ARCameraPicture): ARCameraPicture {
  const { width, height, data } = picture;
  const row = width * 4;
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y += 1) {
    out.set(data.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  }
  return { ...picture, data: out };
}
