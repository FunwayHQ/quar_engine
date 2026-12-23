/**
 * The React layer's store: one session per canvas, made once however often
 * React mounts it, started from a tap with nothing awaited first, followed
 * whoever starts it, and let go when the canvas goes.
 */

import type { ARFrame } from '../../session/types';

interface FakeSession {
  running: boolean;
  start: jest.Mock;
  end: jest.Mock;
  beforeDraw: jest.Mock;
  afterDraw: jest.Mock;
  frames: Array<(frame: ARFrame) => void>;
  ends: Array<() => void>;
  errors: Array<(err: unknown) => void>;
  onFrame(cb: (frame: ARFrame) => void): () => void;
  onEnd(cb: () => void): () => void;
  onError(cb: (err: unknown) => void): () => void;
  onReset(cb: () => void): () => void;
}

const made: Array<{ options: Record<string, unknown>; session: FakeSession }> = [];

function fakeSession(): FakeSession {
  const session: FakeSession = {
    running: false,
    frames: [],
    ends: [],
    errors: [],
    start: jest.fn(async () => {
      session.running = true;
    }),
    end: jest.fn(async () => {
      session.running = false;
    }),
    beforeDraw: jest.fn((_time: number, _frame: unknown) => {
      for (const cb of session.frames) cb({} as ARFrame);
      return true;
    }),
    afterDraw: jest.fn(),
    onFrame(cb) {
      session.frames.push(cb);
      return () => session.frames.splice(session.frames.indexOf(cb), 1);
    },
    onEnd(cb) {
      session.ends.push(cb);
      return () => undefined;
    },
    onError(cb) {
      session.errors.push(cb);
      return () => undefined;
    },
    onReset() {
      return () => undefined;
    },
  };
  return session;
}

jest.mock('quar-engine', () => {
  class ARSessionError extends Error {}
  return {
    ARSessionError,
    ARSession: {
      create: jest.fn(async (options: Record<string, unknown>) => {
        const session = fakeSession();
        made.push({ options, session });
        return session;
      }),
    },
  };
});

// After the mock, so that the store takes the fake session.
import { createAR } from '../../react/store';

function canvasParts() {
  const stage = document.createElement('div');
  const outer = document.createElement('div');
  const inner = document.createElement('div');
  const canvas = document.createElement('canvas');
  stage.append(outer);
  outer.append(inner);
  inner.append(canvas);
  return { stage, parts: { renderer: { domElement: canvas }, scene: {}, camera: {} } as never };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  made.length = 0;
});

describe('the React layer\'s store', () => {
  it('makes the session from the canvas, with the page running the loop, in the element the canvas is in', async () => {
    const store = createAR({ phoneHeight: 1.4 });
    const { stage, parts } = canvasParts();
    store.attach(parts);
    await settle();
    expect(made).toHaveLength(1);
    expect(made[0].options.phoneHeight).toBe(1.4);
    expect(made[0].options.loop).toBe('page');
    expect(made[0].options.stage).toBe(stage);
    expect(store.getState().session).toBe(made[0].session);
  });

  it('takes the stage given by ref over the canvas\'s element', async () => {
    const store = createAR();
    const { parts } = canvasParts();
    const given = document.createElement('main');
    store.stage(given);
    store.attach(parts);
    await settle();
    expect(made[0].options.stage).toBe(given);
  });

  it('keeps one session through Strict Mode\'s second mount, and lets it go when the canvas goes', async () => {
    const store = createAR();
    const { parts } = canvasParts();
    const first = store.attach(parts);
    await settle();
    first();
    const second = store.attach(parts);
    await settle();
    expect(made).toHaveLength(1);
    expect(store.getState().session).toBe(made[0].session);

    second();
    await settle();
    expect(made[0].session.end).toHaveBeenCalled();
    expect(store.getState().session).toBeNull();
  });

  it('keeps the session of a canvas made in the same breath as the one before it goes', async () => {
    const store = createAR();
    const letGo = store.attach(canvasParts().parts);
    await settle();
    // Another canvas at once (a key changed): the first one's session goes, the second's stays.
    letGo();
    store.attach(canvasParts().parts);
    await settle();
    await settle();
    expect(made).toHaveLength(2);
    expect(made[0].session.end).toHaveBeenCalled();
    expect(made[1].session.end).not.toHaveBeenCalled();
    expect(store.getState().session).toBe(made[1].session);
  });

  it('asks the session to start in the same task as the tap', async () => {
    const store = createAR();
    store.attach(canvasParts().parts);
    await settle();
    const session = made[0].session;
    const started = store.start();
    // Nothing awaited before it: the browser grants AR only from a tap.
    expect(session.start).toHaveBeenCalledTimes(1);
    expect(store.getState().starting).toBe(true);
    await started;
    expect(store.getState()).toMatchObject({ starting: false, running: true, error: null });
  });

  it('refuses to start before the session is made, and says why', async () => {
    const store = createAR();
    await expect(store.start()).rejects.toThrow(/not ready/);
    expect(store.getState().error).toBeTruthy();
  });

  it('keeps an error from starting in its state', async () => {
    const store = createAR();
    store.attach(canvasParts().parts);
    await settle();
    made[0].session.start.mockRejectedValueOnce(new Error('refused'));
    await expect(store.start()).rejects.toThrow('refused');
    expect(store.getState()).toMatchObject({ starting: false, running: false });
    expect((store.getState().error as Error).message).toBe('refused');
  });

  it('draws as usual before the session runs, and with the session once it does', async () => {
    const store = createAR();
    store.attach(canvasParts().parts);
    await settle();
    const session = made[0].session;
    expect(store.beforeDraw(null)).toBe(true);
    expect(session.beforeDraw).not.toHaveBeenCalled();
    store.afterDraw();
    expect(session.afterDraw).not.toHaveBeenCalled();

    // Started by a button of the page's own, not through the store.
    await session.start();
    const told: number[] = [];
    store.subscribe(() => told.push(1));
    const xrFrame = {} as XRFrame;
    expect(store.beforeDraw(xrFrame)).toBe(true);
    expect(store.getState().running).toBe(true);
    expect(told.length).toBeGreaterThan(0);
    const [time, frame] = session.beforeDraw.mock.calls[0];
    expect(frame).toBe(xrFrame);
    store.afterDraw();
    expect(session.afterDraw).toHaveBeenCalledWith(time);

    session.beforeDraw.mockReturnValueOnce(false);
    expect(store.beforeDraw(null)).toBe(false);
  });

  it('calls frame callbacks in the frames the session takes part in, until they are let go', async () => {
    const store = createAR();
    store.attach(canvasParts().parts);
    await settle();
    const session = made[0].session;
    await session.start();
    const calls: unknown[] = [];
    const off = store.onFrame((_frame, s) => calls.push(s));
    store.beforeDraw(null);
    expect(calls).toEqual([session]);
    off();
    store.beforeDraw(null);
    expect(calls).toHaveLength(1);
  });

  it('says the session has ended when it ends', async () => {
    const store = createAR();
    store.attach(canvasParts().parts);
    await settle();
    await store.start();
    for (const cb of made[0].session.ends) cb();
    expect(store.getState().running).toBe(false);
  });

  it('notes where a reticle lands, and tells only when that starts or stops', async () => {
    const store = createAR();
    let told = 0;
    store.subscribe(() => told++);
    const hit = { position: [0, -1, -1], normal: [0, 1, 0] } as never;
    store.noteAim(hit);
    store.noteAim(hit);
    expect(store.aim).toBe(hit);
    expect(store.getState().aiming).toBe(true);
    expect(told).toBe(1);
    store.noteAim(null);
    expect(store.getState().aiming).toBe(false);
    expect(told).toBe(2);
  });
});

describe('the store for code outside React', () => {
  it('says when the session is made, and hands over the canvas\'s parts', async () => {
    const store = createAR();
    const { parts } = canvasParts();
    const ready = store.ready();
    store.attach(parts);
    expect(store.parts).toBe(parts);
    await expect(ready).resolves.toBe(made[0].session);
    // Asked again once made: at once.
    await expect(store.ready()).resolves.toBe(made[0].session);
  });
});
