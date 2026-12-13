/**
 * Camera frames for tests: a textured picture, and frames that hold it the
 * way a camera might deliver it (turned, mirrored, as YUV or RGB), with the
 * parts of `VideoFrame` that the worker reads.
 */

import { sideways, type FrameLike, type Grey, type Turn } from '../../session/engine/videoframe';

/** A textured grey picture, no part of which looks like another: smoothed noise, spread from 20 to 235. */
export function scene(width: number, height: number, seed = 7): Grey {
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  let values = Float64Array.from({ length: width * height }, random);
  for (let pass = 0; pass < 2; pass += 1) {
    const smoothed = new Float64Array(values.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
            sum += values[yy * width + xx];
            count += 1;
          }
        }
        smoothed[y * width + x] = sum / count;
      }
    }
    values = smoothed;
  }
  const low = Math.min(...values);
  const high = Math.max(...values);
  const grey = Uint8Array.from(values, (v) => Math.round(20 + ((v - low) / (high - low)) * 215));
  return { grey, width, height };
}

/** The picture a camera stores, which turned by `turn` is `picture`: mirrored back, then turned back. */
export function unturned(picture: Grey, turn: Turn): Grey {
  const { grey, width, height } = picture;
  // Undo the mirror first (it was done last).
  const mirrored = new Uint8Array(grey.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) mirrored[y * width + x] = grey[y * width + (turn.flip ? width - 1 - x : x)];
  }
  // Then turn anticlockwise by the rotation.
  const across = sideways(turn) ? height : width;
  const down = sideways(turn) ? width : height;
  const out = new Uint8Array(grey.length);
  for (let y = 0; y < down; y += 1) {
    for (let x = 0; x < across; x += 1) {
      // The stored pixel (x, y) lands at (tx, ty) of the picture when turned clockwise.
      let tx = x;
      let ty = y;
      if (turn.rotation === 90) {
        tx = down - 1 - y;
        ty = x;
      } else if (turn.rotation === 180) {
        tx = across - 1 - x;
        ty = down - 1 - y;
      } else if (turn.rotation === 270) {
        tx = y;
        ty = across - 1 - x;
      }
      out[y * across + x] = mirrored[ty * width + tx];
    }
  }
  return { grey: out, width: across, height: down };
}

export type FakeFormat = 'NV12' | 'RGBA' | 'BGRA' | 'NV21';

/** A camera's frame holding `stored`, with the parts of a `VideoFrame` the worker reads. */
export class FakeFrame implements FrameLike {
  readonly codedWidth: number;
  readonly codedHeight: number;
  readonly visibleRect: { x: number; y: number; width: number; height: number };
  readonly colorSpace: { fullRange: boolean | null };
  closed = false;
  /** Milliseconds `copyTo` takes to resolve. */
  delay = 0;
  private readonly bytes: Uint8Array;

  constructor(
    stored: Grey,
    readonly format: FakeFormat = 'RGBA',
    readonly rotation = 0,
    readonly flip = false,
    options: { studio?: boolean; fullRange?: boolean | null } = {}
  ) {
    const { grey, width, height } = stored;
    this.codedWidth = width;
    this.codedHeight = height;
    this.visibleRect = { x: 0, y: 0, width, height };
    this.colorSpace = { fullRange: options.fullRange ?? null };
    const luma = options.studio ? Uint8Array.from(grey, (v) => Math.round(16 + (v * 219) / 255)) : grey;
    if (format === 'NV12' || format === 'NV21') {
      this.bytes = new Uint8Array(width * height + (width * height) / 2).fill(128);
      this.bytes.set(luma);
    } else {
      // Grey colours: the engine's formula gives back the grey itself.
      this.bytes = new Uint8Array(width * height * 4);
      for (let i = 0; i < grey.length; i += 1) this.bytes.set([grey[i], grey[i], grey[i], 255], i * 4);
    }
  }

  allocationSize(): number {
    return this.bytes.length;
  }

  async copyTo(destination: Uint8Array): Promise<Array<{ offset: number; stride: number }>> {
    if (this.closed) throw new Error('closed');
    if (this.delay > 0) await new Promise((resolve) => setTimeout(resolve, this.delay));
    destination.set(this.bytes);
    const { width, height } = this.visibleRect;
    return this.format === 'NV12' || this.format === 'NV21'
      ? [{ offset: 0, stride: width }, { offset: width * height, stride: width }]
      : [{ offset: 0, stride: width * 4 }];
  }

  close(): void {
    this.closed = true;
  }
}
