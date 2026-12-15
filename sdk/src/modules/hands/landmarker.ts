/**
 * Google's MediaPipe hand landmarker, loaded from wherever the page hosts
 * it (see `../mediapipe.ts`).
 */

import { fileset, fromThePage, mediaPipeModule, type MediaPipeFiles, type ModelDelegate } from '../mediapipe';
import type { HandModelPoint } from './geometry';

/** One of the model's guesses at which hand it is. */
export interface HandCategory {
  /** 'Left' or 'Right'. */
  categoryName: string;
  score: number;
}

/** What the model says of a frame, as MediaPipe gives it (as far as it is used). */
export interface HandModelResult {
  /** Each hand's 21 points: x and y across and down the picture (0 to 1), z its depth on x's scale. */
  landmarks: HandModelPoint[][];
  /** The same points in metres, about the hand's middle, in the camera's axes (x right, y down, z away). */
  worldLandmarks: HandModelPoint[][];
  /** Which hand each is, the likeliest first. */
  handedness: HandCategory[][];
}

/** A loaded hand landmarker. */
export interface HandLandmarker {
  readonly delegate: ModelDelegate;
  /** The hands in the picture; `timeMs` must grow from one call to the next. */
  detect(source: TexImageSource, timeMs: number): HandModelResult;
  close(): void;
}

/** How the landmarker is made. */
export interface HandLandmarkerOptions {
  files: MediaPipeFiles;
  /** The model's bytes. */
  model: Uint8Array;
  /** The WebAssembly's bytes, where they were fetched already (MediaPipe fetches `files.wasm` itself otherwise). */
  wasm?: Uint8Array;
  delegate: ModelDelegate;
  /** How many hands to follow at most. */
  hands: number;
}

/** What makes a hand landmarker: MediaPipe's (`loadHandLandmarker`), or a stand-in in tests. */
export type HandLandmarkerFactory = (options: HandLandmarkerOptions) => Promise<HandLandmarker>;

/** MediaPipe's module, as far as it is used here. */
interface VisionModule {
  HandLandmarker: {
    createFromOptions(
      fileset: { wasmLoaderPath: string; wasmBinaryPath: string },
      options: {
        baseOptions: { modelAssetBuffer: Uint8Array; delegate: 'CPU' | 'GPU' };
        runningMode: 'VIDEO';
        numHands: number;
      }
    ): Promise<{
      detectForVideo(source: TexImageSource, timestamp: number): HandModelResult;
      close(): void;
    }>;
  };
}

/** MediaPipe's hand landmarker, made from the page's copy of MediaPipe. */
export const loadHandLandmarker: HandLandmarkerFactory = async (options) => {
  const vision = await mediaPipeModule<VisionModule>(fromThePage(options.files.bundle));
  const files = fileset(options.files, options.wasm);
  try {
    const landmarker = await vision.HandLandmarker.createFromOptions(
      { wasmLoaderPath: files.wasmLoaderPath, wasmBinaryPath: files.wasmBinaryPath },
      {
        // A copy each time: the bytes are needed again if the graphics chip fails and the processor is tried.
        baseOptions: { modelAssetBuffer: options.model.slice(), delegate: options.delegate === 'gpu' ? 'GPU' : 'CPU' },
        runningMode: 'VIDEO',
        numHands: options.hands,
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
