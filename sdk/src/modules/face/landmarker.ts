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

import { fileset, fromThePage, mediaPipeModule, type MediaPipeFiles, type ModelDelegate } from '../mediapipe';

export type { BytesProgress, MediaPipeFiles } from '../mediapipe';
export { fetchBytes, hasWasmSimd, hasWebGL2, lengthToRead } from '../mediapipe';

/** Where the model runs: on the graphics chip ('gpu') or the processor ('cpu'). */
export type FaceDelegate = ModelDelegate;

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
  /** The WebAssembly's bytes, where they were fetched already (MediaPipe fetches `files.wasm` itself otherwise). */
  wasm?: Uint8Array;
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

/** MediaPipe's face landmarker, made from the page's copy of MediaPipe. */
export const loadMediaPipe: LandmarkerFactory = async (options) => {
  const vision = await mediaPipeModule<VisionModule>(fromThePage(options.files.bundle));
  const files = fileset(options.files, options.wasm);
  try {
    const landmarker = await vision.FaceLandmarker.createFromOptions(
      { wasmLoaderPath: files.wasmLoaderPath, wasmBinaryPath: files.wasmBinaryPath },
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
  } finally {
    files.free();
  }
};
