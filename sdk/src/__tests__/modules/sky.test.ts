/**
 * The sky module: how a camera frame becomes the model's picture and back,
 * the view steadied from look to look, the map of the sky all round, the
 * model laid out for landscape pictures (on the real model file), the sky
 * found frame after frame on a session, what is handed to Three.js, and the
 * A-Frame components.
 *
 * The model is a stand-in that knows where the sky is in the world: for each
 * pixel of the picture it is handed, it works out the line of sight the
 * picture was drawn with (from the canvas's transform and the frame's lens
 * and pose) and says sky above a horizon. So every step from the frame to
 * the world is checked against the truth.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import * as THREE from 'three';
import { aframeSky, aframeSkyMask, registerSkyAFrame, SKY_AFRAME_COMPONENTS } from '../../modules/sky/aframe';
import { cellDirection, cellOf, MAP_HEIGHT, MAP_WIDTH, SkyMap } from '../../modules/sky/map';
import {
  apply,
  chooseFraming,
  inverted,
  matrixOf,
  MODEL_LONG,
  MODEL_SHORT,
  MOST_SQUEEZE,
  seenAt,
  sightThrough,
  uprightTurn,
  type Affine,
  type Framing,
  type Mat3,
} from '../../modules/sky/picture';
import { landscapeModel, modelPictureSize, type SkySegmenterFactory, type SkySegmenterOptions } from '../../modules/sky/segmenter';
import { SKY_GLSL, SkyLayer, SkyMask } from '../../modules/sky/shader';
import { Sky } from '../../modules/sky/Sky';
import type { SkyFrame } from '../../modules/sky/types';
import { GROUND_CLASSES, shareOfNew, SkyView } from '../../modules/sky/view';
import type { ModelLoading } from '../../modules/mediapipe';
import { keepSceneSession, type AFrameLike } from '../../session/aframeScene';
import { ARSessionError } from '../../session/errors';
import type { ARCameraFrame } from '../../session/types';

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

const DEG = Math.PI / 180;
const MODEL_FILE = join(__dirname, '../../../../docs/assets/models/sky_segmenter-8thwall-float16-1.tflite');

// ------------------------------------------------------------- the world

/** A camera's turn: towards +X by `yaw`, up by `pitch`, rolled anticlockwise (as the viewer sees the picture) by `roll`, all in degrees; Three.js's axes. */
function pose(yaw: number, pitch: number, roll = 0): Quat {
  const half = (a: number) => (a * DEG) / 2;
  const qy: Quat = [0, Math.sin(half(-yaw)), 0, Math.cos(half(-yaw))];
  const qx: Quat = [Math.sin(half(pitch)), 0, 0, Math.cos(half(pitch))];
  const qz: Quat = [0, 0, Math.sin(half(roll)), Math.cos(half(roll))];
  return times(times(qy, qx), qz);
}

function times(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}

function rotate(m: Mat3, [x, y, z]: Vec3): Vec3 {
  return [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
}

function unit([x, y, z]: Vec3): Vec3 {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

/** Where the sky is: above a horizon 2 degrees up. */
const ABOVE_THE_HORIZON = (d: Vec3) => (unit(d)[1] > Math.sin(2 * DEG) ? 1 : 0);

/** A phone's camera: 360 by 640, 70 degrees along its longer side. */
const LENS = (() => {
  const f = 320 / Math.tan(35 * DEG);
  return { width: 360, height: 640, fx: f, fy: f, cx: 180, cy: 320 };
})();

/** The same camera's frames taken wider than high (the screen not turned with the phone, or a landscape camera). */
const WIDE_LENS = (() => {
  const f = 320 / Math.tan(35 * DEG);
  return { width: 640, height: 360, fx: f, fy: f, cx: 320, cy: 180 };
})();

function frameAt(rotation: Quat, time = 0, lens = LENS, image: ARCameraFrame['image'] = document.createElement('video')): ARCameraFrame {
  return { image, ...lens, position: [0, 0, 0], rotation, time };
}

function framingAt(rotation: Quat, lens = LENS, landscape = true): Framing {
  const m = matrixOf(rotation);
  return chooseFraming(frameAt(rotation, 0, lens), m, uprightTurn(m), landscape);
}

/** What a perfect model would say of a framing: for each pixel, whether its line of sight is sky. */
function truthOf(framing: Framing, world = ABOVE_THE_HORIZON): Float32Array {
  const out = new Float32Array(framing.modelWidth * framing.modelHeight);
  for (let j = 0; j < framing.modelHeight; j += 1) {
    for (let i = 0; i < framing.modelWidth; i += 1) {
      out[j * framing.modelWidth + i] = world(rotate(framing.rotation, sightThrough(framing, i + 0.5, j + 0.5)));
    }
  }
  return out;
}

// ------------------------------------------- canvases and the model, stood in

interface FakeContext {
  canvas: HTMLCanvasElement;
  transform: number[];
  drawnWith: number[] | null;
  drawn: unknown;
  put: unknown;
  setTransform(...t: number[]): void;
  clearRect(): void;
  drawImage(image: unknown): void;
  putImageData(data: unknown): void;
}

const contexts = new WeakMap<HTMLCanvasElement, FakeContext>();

/** Canvases that remember how they were drawn on (jsdom draws nothing). */
function fakeCanvases() {
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    let context = contexts.get(this);
    if (!context) {
      context = {
        canvas: this,
        transform: [1, 0, 0, 1, 0, 0],
        drawnWith: null,
        drawn: null,
        put: null,
        setTransform(...t: number[]) {
          this.transform = t;
        },
        clearRect() {},
        drawImage(image: unknown) {
          this.drawn = image;
          this.drawnWith = [...this.transform];
        },
        putImageData(data: unknown) {
          this.put = data;
        },
      };
      contexts.set(this, context);
    }
    return context as unknown as RenderingContext;
  });
}

/**
 * MediaPipe's segmenter stood in by one that knows the world: it reads back
 * from the canvas how the frame being looked at was drawn into it, and says
 * for every pixel whether its line of sight is sky. Each class is 1 (ground)
 * where it says no sky.
 */
function skyStandIn(world = ABOVE_THE_HORIZON) {
  let current: ARCameraFrame | null = null;
  const made: SkySegmenterOptions[] = [];
  const looked: Array<{ size: [number, number]; drawnWith: number[]; time: number; delegate: string }> = [];
  const failures = { make: null as 'gpu' | 'cpu' | null, segment: null as 'gpu' | 'cpu' | null };
  const closed: string[] = [];
  const factory: SkySegmenterFactory = async (options) => {
    made.push(options);
    if (failures.make === options.delegate) throw new Error(`no ${options.delegate}`);
    let size: [number, number];
    try {
      size = modelPictureSize(options.model);
    } catch {
      size = [MODEL_SHORT, MODEL_LONG];
    }
    return {
      delegate: options.delegate,
      size,
      segment(source, time) {
        if (failures.segment === options.delegate) throw new Error('lost the context');
        const context = contexts.get(source as HTMLCanvasElement);
        const frame = current;
        if (!context?.drawnWith || !frame) throw new Error('nothing drawn');
        const [width, height] = size;
        expect([(source as HTMLCanvasElement).width, (source as HTMLCanvasElement).height]).toEqual([width, height]);
        looked.push({ size, drawnWith: context.drawnWith, time, delegate: options.delegate });
        const toFrame = inverted(context.drawnWith as unknown as Affine);
        const m = matrixOf(frame.rotation);
        const sky = new Float32Array(width * height);
        const classes = new Uint8Array(width * height);
        for (let j = 0; j < height; j += 1) {
          for (let i = 0; i < width; i += 1) {
            const [u, v] = apply(toFrame, i + 0.5, j + 0.5);
            const d = rotate(m, [(u - frame.cx) / frame.fx, -(v - frame.cy) / frame.fy, -1]);
            sky[j * width + i] = world(d);
            classes[j * width + i] = world(d) ? 0 : 1;
          }
        }
        return { sky, classes, width, height };
      },
      close: () => {
        closed.push(options.delegate);
      },
    };
  };
  return {
    factory,
    made,
    looked,
    failures,
    closed,
    /** The frame the session hands over now (the stand-in reads its lens and pose). */
    set frame(frame: ARCameraFrame | null) {
      current = frame;
    },
  };
}

const FILES = { bundle: 'mp/vision_bundle.js', loader: 'mp/vision_wasm_internal.js', wasm: 'mp/vision_wasm_internal.wasm' };

let clock = 0;

/** A session that hands over a camera frame when told to draw one, on a clock of its own. */
function sessionStandIn(model: ReturnType<typeof skyStandIn>) {
  const callbacks = new Set<(frame: unknown) => void>();
  const resets = new Set<() => void>();
  let frame: ARCameraFrame | null = null;
  return {
    onFrame: jest.fn((callback: (frame: unknown) => void) => {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    }),
    onReset: jest.fn((callback: () => void) => {
      resets.add(callback);
      return () => resets.delete(callback);
    }),
    cameraFrame: () => frame,
    /** Whether the world has been levelled (undefined: a session that does not say). */
    levelled: undefined as boolean | undefined,
    /** A frame drawn `step` ms after the last, with a new camera frame turned `rotation` (or none). */
    draw(rotation: Quat | null, lens = LENS, step = 33) {
      clock += step;
      frame = rotation ? frameAt(rotation, clock, lens) : null;
      model.frame = frame;
      for (const callback of [...callbacks]) callback({ time: clock });
      frame = null;
    },
    reset() {
      for (const callback of [...resets]) callback();
    },
    get listening() {
      return callbacks.size;
    },
  };
}

async function skyWith(model = skyStandIn(), extra: Record<string, unknown> = {}) {
  const session = sessionStandIn(model);
  const sky = await Sky.create({ session, mediapipe: FILES, model: 'models/sky.tflite', segmenter: model.factory, delegate: 'cpu', smoothing: 0, ...extra });
  await sky.prepare();
  return { session, sky, model };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The fetch of the WebAssembly and the model, with the real model's bytes where `real` is set. */
function fetchGives(real = false) {
  const model = real ? new Uint8Array(readFileSync(MODEL_FILE)) : new Uint8Array([7, 8, 9]);
  (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async (address: string) => {
    const bytes = String(address).includes('sky') ? model : new Uint8Array([1, 2, 3]);
    return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes.slice().buffer };
  });
}

beforeEach(() => {
  clock = 1000;
  jest.spyOn(performance, 'now').mockImplementation(() => clock);
  fakeCanvases();
  fetchGives();
});

afterEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

// ------------------------------------------------------------- the picture

describe('the picture the sky model looks at', () => {
  it('turns the picture so that the world\'s up is at its top, whichever way the phone is held', () => {
    for (const [roll, turn] of [
      [0, 0],
      [90, 1],
      [180, 2],
      [-90, 3],
    ] as const) {
      const rotation = pose(30, 25, roll);
      const m = matrixOf(rotation);
      expect(uprightTurn(m)).toBe(turn);
      const framing = chooseFraming(frameAt(rotation), m, uprightTurn(m), true);
      // A point a little above the middle of the view, in the world, is seen above the middle of the model's picture.
      const ahead = rotate(m, [0, 0, -1]);
      const above = unit([ahead[0], ahead[1] + 0.2, ahead[2]]);
      const r = framing.rotation;
      const seen = seenAt(framing, r[0] * above[0] + r[3] * above[1] + r[6] * above[2], r[1] * above[0] + r[4] * above[1] + r[7] * above[2], r[2] * above[0] + r[5] * above[1] + r[8] * above[2]);
      expect(seen).not.toBeNull();
      const [x, y] = seen as [number, number];
      expect(Math.abs(x - framing.modelWidth / 2)).toBeLessThan(2);
      expect(y).toBeLessThan(framing.modelHeight / 2 - 10);
      // A phone on its side gives a picture wider than high: the model laid out for landscape takes it.
      expect([framing.modelWidth, framing.modelHeight]).toEqual(turn % 2 ? [MODEL_LONG, MODEL_SHORT] : [MODEL_SHORT, MODEL_LONG]);
    }
  });

  it('keeps its turn near the half-way mark, and while the phone looks straight up or down', () => {
    expect(uprightTurn(matrixOf(pose(0, 10, 50)), 0)).toBe(0);
    expect(uprightTurn(matrixOf(pose(0, 10, 50)), 1)).toBe(1);
    expect(uprightTurn(matrixOf(pose(0, 10, 60)), 0)).toBe(1);
    expect(uprightTurn(matrixOf(pose(0, 89, 90)), 2)).toBe(2);
    expect(uprightTurn(matrixOf(pose(0, -89, 0)), 3)).toBe(3);
  });

  it('takes a frame back from the model\'s picture exactly as it took it there', () => {
    for (const roll of [0, 90, 180, -90]) {
      for (const lens of [LENS, WIDE_LENS, { ...LENS, width: 480 }]) {
        for (const landscape of [true, false]) {
          const framing = framingAt(pose(10, 20, roll), lens, landscape);
          for (const [x, y] of [
            [0, 0],
            [17, 230],
            [lens.width - 3, lens.height / 2],
          ]) {
            const [i, j] = apply(framing.toModel, x, y);
            const [u, v] = apply(framing.toFrame, i, j);
            expect(u).toBeCloseTo(x, 9);
            expect(v).toBeCloseTo(y, 9);
          }
        }
      }
    }
  });

  it('squeezes a frame of another shape, and cuts out the middle of one too wide or too high', () => {
    // A 3:4 frame is squeezed into the model's 9:16 picture whole.
    const square = framingAt(pose(0, 20), { ...LENS, width: 480 });
    expect(apply(square.toModel, 0, 0)).toEqual([0, 0]);
    expect(apply(square.toModel, 480, 640)).toEqual([MODEL_SHORT, MODEL_LONG]);
    // A wide frame before the model is laid out for landscape: its middle, for the portrait model.
    const wide = framingAt(pose(0, 20), WIDE_LENS, false);
    expect([wide.modelWidth, wide.modelHeight]).toEqual([MODEL_SHORT, MODEL_LONG]);
    const kept = 360 * (MODEL_SHORT / MODEL_LONG) * MOST_SQUEEZE;
    expect(apply(wide.toFrame, 0, 0)[0]).toBeCloseTo((640 - kept) / 2, 9);
    expect(apply(wide.toFrame, MODEL_SHORT, MODEL_LONG)).toEqual([expect.closeTo((640 + kept) / 2, 9), expect.closeTo(360, 9)]);
    // ...and whole once it is.
    const laidOut = framingAt(pose(0, 20), WIDE_LENS, true);
    expect([laidOut.modelWidth, laidOut.modelHeight]).toEqual([MODEL_LONG, MODEL_SHORT]);
    expect(apply(laidOut.toModel, 640, 360)).toEqual([MODEL_LONG, MODEL_SHORT]);
    // A frame much higher than wide loses its top and bottom alike.
    const tall = framingAt(pose(0, 20), { ...LENS, width: 200 });
    const keptHeight = (200 * MOST_SQUEEZE) / (MODEL_SHORT / MODEL_LONG);
    expect(apply(tall.toFrame, 0, 0)[1]).toBeCloseTo((640 - keptHeight) / 2, 9);
  });
});

// ---------------------------------------------------------------- the view

describe('the view, steadied from look to look', () => {
  it('carries the last look over by the camera\'s turn, and mixes the new one in', () => {
    const view = new SkyView();
    const first = framingAt(pose(0, 20));
    view.take({ sky: truthOf(first), classes: null, framing: first, time: 0 }, 0.5);
    expect(view.share).toBeGreaterThan(0.3);
    // Turned 5 degrees to the right, a thirtieth of a second later, the model says there is no sky at all.
    const second = framingAt(pose(5, 20));
    view.take({ sky: new Float32Array(MODEL_SHORT * MODEL_LONG), classes: null, framing: second, time: 33 }, 0.5);
    const mix = shareOfNew(33, 0.5);
    expect(mix).toBeCloseTo(1 - Math.exp(-33 / 60), 9);
    const truth = truthOf(second);
    // Where the first look saw sky, a share of it is left; the right edge, which it did not see, is the new look's.
    const left = 100 * MODEL_SHORT + 10;
    const right = 100 * MODEL_SHORT + MODEL_SHORT - 2;
    expect(truth[left]).toBe(1);
    expect(view.sky[left]).toBeCloseTo(1 - mix, 2);
    expect(view.sky[right]).toBe(0);
    // Where both saw ground, it stays ground.
    expect(view.sky[230 * MODEL_SHORT + 72]).toBe(0);
  });

  it('takes a look as it is after a gap, after a turn too fast to be the camera\'s, and with no smoothing', () => {
    const steady = framingAt(pose(0, 20));
    const nothing = new Float32Array(MODEL_SHORT * MODEL_LONG);
    for (const [then, framing, smoothing] of [
      [600, steady, 0.5],
      [33, framingAt(pose(90, 20)), 0.5],
      [33, steady, 0],
    ] as const) {
      const view = new SkyView();
      view.take({ sky: truthOf(steady), classes: null, framing: steady, time: 0 }, 0.5);
      view.take({ sky: nothing, classes: null, framing, time: then }, smoothing);
      expect(Math.max(...view.sky)).toBe(0);
      expect(view.share).toBe(0);
    }
  });

  it('keeps the ground from the classes the model gives', () => {
    const view = new SkyView();
    const framing = framingAt(pose(0, 0));
    const classes = new Uint8Array(MODEL_SHORT * MODEL_LONG).fill(6);
    classes.fill(GROUND_CLASSES[GROUND_CLASSES.length - 1], 200 * MODEL_SHORT);
    view.take({ sky: truthOf(framing), classes, framing, time: 0 }, 0.5);
    expect(view.ground[100 * MODEL_SHORT]).toBe(0);
    expect(view.ground[220 * MODEL_SHORT]).toBe(1);
    expect(view.classes[220 * MODEL_SHORT]).toBe(19);
  });

  it('says how likely a direction in the world is sky, where the last look saw it', () => {
    const view = new SkyView();
    expect(view.skyAlong([0, 1, 0])).toBeNull();
    const framing = framingAt(pose(0, 20));
    view.take({ sky: truthOf(framing), classes: null, framing, time: 0 }, 0.5);
    expect(view.skyAlong(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    expect(view.skyAlong(unit([0, -0.05, -1]))).toBeCloseTo(0, 5);
    expect(view.skyAlong([0, 0.2, 1])).toBeNull();
  });
});

// ------------------------------------------------------------------ the map

describe('the map of the sky all round', () => {
  it('finds the cell of every direction, and the direction of every cell', () => {
    for (const [column, row] of [
      [0, 0],
      [180, 90],
      [359, 179],
      [91, 33],
    ]) {
      expect(cellOf(cellDirection(column, row))).toEqual([column, row]);
    }
    // Straight ahead at the start (-Z) is the middle column; straight up the top row.
    expect(cellOf([0, 0, -1])).toEqual([MAP_WIDTH / 2, MAP_HEIGHT / 2]);
    expect(cellOf([0, 1, 0])[1]).toBe(0);
  });

  it('remembers where the sky was seen, all round, and lets it fade when not seen again', () => {
    const map = new SkyMap();
    const view = new SkyView();
    const ahead = framingAt(pose(0, 20));
    view.take({ sky: truthOf(ahead), classes: null, framing: ahead, time: 0 }, 0);
    map.take(view);
    expect(map.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    // Within the view, which reaches 15 degrees below the horizon.
    expect(map.skyAt(unit([0.1, -0.1, -1]))).toBeCloseTo(0, 5);
    expect(map.skyAt([0, 0.5, 1])).toBeNull();
    const before = map.version;
    // Twenty seconds on, looking the other way: what was ahead is no longer trusted.
    const behind = framingAt(pose(180, 20));
    view.take({ sky: truthOf(behind), classes: null, framing: behind, time: 20000 }, 0);
    map.take(view);
    expect(map.version).toBeGreaterThan(before);
    expect(map.skyAt(unit([0, 0.5, -1]))).toBeNull();
    expect(map.skyAt(unit([0, 0.5, 1]))).toBeCloseTo(1, 5);
    const packed = new Uint8Array(MAP_WIDTH * MAP_HEIGHT * 2);
    map.pack(packed);
    const [column, row] = cellOf(unit([0, 0.5, 1]));
    expect([packed[(row * MAP_WIDTH + column) * 2], packed[(row * MAP_WIDTH + column) * 2 + 1]]).toEqual([255, 255]);
    map.forget();
    expect(map.skyAt(unit([0, 0.5, 1]))).toBeNull();
  });

  /** A direction `azimuth` degrees towards +X from -Z and `elevation` degrees up. */
  const along = (azimuth: number, elevation: number): Vec3 => [
    Math.sin(azimuth * DEG) * Math.cos(elevation * DEG),
    Math.sin(elevation * DEG),
    -Math.cos(azimuth * DEG) * Math.cos(elevation * DEG),
  ];

  /** The map as drawn (packed for the shader), in a direction: how likely sky, and how far that is trusted. */
  function drawnAt(map: SkyMap, direction: Vec3): { sky: number; trust: number } {
    const packed = new Uint8Array(MAP_WIDTH * MAP_HEIGHT * 2);
    map.pack(packed);
    const [column, row] = cellOf(direction);
    const k = (row * MAP_WIDTH + column) * 2;
    return { sky: packed[k] / 255, trust: packed[k + 1] / 255 };
  }

  /** A map and a view that have taken one look at `world`, the camera turned by `yaw` and `pitch` degrees, at `time`. */
  function lookedAt(world: (d: Vec3) => number, yaw: number, pitch: number, time: number, map = new SkyMap(), view = new SkyView()) {
    const framing = framingAt(pose(yaw, pitch));
    view.take({ sky: truthOf(framing, world), classes: null, framing, time }, 0);
    map.take(view);
    return { map, view };
  }

  it('guesses the sky beside what was seen, at the same height, for drawing, and never takes the guess for a sight', () => {
    // Ahead, 20 degrees up: the view reaches about 23 degrees to either side at 30 degrees up.
    const { map, view } = lookedAt(ABOVE_THE_HORIZON, 0, 20, 0);
    for (const azimuth of [30, -30, 34]) {
      const beside = along(azimuth, 30);
      expect(view.skyAlong(beside)).toBeNull();
      expect(map.skyAt(beside)).toBeNull();
      const drawn = drawnAt(map, beside);
      expect(drawn.sky).toBeGreaterThan(0.95);
      // Trusted enough to be drawn in full (the shader's smoothstep from 0.15 to 0.45).
      expect(drawn.trust).toBeGreaterThan(0.45);
    }
    // Further from what was seen, less trusted, and from 28 degrees or so not drawn at all.
    expect(drawnAt(map, along(40, 30)).trust).toBeLessThan(drawnAt(map, along(30, 30)).trust);
    expect(drawnAt(map, along(60, 30)).trust).toBeLessThan(0.15);
    // Above the view (which reaches 55 degrees up), the sky goes on up.
    const above = drawnAt(map, along(0, 62));
    expect(map.skyAt(along(0, 62))).toBeNull();
    expect(above.sky).toBeGreaterThan(0.95);
    expect(above.trust).toBeGreaterThan(0.45);
    // Where it was seen, as it was seen.
    expect(drawnAt(map, along(0, 30))).toEqual({ sky: 1, trust: 1 });
    expect(drawnAt(map, along(0, -8))).toEqual({ sky: 0, trust: 1 });
  });

  it('does not guess the ground into the sky', () => {
    const { map } = lookedAt(ABOVE_THE_HORIZON, 0, 20, 0);
    // Beside the view, at heights where it saw the ground: the ground, as it is.
    for (const elevation of [-3, -8, -12]) {
      const drawn = drawnAt(map, along(30, elevation));
      expect(drawn.sky).toBeLessThan(0.05);
      expect(drawn.trust).toBeGreaterThan(0.45);
    }
    // Below the view (which reaches 15 degrees down), nothing is guessed: neither sky nor ground.
    expect(drawnAt(map, along(0, -25))).toEqual({ sky: 0, trust: 0 });
    // Sky seen under something that is not sky (a bridge, a branch) does not go on up through it.
    const bridge = (d: Vec3) => {
      const up = Math.asin(unit(d)[1]) / DEG;
      return up > 2 && !(up > 25 && up < 35) ? 1 : 0;
    };
    const under = lookedAt(bridge, 0, 20, 0).map;
    expect(drawnAt(under, along(0, 30)).sky).toBeLessThan(0.05);
    expect(drawnAt(under, along(0, 15)).sky).toBeGreaterThan(0.95);
    // Beside the view at the bridge's height, the bridge goes on.
    expect(drawnAt(under, along(30, 30)).sky).toBeLessThan(0.05);
  });

  it('replaces a guess with what the next look sees there, and lets the guess fade as the map does', () => {
    const { map, view } = lookedAt(ABOVE_THE_HORIZON, 0, 20, 0);
    const beside = along(32, 30);
    expect(drawnAt(map, beside).sky).toBeGreaterThan(0.95);
    // Turned 25 degrees: a long building stands there, from 26 degrees
    // round to beyond the view (which reaches 48 at 30 degrees up), and up to 45 degrees.
    const tower = (d: Vec3) => {
      const [x, y, z] = unit(d);
      const round = Math.atan2(x, -z) / DEG;
      const up = Math.asin(y) / DEG;
      return round > 26 && round < 90 && up < 45 ? 0 : ABOVE_THE_HORIZON(d);
    };
    lookedAt(tower, 25, 20, 100, map, view);
    expect(map.skyAt(beside)).toBeCloseTo(0, 5);
    expect(drawnAt(map, beside)).toEqual({ sky: 0, trust: 1 });
    // The tower goes on beside the new view at its height; above it, the sky.
    expect(drawnAt(map, along(52, 30)).sky).toBeLessThan(0.05);
    expect(drawnAt(map, along(52, 50)).sky).toBeGreaterThan(0.95);

    // Twenty seconds on, looking the other way: what was seen ahead is a
    // quarter as trusted, and the guess beside it no more than that.
    const fading = lookedAt(ABOVE_THE_HORIZON, 0, 20, 0).map;
    const was = drawnAt(fading, beside).trust;
    lookedAt(ABOVE_THE_HORIZON, 180, 20, 20000, fading);
    expect(fading.skyAt(beside)).toBeNull();
    expect(drawnAt(fading, beside).trust).toBeCloseTo(was / 4, 2);
    expect(drawnAt(fading, along(0, 30)).trust).toBeCloseTo(0.25, 2);
  });
});

// --------------------------------------------------------------- the model

describe('the sky model laid out for landscape pictures', () => {
  const portrait = new Uint8Array(readFileSync(MODEL_FILE));

  it('swaps the height and width of every picture the network passes on, and nothing else', () => {
    expect(modelPictureSize(portrait)).toEqual([MODEL_SHORT, MODEL_LONG]);
    const wide = landscapeModel(portrait);
    expect(modelPictureSize(wide)).toEqual([MODEL_LONG, MODEL_SHORT]);
    expect(wide.length).toBe(portrait.length);
    // Shapes and the sizes the resizes go to: whole 32-bit numbers, the weights untouched.
    let changed = 0;
    for (let k = 0; k < portrait.length; k += 4) {
      if (portrait[k] !== wide[k] || portrait[k + 1] !== wide[k + 1] || portrait[k + 2] !== wide[k + 2] || portrait[k + 3] !== wide[k + 3]) changed += 1;
    }
    expect(changed).toBe(202);
    // Done twice, it is the portrait model again; the bytes handed in are left alone.
    expect(Buffer.from(landscapeModel(wide)).equals(Buffer.from(portrait))).toBe(true);
    expect(modelPictureSize(portrait)).toEqual([MODEL_SHORT, MODEL_LONG]);
  });

  it('refuses what is not a TensorFlow Lite model', () => {
    expect(() => modelPictureSize(new Uint8Array([7, 8, 9]))).toThrow(/Not a TensorFlow Lite model/);
    expect(() => landscapeModel(new Uint8Array(64))).toThrow(/Not a TensorFlow Lite model/);
  });
});

// ------------------------------------------------------------------ the sky

describe('Sky', () => {
  it('finds the sky in each new camera frame, and keeps it in the session\'s world', async () => {
    const { session, sky, model } = await skyWith();
    expect(sky.ready).toBe(true);
    expect(sky.loading.stage).toBe('ready');
    const told: SkyFrame[] = [];
    sky.onFrame((frame) => told.push(frame));
    session.draw(pose(0, 20));
    expect(model.looked).toHaveLength(1);
    expect(told).toEqual([{ time: clock, looked: true, share: expect.any(Number) }]);
    expect(sky.share).toBeGreaterThan(0.3);
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    expect(sky.skyAt(unit([0, -0.2, -1]))).toBeCloseTo(0, 5);
    // Behind the camera, nothing is known yet; once the camera has turned round, the map remembers what was ahead.
    expect(sky.skyAt([0, 0.5, 1])).toBeNull();
    session.draw(pose(180, 20));
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    expect(sky.skyAt(unit([0, 0.5, 1]))).toBeCloseTo(1, 5);
    // A frame drawn without a new camera frame is told too, without a look.
    session.draw(null);
    expect(told[told.length - 1]).toEqual({ time: clock, looked: false, share: sky.share });
    expect(sky.details).toEqual({ delegate: 'cpu', modelMs: 0, looksPerSecond: 2, share: sky.share, turn: 0 });
  });

  it('shows the model an upright picture with the phone on its side, through the model laid out for landscape once it is made', async () => {
    fetchGives(true);
    const { session, sky, model } = await skyWith();
    const sideways = pose(-40, 15, 90);
    session.draw(sideways);
    // Until it is made, the middle of the picture, upright, for the portrait model.
    expect(model.looked[0].size).toEqual([MODEL_SHORT, MODEL_LONG]);
    expect(sky.details.turn).toBe(1);
    await settle();
    expect(model.made.map((made) => modelPictureSize(made.model))).toEqual([
      [MODEL_SHORT, MODEL_LONG],
      [MODEL_LONG, MODEL_SHORT],
    ]);
    session.draw(sideways);
    expect(model.looked[1].size).toEqual([MODEL_LONG, MODEL_SHORT]);
    const ahead = rotate(matrixOf(sideways), [0, 0, -1]);
    expect(sky.skyAt(unit([ahead[0], ahead[1] + 0.3, ahead[2]]))).toBeCloseTo(1, 5);
    // The view on its side reaches 6.5 degrees below the horizon.
    expect(sky.skyAt(unit([ahead[0], -0.05, ahead[2]]))).toBeCloseTo(0, 5);
    // A landscape frame from a phone held upright goes the same way.
    session.draw(pose(0, 20), WIDE_LENS);
    expect(model.looked[2].size).toEqual([MODEL_LONG, MODEL_SHORT]);
    expect(model.made).toHaveLength(2);
  });

  it('looks no more often than the page says, and no more than a third of the time unless told', async () => {
    const { session, model } = await skyWith(skyStandIn(), { every: 100 });
    for (let k = 0; k < 9; k += 1) session.draw(pose(0, 20));
    // 33 ms apart: the first, then once 100 ms have passed.
    expect(model.looked.map((look) => look.time - model.looked[0].time)).toEqual([0, 132, 264]);
  });

  it('forgets the sky when the world starts afresh, and lets go of the view when frames stop coming', async () => {
    const { session, sky } = await skyWith();
    session.draw(pose(0, 20));
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    session.reset();
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeNull();
    session.draw(pose(0, 20));
    session.draw(null, LENS, 400);
    expect(sky.view.framing).not.toBeNull();
    session.draw(null, LENS, 200);
    expect(sky.view.framing).toBeNull();
    // The map still says where the sky was.
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
  });

  it('forgets the sky seen before the world was levelled, which turned under it', async () => {
    const { session, sky } = await skyWith();
    // Before the world is levelled: the phone tilted up 20 degrees at the
    // start, taken as level.
    session.levelled = false;
    session.draw(pose(0, 0));
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    // Levelled: the world turned by the tilt under what was seen.
    session.levelled = true;
    session.draw(null);
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeNull();
    expect(sky.share).toBe(0);
    // Seen again in the levelled world, and kept from then on.
    session.draw(pose(0, 20));
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    session.draw(pose(0, 20));
    expect(sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
    // A session that does not say whether its world is levelled: nothing is let go.
    const other = await skyWith();
    other.session.draw(pose(0, 20));
    other.session.draw(null);
    expect(other.sky.skyAt(unit([0, 0.5, -1]))).toBeCloseTo(1, 5);
  });

  it('runs on the processor when the graphics chip fails on a frame', async () => {
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = class {
      getContext() {
        return { getExtension: () => null };
      }
    };
    const model = skyStandIn();
    const { session, sky } = await skyWith(model, { delegate: 'auto' });
    delete (globalThis as unknown as { OffscreenCanvas?: unknown }).OffscreenCanvas;
    expect(sky.details.delegate).toBe('gpu');
    model.failures.segment = 'gpu';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    session.draw(pose(0, 20));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/graphics chip/), expect.any(Error));
    expect(model.closed).toEqual(['gpu']);
    await settle();
    session.draw(pose(0, 20));
    expect(model.looked.map((look) => look.delegate)).toEqual(['cpu']);
    expect(sky.details.delegate).toBe('cpu');
    expect(sky.error).toBeNull();
  });

  it('gives up with a message for people when the processor fails too', async () => {
    const model = skyStandIn();
    const { session, sky } = await skyWith(model);
    model.failures.segment = 'cpu';
    const errors: unknown[] = [];
    sky.onError((err) => errors.push(err));
    session.draw(pose(0, 20));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(ARSessionError);
    expect(sky.error).toBe(errors[0]);
    expect(sky.ready).toBe(false);
    expect(sky.loading.stage).toBe('failed');
    session.draw(pose(0, 20));
    expect(model.looked).toHaveLength(0);
  });

  it('tells how far loading has come, and stops when closed', async () => {
    const model = skyStandIn();
    const session = sessionStandIn(model);
    const sky = await Sky.create({ session, mediapipe: { ...FILES, wasmSize: 3 }, model: 'models/sky.tflite', modelSize: 3, segmenter: model.factory, delegate: 'cpu' });
    const stages: ModelLoading['stage'][] = [];
    sky.onLoading((loading) => stages.push(loading.stage));
    await sky.prepare();
    await settle();
    expect(stages[0]).toBe('fetching');
    expect(stages[stages.length - 1]).toBe('ready');
    expect(session.listening).toBe(1);
    sky.close();
    expect(session.listening).toBe(0);
    expect(model.closed).toEqual(['cpu']);
  });

  it('refuses a session without a camera, and a page that names no model', async () => {
    await expect(Sky.create({ session: {} as never, mediapipe: FILES, model: 'm.tflite' })).rejects.toThrow(ARSessionError);
    await expect(Sky.create({ session: [], mediapipe: FILES, model: 'm.tflite' })).rejects.toThrow(ARSessionError);
    await expect(Sky.create({ session: sessionStandIn(skyStandIn()), mediapipe: FILES, model: '' })).rejects.toThrow(/sky model/);
  });
});

// -------------------------------------------------------------- Three.js

describe('the sky handed to Three.js', () => {
  it('puts its GLSL into a material once, however often it is asked to', async () => {
    const { sky } = await skyWith();
    const mask = new SkyMask(THREE, sky);
    const material = new THREE.MeshBasicMaterial();
    mask.apply(material);
    mask.apply(material);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader.split('varying vec3 vQuarSkyWorld;')).toHaveLength(2);
    expect(shader.fragmentShader.split('gl_FragColor.a *= quarSkyAt')).toHaveLength(2);
  });

  it('hands the last look to the shaders, so that a direction is looked up where that look saw it', async () => {
    const { session, sky } = await skyWith();
    const mask = new SkyMask(THREE, sky);
    expect(mask.uniforms.quarSkyFresh.value).toBe(0);
    session.draw(pose(25, 30, 10));
    const u = mask.uniforms;
    expect(u.quarSkyFresh.value).toBe(1);
    expect(u.quarSkyViewSize.value.toArray()).toEqual([MODEL_SHORT, MODEL_LONG]);
    const framing = sky.view.framing as Framing;
    // The shader's steps, in Three.js's matrices: into the camera's axes, onto the frame, into the view.
    for (const direction of [unit([0.4, 0.6, -1]), unit([0.3, 0.2, -1]), unit([0.6, 0.7, -0.4])]) {
      const c = new THREE.Vector3(...direction).applyMatrix3(u.quarSkyCamera.value);
      const lens = u.quarSkyLens.value;
      const frame = new THREE.Vector3(lens.z + (lens.x * c.x) / -c.z, lens.w - (lens.y * c.y) / -c.z, 1);
      const px = frame.applyMatrix3(u.quarSkyToView.value);
      const r = framing.rotation;
      const expected = seenAt(framing, r[0] * direction[0] + r[3] * direction[1] + r[6] * direction[2], r[1] * direction[0] + r[4] * direction[1] + r[7] * direction[2], r[2] * direction[0] + r[5] * direction[1] + r[8] * direction[2]);
      expect(px.x).toBeCloseTo((expected as number[])[0], 6);
      expect(px.y).toBeCloseTo((expected as number[])[1], 6);
    }
    // The view's texture: the sky in red, the ground in green, row by row from the top, 256 a row.
    const data = u.quarSkyView.value.image.data as Uint8Array;
    const k = 100 * MODEL_SHORT + 50;
    expect(data[(100 * 256 + 50) * 2]).toBe(Math.round(sky.view.sky[k] * 255));
    expect(data[(250 * 256 + 50) * 2 + 1]).toBe(Math.round(sky.view.ground[250 * MODEL_SHORT + 50] * 255));
    // The map's: what was seen.
    const map = u.quarSkyMap.value.image.data as Uint8Array;
    expect(map.reduce((most, value) => Math.max(most, value), 0)).toBe(255);
    mask.dispose();
    session.draw(pose(0, 20));
    expect(u.quarSkyViewSize.value.toArray()).toEqual([MODEL_SHORT, MODEL_LONG]);
  });

  it('draws a material of Three.js\'s own only where the sky is', async () => {
    const { sky } = await skyWith();
    const mask = new SkyMask(THREE, sky);
    const material = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    mask.apply(material);
    expect(material.transparent).toBe(true);
    expect(material.customProgramCacheKey()).toMatch(/^quar-sky:/);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    material.onBeforeCompile(shader as never, {} as never);
    expect(shader.uniforms.quarSkyView).toBe(mask.uniforms.quarSkyView);
    expect(shader.vertexShader).toContain('vQuarSkyWorld = (modelMatrix * quarSkyPoint).xyz;');
    expect(shader.vertexShader.indexOf('vQuarSkyWorld =')).toBeGreaterThan(shader.vertexShader.indexOf('#include <project_vertex>'));
    const multiplied = shader.fragmentShader.indexOf('gl_FragColor.a *= quarSkyAt(');
    expect(multiplied).toBeGreaterThan(shader.fragmentShader.indexOf('#include <opaque_fragment>'));
    expect(multiplied).toBeLessThan(shader.fragmentShader.indexOf('#include <premultiplied_alpha_fragment>'));
    expect(shader.fragmentShader).toContain(SKY_GLSL);
    expect(() => mask.apply(new THREE.ShaderMaterial())).toThrow(ARSessionError);
  });

  it('draws a new sky behind everything, round the camera, between its near and far planes', async () => {
    const { sky } = await skyWith();
    const mask = new SkyMask(THREE, sky);
    expect(() => new SkyLayer(THREE, mask, { fragment: 'vec4 sunset(vec3 d) { return vec4(1.0); }' })).toThrow(/skyColour/);
    const layer = new SkyLayer(THREE, mask, { fragment: 'vec4 skyColour(vec3 d) { return vec4(0.1, 0.1, 0.3, 1.0); }', uniforms: { night: { value: 1 } } });
    expect(layer.material.fragmentShader).toContain('vec4 groundColour(vec3 direction, float ground) { return vec4(0.0); }');
    expect(layer.material.uniforms.night.value).toBe(1);
    expect(layer.material.uniforms.quarSkyMap).toBe(mask.uniforms.quarSkyMap);
    expect(layer.object.renderOrder).toBeLessThan(-1000);
    expect(layer.object.frustumCulled).toBe(false);
    expect(layer.material.depthTest).toBe(false);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
    camera.position.set(3, 1.6, -2);
    camera.updateMatrixWorld();
    layer.object.onBeforeRender({} as never, new THREE.Scene(), camera, layer.object.geometry, layer.material, null as never);
    expect(layer.object.position.toArray()).toEqual([3, 1.6, -2]);
    expect(layer.object.scale.x).toBeCloseTo(1000.05, 6);
    const ground = new SkyLayer(THREE, mask, { fragment: 'vec4 skyColour(vec3 d) { return vec4(1.0); } vec4 groundColour(vec3 d, float g) { return vec4(0.0, 0.0, 0.0, 0.4); }' });
    expect(ground.material.fragmentShader).not.toContain('return vec4(0.0); }\n        void main');
    layer.dispose();
    ground.dispose();
  });
});

// ------------------------------------------------------------------ A-Frame

type Definition = { schema?: Record<string, unknown>; sceneOnly?: boolean; init?(): void; update?(): void; tick?(): void; remove?(): void };

function aframeStandIn() {
  const components: Record<string, Definition> = {};
  return {
    components,
    registerComponent: jest.fn((name: string, definition: Definition) => {
      components[name] = definition;
    }),
    THREE: THREE as unknown as AFrameLike['THREE'],
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function entity(tag = 'a-entity', object: THREE.Object3D = new THREE.Group()): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const el = document.createElement(tag) as any;
  el.object3D = object;
  el.hasLoaded = true;
  el.emit = jest.fn((name: string, detail: unknown) => el.dispatchEvent(new CustomEvent(name, { detail })));
  el.setObject3D = jest.fn((type: string, child: THREE.Object3D) => object.add(child));
  el.removeObject3D = jest.fn();
  return el;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function component(aframe: ReturnType<typeof aframeStandIn>, name: string, el: any, data: Record<string, unknown> = {}): any {
  const definition = aframe.components[name];
  const defaults: Record<string, unknown> = {};
  for (const [key, property] of Object.entries((definition.schema ?? {}) as Record<string, { default: unknown }>)) defaults[key] = property.default;
  const made = Object.assign(Object.create(definition), { el, data: { ...defaults, ...data } });
  made.init?.();
  made.update?.();
  return made;
}

describe('the sky components for A-Frame', () => {
  it('registers three components, once', () => {
    const aframe = aframeStandIn();
    registerSkyAFrame(aframe, { mediapipe: FILES, model: 'm.tflite' });
    registerSkyAFrame(aframe, { mediapipe: FILES, model: 'm.tflite' });
    expect(Object.keys(aframe.components)).toEqual([...SKY_AFRAME_COMPONENTS]);
    expect(aframe.registerComponent).toHaveBeenCalledTimes(3);
    expect(aframe.components['quar-sky'].sceneOnly).toBe(true);
  });

  it('looks for the sky in the camera of the scene\'s session, draws a new one, and draws things only where it is', async () => {
    const aframe = aframeStandIn();
    const model = skyStandIn();
    registerSkyAFrame(aframe, { mediapipe: FILES, model: 'm.tflite', segmenter: model.factory, delegate: 'cpu', smoothing: 0 });
    const scene = new THREE.Scene();
    const sceneEl = entity('a-scene', scene);
    sceneEl.sceneEl = sceneEl;
    sceneEl.setAttribute('quar-ar', '');
    const ready = jest.fn();
    sceneEl.addEventListener('quar-sky-ready', ready);
    const skyComponent = component(aframe, 'quar-sky', sceneEl);
    // The session comes later: quar-ar says so.
    const session = sessionStandIn(model);
    keepSceneSession(sceneEl, session);
    sceneEl.emit('quar-ready', { session }, false);
    const sky = await aframeSky(sceneEl);
    const mask = await aframeSkyMask(sceneEl);
    expect(ready).toHaveBeenCalledTimes(1);
    await sky.prepare();
    // A new sky from two colours, the rest darkened.
    const layerEl = entity();
    layerEl.sceneEl = sceneEl;
    const layer = component(aframe, 'quar-sky-layer', layerEl, { dim: 0.4, dimColour: '#000010' });
    layer.tick();
    expect(layerEl.setObject3D).toHaveBeenCalledWith('quar-sky-layer', expect.any(THREE.Mesh));
    expect(layer.layer.material.fragmentShader).toContain('groundColour(vec3 d, float ground)');
    expect(layer.layer.material.uniforms.quarSkyView).toBe(mask.uniforms.quarSkyView);
    // A moon, and a balloon loaded later: drawn only where the sky is.
    const moonEl = entity();
    moonEl.sceneEl = sceneEl;
    const moon = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshStandardMaterial());
    moonEl.object3D.add(moon);
    const masked = component(aframe, 'quar-sky-mask', moonEl);
    masked.tick();
    expect(moon.material.transparent).toBe(true);
    const balloon = new THREE.Mesh(new THREE.SphereGeometry(1), [new THREE.MeshBasicMaterial(), new THREE.MeshLambertMaterial()]);
    moonEl.object3D.add(balloon);
    masked.tick();
    expect((balloon.material as THREE.Material[]).every((material) => material.transparent)).toBe(true);
    session.draw(pose(0, 20));
    expect(sky.share).toBeGreaterThan(0.3);
    expect(mask.uniforms.quarSkyFresh.value).toBe(1);
    layer.remove();
    expect(layerEl.removeObject3D).toHaveBeenCalledWith('quar-sky-layer');
    skyComponent.remove();
    expect(session.listening).toBe(0);
  });

  it('says what is missing when the scene has no AR session', async () => {
    const aframe = aframeStandIn();
    registerSkyAFrame(aframe, { mediapipe: FILES, model: 'm.tflite' });
    const sceneEl = entity('a-scene', new THREE.Scene());
    sceneEl.sceneEl = sceneEl;
    const failed = jest.fn();
    sceneEl.addEventListener('quar-error', failed);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    component(aframe, 'quar-sky', sceneEl);
    await expect(aframeSky(sceneEl)).rejects.toThrow(/quar-ar/);
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
