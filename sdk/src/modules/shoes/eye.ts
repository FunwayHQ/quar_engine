/**
 * Objectron at work on one picture after another, and the leg finder on the
 * same pictures: in a worker or in the page, the same either way.
 *
 * The model finds a shoe about three looks in four, and which look it misses
 * depends on how the shoe lies in the picture. So it is never handed the
 * whole picture but a part of it, in the shape it learnt from, which slides
 * from look to look. It is told one lens and keeps it (telling it another
 * costs more than half a second): where the part lay is put right here, by
 * placing the box afresh on the nine points it marked.
 */

import type { Vec3 } from '../../session/types';
import { after, placeOnSight, turned, turnFromAhead, type Sight, type Turn } from '../hands/fit';
import { findLeg, type LegMask, type LegMemory, type PictureRect, type ShoeInView } from './leg';

/**
 * A shoe as the model gives it, in the camera's space (X right, Y up, the
 * camera looking along -Z). One picture does not say how large a thing is:
 * all lengths are to a scale of the model's own.
 */
export interface RawShoe {
  /** Three rows of three: the columns are the shoe's own X, Y (up out of it) and Z (towards the toe). */
  rotation: ArrayLike<number>;
  /** The box's middle. */
  translation: ArrayLike<number>;
  /** How wide, high and long the box is. */
  scale: ArrayLike<number>;
}

/** The lens of a picture the model looks at: focal lengths and middle, in the picture's pixels. */
export interface ShoeLens {
  width: number;
  height: number;
  fx: number;
  fy: number;
  cx: number;
  cy: number;
}

/** What this module uses of what the model says about one shoe. */
interface Detected extends RawShoe {
  /** The box's middle, then its corners: X slowest, Z fastest, from the least of each; as shares of the picture. */
  keypoints?: ReadonlyArray<{ point2d: { x: number; y: number } }>;
}

/** What this module uses of the package. */
interface ObjectronSolution {
  setOptions(options: Record<string, unknown>): void;
  onResults(listener: (results: { objectDetections?: Detected[] }) => void): void;
  initialize(): Promise<void>;
  send(input: { image: HTMLCanvasElement }): Promise<void>;
  reset(): void;
  close(): Promise<void>;
}
type ObjectronClass = new (config: { locateFile(file: string): string }) => ObjectronSolution;

export interface EyeOptions {
  /** The folder's whole address, ending in a slash. */
  folder: string;
  /** Addresses of files fetched already, by name. */
  files: ReadonlyMap<string, string>;
  confidence: number;
}

/** The longer side of the part handed to the model over its shorter one: the films it learnt from were 480 by 640. */
const SHAPE = 4 / 3;
/** The lens it is told before one is known: 70 degrees along the longer side of a picture of nine to sixteen. */
const USUAL = [2.54, 1.9] as const;
/** Another lens is told only where it is this much off. */
const FAR_OFF = 0.15;
/** Two shoes, each at times found twice. */
const MOST = 4;

const canvasOf = (width: number, height: number, read = false): CanvasRenderingContext2D => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: read });
  if (!context) throw new Error('no canvas');
  return context;
};

/** How large the part of a picture handed to the model is. */
export function cutSize(width: number, height: number): [number, number] {
  return width <= height ? [width, Math.min(height, Math.round(width * SHAPE))] : [Math.min(width, Math.round(height * SHAPE)), height];
}

/**
 * The box placed on the points it was marked by. The model took the middle
 * of the part it saw for the middle of the lens.
 */
export function placeBox(found: Detected, lens: ShoeLens, cut: PictureRect): RawShoe {
  const { keypoints } = found;
  const [w, h, l] = Array.from(found.scale);
  if (!keypoints || keypoints.length < 9) return found;
  const points: Vec3[] = [[0, 0, 0]];
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) points.push([x * w, y * h, z * l]);
  const sight = (x: number, y: number): Sight => [(cut.x + x * cut.width - lens.cx) / lens.fx, (cut.y + y * cut.height - lens.cy) / lens.fy];
  const sights = keypoints.slice(0, 9).map(({ point2d }) => sight(point2d.x, point2d.y));
  // The solver has the camera look along +Z with Y down.
  const R = Array.from(found.rotation);
  const t = Array.from(found.translation);
  const off = turnFromAhead([...sight(0.5, 0.5), 1]);
  const start = {
    turn: after(off, [R[0], R[1], R[2], -R[3], -R[4], -R[5], -R[6], -R[7], -R[8]] as Turn),
    at: turned(off, [t[0], -t[1], -t[2]]),
  };
  const placed = placeOnSight(points, sights, start, { iterations: 12 });
  if (!placed) return found;
  const { turn: T, at } = placed;
  return { rotation: [T[0], T[1], T[2], -T[3], -T[4], -T[5], -T[6], -T[7], -T[8]], translation: [at[0], -at[1], -at[2]], scale: [w, h, l] };
}

/** So long after a look its boxes are forgotten, in milliseconds: the legs in its picture are asked for first. */
const SOON = 25;

export class Eye {
  /** Start the model: `load` runs a script that puts `Objectron` on the window. */
  static async open({ folder, files, confidence }: EyeOptions, load: (address: string) => Promise<void> | void): Promise<Eye> {
    await load(`${folder}objectron.js`);
    const Objectron = (globalThis as { Objectron?: ObjectronClass }).Objectron;
    if (!Objectron) throw new Error('Objectron is not in its file');
    const model = new Objectron({ locateFile: (file) => files.get(file) ?? `${folder}${file}` });
    const eye = new Eye(model);
    model.setOptions({
      modelName: 'Shoe',
      maxNumObjects: MOST,
      minDetectionConfidence: confidence,
      // Every picture is looked at afresh: nothing trails behind a phone that moves.
      staticImageMode: true,
      focalLength: [...USUAL],
      principalPoint: [0, 0],
    });
    await model.initialize();
    // The first look sets the model up on the graphics chip: made now, on nothing, the first shoe does not wait for it.
    await eye.forgetBoxes();
    return eye;
  }

  private found: Detected[] = [];
  private told: readonly [number, number] = USUAL;
  private cut: CanvasRenderingContext2D | null = null;
  private part: CanvasRenderingContext2D | null = null;
  private last: { picture: CanvasImageSource; lens: ShoeLens } | null = null;

  private readonly nothing = canvasOf(360, 480);

  private constructor(private readonly model: ObjectronSolution) {
    model.onResults((results) => {
      this.found = [...(results.objectDetections ?? [])];
    });
  }

  private shown = 0;
  private after: ReturnType<typeof setTimeout> | undefined;
  /** Set from when the boxes of the last look are being forgotten to the next look. */
  private forgotten: Promise<void> | null = null;

  /** The model takes the time itself, and stops for good at two pictures with the same one: a browser that guards against tracking may let its clock stand for 100 ms. */
  private async show(image: HTMLCanvasElement): Promise<void> {
    while (performance.now() <= this.shown) await new Promise((next) => { setTimeout(next, 4); });
    this.shown = performance.now();
    await this.model.send({ image });
  }

  /**
   * Show the model a picture of nothing, so that it carries no box over to the
   * next. It has an option for that, `staticImageMode`, which does nothing: it
   * names a part that is not in the model's graph (0.4.1675468480). A box
   * carried over wins over one found afresh, and one that had missed a shoe's
   * front stayed for thirteen looks. It takes as long as a look: it is done in
   * the pause after one.
   */
  private async forgetBoxes(): Promise<void> {
    this.nothing.fillStyle = '#808080';
    this.nothing.fillRect(0, 0, 360, 480);
    await this.show(this.nothing.canvas);
  }

  /** The shoes in a part of a picture, at most four. The picture is kept for `leg` until the next. */
  async look(picture: CanvasImageSource, lens: ShoeLens, cut: PictureRect): Promise<RawShoe[]> {
    clearTimeout(this.after);
    const forgotten = this.forgotten ?? (this.found.length ? this.forgetBoxes() : null);
    this.forgotten = null;
    await forgotten;
    this.last = { picture, lens };
    const focal: [number, number] = [(2 * lens.fx) / cut.width, (2 * lens.fy) / cut.height];
    if (focal.some((v, i) => Math.abs(v / this.told[i] - 1) > FAR_OFF)) {
      this.told = focal;
      this.model.setOptions({ focalLength: focal });
    }
    this.cut = resized(this.cut, cut.width, cut.height);
    this.cut.drawImage(picture, cut.x, cut.y, cut.width, cut.height, 0, 0, cut.width, cut.height);
    this.found = [];
    await this.show(this.cut.canvas);
    if (this.found.length) {
      this.after = setTimeout(() => {
        this.forgotten = this.forgetBoxes();
        // What goes wrong is said by the next look, which waits for this.
        this.forgotten.catch(() => undefined);
      }, SOON);
    }
    return this.found.map((one) => placeBox(one, lens, cut));
  }

  /** The leg over a shoe, in the picture last looked at. */
  leg(rect: PictureRect, size: readonly [number, number], shoe: ShoeInView, memory: LegMemory | null): LegMask {
    if (!this.last) throw new Error('no picture yet');
    const [w, h] = size;
    this.part = resized(this.part, w, h, true);
    this.part.drawImage(this.last.picture, rect.x, rect.y, rect.width, rect.height, 0, 0, w, h);
    return findLeg({ width: w, height: h, data: this.part.getImageData(0, 0, w, h).data }, rect, this.last.lens, shoe, memory);
  }

  reset(): void {
    clearTimeout(this.after);
    this.found = [];
    this.model.reset();
  }

  close(): void {
    clearTimeout(this.after);
    this.last = null;
    this.model.close().catch(() => undefined);
  }
}

function resized(context: CanvasRenderingContext2D | null, width: number, height: number, read = false): CanvasRenderingContext2D {
  if (!context) return canvasOf(width, height, read);
  const { canvas } = context;
  if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
  return context;
}
