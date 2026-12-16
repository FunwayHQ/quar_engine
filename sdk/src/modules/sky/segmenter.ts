/**
 * The sky model, run by Google's MediaPipe image segmenter, loaded from
 * wherever the page hosts it (see `../mediapipe.ts`).
 *
 * The model is 8th Wall's (MIT): a picture 144 pixels wide and 256 high in,
 * twenty classes out, the sky first. It is a network of convolutions only,
 * so the same network looks at a picture 256 wide and 144 high once the
 * sizes written into the file are swapped (`landscapeModel`): every
 * picture-sized tensor's height and width, and the four sizes its resizes go
 * to. That copy is made in memory from the bytes fetched, for upright
 * pictures wider than they are high.
 */

import { fileset, fromThePage, mediaPipeModule, type MediaPipeFiles, type ModelDelegate } from '../mediapipe';

/** What one look gives: how likely each pixel is sky, and the class of each, row by row from the top. */
export interface SkySegmentation {
  sky: Float32Array;
  classes: Uint8Array | null;
  width: number;
  height: number;
}

/** A loaded sky model. */
export interface SkySegmenter {
  readonly delegate: ModelDelegate;
  /** The picture it looks at: width and height. */
  readonly size: readonly [number, number];
  /** Look at a picture of the model's size; `timeMs` must grow from one call to the next. */
  segment(source: TexImageSource, timeMs: number): SkySegmentation;
  close(): void;
}

/** How a segmenter is made. */
export interface SkySegmenterOptions {
  files: MediaPipeFiles;
  /** The model's bytes (portrait, or laid out for landscape). */
  model: Uint8Array;
  /** The WebAssembly's bytes, where they were fetched already (MediaPipe fetches `files.wasm` itself otherwise). */
  wasm?: Uint8Array;
  delegate: ModelDelegate;
}

/** What makes a segmenter: MediaPipe's (`loadSkySegmenter`), or a stand-in in tests. */
export type SkySegmenterFactory = (options: SkySegmenterOptions) => Promise<SkySegmenter>;

/** A mask as MediaPipe gives it (as far as it is used here). */
interface MPMaskLike {
  readonly width: number;
  readonly height: number;
  getAsFloat32Array(): Float32Array;
  getAsUint8Array(): Uint8Array;
}

/** MediaPipe's module, as far as it is used here. */
interface VisionModule {
  ImageSegmenter: {
    createFromOptions(
      fileset: { wasmLoaderPath: string; wasmBinaryPath: string },
      options: {
        baseOptions: { modelAssetBuffer: Uint8Array; delegate: 'CPU' | 'GPU' };
        runningMode: 'VIDEO';
        outputConfidenceMasks: boolean;
        outputCategoryMask: boolean;
      }
    ): Promise<{
      segmentForVideo(source: TexImageSource, timestamp: number, callback: (result: { confidenceMasks?: MPMaskLike[]; categoryMask?: MPMaskLike }) => void): void;
      close(): void;
    }>;
  };
}

/** MediaPipe's image segmenter with the sky model, made from the page's copy of MediaPipe. */
export const loadSkySegmenter: SkySegmenterFactory = async (options) => {
  const size = modelPictureSize(options.model);
  const vision = await mediaPipeModule<VisionModule>(fromThePage(options.files.bundle));
  const files = fileset(options.files, options.wasm);
  try {
    const segmenter = await vision.ImageSegmenter.createFromOptions(
      { wasmLoaderPath: files.wasmLoaderPath, wasmBinaryPath: files.wasmBinaryPath },
      {
        // A copy each time: the bytes are needed again if the graphics chip fails and the processor is tried.
        baseOptions: { modelAssetBuffer: options.model.slice(), delegate: options.delegate === 'gpu' ? 'GPU' : 'CPU' },
        runningMode: 'VIDEO',
        outputConfidenceMasks: true,
        outputCategoryMask: true,
      }
    );
    return {
      delegate: options.delegate,
      size,
      segment(source, timeMs) {
        const got: SkySegmentation[] = [];
        // The masks are MediaPipe's only while the callback runs (it is
        // called before segmentForVideo returns): the sky and the classes
        // are copied out of it, and the other nineteen masks never read.
        segmenter.segmentForVideo(source, timeMs, (result) => {
          const sky = result.confidenceMasks?.[0];
          if (!sky) return;
          const category = result.categoryMask;
          got.push({
            sky: sky.getAsFloat32Array().slice(),
            classes: category ? category.getAsUint8Array().slice() : null,
            width: sky.width,
            height: sky.height,
          });
        });
        const out = got[0];
        if (!out) throw new Error('The sky model gave no mask.');
        return out;
      },
      close: () => segmenter.close(),
    };
  } finally {
    files.free();
  }
};

// ------------------------------------------------------- the model's file

/** A reader of a TFLite model's flatbuffer, as far as it is needed here. */
function reader(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);
  const i32 = (at: number) => view.getInt32(at, true);
  const u16 = (at: number) => view.getUint16(at, true);
  const deref = (at: number) => at + u32(at);
  const table = (at: number) => {
    const vt = at - i32(at);
    const size = u16(vt);
    return (id: number) => {
      const slot = 4 + 2 * id;
      if (slot >= size) return 0;
      const off = u16(vt + slot);
      return off ? at + off : 0;
    };
  };
  const vector = (field: number) => {
    if (!field) return [] as number[];
    const start = deref(field);
    return Array.from({ length: u32(start) }, (_, k) => start + 4 + 4 * k);
  };
  return { view, u32, i32, deref, table, vector };
}

/** The model's tensors and operators: where each tensor's shape is, its buffer's data, and each operator's code and inputs. */
function anatomy(bytes: Uint8Array) {
  if (bytes.length < 8 || String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) !== 'TFL3') throw new Error('Not a TensorFlow Lite model.');
  const r = reader(bytes);
  const root = r.table(r.u32(0));
  // The operator codes: the old one-byte code, or the newer 32-bit one.
  const codes = r.vector(root(1)).map((at) => {
    const t = r.table(r.deref(at));
    const old = t(0) ? bytes[t(0)] : 0;
    return t(3) ? r.i32(t(3)) : old;
  });
  const data = r.vector(root(4)).map((at) => {
    const t = r.table(r.deref(at));
    if (!t(0)) return null;
    const start = r.deref(t(0));
    return { at: start + 4, length: r.u32(start) };
  });
  const subgraph = r.table(r.deref(r.vector(root(2))[0]));
  const tensors = r.vector(subgraph(0)).map((at) => {
    const t = r.table(r.deref(at));
    return { shape: t(0) ? r.deref(t(0)) : 0, signature: t(7) ? r.deref(t(7)) : 0, buffer: t(2) ? r.u32(t(2)) : 0 };
  });
  const ints = (field: number) => (field ? r.vector(field).map((at) => r.i32(at)) : []);
  const ops = r.vector(subgraph(3)).map((at) => {
    const t = r.table(r.deref(at));
    return { code: codes[t(0) ? r.u32(t(0)) : 0], inputs: ints(t(1)) };
  });
  const inputs = ints(subgraph(1));
  return { r, data, tensors, ops, inputs };
}

/** TFLite's code for a bilinear resize. */
const RESIZE_BILINEAR = 23;

/** A tensor's shape, from where its vector is. */
function shapeAt(r: ReturnType<typeof reader>, at: number): number[] {
  if (!at) return [];
  return Array.from({ length: r.u32(at) }, (_, k) => r.i32(at + 4 + 4 * k));
}

/** The picture a model looks at: its width and height, from its input's shape [1, height, width, 3]. */
export function modelPictureSize(bytes: Uint8Array): [number, number] {
  const { r, tensors, inputs } = anatomy(bytes);
  const shape = shapeAt(r, tensors[inputs[0]]?.shape ?? 0);
  if (shape.length !== 4 || shape[0] !== 1 || shape[3] !== 3) throw new Error(`The sky model takes a tensor of shape [${shape.join(', ')}], not one picture.`);
  return [shape[2], shape[1]];
}

/**
 * The model laid out for pictures as wide as it was high, and as high as it
 * was wide: a copy of `bytes` in which every picture-sized tensor [1, H, W,
 * C] (one not held in the file: the weights are left alone) is [1, W, H,
 * C], and each bilinear resize goes to the swapped size. The convolutions
 * are the same, so the network looks at an upright landscape picture as it
 * looks at an upright portrait one. Refuses a model it would break: one with
 * an operator that depends on the picture's shape otherwise (a reshape), or
 * a resize to a size that is not a constant.
 */
export function landscapeModel(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice();
  const { r, data, tensors, ops } = anatomy(out);
  const constant = (buffer: number) => buffer > 0 && (data[buffer]?.length ?? 0) > 0;
  // A reshape (22) or a strided slice (45) would need its own constants changed.
  for (const op of ops) {
    if (op.code === 22 || op.code === 45) throw new Error('The sky model reshapes its pictures: it cannot be laid out for landscape.');
  }
  const swapped = new Set<number>();
  for (const tensor of tensors) {
    if (constant(tensor.buffer)) continue;
    for (const at of [tensor.shape, tensor.signature]) {
      if (!at || swapped.has(at) || r.u32(at) !== 4) continue;
      const height = r.i32(at + 8);
      const width = r.i32(at + 12);
      if (r.i32(at + 4) !== 1 || height === width) continue;
      r.view.setInt32(at + 8, width, true);
      r.view.setInt32(at + 12, height, true);
      swapped.add(at);
    }
  }
  for (const op of ops) {
    if (op.code !== RESIZE_BILINEAR) continue;
    const sizes = data[tensors[op.inputs[1]]?.buffer ?? 0];
    if (!sizes || sizes.length !== 8) throw new Error('The sky model resizes to a size it works out: it cannot be laid out for landscape.');
    const height = r.i32(sizes.at);
    const width = r.i32(sizes.at + 4);
    r.view.setInt32(sizes.at, width, true);
    r.view.setInt32(sizes.at + 4, height, true);
  }
  return out;
}
