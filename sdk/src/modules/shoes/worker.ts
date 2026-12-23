/**
 * The shoes' worker (`quar-shoes-worker.js`): Objectron and the leg finder
 * beside the page, so that the page draws on while they look. A classic
 * worker: Objectron comes as scripts.
 *
 * Objectron has a way of its own for workers, which in this version forgets
 * its graphics. Here it is let believe that it is on a page: what it asks of
 * one, a canvas and a script tag, is handed to it.
 */

import { Eye } from './eye';
import type { FromShoesWorker, ToShoesWorker } from './messages';

interface Scope {
  importScripts: ((address: string) => void) | undefined;
  window: unknown;
  document: unknown;
  onmessage: ((event: MessageEvent<ToShoesWorker>) => void) | null;
  postMessage(message: FromShoesWorker, transfer?: Transferable[]): void;
}
const scope = self as unknown as Scope;

const load = (scope.importScripts as (address: string) => void).bind(self);
const nothing = () => undefined;
const nobody = () => null;

/** A script tag, near enough: put on the page, it runs, and says so. */
function tag() {
  const on: Record<string, ((event?: unknown) => void) | undefined> = {};
  return {
    src: '',
    onload: null as null | (() => void),
    onerror: null as null | ((err: unknown) => void),
    setAttribute(name: string, value: string) {
      (this as unknown as Record<string, string>)[name] = value;
    },
    addEventListener: (name: string, callback: () => void) => {
      on[name] = callback;
    },
    run() {
      try {
        load(this.src);
      } catch (err) {
        on.error?.(err);
        this.onerror?.(err);
        return;
      }
      on.load?.();
      this.onload?.();
    },
  };
}

const page = {
  title: '',
  currentScript: null as unknown,
  addEventListener: nothing,
  removeEventListener: nothing,
  getElementById: nobody,
  querySelector: nobody,
  createElement: (kind: string) => (kind === 'canvas' ? Object.assign(new OffscreenCanvas(1, 1), { style: {} }) : tag()),
  body: {
    appendChild(one: ReturnType<typeof tag>) {
      page.currentScript = one;
      one.run();
    },
  },
};
scope.window = self;
scope.document = Object.assign(page, { head: page.body });

let eye: Eye | null = null;
let kept: ImageBitmap | null = null;

const words = (err: unknown): string => (err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err));

scope.onmessage = async ({ data }) => {
  if (data.type === 'reset') {
    eye?.reset();
    return;
  }
  if (data.type === 'open') {
    try {
      eye = await Eye.open({ folder: data.folder, files: new Map(data.files), confidence: data.confidence }, (address) => {
        load(address);
        // From here on nothing tells it from a page.
        scope.importScripts = undefined;
      });
      scope.postMessage({ type: 'opened' });
    } catch (err) {
      scope.postMessage({ type: 'failed', message: words(err) });
    }
    return;
  }
  const { id } = data;
  try {
    if (!eye) throw new Error('not opened');
    if (data.type === 'look') {
      const before = kept;
      kept = data.picture;
      const found = await eye.look(data.picture, data.lens, data.cut);
      before?.close();
      scope.postMessage({ type: 'answer', id, value: found.map(({ rotation, translation, scale }) => ({ rotation: Array.from(rotation), translation: Array.from(translation), scale: Array.from(scale) })) });
    } else {
      const mask = eye.leg(data.rect, data.size, data.shoe, data.memory);
      scope.postMessage({ type: 'answer', id, value: mask }, [mask.leg.buffer]);
    }
  } catch (err) {
    scope.postMessage({ type: 'refused', id, message: words(err) });
  }
};
