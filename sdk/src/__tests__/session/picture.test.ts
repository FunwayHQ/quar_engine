/**
 * The camera's pictures as the session hands them over: the size they are
 * read at, the focal length and middle a view's projection gives them, and
 * turning one over.
 */

import { intrinsicsFrom, pictureSizeFor, turnedOver } from '../../session/picture';
import type { ARCameraPicture } from '../../session/types';

/** A projection as WebGL has it (column order), for a frustum through the near plane at these edges. */
function frustum(left: number, right: number, bottom: number, top: number, near: number, far: number): number[] {
  const p = new Array<number>(16).fill(0);
  p[0] = (2 * near) / (right - left);
  p[5] = (2 * near) / (top - bottom);
  p[8] = (right + left) / (right - left);
  p[9] = (top + bottom) / (top - bottom);
  p[10] = -(far + near) / (far - near);
  p[11] = -1;
  p[14] = (-2 * far * near) / (far - near);
  return p;
}

/** Where a point of the view (X right, Y up, looking along -Z) lands in a picture of `width` x `height`, by the projection itself. */
function throughProjection(p: number[], point: [number, number, number], width: number, height: number): [number, number] {
  const [x, y, z] = point;
  const clipX = p[0] * x + p[4] * y + p[8] * z + p[12];
  const clipY = p[1] * x + p[5] * y + p[9] * z + p[13];
  const clipW = p[3] * x + p[7] * y + p[11] * z + p[15];
  const ndcX = clipX / clipW;
  const ndcY = clipY / clipW;
  return [((ndcX + 1) / 2) * width, ((1 - ndcY) / 2) * height];
}

describe('pictureSizeFor', () => {
  it('keeps the shape and brings the longer side down to the size asked for', () => {
    expect(pictureSizeFor(1080, 2400, 960)).toEqual({ width: 432, height: 960 });
    expect(pictureSizeFor(1920, 1080, 960)).toEqual({ width: 960, height: 540 });
  });

  it('never makes a picture larger than it is', () => {
    expect(pictureSizeFor(640, 480, 960)).toEqual({ width: 640, height: 480 });
  });
});

describe('intrinsicsFrom', () => {
  it('puts a point where the projection puts it, also for a frustum that leans', () => {
    const width = 432;
    const height = 960;
    for (const p of [frustum(-0.04, 0.04, -0.09, 0.09, 0.1, 100), frustum(-0.035, 0.045, -0.1, 0.08, 0.1, 100)]) {
      const { fx, fy, cx, cy } = intrinsicsFrom(p, width, height);
      for (const point of [
        [0, 0, -1],
        [0.3, -0.5, -2],
        [-0.2, 0.7, -1.5],
        [0.05, 0.1, -0.4],
      ] as [number, number, number][]) {
        const [px, py] = throughProjection(p, point, width, height);
        // The pinhole: pixels from the left and from the top, the view's Y up.
        const [x, y, z] = point;
        expect(cx + (fx * x) / -z).toBeCloseTo(px, 6);
        expect(cy - (fy * y) / -z).toBeCloseTo(py, 6);
      }
    }
  });

  it('gives the middle of the picture for a frustum that does not lean', () => {
    const { cx, cy, fx, fy } = intrinsicsFrom(frustum(-0.05, 0.05, -0.1, 0.1, 0.1, 50), 400, 800);
    expect(cx).toBeCloseTo(200, 9);
    expect(cy).toBeCloseTo(400, 9);
    // Square pixels: as many pixels to a unit of the near plane each way.
    expect(fx).toBeCloseTo(fy, 9);
    expect(fx).toBeCloseTo((0.1 * 400) / 0.1, 9);
  });
});

describe('turnedOver', () => {
  const picture = (): ARCameraPicture => {
    const width = 2;
    const height = 3;
    const data = new Uint8Array(width * height * 4);
    // Each row has its own value: 10, 20, 30.
    for (let y = 0; y < height; y += 1) data.fill((y + 1) * 10, y * width * 4, (y + 1) * width * 4);
    return {
      data,
      width,
      height,
      fx: 100,
      fy: 100,
      cx: 1,
      cy: 1.5,
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
      orientationKnown: false,
      readMs: 2,
    };
  };

  it('puts the rows in the other order and leaves the rest as it was', () => {
    const given = picture();
    const turned = turnedOver(given);
    expect(Array.from(turned.data.subarray(0, 8))).toEqual(new Array(8).fill(30));
    expect(Array.from(turned.data.subarray(8, 16))).toEqual(new Array(8).fill(20));
    expect(Array.from(turned.data.subarray(16, 24))).toEqual(new Array(8).fill(10));
    expect(turned).toMatchObject({ width: 2, height: 3, fx: 100, fy: 100, cx: 1, cy: 1.5, position: [1, 2, 3], orientationKnown: false });
    // The picture handed over is not changed.
    expect(given.data[0]).toBe(10);
  });

  it('turned over twice is the picture again', () => {
    const given = picture();
    expect(Array.from(turnedOver(turnedOver(given)).data)).toEqual(Array.from(given.data));
  });
});
