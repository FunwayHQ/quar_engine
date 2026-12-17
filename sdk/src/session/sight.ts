/**
 * Lines of sight through points of the stage, and where a point of the world
 * is seen on the stage, from the camera the session moves. Every back end
 * gives that camera the view's projection over the whole stage (the engine
 * and the desktop preview set it to cover the stage; on the browser's AR,
 * Three.js puts the view's own projection on it as it draws), so a point of
 * the stage, 0 to 1 across and down, is a point of the camera's picture.
 *
 * Nothing here needs Three.js: the camera's matrices are read as the numbers
 * they hold.
 */

import type { Vec3 } from './world';

/** What is read of a camera. Three.js's `PerspectiveCamera` has it. */
export interface SeeingCamera {
  readonly matrixWorld: { readonly elements: ArrayLike<number> };
  readonly matrixWorldInverse: { readonly elements: ArrayLike<number> };
  readonly projectionMatrix: { readonly elements: ArrayLike<number> };
  readonly projectionMatrixInverse: { readonly elements: ArrayLike<number> };
  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void;
}

/** A line of sight: from where, and which way (one long), in the session's world. */
export interface ARSightLine {
  origin: Vec3;
  direction: Vec3;
}

/** A 4x4 matrix as Three.js keeps it (column by column) times the point `[x, y, z, w]`. */
function times(m: ArrayLike<number>, x: number, y: number, z: number, w: number): [number, number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    m[3] * x + m[7] * y + m[11] * z + m[15] * w,
  ];
}

/**
 * The line of sight from `camera` through the point (`x`, `y`) of the stage,
 * each from 0 to 1 across and down. Null where the camera's matrices say
 * nothing (none set yet).
 */
export function lineOfSight(camera: SeeingCamera, x: number, y: number): ARSightLine | null {
  camera.updateWorldMatrix(true, false);
  const world = camera.matrixWorld.elements;
  // A point of the line in the camera's own space, back through the
  // projection (between the near and the far planes), then into the world.
  const [cx, cy, cz, cw] = times(camera.projectionMatrixInverse.elements, 2 * x - 1, 1 - 2 * y, 0.5, 1);
  if (!(Math.abs(cw) > 1e-12)) return null;
  const [px, py, pz] = times(world, cx / cw, cy / cw, cz / cw, 1);
  const origin: Vec3 = [world[12], world[13], world[14]];
  const way: Vec3 = [px - origin[0], py - origin[1], pz - origin[2]];
  const length = Math.hypot(way[0], way[1], way[2]);
  if (!(length > 1e-12)) return null;
  return { origin, direction: [way[0] / length, way[1] / length, way[2] / length] };
}

/**
 * Where `camera` sees the point `position` of the world on the stage, each
 * from 0 to 1 across and down (outside that range where it is beside the
 * view); null where it is behind the camera.
 */
export function seenAt(camera: SeeingCamera, position: ArrayLike<number>): [number, number] | null {
  camera.updateWorldMatrix(true, false);
  const [vx, vy, vz, vw] = times(camera.matrixWorldInverse.elements, position[0], position[1], position[2], 1);
  const [x, y, , w] = times(camera.projectionMatrix.elements, vx, vy, vz, vw);
  if (!(w > 1e-9)) return null;
  return [(x / w + 1) / 2, (1 - y / w) / 2];
}
