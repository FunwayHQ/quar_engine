/**
 * Google's Objectron, which finds shoes in a picture and the box round each:
 * where it is, how it is turned and its proportions. It is one of MediaPipe's
 * first web packages (`@mediapipe/objectron`, Apache 2.0) and runs on the
 * graphics chip; the page hosts its files. Nothing it holds sends anything
 * anywhere.
 *
 * It learnt from films of shoes worn and unworn: it finds sneakers, boots
 * and most closed shoes, often slides and flip-flops, seldom fluffy slippers,
 * and no bare feet.
 */

import { ARSessionError } from '../../session/errors';
import { fetchBytes, fromThePage, hasWasmSimd, hasWebGL2, type ModelLoading } from '../mediapipe';
import { Callbacks } from '../util';
import { Eye, type RawShoe, type ShoeLens } from './eye';
import type { LegMask, LegMemory, PictureRect, ShoeInView } from './leg';
import type { FromShoesWorker, ToShoesWorker } from './messages';
import type { ObjectronFiles } from './types';

export type { RawShoe, ShoeLens } from './eye';

/** What finds shoes. */
export interface ShoeDetector {
  /** Whether it works beside the page (in a worker), so that looking holds nothing up. */
  readonly aside: boolean;
  /** The shoes in a part of a picture, at most four: a shoe may be among them twice. */
  look(picture: HTMLCanvasElement, lens: ShoeLens, cut: PictureRect): Promise<RawShoe[]>;
  /** The leg over a shoe in the picture last looked at: a part of it, looked at in the size given. */
  leg(rect: PictureRect, size: readonly [number, number], shoe: ShoeInView, memory: LegMemory | null): Promise<LegMask>;
  /** Forget what was followed from picture to picture. */
  reset(): void;
  close(): void;
}

export interface ShoeDetectorOptions {
  /** The folder's address, ending in a slash. */
  folder: string;
  /** The large files, fetched already, by name. */
  bytes: ReadonlyMap<string, Uint8Array>;
  confidence: number;
  /** The worker's script (`quar-shoes-worker.js`), or what makes the worker; without it the page itself looks. */
  worker?: string | URL | (() => Worker) | null;
}

export type ShoeDetectorFactory = (options: ShoeDetectorOptions) => Promise<ShoeDetector>;

/** The files worth counting while they load, with their sizes in version 0.4.1675468480. */
export const OBJECTRON_FILES: ReadonlyArray<readonly [name: string, size: number, type: string]> = [
  ['objectron_solution_simd_wasm_bin.wasm', 6_518_115, 'application/wasm'],
  ['objectron_solution_packed_assets.data', 9_987_912, 'application/octet-stream'],
  ['object_detection_3d_sneakers.tflite', 5_222_064, 'application/octet-stream'],
];

/** The worker has this long to start the model, in milliseconds; then the page does. */
const OPENS_WITHIN_MS = 25_000;

const scripts = new Map<string, Promise<void>>();

/** The package is a script that puts `Objectron` on the window, not a module. */
function script(address: string): Promise<void> {
  let loading = scripts.get(address);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const element = document.createElement('script');
      element.src = address;
      element.onload = () => resolve();
      element.onerror = () => {
        element.remove();
        scripts.delete(address);
        reject(new ARSessionError('What finds shoes could not be fetched. Check the connection and reload the page.'));
      };
      document.head.append(element);
    });
    scripts.set(address, loading);
  }
  return loading;
}

/** Objectron in a worker. */
class EyeAside implements ShoeDetector {
  static open(make: string | URL | (() => Worker), files: Array<[string, string]>, folder: string, confidence: number): Promise<EyeAside> {
    return new Promise((resolve, reject) => {
      const worker = typeof make === 'function' ? make() : new Worker(make);
      const give = (message: string) => {
        clearTimeout(timer);
        worker.terminate();
        reject(new Error(message));
      };
      const timer = setTimeout(() => give('it took too long'), OPENS_WITHIN_MS);
      worker.onerror = (event) => {
        event.preventDefault?.();
        give(event.message || 'the worker did not start');
      };
      worker.onmessage = ({ data }: MessageEvent<FromShoesWorker>) => {
        if (data.type === 'failed') give(data.message);
        else if (data.type === 'opened') {
          clearTimeout(timer);
          resolve(new EyeAside(worker));
        }
      };
      worker.postMessage({ type: 'open', folder, files, confidence } satisfies ToShoesWorker);
    });
  }

  readonly aside = true;
  private next = 0;
  private readonly asked = new Map<number, { resolve(value: unknown): void; reject(err: Error): void }>();

  private constructor(private readonly worker: Worker) {
    worker.onmessage = ({ data }: MessageEvent<FromShoesWorker>) => {
      if (data.type !== 'answer' && data.type !== 'refused') return;
      const one = this.asked.get(data.id);
      this.asked.delete(data.id);
      if (data.type === 'answer') one?.resolve(data.value);
      else one?.reject(new Error(data.message));
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      this.refuseAll(event.message || 'the worker stopped');
    };
  }

  private refuseAll(message: string): void {
    for (const one of this.asked.values()) one.reject(new Error(message));
    this.asked.clear();
  }

  private ask<T>(say: (id: number) => [ToShoesWorker, Transferable[]?]): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.next;
      this.next += 1;
      this.asked.set(id, { resolve: resolve as (value: unknown) => void, reject });
      const [message, transfer] = say(id);
      this.worker.postMessage(message, transfer ?? []);
    });
  }

  async look(canvas: HTMLCanvasElement, lens: ShoeLens, cut: PictureRect): Promise<RawShoe[]> {
    const picture = await createImageBitmap(canvas);
    return this.ask<RawShoe[]>((id) => [{ type: 'look', id, picture, lens, cut }, [picture]]);
  }

  leg(rect: PictureRect, size: readonly [number, number], shoe: ShoeInView, memory: LegMemory | null): Promise<LegMask> {
    return this.ask<LegMask>((id) => [{ type: 'leg', id, rect, size, shoe, memory }]);
  }

  reset(): void {
    this.worker.postMessage({ type: 'reset' } satisfies ToShoesWorker);
  }

  close(): void {
    this.worker.terminate();
    this.refuseAll('closed');
  }
}

/** Objectron, started: in the worker where there is one and it can, else in the page. */
export const loadObjectron: ShoeDetectorFactory = async ({ folder, bytes, confidence, worker }) => {
  // The files fetched already are handed over from memory.
  const files = [...bytes].map(([name, data]): [string, string] => {
    const type = OBJECTRON_FILES.find(([file]) => file === name)?.[2] ?? 'application/octet-stream';
    return [name, URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type }))];
  });
  try {
    if (worker && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
      try {
        return await EyeAside.open(worker, files, folder, confidence);
      } catch (err) {
        console.warn('QUAR: the shoe model runs in the page, not in a worker:', err);
      }
    }
    const eye = await Eye.open({ folder, files: new Map(files), confidence }, script);
    return {
      aside: false,
      look: (picture, lens, cut) => eye.look(picture, lens, cut),
      leg: async (rect, size, shoe, memory) => eye.leg(rect, size, shoe, memory),
      reset: () => eye.reset(),
      close: () => eye.close(),
    };
  } finally {
    for (const [, address] of files) URL.revokeObjectURL(address);
  }
};

/** Objectron's files on their way, counted, then the detector started: how the other modules' `ModelLoad` does it, for these files. */
export class ShoeLoad {
  private stage: ModelLoading['stage'] = 'fetching';
  private readonly received = OBJECTRON_FILES.map(() => 0);
  private readonly listeners = new Callbacks<[ModelLoading]>();

  constructor(private readonly options: { files: ObjectronFiles; confidence: number; worker: ShoeDetectorOptions['worker']; make: ShoeDetectorFactory }) {}

  async load(): Promise<ShoeDetector> {
    if (!(await hasWasmSimd()) || !hasWebGL2()) {
      throw new ARSessionError('This browser cannot run the shoe model: it needs WebAssembly with SIMD and WebGL 2 (Safari 16.4 or later, Chrome 91 or later).');
    }
    const folder = fromThePage(this.options.files.folder).replace(/\/?$/, '/');
    const fetched = await Promise.all(OBJECTRON_FILES.map(([name, size], i) => fetchBytes(`${folder}${name}`, 'The shoe model', {
      size,
      progress: (received) => {
        this.received[i] = received;
        this.tell();
      },
    })));
    this.settle('starting');
    try {
      return await this.options.make({ folder, bytes: new Map(OBJECTRON_FILES.map(([name], i) => [name, fetched[i]])), confidence: this.options.confidence, worker: this.options.worker });
    } catch (err) {
      if (err instanceof ARSessionError) throw err;
      const message = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err);
      throw new ARSessionError(`The shoe model did not start (${message}).`, err);
    }
  }

  settle(stage: ModelLoading['stage']): void {
    this.stage = stage;
    this.tell();
  }

  private tell(): void {
    if (this.listeners.size) this.listeners.callSafely(this.loading);
  }

  get loading(): ModelLoading {
    const received = this.received.reduce((sum, n) => sum + n, 0);
    const { stage } = this;
    if (stage === 'starting' || stage === 'ready') return { stage, received, total: received, share: 1 };
    const total = Math.max(received, OBJECTRON_FILES.reduce((sum, [, size]) => sum + size, 0));
    return { stage, received, total, share: received / total };
  }

  onLoading(callback: (loading: ModelLoading) => void): () => void {
    const stop = this.listeners.add(callback);
    try {
      callback(this.loading);
    } catch (err) {
      console.error(err);
    }
    return stop;
  }
}
