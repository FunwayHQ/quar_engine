/**
 * The camera's own frames, read in the tracker's worker.
 *
 * Reading a frame on the page kept the page busy even with the tracker in a
 * worker: on a Galaxy A51 a frame took 41 ms to read through WebGL and 77 ms
 * through a canvas, and a page that busy is handed few sensor readings. The
 * page wraps the video's frame instead (`new VideoFrame(video)`, which copies
 * nothing) and hands it over; the worker copies out the camera's own planes
 * (`copyTo`) and makes the grey picture the tracker takes, at its size and the
 * way up the video shows it. Where the frame is YUV its luma is that grey,
 * where it is RGB the engine's own formula makes it.
 *
 * A frame can come in the camera's orientation with a note of how to turn it
 * (`rotation`, `flip`), and browsers have not always noted it. So which way up
 * a frame is read is not taken on trust: it is checked once per tracker
 * against a small picture of the video as the page shows it (`Thumbnails`,
 * `chooseTurn`), and the tracker is given no frame until that check has told.
 */

/** How a frame is turned to come the right way up: a turn clockwise, then a mirror left to right. */
export interface Turn {
  rotation: 0 | 90 | 180 | 270;
  flip: boolean;
}

/** A grey picture, row by row from the top. */
export interface Grey {
  grey: Uint8Array;
  width: number;
  height: number;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** As much of a `VideoFrame` as is read here. */
export interface FrameLike {
  readonly format: string | null;
  readonly codedWidth: number;
  readonly codedHeight: number;
  readonly visibleRect: Rect | null;
  readonly rotation?: number;
  readonly flip?: boolean;
  readonly colorSpace?: { fullRange?: boolean | null } | null;
  allocationSize(options?: { rect?: Rect }): number;
  copyTo(destination: Uint8Array, options?: { rect?: Rect }): Promise<ReadonlyArray<{ offset: number; stride: number }>>;
  close(): void;
}

/** The longer side of the picture a frame's turn is checked against. */
export const THUMBNAIL_SIDE = 96;
/**
 * How alike a frame, turned, and the page's picture of it have to be for the
 * turn to be told, and by how much more than any other turn. In tests the
 * right turn of a textured picture comes out at 0.85 to 0.95 (0.62 against a
 * picture made by skipping pixels, of a room of small dots), the wrong turns
 * and pictures of something else at 0.15 or less.
 */
export const TOLD_LIKENESS = 0.5;
export const TOLD_MARGIN = 0.25;

/** Formats whose first plane is the luma, eight bits a sample. */
const LUMA_FIRST = new Set(['I420', 'I420A', 'I422', 'I422A', 'I444', 'I444A', 'NV12']);
/** Packed formats: where red, green and blue are among a pixel's four bytes. */
const PACKED: Record<string, [number, number, number]> = {
  RGBA: [0, 1, 2],
  RGBX: [0, 1, 2],
  BGRA: [2, 1, 0],
  BGRX: [2, 1, 0],
};

/** The eight ways a frame can be turned, the plain one first. */
export const TURNS: Turn[] = ([0, 90, 180, 270] as const).flatMap((rotation) => [false, true].map((flip) => ({ rotation, flip })));

/** The turn a frame says it needs (none, where it says nothing). */
export function turnNoted(frame: Pick<FrameLike, 'rotation' | 'flip'>): Turn {
  const quarter = (((Math.round((frame.rotation ?? 0) / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  return { rotation: ([0, 90, 180, 270] as const)[quarter], flip: Boolean(frame.flip) };
}

export function sameTurn(a: Turn, b: Turn): boolean {
  return a.rotation === b.rotation && a.flip === b.flip;
}

/** Whether a turn sets the picture on its side (its width becomes its height). */
export function sideways(turn: Turn): boolean {
  return turn.rotation === 90 || turn.rotation === 270;
}

/** Studio-range luma (16 to 235) stretched to the full range the engine sees from colours. */
const FULL_RANGE = (() => {
  const table = new Uint8Array(256);
  for (let v = 0; v < 256; v += 1) table[v] = Math.max(0, Math.min(255, Math.round(((v - 16) * 255) / 219)));
  return table;
})();

/** Where each box of a picture `from` samples wide begins, for one `to` wide; each box is at least one sample. */
function boxes(from: number, to: number): Int32Array {
  const edges = new Int32Array(to + 1);
  for (let i = 0; i <= to; i += 1) edges[i] = Math.floor((i * from) / to);
  return edges;
}

/**
 * A plane of samples (`stride` bytes a row from `offset`), `width` x
 * `height`, made `toWidth` x `toHeight` by averaging each box of it. With
 * `rgb`, each pixel is four bytes and its grey is the engine's,
 * (77 r + 150 g + 29 b) / 256.
 */
export function shrinkGrey(
  data: Uint8Array,
  offset: number,
  stride: number,
  width: number,
  height: number,
  toWidth: number,
  toHeight: number,
  rgb: [number, number, number] | null = null
): Uint8Array {
  const out = new Uint8Array(toWidth * toHeight);
  const xs = boxes(width, toWidth);
  const ys = boxes(height, toHeight);
  const [r, g, b] = rgb ?? [0, 0, 0];
  for (let y = 0; y < toHeight; y += 1) {
    const y0 = ys[y];
    const y1 = Math.max(y0 + 1, ys[y + 1]);
    for (let x = 0; x < toWidth; x += 1) {
      const x0 = xs[x];
      const x1 = Math.max(x0 + 1, xs[x + 1]);
      let sum = 0;
      for (let yy = y0; yy < y1; yy += 1) {
        const row = offset + yy * stride;
        if (rgb) {
          for (let at = row + x0 * 4, end = row + x1 * 4; at < end; at += 4) {
            sum += (77 * data[at + r] + 150 * data[at + g] + 29 * data[at + b]) >> 8;
          }
        } else {
          for (let at = row + x0, end = row + x1; at < end; at += 1) sum += data[at];
        }
      }
      out[y * toWidth + x] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return out;
}

/** A grey picture turned clockwise by `turn.rotation`, then mirrored left to right if `turn.flip`. */
export function turned(picture: Grey, turn: Turn): Grey {
  const { grey, width, height } = picture;
  if (turn.rotation === 0 && !turn.flip) return picture;
  const across = sideways(turn) ? height : width;
  const down = sideways(turn) ? width : height;
  const out = new Uint8Array(grey.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let tx = x;
      let ty = y;
      if (turn.rotation === 90) {
        tx = height - 1 - y;
        ty = x;
      } else if (turn.rotation === 180) {
        tx = width - 1 - x;
        ty = height - 1 - y;
      } else if (turn.rotation === 270) {
        tx = y;
        ty = width - 1 - x;
      }
      if (turn.flip) tx = across - 1 - tx;
      out[ty * across + tx] = grey[y * width + x];
    }
  }
  return { grey: out, width: across, height: down };
}

/** Mean and spread of a grey picture. */
function spread(grey: Uint8Array): { mean: number; deviation: number } {
  let sum = 0;
  for (let i = 0; i < grey.length; i += 1) sum += grey[i];
  const mean = sum / grey.length;
  let squares = 0;
  for (let i = 0; i < grey.length; i += 1) squares += (grey[i] - mean) ** 2;
  return { mean, deviation: Math.sqrt(squares / grey.length) };
}

/** How alike two grey pictures of one size are: their correlation, from -1 to 1 (0 where either is flat). */
export function likeness(a: Uint8Array, b: Uint8Array): number {
  const sa = spread(a);
  const sb = spread(b);
  if (sa.deviation === 0 || sb.deviation === 0) return 0;
  let ab = 0;
  for (let i = 0; i < a.length; i += 1) ab += (a[i] - sa.mean) * (b[i] - sb.mean);
  return ab / (a.length * sa.deviation * sb.deviation);
}

/** A frame's visible picture, copied out of it, and how to read its grey. */
export interface FramePlanes {
  data: Uint8Array;
  offset: number;
  stride: number;
  width: number;
  height: number;
  /** For packed formats, where red, green and blue are; null for a luma plane. */
  rgb: [number, number, number] | null;
  /** For a luma plane, what the frame says of its range: true for full, false for studio (16 to 235), null where it does not say. */
  fullRange: boolean | null;
}

/**
 * Copy a frame's visible picture out of it, into `scratch` where that is
 * large enough. Throws for a format that is not read here. The frame is not
 * closed.
 */
export async function planesOf(frame: FrameLike, scratch: Uint8Array | null = null): Promise<FramePlanes> {
  const format = frame.format;
  const rgb = format ? PACKED[format] ?? null : null;
  if (!format || (!rgb && !LUMA_FIRST.has(format))) {
    throw new Error(`The camera's frames come as ${format ?? 'a format that cannot be read'}, which the worker does not read.`);
  }
  const visible = frame.visibleRect ?? { x: 0, y: 0, width: frame.codedWidth, height: frame.codedHeight };
  const rect = { x: visible.x, y: visible.y, width: visible.width, height: visible.height };
  const size = frame.allocationSize({ rect });
  const data = scratch && scratch.length >= size ? scratch : new Uint8Array(size);
  const fullRange = rgb ? true : frame.colorSpace?.fullRange ?? null;
  const layout = await frame.copyTo(data, { rect });
  return { data, offset: layout[0].offset, stride: layout[0].stride, width: rect.width, height: rect.height, rgb, fullRange };
}

/** The grey of a frame's planes at `width` x `height`, in the planes' own orientation; luma as it is, unstretched. */
function rawGrey(planes: FramePlanes, width: number, height: number): Grey {
  return { grey: shrinkGrey(planes.data, planes.offset, planes.stride, planes.width, planes.height, width, height, planes.rgb), width, height };
}

/**
 * The picture the tracker is given: `width` x `height` the right way up,
 * from a frame's planes and the turn it needs; studio-range luma is
 * stretched to the full range.
 */
export function pictureFor(planes: FramePlanes, turn: Turn, width: number, height: number, studio: boolean): Grey {
  const upright = turned(sideways(turn) ? rawGrey(planes, height, width) : rawGrey(planes, width, height), turn);
  if (studio) for (let i = 0; i < upright.grey.length; i += 1) upright.grey[i] = FULL_RANGE[upright.grey[i]];
  return upright;
}

/** RGBA with every pixel grey, as the engine's `process_frame_at` takes it, into `into` where that is the right size. */
export function greyToRgba(picture: Grey, into: Uint8Array | null = null): Uint8Array {
  const { grey } = picture;
  const rgba = into && into.length === grey.length * 4 ? into : new Uint8Array(grey.length * 4);
  for (let i = 0, j = 0; i < grey.length; i += 1, j += 4) {
    const v = grey[i];
    rgba[j] = v;
    rgba[j + 1] = v;
    rgba[j + 2] = v;
    rgba[j + 3] = 255;
  }
  return rgba;
}

/** What the check of a frame against the page's picture of it found. */
export interface TurnFound {
  /** The turn that makes the frame look like the page's picture, if one does clearly; else null. */
  turn: Turn | null;
  /** How alike the frame, so turned, and the page's picture are; and the runner-up. */
  likeness: number;
  next: number;
  /** For a luma plane: whether it is in studio range (16 to 235), from what the frame says or else from the page's picture. */
  studio: boolean;
}

/**
 * Which way the frame's planes have to be turned to look like `thumbnail`
 * (the video as the page shows it, grey). Of the eight turns, those that
 * give the thumbnail's shape are tried; one is told if it is alike
 * (`TOLD_LIKENESS`) and clearly more alike than any other (`TOLD_MARGIN`).
 */
export function chooseTurn(planes: FramePlanes, page: Grey): TurnFound {
  // Compared at half the size of the page's picture, both averaged: a
  // browser's plain scaling skips pixels, and what it skipped differs
  // from the average.
  const half = Math.max(page.width, page.height) >= 32;
  const thumbnail: Grey = half
    ? (() => {
        const width = Math.floor(page.width / 2);
        const height = Math.floor(page.height / 2);
        return { grey: shrinkGrey(page.grey, 0, page.width, width * 2, height * 2, width, height), width, height };
      })()
    : page;
  const tall = thumbnail.height > thumbnail.width;
  const flat = thumbnail.height < thumbnail.width;
  // The frame made small once each way round; each turn then only moves its pixels.
  let upright: Grey | null = null;
  let onSide: Grey | null = null;
  const tried: Array<{ turn: Turn; likeness: number; picture: Grey }> = [];
  for (const turn of TURNS) {
    const across = sideways(turn) ? planes.height : planes.width;
    const down = sideways(turn) ? planes.width : planes.height;
    if ((tall && across > down) || (flat && across < down)) continue;
    let small: Grey;
    if (sideways(turn)) small = onSide ??= rawGrey(planes, thumbnail.height, thumbnail.width);
    else small = upright ??= rawGrey(planes, thumbnail.width, thumbnail.height);
    const picture = turned(small, turn);
    tried.push({ turn, likeness: likeness(picture.grey, thumbnail.grey), picture });
  }
  tried.sort((a, b) => b.likeness - a.likeness);
  const [best, runnerUp] = tried;
  const next = runnerUp ? runnerUp.likeness : -1;
  const told = Boolean(best) && best.likeness >= TOLD_LIKENESS && best.likeness - next >= TOLD_MARGIN;

  // Studio or full range, where the frame does not say: the page's picture
  // is the browser's own reading of the same frame, so its contrast against
  // the luma's tells (255 / 219 = 1.16 for studio range, 1 for full).
  let studio = false;
  if (!planes.rgb) {
    if (planes.fullRange !== null) studio = !planes.fullRange;
    else if (told) studio = spread(thumbnail.grey).deviation / Math.max(1e-6, spread(best.picture.grey).deviation) > (1 + 255 / 219) / 2;
    else studio = true;
  }
  return { turn: told ? best.turn : null, likeness: best ? best.likeness : 0, next, studio };
}

/**
 * Small grey pictures of the video as the page shows it, the way up the
 * browser draws it, for `chooseTurn`.
 */
export class Thumbnails {
  readonly width: number;
  readonly height: number;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly video: HTMLVideoElement, side = THUMBNAIL_SIDE) {
    const k = side / Math.max(1, video.videoWidth, video.videoHeight);
    this.width = Math.max(8, Math.round(video.videoWidth * k));
    this.height = Math.max(8, Math.round(video.videoHeight * k));
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas');
    // Made small smoothly, as the worker averages: a plain scaling skips
    // most of the picture's pixels.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    this.ctx = ctx;
  }

  /** The video's present frame, grey by the engine's formula. */
  take(): Grey {
    const { width, height, ctx } = this;
    ctx.drawImage(this.video, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const grey = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < grey.length; i += 1, j += 4) grey[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
    return { grey, width, height };
  }
}
