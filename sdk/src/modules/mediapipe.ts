/**
 * What the optional modules (faces, hands) share of Google's MediaPipe:
 * where the page hosts it, what the browser needs to run it, and fetching
 * its WebAssembly and a model while saying how far they have come.
 *
 * Nothing of MediaPipe is bundled into a module: the page names its three
 * files (the module, the WebAssembly and its loader) and the model, and they
 * are fetched only when a module is made. The site hosts MediaPipe 0.10.35,
 * the last release that sends Google no metrics from the visitor's browser
 * (from 1.0.0 on it does, and asks the page for its visitors' consent).
 */

import { ARSessionError } from '../session/errors';
import { Callbacks } from './util';

/** Where the page hosts MediaPipe's runtime. */
export interface MediaPipeFiles {
  /** Its module, `vision_bundle.mjs` in MediaPipe's package (the site hosts it as `vision_bundle.js`). */
  bundle: string;
  /** The WebAssembly's loader, `vision_wasm_internal.js`. */
  loader: string;
  /** The WebAssembly, `vision_wasm_internal.wasm` (the build that needs WebAssembly's SIMD). */
  wasm: string;
  /**
   * The WebAssembly's size in bytes, for telling how far loading has come
   * (`loading`) where the server compresses it: the length a server gives
   * for a compressed file is the compressed one, and what the page reads
   * cannot be measured against it. 11,153,617 at 0.10.35.
   */
  wasmSize?: number;
}

/** Where a model runs: on the graphics chip ('gpu') or the processor ('cpu'). */
export type ModelDelegate = 'gpu' | 'cpu';

/**
 * How far MediaPipe's runtime and a model have come. They begin to load
 * when the session (or the hands) is made.
 */
export interface ModelLoading {
  /**
   * 'fetching': the runtime's WebAssembly and the model are on their way;
   * 'starting': both are here, and the model is being started;
   * 'ready': it looks at pictures;
   * 'failed': it cannot run here (`start()` says why).
   */
  stage: 'fetching' | 'starting' | 'ready' | 'failed';
  /** Bytes received so far, of the WebAssembly and the model together. */
  received: number;
  /**
   * How many bytes they come to, where that is known: given by the page
   * (`MediaPipeFiles.wasmSize`, `modelSize`), or said by a server that does
   * not compress them. Null otherwise.
   */
  total: number | null;
  /** How much of them has come, 0 to 1, where the total is known; null otherwise. 1 from 'starting' on. */
  share: number | null;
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
const modules = new Map<string, Promise<unknown>>();

/** MediaPipe's module (`vision_bundle.js`), from the page's address for it. */
export function mediaPipeModule<T>(address: string): Promise<T> {
  let loading = modules.get(address);
  if (!loading) {
    loading = import(/* webpackIgnore: true */ /* @vite-ignore */ address);
    modules.set(address, loading);
    // A failed import may be tried again (the visitor went offline for a moment).
    loading.catch(() => modules.delete(address));
  }
  return loading as Promise<T>;
}

/** An address the page gave, as the page means it (an import from a module would otherwise read it against the module's own address). */
export function fromThePage(address: string): string {
  return new URL(address, document.baseURI).href;
}

/**
 * MediaPipe's fileset for the page's copy of it. WebAssembly fetched already
 * (`wasm`) is handed over from memory, through a `blob:` address, since
 * MediaPipe takes it from whatever address it is given and would fetch it
 * again: call `free` once the task has been made.
 */
export function fileset(files: MediaPipeFiles, wasm?: Uint8Array): { wasmLoaderPath: string; wasmBinaryPath: string; free(): void } {
  const fetched = wasm ? URL.createObjectURL(new Blob([wasm as Uint8Array<ArrayBuffer>], { type: 'application/wasm' })) : null;
  return {
    wasmLoaderPath: fromThePage(files.loader),
    wasmBinaryPath: fetched ?? fromThePage(files.wasm),
    free: () => {
      if (fetched) URL.revokeObjectURL(fetched);
    },
  };
}

/** Told as the bytes of a file come in: how many so far, and of how many where that is known. */
export type BytesProgress = (received: number, total: number | null) => void;

/**
 * The length of what the page will read from `response`, where the server
 * says it: not where it compressed what it sent, since its length is then
 * the compressed one.
 */
export function lengthToRead(response: Response): number | null {
  const headers = response.headers;
  if (!headers || typeof headers.get !== 'function') return null;
  const encoding = headers.get('content-encoding');
  if (encoding && encoding.trim().toLowerCase() !== 'identity') return null;
  const length = Number(headers.get('content-length'));
  return Number.isFinite(length) && length > 0 ? length : null;
}

/**
 * Fetch a file's bytes, telling `progress` as they come. `what` names the
 * file in the message for people where it cannot be fetched; `size` is its
 * length where the page knows it (see `MediaPipeFiles.wasmSize`).
 */
export async function fetchBytes(
  address: string,
  what: string,
  { size, progress }: { size?: number; progress?: BytesProgress } = {}
): Promise<Uint8Array> {
  const failed = (err?: unknown) => new ARSessionError(`${what} could not be fetched. Check the connection and reload the page.`, err);
  let response: Response;
  try {
    response = await fetch(address);
  } catch (err) {
    throw failed(err);
  }
  if (!response.ok) throw new ARSessionError(`${what} could not be fetched (${response.status} for ${address}).`);
  const total = size && size > 0 ? size : lengthToRead(response);
  const reader = response.body && typeof response.body.getReader === 'function' ? response.body.getReader() : null;
  if (!reader) {
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (err) {
      throw failed(err);
    }
    progress?.(bytes.length, Math.max(total ?? 0, bytes.length));
    return bytes;
  }
  progress?.(0, total);
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (err) {
      throw failed(err);
    }
    if (chunk.done) break;
    chunks.push(chunk.value);
    received += chunk.value.length;
    // A total that was wrong is not let stand below what has come.
    progress?.(received, total === null ? null : Math.max(total, received));
  }
  if (chunks.length === 1) return chunks[0];
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

/** How a model is loaded (`ModelLoad`). */
export interface ModelLoadOptions<T> {
  /** What the model looks for, for messages to people: 'face' gives "the face model". */
  name: string;
  files: MediaPipeFiles;
  /** Where the page hosts the model. */
  model: string;
  /** Its size in bytes, where the page knows it (see `MediaPipeFiles.wasmSize`). */
  modelSize?: number;
  /** Where to run it: 'auto' (the graphics chip where the browser has WebGL 2, else the processor, and the processor if the graphics chip fails), 'gpu' or 'cpu'. */
  delegate: 'auto' | ModelDelegate;
  /** Make the model's task from its bytes (and the WebAssembly's, the first time). */
  make(bytes: { model: Uint8Array; wasm?: Uint8Array }, delegate: ModelDelegate): Promise<T>;
}

/**
 * MediaPipe's runtime and one model, fetched side by side and counted as
 * they come, then the model started on the graphics chip or the processor.
 * Whoever loads says when the model is in use (`settle`), so that a page told
 * 'ready' finds it there.
 */
export class ModelLoad<T> {
  private stageNow: ModelLoading['stage'] = 'fetching';
  /** Bytes of each file so far, and of how many where known. */
  private readonly bytes = {
    wasm: { received: 0, total: null as number | null },
    model: { received: 0, total: null as number | null },
  };
  private readonly listeners = new Callbacks<[ModelLoading]>();
  private modelBytes: Uint8Array | null = null;

  constructor(private readonly options: ModelLoadOptions<T>) {}

  /** "the face model", as a message to people names it. */
  get what(): string {
    return `the ${this.options.name} model`;
  }

  /**
   * Fetch the WebAssembly and the model, and start the model where it is to
   * run. The WebAssembly is fetched here, rather than by MediaPipe, so that
   * it can be counted; MediaPipe is then handed these bytes. Rejects with a
   * message for people.
   */
  async load(): Promise<T> {
    const name = this.options.name;
    if (!(await hasWasmSimd())) {
      throw new ARSessionError(`This browser cannot run ${this.what}: it needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later).`);
    }
    const { files } = this.options;
    const [model, wasm] = await Promise.all([
      fetchBytes(this.options.model, `The ${name} model`, { size: this.options.modelSize, progress: (received, total) => this.came('model', received, total) }),
      fetchBytes(files.wasm, `What runs ${this.what}`, { size: files.wasmSize, progress: (received, total) => this.came('wasm', received, total) }),
    ]);
    this.modelBytes = model;
    this.settle('starting');
    const asked = this.options.delegate;
    if (asked !== 'auto') return this.make(asked, wasm);
    if (hasWebGL2()) {
      try {
        return await this.make('gpu', wasm);
      } catch (err) {
        console.warn(`The ${name} model did not start on the graphics chip, so it runs on the processor.`, err);
      }
    }
    return this.make('cpu', wasm);
  }

  /**
   * Start the model again from the bytes fetched (on the processor, after
   * the graphics chip failed); the WebAssembly is fetched by MediaPipe, from
   * the browser's cache.
   */
  async make(delegate: ModelDelegate, wasm?: Uint8Array): Promise<T> {
    if (!this.modelBytes) throw new ARSessionError(`The ${this.options.name} model has not been fetched.`);
    try {
      return await this.options.make({ model: this.modelBytes, wasm }, delegate);
    } catch (err) {
      if (err instanceof ARSessionError) throw err;
      const message = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err);
      throw new ARSessionError(`The ${this.options.name} model did not start (${message}).`, err);
    }
  }

  private came(file: 'wasm' | 'model', received: number, total: number | null): void {
    this.bytes[file] = { received, total };
    if (this.listeners.size) this.listeners.callSafely(this.loading);
  }

  /** Where loading has got to: 'ready' once the model is in use, 'failed' when it cannot be. */
  settle(stage: ModelLoading['stage']): void {
    this.stageNow = stage;
    if (this.listeners.size) this.listeners.callSafely(this.loading);
  }

  /** How far the runtime and the model have come. */
  get loading(): ModelLoading {
    const { wasm, model } = this.bytes;
    const received = wasm.received + model.received;
    const stage = this.stageNow;
    if (stage === 'starting' || stage === 'ready') return { stage, received, total: received, share: 1 };
    const total = wasm.total !== null && model.total !== null ? wasm.total + model.total : null;
    return { stage, received, total, share: total ? Math.min(1, received / total) : null };
  }

  /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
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
