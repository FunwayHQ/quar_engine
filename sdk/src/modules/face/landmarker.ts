/**
 * Google's MediaPipe face landmarker, loaded from wherever the page hosts it.
 *
 * Nothing of MediaPipe is bundled into the face module: the page names its
 * three files (the module, the WebAssembly and its loader) and the model,
 * and they are fetched only when a face session is made. The site hosts
 * MediaPipe 0.10.35, the last release that sends Google no metrics from the
 * visitor's browser (from 1.0.0 on it does, and asks the page for its
 * visitors' consent).
 */

import { ARSessionError } from '../../session/errors';

/** Where the page hosts MediaPipe's runtime. */
export interface MediaPipeFiles {
  /** Its module, `vision_bundle.mjs` in MediaPipe's package (the site hosts it as `vision_bundle.js`). */
  bundle: string;
  /** The WebAssembly's loader, `vision_wasm_internal.js`. */
  loader: string;
  /** The WebAssembly, `vision_wasm_internal.wasm` (the build that needs WebAssembly's SIMD). */
  wasm: string;
}

/** Where the model runs: on the graphics chip ('gpu') or the processor ('cpu'). */
export type FaceDelegate = 'gpu' | 'cpu';

/** A point of the picture as the model gives it: x and y across and down the frame, 0 to 1; z its depth, on x's scale. */
export interface ModelPoint {
  x: number;
  y: number;
  z: number;
}

/** What the model says of a frame, as MediaPipe gives it (as far as it is used). */
export interface ModelResult {
  faceLandmarks: ModelPoint[][];
  faceBlendshapes?: Array<{ categories: Array<{ categoryName: string; score: number }> }>;
  facialTransformationMatrixes?: Array<{ data: ArrayLike<number> }>;
}

/** A loaded face landmarker. */
export interface Landmarker {
  readonly delegate: FaceDelegate;
  /** The faces in the video's frame as it is now; `timeMs` must grow from one call to the next. */
  detect(source: TexImageSource, timeMs: number): ModelResult;
  close(): void;
}

/** How the landmarker is made. */
export interface LandmarkerOptions {
  files: MediaPipeFiles;
  /** The model's bytes. */
  model: Uint8Array;
  delegate: FaceDelegate;
  /** How many faces to follow at most. */
  faces: number;
  /** Whether to work out the expressions' weights. */
  expressions: boolean;
}

/** What makes a landmarker: MediaPipe's (`loadMediaPipe`), or a stand-in in tests. */
export type LandmarkerFactory = (options: LandmarkerOptions) => Promise<Landmarker>;

/** MediaPipe's module, as far as it is used here. */
interface VisionModule {
  FaceLandmarker: {
    createFromOptions(
      fileset: { wasmLoaderPath: string; wasmBinaryPath: string },
      options: {
        baseOptions: { modelAssetBuffer: Uint8Array; delegate: 'CPU' | 'GPU' };
        runningMode: 'VIDEO';
        numFaces: number;
        outputFaceBlendshapes: boolean;
        outputFacialTransformationMatrixes: boolean;
      }
    ): Promise<{
      detectForVideo(source: TexImageSource, timestamp: number): ModelResult;
      close(): void;
    }>;
  };
}

/** The smallest module that uses SIMD, as MediaPipe's own check has it. */
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/** Whether this browser's WebAssembly has SIMD, which MediaPipe's runtime as hosted needs (Safari from 16.4, Chrome from 91). */
export async function hasWasmSimd(): Promise<boolean> {
  if (typeof WebAssembly === 'undefined') return false;
  try {
    await WebAssembly.instantiate(SIMD_PROBE);
    return true;
  } catch {
    return false;
  }
}

/** Whether this browser draws with WebGL 2, which MediaPipe's graphics-chip path needs. */
export function hasWebGL2(): boolean {
  try {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** MediaPipe's module, imported once per address. */
const modules = new Map<string, Promise<VisionModule>>();

function visionModule(address: string): Promise<VisionModule> {
  let loading = modules.get(address);
  if (!loading) {
    loading = import(/* webpackIgnore: true */ /* @vite-ignore */ address) as Promise<VisionModule>;
    modules.set(address, loading);
    // A failed import may be tried again (the visitor went offline for a moment).
    loading.catch(() => modules.delete(address));
  }
  return loading;
}

/** Fetch the model's bytes. */
export async function fetchModel(address: string): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(address);
  } catch (err) {
    throw new ARSessionError('The face model could not be fetched. Check the connection and reload the page.', err);
  }
  if (!response.ok) throw new ARSessionError(`The face model could not be fetched (${response.status} for ${address}).`);
  return new Uint8Array(await response.arrayBuffer());
}

/** An address the page gave, as the page means it (an import from this module would otherwise read it against the module's own address). */
function fromThePage(address: string): string {
  return new URL(address, document.baseURI).href;
}

/** MediaPipe's face landmarker, made from the page's copy of MediaPipe. */
export const loadMediaPipe: LandmarkerFactory = async (options) => {
  const vision = await visionModule(fromThePage(options.files.bundle));
  const landmarker = await vision.FaceLandmarker.createFromOptions(
    { wasmLoaderPath: fromThePage(options.files.loader), wasmBinaryPath: fromThePage(options.files.wasm) },
    {
      // A copy each time: the bytes are needed again if the graphics chip fails and the processor is tried.
      baseOptions: { modelAssetBuffer: options.model.slice(), delegate: options.delegate === 'gpu' ? 'GPU' : 'CPU' },
      runningMode: 'VIDEO',
      numFaces: options.faces,
      outputFaceBlendshapes: options.expressions,
      outputFacialTransformationMatrixes: true,
    }
  );
  return {
    delegate: options.delegate,
    detect: (source, timeMs) => landmarker.detectForVideo(source, timeMs),
    close: () => landmarker.close(),
  };
};
