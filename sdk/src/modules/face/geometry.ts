/**
 * Where a face found by MediaPipe lies in the face session's world, and how
 * the session's camera has to see for what is drawn to line up with the
 * camera's picture.
 *
 * The world is the camera's own space, in metres: the camera at the origin
 * looking down -Z, Y up, X to the right of the picture as the camera takes
 * it (the session shows the picture mirrored, as a mirror would, but keeps
 * its world as the camera sees). MediaPipe works out a face's place from how
 * large it looks next to its mean face, with a camera that sees 63 degrees
 * from the top of its frame to the bottom; the session's camera sees the
 * same, so the drawing lines up whatever the real lens, and distances are
 * those of an average face.
 */

import { CANONICAL_POSITIONS, CANONICAL_UVS, FACE_PARTS, FACE_POINTS, FACE_POINTS_WITH_IRISES } from './canonical';

/** How far MediaPipe takes its camera to see from the top of its frame to the bottom, in degrees. */
export const MEDIAPIPE_FIELD_OF_VIEW = 63;

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** A point of the picture as the model gives it: x and y across and down the frame, 0 to 1. */
export interface PicturePoint {
  x: number;
  y: number;
  z: number;
}

/** Where point `i` (0 to 467) of MediaPipe's mean face lies, in metres, in the face's own axes. */
export function canonicalPoint(i: number): Vec3 {
  if (!(i >= 0 && i < FACE_POINTS)) throw new RangeError(`The mean face has points 0 to ${FACE_POINTS - 1}, not ${i}.`);
  return [CANONICAL_POSITIONS[i * 3] / 100, CANONICAL_POSITIONS[i * 3 + 1] / 100, CANONICAL_POSITIONS[i * 3 + 2] / 100];
}

/**
 * Where point `i` (0 to 467) lies in MediaPipe's texture layout of the face,
 * [u, v]: u across (0 at the face's right, its left at 1, as a face looking
 * out of a picture has them), v down (0 at the top of the forehead). A
 * picture painted for the face (`FaceMesh`) is laid out so: the point's
 * place in it is u times its width across and v times its height down.
 */
export function canonicalUv(i: number): [number, number] {
  if (!(i >= 0 && i < FACE_POINTS)) throw new RangeError(`The mean face has points 0 to ${FACE_POINTS - 1}, not ${i}.`);
  return [CANONICAL_UVS[i * 2], CANONICAL_UVS[i * 2 + 1]];
}

/**
 * A face's pose from MediaPipe's matrix (column-major, centimetres): its
 * place in metres, its turn as a quaternion [x, y, z, w], and the matrix in
 * metres (for Three.js's `Matrix4.fromArray`). The turn is taken from the
 * matrix's columns made unit length, in case it carries a scale.
 */
export function poseFromMatrix(m: ArrayLike<number>): { position: Vec3; rotation: Quat; matrix: Float32Array } {
  const columns = [0, 4, 8].map((c) => {
    const x = m[c];
    const y = m[c + 1];
    const z = m[c + 2];
    const length = Math.hypot(x, y, z) || 1;
    return [x / length, y / length, z / length];
  });
  const [r00, r10, r20] = columns[0];
  const [r01, r11, r21] = columns[1];
  const [r02, r12, r22] = columns[2];
  const position: Vec3 = [m[12] / 100, m[13] / 100, m[14] / 100];
  const matrix = new Float32Array([r00, r10, r20, 0, r01, r11, r21, 0, r02, r12, r22, 0, position[0], position[1], position[2], 1]);
  return { position, rotation: quaternionFromRotation(r00, r01, r02, r10, r11, r12, r20, r21, r22), matrix };
}

/** The quaternion [x, y, z, w] of a rotation matrix given by its rows. */
export function quaternionFromRotation(
  r00: number, r01: number, r02: number,
  r10: number, r11: number, r12: number,
  r20: number, r21: number, r22: number
): Quat {
  const trace = r00 + r11 + r22;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(r21 - r12) * s, (r02 - r20) * s, (r10 - r01) * s, 0.25 / s];
  } else if (r00 > r11 && r00 > r22) {
    const s = 2 * Math.sqrt(1 + r00 - r11 - r22);
    q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
  } else if (r11 > r22) {
    const s = 2 * Math.sqrt(1 + r11 - r00 - r22);
    q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + r22 - r00 - r11);
    q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s];
  }
  const length = Math.hypot(...q) || 1;
  return q.map((v) => v / length) as Quat;
}

/** The two eyes' outlines, for the depth of the irises. */
const RIGHT_EYE: readonly number[] = FACE_PARTS.rightEye;
const LEFT_EYE: readonly number[] = FACE_PARTS.leftEye;

/**
 * The face's 478 points in the session's world, in metres (x, y, z for
 * each), from the model's points in the picture and the face's pose
 * (MediaPipe's matrix, centimetres).
 *
 * Each point lies on the line of sight through where the model saw it, at
 * the distance the same point of the mean face has once posed: exactly over
 * the picture, so that paint on the face stays on it whatever the face
 * does, and as deep as an average face. The irises (468 to 477) are as deep
 * as their eye's outline. `frameAspect` is the frame's width over its
 * height.
 */
export function facePoints(
  landmarks: ArrayLike<PicturePoint>,
  matrix: ArrayLike<number>,
  frameAspect: number,
  fieldOfView = MEDIAPIPE_FIELD_OF_VIEW,
  into: Float32Array = new Float32Array(FACE_POINTS_WITH_IRISES * 3)
): Float32Array {
  const tanY = Math.tan((fieldOfView * Math.PI) / 360);
  const tanX = tanY * frameAspect;
  // How far in front of the camera each point of the posed mean face is, in
  // centimetres: the posed point's -z.
  const depth = new Float64Array(FACE_POINTS);
  for (let i = 0; i < FACE_POINTS; i += 1) {
    const x = CANONICAL_POSITIONS[i * 3];
    const y = CANONICAL_POSITIONS[i * 3 + 1];
    const z = CANONICAL_POSITIONS[i * 3 + 2];
    depth[i] = -(matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]);
  }
  const average = (ring: readonly number[]) => ring.reduce((sum, i) => sum + depth[i], 0) / ring.length;
  const rightEye = average(RIGHT_EYE);
  const leftEye = average(LEFT_EYE);
  const count = Math.min(landmarks.length, FACE_POINTS_WITH_IRISES);
  for (let i = 0; i < count; i += 1) {
    const point = landmarks[i];
    const d = (i < FACE_POINTS ? depth[i] : i < 473 ? rightEye : leftEye) / 100;
    into[i * 3] = (2 * point.x - 1) * d * tanX;
    into[i * 3 + 1] = (1 - 2 * point.y) * d * tanY;
    into[i * 3 + 2] = -d;
  }
  return into;
}

/**
 * The field of view (degrees, from the top of the view to the bottom) for
 * the session's camera, for a camera frame of `frameWidth` by `frameHeight`
 * shown to cover a stage of `stageWidth` by `stageHeight`, cut at the sides
 * or at the top and bottom as it must be: MediaPipe's 63 degrees over the
 * frame's height, as much of it as the stage shows.
 */
export function stageFieldOfView(
  frameWidth: number,
  frameHeight: number,
  stageWidth: number,
  stageHeight: number,
  fieldOfView = MEDIAPIPE_FIELD_OF_VIEW
): number {
  const scale = Math.max(stageWidth / frameWidth, stageHeight / frameHeight);
  const shownHeight = stageHeight / scale;
  const focal = frameHeight / 2 / Math.tan((fieldOfView * Math.PI) / 360);
  return (2 * Math.atan(shownHeight / 2 / focal) * 180) / Math.PI;
}

/**
 * The part of a camera frame a stage shows when the frame covers it: where
 * it starts and how much of the frame it takes each way, as a texture's
 * `offset` and `repeat` (texture coordinates, 0 to 1, from the bottom left).
 */
export function coverCrop(
  frameWidth: number,
  frameHeight: number,
  stageWidth: number,
  stageHeight: number
): { offset: [number, number]; repeat: [number, number] } {
  const scale = Math.max(stageWidth / frameWidth, stageHeight / frameHeight);
  const across = Math.min(1, stageWidth / scale / frameWidth);
  const down = Math.min(1, stageHeight / scale / frameHeight);
  return { offset: [(1 - across) / 2, (1 - down) / 2], repeat: [across, down] };
}
