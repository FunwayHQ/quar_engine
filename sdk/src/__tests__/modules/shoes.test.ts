/**
 * The shoes module: a look put into the world, two feet followed from look to
 * look, the leg found in a picture, and the whole on a session.
 *
 * The model is a stand-in that knows where the shoes are: it gives each as
 * Objectron would, in the camera's space and to a scale of its own, with the
 * errors it is asked to make (a heel hidden by trousers, a wavering, a find
 * where there is nothing).
 */

import * as THREE from 'three';
import { after, undone, turned, type Turn } from '../../modules/hands/fit';
import { ShoeLoad, type RawShoe, type ShoeDetectorFactory, type ShoeLens } from '../../modules/shoes/detector';
import { cutSize, Eye, placeBox } from '../../modules/shoes/eye';
import { Feet } from '../../modules/shoes/feet';
import { findLeg, legRect, type LegMemory, type PictureRect, type ShoeInView } from '../../modules/shoes/leg';
import { placeShoe, rotationFrom, turnOf, type PlacedShoe } from '../../modules/shoes/place';
import { Shoes } from '../../modules/shoes/Shoes';
import type { ShoesCamera, ShoeStep } from '../../modules/shoes/types';
import { WornShoe } from '../../modules/shoes/worn';
import type { ARCameraFrame, Vec3 } from '../../session/types';

const DEG = Math.PI / 180;
const FLOOR = -1.2;
const LONG = 0.29;

/** A shoe as it stands in the world: the middle of its sole, and which way its toe points (0: -Z, towards +X). */
interface Stood {
  at: Vec3;
  heading?: number;
  /** Heel up by so much, in degrees. */
  tilt?: number;
  /** This share of it, from the heel, is hidden: the model sees a shorter shoe. */
  hidden?: number;
  size?: Vec3;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function toeAndUp({ heading = 0, tilt = 0 }: Stood): { toe: Vec3; up: Vec3 } {
  const [h, t] = [heading * DEG, tilt * DEG];
  const flat: Vec3 = [Math.sin(h), 0, -Math.cos(h)];
  return { toe: [flat[0] * Math.cos(t), -Math.sin(t), flat[2] * Math.cos(t)], up: [flat[0] * Math.sin(t), Math.cos(t), flat[2] * Math.sin(t)] };
}

/** A camera held at `position`, looking down by `down` degrees towards -Z. */
function camera(position: Vec3 = [0, 0, 0.35], down = 68): Pick<ARCameraFrame, 'position' | 'rotation'> {
  return { position, rotation: [-Math.sin((down * DEG) / 2), 0, 0, Math.cos((down * DEG) / 2)] };
}

/** What the model makes of a shoe seen by a camera; `scale` is its own idea of size. */
function seen(shoe: Stood, view: Pick<ARCameraFrame, 'position' | 'rotation'>, scale = 1): RawShoe {
  const { toe, up } = toeAndUp(shoe);
  const [w, h, l] = shoe.size ?? [0.105, 0.11, LONG];
  const { hidden = 0 } = shoe;
  const x = cross(up, toe);
  const own: Turn = [x[0], up[0], toe[0], x[1], up[1], toe[1], x[2], up[2], toe[2]];
  const back = undone(turnOf(view.rotation));
  const middle = [0, 1, 2].map((i) => shoe.at[i] + (up[i] * h) / 2 + (toe[i] * l * hidden) / 2 - view.position[i]) as Vec3;
  const inCamera = turned(back, middle);
  return {
    rotation: after(back, own),
    translation: inCamera.map((v) => v * scale),
    scale: [w * scale, h * scale, l * (1 - hidden) * scale],
  };
}

const placed = (shoe: Stood, options: { view?: ReturnType<typeof camera>; measured?: number | null; floor?: number | null; scale?: number } = {}): PlacedShoe => {
  const { view = camera(), measured = LONG, floor = FLOOR, scale = 1 } = options;
  const look = placeShoe(seen(shoe, view, scale), view, floor, measured, 0.29);
  if (!look) throw new Error('not placed');
  return look;
};
const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('a look put into the world', () => {
  const stood: Stood = { at: [0.1, FLOOR, 0], heading: 12 };

  it('puts a shoe on the floor where it stands, whatever size the model takes it for', () => {
    for (const scale of [0.4, 1, 2.5]) {
      const look = placed(stood, { scale });
      expect(apart(look.position, stood.at)).toBeLessThan(0.002);
      expect(look.onFloor).toBeCloseTo(LONG, 3);
      expect(look.length).toBeCloseTo(LONG, 3);
      expect(look.toe[0]).toBeCloseTo(Math.sin(12 * DEG), 3);
      expect(look.up).toEqual([0, 1, 0]);
    }
  });

  it('holds it by its toe where trousers hide the heel: as long as it is known to be, and in its place', () => {
    const look = placed({ ...stood, hidden: 0.25 });
    expect(look.onFloor).toBeCloseTo(LONG * 0.75, 2);
    // (The toe is taken at nine tenths of the box: a shorter box puts it a few millimetres on.)
    expect(apart(look.position, stood.at)).toBeLessThan(0.006);
    // And such a look counts for less.
    expect(look.trust).toBeLessThan(0.5);
    expect(placed(stood).trust).toBeCloseTo(1, 5);
  });

  it('is as long as it looks until it has been measured, in a world of any size', () => {
    // The engine's world before it is in metres: everything about twice as large.
    const twice = (v: Vec3): Vec3 => [v[0] * 2, v[1] * 2, v[2] * 2];
    const view = camera(twice([0, 0, 0.35]));
    const look = placed({ at: twice([0.1, FLOOR, 0]), size: twice([0.105, 0.11, LONG]) }, { view, measured: null, floor: FLOOR * 2 });
    expect(look.onFloor).toBeCloseTo(LONG * 2, 2);
    expect(look.raised).toBe(0);
    expect(apart(look.position, twice([0.1, FLOOR, 0]))).toBeLessThan(0.004);
  });

  it('takes a foot held up to the phone off the floor, tilted as it is', () => {
    const up: Stood = { at: [0.05, FLOOR + 0.65, -0.1], tilt: 30 };
    const look = placed(up);
    expect(look.raised).toBeGreaterThan(0.95);
    expect(apart(look.position, up.at)).toBeLessThan(0.03);
    expect(look.toe[1]).toBeLessThan(-0.4);
  });

  it('gives nothing for a box that is none', () => {
    const view = camera();
    expect(placeShoe({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, NaN], translation: [0, 0, -1], scale: [0.1, 0.1, 0.3] }, view, FLOOR, null, 0.29)).toBeNull();
    expect(placeShoe({ rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, -1], scale: [0.1, 0.1, 0] }, view, FLOOR, null, 0.29)).toBeNull();
  });

  it('gives a turn as a quaternion that says the same turn', () => {
    for (const heading of [0, 75, 180, -120]) for (const tilt of [0, 40, -160]) {
      const { toe, up } = toeAndUp({ at: [0, 0, 0], heading, tilt });
      const turn = turnOf(rotationFrom(up, toe));
      expect(apart([turn[1], turn[4], turn[7]], up)).toBeLessThan(1e-6);
      expect(apart([turn[2], turn[5], turn[8]], toe)).toBeLessThan(1e-6);
    }
  });
});

describe('the part of a picture the model sees', () => {
  const lens: ShoeLens = { width: 360, height: 640, fx: 457, fy: 457, cx: 180, cy: 320 };

  it('has the shape it learnt from, in pictures of any shape', () => {
    expect(cutSize(360, 640)).toEqual([360, 480]);
    expect(cutSize(640, 360)).toEqual([480, 360]);
    expect(cutSize(480, 640)).toEqual([480, 640]);
    expect(cutSize(500, 500)).toEqual([500, 500]);
  });

  it('is put right for where it lay: the box comes out where the shoe is', () => {
    const view = camera();
    const truth = seen({ at: [0.1, FLOOR, 0], heading: 12 }, view);
    const [w, h, l] = Array.from(truth.scale);
    const own = Array.from(truth.rotation) as unknown as Turn;
    const cut = { x: 0, y: 150, width: 360, height: 480 };
    const points: Vec3[] = [[0, 0, 0]];
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) points.push([x * w, y * h, z * l]);
    const keypoints = points.map((point) => {
      const p = turned(own, point).map((v, i) => v + truth.translation[i]);
      return { point2d: { x: (lens.cx + (lens.fx * p[0]) / -p[2] - cut.x) / cut.width, y: (lens.cy - (lens.fy * p[1]) / -p[2] - cut.y) / cut.height } };
    });
    // The model took the part's middle for the lens's: its box is turned and moved by as much.
    const angle = Math.atan((cut.y + cut.height / 2 - lens.cy) / lens.fy);
    const about: Turn = [1, 0, 0, 0, Math.cos(angle), -Math.sin(angle), 0, Math.sin(angle), Math.cos(angle)];
    const taken = { rotation: after(about, own), translation: turned(about, Array.from(truth.translation) as Vec3), scale: truth.scale, keypoints };
    expect(apart(taken.translation, Array.from(truth.translation) as Vec3)).toBeGreaterThan(0.05);
    const placedBox = placeBox(taken, lens, cut);
    expect(apart(Array.from(placedBox.translation) as Vec3, Array.from(truth.translation) as Vec3)).toBeLessThan(1e-3);
    Array.from(placedBox.rotation).forEach((v, i) => expect(v).toBeCloseTo(own[i], 3));
  });
});

describe('the model itself', () => {
  const lens: ShoeLens = { width: 360, height: 640, fx: 457, fy: 457, cx: 180, cy: 320 };
  const cut: PictureRect = { x: 0, y: 100, width: 360, height: 480 };
  const box = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, -1], scale: [0.1, 0.1, 0.3] };

  /** Objectron's stand-in: it finds a shoe in every picture that shows something, and writes down what it was shown. */
  async function opened() {
    const shown: string[] = [];
    const times: number[] = [];
    const words = new WeakMap<object, string>();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function context(this: HTMLCanvasElement) {
      return { canvas: this, fillRect: () => words.set(this, 'nothing'), drawImage: () => words.set(this, 'picture') } as unknown as RenderingContext;
    } as never);
    let tell: (results: { objectDetections?: unknown[] }) => void = () => undefined;
    (globalThis as { Objectron?: unknown }).Objectron = class {
      setOptions = jest.fn();
      onResults(listener: typeof tell) { tell = listener; }
      async initialize() { /* there */ }
      async send({ image }: { image: HTMLCanvasElement }) {
        const word = words.get(image) as string;
        shown.push(word);
        times.push(performance.now());
        tell(word === 'picture' ? { objectDetections: [box] } : {});
      }
      reset = jest.fn();
      async close() { /* gone */ }
    };
    const eye = await Eye.open({ folder: './', files: new Map(), confidence: 0.15 }, () => undefined);
    return { eye, shown, times };
  }

  afterEach(() => {
    jest.restoreAllMocks();
    delete (globalThis as { Objectron?: unknown }).Objectron;
  });

  it('is shown nothing between two looks, so that it carries no box over', async () => {
    const { eye, shown, times } = await opened();
    expect(shown).toEqual(['nothing']);
    expect(await eye.look(document.createElement('canvas'), lens, cut)).toHaveLength(1);
    // At once, where the next look comes at once; in the pause after a look otherwise.
    expect(await eye.look(document.createElement('canvas'), lens, cut)).toHaveLength(1);
    expect(shown).toEqual(['nothing', 'picture', 'nothing', 'picture']);
    await new Promise((ok) => { setTimeout(ok, 60); });
    expect(shown).toHaveLength(5);
    await eye.look(document.createElement('canvas'), lens, cut);
    expect(shown.slice(4)).toEqual(['nothing', 'picture']);
    // Two pictures with one time would stop it for good.
    expect(times.every((time, i) => i === 0 || time > times[i - 1])).toBe(true);
    eye.close();
  });
});

describe('two feet, followed', () => {
  const left: Stood = { at: [-0.11, FLOOR, 0], heading: -8 };
  const right: Stood = { at: [0.11, FLOOR, 0], heading: 8 };
  const always = () => true;
  /** Looks every 100 ms. */
  const look = (feet: Feet, shoes: readonly Stood[], time: number) => feet.take(shoes.map((shoe) => placed(shoe, { measured: feet.measured })), time);

  it('tells left from right, whichever the model names first, and however they are turned', () => {
    for (const turn of [0, 90, 180]) {
      const [c, s] = [Math.cos(turn * DEG), Math.sin(turn * DEG)];
      const turnedAs = (shoe: Stood): Stood => ({ at: [shoe.at[0] * c, FLOOR, shoe.at[0] * s], heading: (shoe.heading ?? 0) + turn });
      const feet = new Feet(0.29);
      for (let i = 0; i < 4; i += 1) look(feet, i % 2 ? [turnedAs(left), turnedAs(right)] : [turnedAs(right), turnedAs(left)], i * 100);
      expect(apart(feet.shoe('left', 300, always).position, turnedAs(left).at)).toBeLessThan(0.005);
      expect(apart(feet.shoe('right', 300, always).position, turnedAs(right).at)).toBeLessThan(0.005);
    }
  });

  it('keeps a shoe it saw alone when the other comes, as the foot it turns out to be', () => {
    const feet = new Feet(0.29);
    for (let i = 0; i < 4; i += 1) look(feet, [left], i * 100);
    for (let i = 4; i < 8; i += 1) look(feet, [left, right], i * 100);
    expect(apart(feet.shoe('left', 700, always).position, left.at)).toBeLessThan(0.005);
    expect(apart(feet.shoe('right', 700, always).position, right.at)).toBeLessThan(0.005);
  });

  it('knows two shoes for two that are never seen in one look', () => {
    for (const first of [left, right]) {
      const feet = new Feet(0.29);
      const other = first === left ? right : left;
      // Two looks at one, two at the other, and so on.
      for (let i = 0; i < 24; i += 1) look(feet, [i % 4 < 2 ? first : other], i * 100);
      expect(apart(feet.shoe('left', 2300, always).position, left.at)).toBeLessThan(0.005);
      expect(apart(feet.shoe('right', 2300, always).position, right.at)).toBeLessThan(0.005);
    }
  });

  it('believes a shoe at the second look, and lets one odd find go by', () => {
    const feet = new Feet(0.29);
    look(feet, [right], 0);
    expect(feet.shoe('right', 0, always).visible).toBe(false);
    look(feet, [right], 100);
    expect(feet.shoe('right', 100, always).visible).toBe(true);
    look(feet, [{ at: [0.5, FLOOR, -0.4] }], 200);
    expect(apart(feet.shoe('right', 200, always).position, right.at)).toBeLessThan(0.005);
    // Something small on the floor beside the pair is none of it.
    for (let i = 3; i < 9; i += 1) look(feet, [right, { at: [-0.3, FLOOR, 0.1], size: [0.04, 0.04, 0.1] }], i * 100);
    expect(feet.shoe('left', 800, always).visible).toBe(false);
    // Nor is a shoe that is suddenly in the air, for one look.
    look(feet, [{ at: [0.12, FLOOR + 0.5, 0], tilt: 40 }], 900);
    expect(apart(feet.shoe('right', 900, always).position, right.at)).toBeLessThan(0.005);
  });

  it('takes the better of two finds of one shoe, and leaves one that missed its front', () => {
    const feet = new Feet(0.29);
    for (let i = 0; i < 12; i += 1) look(feet, [left, right], i * 100);
    // The model gives the right shoe twice; the first misses the toe by 10 cm.
    const short: Stood = { at: [0.11, FLOOR, 0.05], heading: 8, size: [0.105, 0.11, 0.19] };
    for (let i = 12; i < 24; i += 1) look(feet, [short, right, left], i * 100);
    expect(apart(feet.shoe('right', 2300, always).position, right.at)).toBeLessThan(0.005);
    // Then for a while only the bad one.
    for (let i = 24; i < 34; i += 1) look(feet, [short, left], i * 100);
    expect(apart(feet.shoe('right', 3300, always).position, right.at)).toBeLessThan(0.005);
  });

  it('is not moved by one look that is off, however long ago the last one was', () => {
    // Three looks a second, as on a slow phone.
    const feet = new Feet(0.29);
    for (let i = 0; i < 12; i += 1) look(feet, [left, right], i * 330);
    look(feet, [left, { ...right, at: [0.11, FLOOR, -0.045] }], 12 * 330);
    expect(apart(feet.shoe('right', 12 * 330, always).position, right.at)).toBeLessThan(0.012);
  });

  it('believes a shoe at the second look on a slow phone too', () => {
    const feet = new Feet(0.29);
    look(feet, [left, right], 0);
    look(feet, [], 900);
    look(feet, [left, right], 1800);
    expect(feet.shoe('left', 1800, always).visible && feet.shoe('right', 1800, always).visible).toBe(true);
  });

  it('follows a shuffle of a few centimetres in little more than half a second', () => {
    const feet = new Feet(0.29);
    for (let i = 0; i < 30; i += 1) look(feet, [left, right], i * 100);
    const on: Stood = { ...right, at: [0.11, FLOOR, -0.035] };
    for (let i = 30; i < 36; i += 1) look(feet, [left, on], i * 100);
    expect(apart(feet.shoe('right', 3500, always).position, on.at)).toBeLessThan(0.01);
  });

  it('holds a standing shoe still while the model wavers', () => {
    const feet = new Feet(0.29);
    // Seeded, so that it wavers the same every time.
    let state = 7;
    const wave = (most: number) => { state = (state * 16807) % 2147483647; return ((state / 2147483647) * 2 - 1) * most; };
    const at: Vec3[] = [];
    const lengths: number[] = [];
    for (let i = 0; i < 80; i += 1) {
      look(feet, [left, { at: [right.at[0] + wave(0.008), FLOOR, wave(0.008)], heading: 8 + wave(3), hidden: Math.max(0, wave(0.19)) }], i * 100);
      const shoe = feet.shoe('right', i * 100, always);
      if (i > 30) { at.push(shoe.position); lengths.push(shoe.length); }
    }
    const step = Math.max(...at.slice(1).map((p, i) => apart(p, at[i])));
    expect(step).toBeLessThan(0.0025);
    expect(Math.max(...at.map((p) => apart(p, right.at)))).toBeLessThan(0.01);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(0.012);
    expect(feet.measured).toBeGreaterThan(LONG * 0.95);
    expect(feet.measured).toBeLessThan(LONG * 1.03);
  });

  it('follows a step closely, and says where it came down', () => {
    const feet = new Feet(0.29);
    const steps: ShoeStep[] = [];
    let time = 0;
    for (; time < 2000; time += 100) steps.push(...look(feet, [left, right], time));
    // Half a metre on in half a second, lifted by 12 cm on the way.
    const swing = (t: number): Stood => ({ at: [0.11, FLOOR + 0.12 * Math.sin(Math.PI * t), -0.5 * t], heading: 8, tilt: 20 * Math.sin(Math.PI * t) });
    let behind = 0;
    for (let t = 0.2; t <= 1; t += 0.2, time += 100) {
      steps.push(...look(feet, [left, swing(t)], time));
      behind = Math.max(behind, Math.abs(feet.shoe('right', time, always).position[2] - swing(t).at[2]));
    }
    for (let i = 0; i < 12; i += 1, time += 100) steps.push(...look(feet, [left, swing(1)], time));
    expect(behind).toBeLessThan(0.09);
    expect(steps.map((step) => step.side)).toEqual(['right']);
    expect(apart(steps[0].position, swing(1).at)).toBeLessThan(0.05);
    expect(steps[0].speed).toBeGreaterThan(0.4);
    expect(apart(feet.shoe('right', time, always).position, swing(1).at)).toBeLessThan(0.02);
    expect(feet.shoe('right', time, always).resting).toBe(true);
    // The other foot never moved.
    expect(apart(feet.shoe('left', time, always).position, left.at)).toBeLessThan(0.005);
  });

  it('lets a shoe go that is no longer there, later where it stood, last where the phone looks away', () => {
    const feet = new Feet(0.29);
    for (let i = 0; i < 4; i += 1) look(feet, [right], i * 100);
    // Three seconds and more without it, but few looks: the phone is slow.
    for (let i = 1; i < 5; i += 1) look(feet, [], i * 1200);
    expect(feet.shoe('right', 4800, always).visible).toBe(true);
    for (let i = 0; i < 12; i += 1) look(feet, [], 4900 + i * 100);
    expect(feet.shoe('right', 6000, () => false).visible).toBe(true);
    expect(feet.shoe('right', 6000, always).visible).toBe(false);
  });

  it('looks the same from the camera when the floor turns out to lie elsewhere', () => {
    const feet = new Feet(0.29);
    for (let i = 0; i < 12; i += 1) look(feet, [left, right], i * 100);
    const eye: Vec3 = [0, 0, 0.35];
    const before = feet.shoe('right', 1100, always);
    feet.resize(1.15, eye);
    const now = feet.shoe('right', 1100, always);
    expect(now.position[1]).toBeCloseTo(FLOOR * 1.15, 3);
    expect(now.length / before.length).toBeCloseTo(1.15, 6);
    const way = (p: Vec3) => { const v = p.map((c, i) => c - eye[i]) as Vec3; const l = Math.hypot(...v); return v.map((c) => c / l) as Vec3; };
    expect(apart(way(now.position), way(before.position))).toBeLessThan(1e-6);
  });

  it('goes on in metres: places, sizes and the measured length grow with the world', () => {
    const feet = new Feet(0.29);
    for (let i = 0; i < 12; i += 1) look(feet, [left, right], i * 100);
    feet.resize(0.5);
    const shoe = feet.shoe('right', 1100, always);
    expect(apart(shoe.position, [0.055, FLOOR / 2, 0])).toBeLessThan(0.005);
    expect(shoe.length).toBeCloseTo(LONG / 2, 2);
    expect(feet.measured).toBeCloseTo(LONG / 2, 2);
  });
});

// ------------------------------------------------------------- the leg

describe('the leg over a shoe', () => {
  const lens: ShoeLens = { width: 360, height: 640, fx: 457, fy: 457, cx: 180, cy: 320 };
  /** As one's own feet are seen, the phone held out before one; and from behind, where the leg hides nearly all of the shoe. */
  const own = camera([0, 0, -0.1], 88);
  const behind = camera([0, 0, 0.3], 72);
  const stood: Stood = { at: [0, FLOOR, 0] };

  const inView = (view = own): ShoeInView => {
    const back = undone(turnOf(view.rotation));
    const { toe, up } = toeAndUp(stood);
    return { position: turned(back, [0, 1, 2].map((i) => stood.at[i] - view.position[i]) as Vec3), turn: after(back, turnOf(rotationFrom(up, toe))), length: LONG, width: 0.105 };
  };

  /** A picture of a floor, a shoe on it and a trouser leg rising from its heel, and where the leg is. `round`: the leg's radius; `heel`: false where the shoe ends under the trousers; `middle`: how far behind the shoe's middle the leg stands; `lean`: how far it goes to the right and back with each metre up. */
  function picture(leg: Vec3, shoe: Vec3, floor: Vec3, width: number, height: number, rect: PictureRect, view: typeof own, { round = 0.055, heel = true, middle = 0.078, lean = [0, 0] } = {}) {
    const data = new Uint8ClampedArray(width * height * 4);
    const truth = new Uint8Array(width * height);
    const turn = turnOf(view.rotation);
    let state = 11;
    const grain = () => { state = (state * 16807) % 2147483647; return (state / 2147483647) * 24 - 12; };
    for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) {
      const u = rect.x + ((i + 0.5) / width) * rect.width;
      const v = rect.y + ((j + 0.5) / height) * rect.height;
      const way = turned(turn, [(u - lens.cx) / lens.fx, -(v - lens.cy) / lens.fy, -1]);
      let colour = floor;
      const down = (h: number) => (FLOOR + h - view.position[1]) / way[1];
      // The shoe: its outline at its top. The leg: rings up from the heel, at (0, 0.078) behind the middle, 5.5 cm round.
      const top = down(0.05);
      const [sx, sz] = [view.position[0] + way[0] * top, view.position[2] + way[2] * top];
      if (Math.abs(sx) < 0.05 && Math.abs(sz) < LONG / 2 && (heel || sz < 0.03)) colour = shoe;
      for (let h = 0.08; h < 0.5; h += 0.01) {
        const t = down(h);
        if (Math.hypot(view.position[0] + way[0] * t - lean[0] * h, view.position[2] + way[2] * t - middle - lean[1] * h) < round) { colour = leg; truth[j * width + i] = 1; break; }
      }
      const shade = grain();
      for (let k = 0; k < 3; k += 1) data[(j * width + i) * 4 + k] = colour[k] + shade;
      data[(j * width + i) * 4 + 3] = 255;
    }
    return { data, truth };
  }

  const right = ([leg, shoe, floor]: readonly Vec3[], view = own) => {
    const shoeInView = inView(view);
    const rect = legRect(shoeInView, lens);
    if (!rect) throw new Error('not in view');
    const k = 104 / Math.max(rect.width, rect.height);
    const [w, h] = [Math.round(rect.width * k), Math.round(rect.height * k)];
    const { data, truth } = picture(leg, shoe, floor, w, h, rect, view);
    const found = findLeg({ width: w, height: h, data }, rect, lens, shoeInView);
    let [both, either] = [0, 0];
    truth.forEach((is, i) => {
      const said = found.leg[i] > 0.5;
      if (is && said) both += 1;
      if (is || said) either += 1;
    });
    return { overlap: both / either, told: found.told };
  };

  const LOOKS: Vec3[][] = [
    // Blue jeans, a white shoe, a brown floor; then a dark leg over a grey shoe on red.
    [[40, 60, 110], [230, 228, 222], [130, 95, 60]],
    [[35, 34, 38], [120, 120, 122], [150, 40, 50]],
  ];

  it('is found by its own colours', () => {
    for (const look of LOOKS) {
      const { overlap, told } = right(look);
      expect(told).toBeGreaterThan(0.9);
      expect(overlap).toBeGreaterThan(0.85);
    }
  });

  it('is found from behind, where it hides nearly all of the shoe', () => {
    for (const look of LOOKS) expect(right(look, behind).overlap).toBeGreaterThan(0.8);
  });

  /** A look at a picture of these colours, and what it says of a place 3.5 cm over the floor, `x` to the right of the shoe's middle and `z` behind it. */
  const lookAt = ([leg, shoe, floor]: readonly Vec3[], how = {}, before: LegMemory | null = null, view = own) => {
    const shoeInView = inView(view);
    const rect = legRect(shoeInView, lens) as PictureRect;
    const k = 104 / Math.max(rect.width, rect.height);
    const [w, h] = [Math.round(rect.width * k), Math.round(rect.height * k)];
    const found = findLeg({ width: w, height: h, data: picture(leg, shoe, floor, w, h, rect, view, how).data }, rect, lens, shoeInView, before);
    const turnBack = undone(turnOf(view.rotation));
    const at = (x: number, z: number) => {
      const p = turned(turnBack, [x - view.position[0], FLOOR + 0.035 - view.position[1], z - view.position[2]]);
      const [u, v] = [lens.cx + (lens.fx * p[0]) / -p[2], lens.cy - (lens.fy * p[1]) / -p[2]];
      return found.leg[Math.floor(((v - rect.y) / rect.height) * h) * w + Math.floor(((u - rect.x) / rect.width) * w)];
    };
    return { ...found, at };
  };

  it('hides what lies behind it, seen from above: a boot has a back that slippers under trousers have not', () => {
    const { at } = lookAt(LOOKS[0]);
    // Along the shoe's middle, 17 to 23 cm behind its own; and beside its toe, where nothing is hidden.
    for (const z of [0.17, 0.2, 0.23]) expect(at(0, z)).toBeGreaterThan(0.8);
    for (const x of [-0.07, 0, 0.07]) expect(at(x, -0.1)).toBeLessThan(0.1);
  });

  it('hides the heel beside it as well where the floor goes on up to the trousers, and not where a heel is to be seen', () => {
    for (const look of LOOKS) {
      const under = lookAt(look, { round: 0.035, heel: false });
      const seenThere = lookAt(look, { round: 0.035 });
      for (const x of [-0.052, 0.052]) {
        expect(under.at(x, 0.1)).toBeGreaterThan(0.7);
        expect(seenThere.at(x, 0.1)).toBeLessThan(0.3);
        // Further out the other foot may stand, and in front of the hem the shoe shows.
        expect(under.at(x * 1.8, 0.1)).toBeLessThan(0.1);
        expect(under.at(x, -0.06)).toBeLessThan(0.1);
      }
    }
  });

  it('does not spread over the front of a shoe as dark as the trousers, seen from over the ankle', () => {
    const above = camera([0, 0, 0.1], 85);
    for (const shoe of [[44, 48, 48], [48, 50, 54]] as Vec3[]) {
      const { at } = lookAt([[30, 34, 44], shoe, [150, 130, 100]], {}, null, above);
      const front = [-0.12, -0.1, -0.08, -0.06, -0.04].flatMap((z) => [-0.025, 0, 0.025].map((x) => at(x, z)));
      expect(front.reduce((sum, v) => sum + v, 0) / front.length).toBeLessThan(0.05);
      expect(at(0, 0.1)).toBeGreaterThan(0.8);
    }
  });

  it('is found where it leans further over the shoe than before, within a few looks', () => {
    for (const look of LOOKS) {
      let { memory } = lookAt(look);
      let reached = 0;
      for (let n = 0; n < 6; n += 1) {
        const next = lookAt(look, { middle: 0.02 }, memory);
        memory = next.memory;
        reached = next.at(0, 0.0);
      }
      expect(reached).toBeGreaterThan(0.8);
    }
  });

  it('says which way it goes up out of the shoe', () => {
    for (const look of LOOKS) {
      const upright = lookAt(look).way;
      expect(Math.hypot(...upright)).toBeCloseTo(1, 6);
      expect(upright[1]).toBeGreaterThan(0.93);
      // Back to the one who wears it, and to either side (the shoe's X is its own left).
      for (const side of [-1, 1]) {
        const { way } = lookAt(look, { lean: [0.55 * side, 0.45] });
        expect(way[0] * -side).toBeGreaterThan(0.15);
        expect(way[2]).toBeLessThan(-0.08);
      }
      // One odd look does not turn it round.
      const first = lookAt(look, { lean: [0.55, 0.3] });
      const next = lookAt(look, { lean: [-0.55, 0.3] }, first.memory);
      expect(next.memory.slopes[0]).toBeLessThan(0);
      expect(first.memory.slopes[0]).toBeLessThan(0);
    }
  });

  it('is an average leg where trousers and shoes look alike', () => {
    const { overlap, told } = right([[30, 30, 32], [30, 30, 32], [170, 160, 150]]);
    expect(told).toBeLessThan(0.3);
    expect(overlap).toBeGreaterThan(0.5);
  });

  it('is not looked for where the shoe is out of the picture', () => {
    expect(legRect({ ...inView(), position: [3, 0, -1] }, lens)).toBeNull();
    expect(legRect({ ...inView(), position: [0, 0, 2] }, lens)).toBeNull();
  });
});

// ------------------------------------------------------ on a session

describe('on a session', () => {
  let now = 1000;
  let spies: jest.SpyInstance[] = [];
  const context = { drawImage: jest.fn(), getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(90) }), fillRect: jest.fn(), putImageData: jest.fn() };

  beforeEach(() => {
    now = 1000;
    spies = [
      jest.spyOn(performance, 'now').mockImplementation(() => now),
      jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function got(this: HTMLCanvasElement) { return { ...context, canvas: this } as unknown as null; }),
    ];
  });
  afterEach(() => spies.forEach((spy) => spy.mockRestore()));

  /** A session whose world, floor and phone a test moves, and a model that sees its shoes. */
  async function stage(shoes: Stood[], floor: number | null = FLOOR) {
    const world = { shoes, floor, view: camera(), hits: null as number | null };
    const listeners = { frame: [] as Array<(f: unknown) => void>, reset: [] as Array<() => void>, rescale: [] as Array<(k: number) => void> };
    let frame: ARCameraFrame | null = null;
    const session: ShoesCamera = {
      onFrame: (callback) => { listeners.frame.push(callback); return () => { listeners.frame.splice(listeners.frame.indexOf(callback), 1); }; },
      cameraFrame: () => frame,
      get floor() { return world.floor === null ? null : { centre: [0, world.floor, 0] as Vec3 }; },
      hitTest: () => (world.hits === null ? null : { position: [0, world.hits, 0], upright: false, kind: 'points' }),
      onReset: (callback) => { listeners.reset.push(callback); return () => undefined; },
      onRescale: (callback) => { listeners.rescale.push(callback); return () => undefined; },
    };
    const mask = { width: 4, height: 6, leg: new Float32Array(24).fill(1), told: 0.8, way: [0, 1, 0] as Vec3, memory: { lean: 0, slopes: [0, 0] as [number, number], scores: [0], told: 0.8, hidden: [0, 0] as [number, number] } };
    const detector = {
      aside: true,
      look: jest.fn(async (_picture: unknown, _lens: ShoeLens, _cut: PictureRect) => world.shoes.map((shoe) => seen(shoe, world.view, 0.7))),
      leg: jest.fn(async (_rect: PictureRect, _size: readonly [number, number]) => mask),
      reset: jest.fn(),
      close: jest.fn(),
    };
    const make: ShoeDetectorFactory = async () => detector;
    // The files come from nowhere here: only the detector is made.
    const load = jest.spyOn(ShoeLoad.prototype, 'load').mockImplementation(() => make({ folder: '/', bytes: new Map(), confidence: 0.15 }));
    const module = await Shoes.create({ session, objectron: { folder: '/objectron/' }, detector: make, every: 100 });
    await module.prepare();
    load.mockRestore();
    const run = async (frames: number) => {
      for (let i = 0; i < frames; i += 1) {
        now += 33;
        frame = { image: document.createElement('video'), width: 360, height: 640, fx: 457, fy: 457, cx: 180, cy: 320, ...world.view, time: now } as unknown as ARCameraFrame;
        for (const callback of [...listeners.frame]) callback({});
        // (What the model says is taken in before the next frame.)
        for (let k = 0; k < 14; k += 1) await Promise.resolve();
      }
    };
    return { world, listeners, detector, shoes: module, run };
  }

  it('finds both shoes, says how long they are, and holds them as the phone moves', async () => {
    const { shoes, run, world, detector } = await stage([{ at: [-0.11, FLOOR, 0] }, { at: [0.11, FLOOR, 0] }]);
    expect(shoes.ready).toBe(true);
    expect(shoes.waitingFor).toBe('shoes');
    await run(60);
    expect(shoes.waitingFor).toBeNull();
    expect(apart(shoes.left.position, [-0.11, FLOOR, 0])).toBeLessThan(0.005);
    expect(apart(shoes.right.position, [0.11, FLOOR, 0])).toBeLessThan(0.005);
    expect(shoes.details.length).toBeCloseTo(LONG, 2);
    expect(shoes.details.found).toBe(2);
    expect(shoes.details.aside).toBe(true);
    expect(shoes.left.leg).toMatchObject({ width: 4, height: 6, told: 0.8 });
    // The model is shown a part of the picture, never quite the same one.
    const cuts = detector.look.mock.calls.map(([, , cut]) => cut);
    expect(cuts.every(({ x, y, width, height }) => x === 0 && width === 360 && height === 480 && y >= 0 && y <= 160)).toBe(true);
    expect(new Set(cuts.slice(-5).map(({ y }) => y)).size).toBeGreaterThan(1);
    // Far apart until both feet are known, near them from then on.
    const spreadOf = (some: PictureRect[]) => Math.max(...some.map(({ y }) => y)) - Math.min(...some.map(({ y }) => y));
    expect(spreadOf(cuts.slice(-5))).toBeLessThan(60);
    world.view = camera([0.2, 0.1, 0.4], 62);
    await run(12);
    expect(apart(shoes.left.position, [-0.11, FLOOR, 0])).toBeLessThan(0.005);
  });

  it('draws none until the floor is known, and takes what lies round the feet for it until it is found', async () => {
    const { shoes, run, world } = await stage([{ at: [-0.11, FLOOR, 0] }, { at: [0.11, FLOOR, 0] }], null);
    await run(20);
    expect(shoes.waitingFor).toBe('floor');
    expect(shoes.left.visible).toBe(false);
    expect(shoes.details.found).toBe(2);
    world.hits = FLOOR;
    await run(20);
    expect(shoes.left.visible).toBe(true);
    expect(apart(shoes.left.position, [-0.11, FLOOR, 0])).toBeLessThan(0.005);
    expect(shoes.waitingFor).toBeNull();
  });

  it('keeps them as they look when the floor turns out to lie lower', async () => {
    const { shoes, run, world } = await stage([{ at: [-0.11, FLOOR, 0] }, { at: [0.11, FLOOR, 0] }]);
    await run(60);
    world.floor = FLOOR * 1.12;
    await run(4);
    // (Seen from the same place, a shoe on a lower floor is a larger one farther off.)
    expect(shoes.right.length).toBeCloseTo(LONG * 1.12, 2);
    expect(shoes.right.position[1]).toBeCloseTo(FLOOR * 1.12, 2);
    expect(shoes.right.position[0]).toBeCloseTo(0.11 * 1.12, 2);
  });

  it('does not believe a shoe at the very edge of the picture', async () => {
    const { shoes, run, detector } = await stage([{ at: [0, FLOOR, 0.6] }]);
    await run(40);
    expect(detector.look).toHaveBeenCalled();
    expect(shoes.right.visible || shoes.left.visible).toBe(false);
  });

  it('goes with the world as it is put in metres, and forgets as it starts afresh', async () => {
    const { shoes, run, listeners, detector } = await stage([{ at: [-0.11, FLOOR, 0] }, { at: [0.11, FLOOR, 0] }]);
    await run(40);
    listeners.rescale.forEach((callback) => callback(0.5));
    listeners.frame.forEach((callback) => callback({}));
    expect(apart(shoes.right.position, [0.055, FLOOR / 2, 0])).toBeLessThan(0.005);
    listeners.reset.forEach((callback) => callback());
    listeners.frame.forEach((callback) => callback({}));
    expect(shoes.right.visible).toBe(false);
    expect(detector.reset).toHaveBeenCalled();
  });

  it('gives up after three looks that fail one after another, with words for people', async () => {
    const { shoes, run, detector } = await stage([{ at: [0, FLOOR, 0] }]);
    const said: unknown[] = [];
    shoes.onError((err) => said.push(err));
    detector.look.mockRejectedValue(new Error('gone'));
    await run(20);
    expect(detector.look).toHaveBeenCalledTimes(3);
    expect(String((shoes.error as Error).message)).toMatch(/stopped working/);
    expect(said).toHaveLength(1);
  });

  it('wears a model: put where the shoe is, a little larger, its leg taken out of the picture softly', async () => {
    const { shoes, run, world } = await stage([{ at: [-0.11, FLOOR, 0], heading: 20 }, { at: [0.11, FLOOR, 0] }]);
    const worn = new WornShoe(THREE, shoes, 'left', { size: [0.1, 0.12, 0.3], cover: 1.06 });
    expect(worn.object.visible).toBe(false);
    await run(60);
    expect(worn.object.visible).toBe(true);
    // (What it is longer lies ahead: the slipper's toe shows first.)
    const ahead = LONG * 0.06 * 0.35;
    expect(apart(worn.object.position.toArray() as Vec3, [-0.11 + ahead * Math.sin(20 * DEG), FLOOR, -ahead * Math.cos(20 * DEG)])).toBeLessThan(0.005);
    expect(worn.object.scale.z * 0.3).toBeCloseTo(LONG * 1.06, 2);
    const toe = new THREE.Vector3(0, 0, 1).applyQuaternion(worn.object.quaternion);
    expect(toe.x).toBeCloseTo(Math.sin(20 * DEG), 2);
    const over = worn.object.getObjectByName('quar-leg-over') as THREE.Mesh;
    const inside = worn.object.getObjectByName('quar-leg-inside') as THREE.Mesh;
    expect([over.visible, inside.visible]).toEqual([true, false]);
    worn.legWay = 'inside';
    expect([over.visible, inside.visible]).toEqual([false, true]);
    // The leg comes out of the model's own opening, the way it was seen to go.
    const { open, way } = (inside.material as THREE.ShaderMaterial).uniforms as Record<string, { value: THREE.Vector4 }>;
    expect(open.value.y).toBeCloseTo(0.162, 3);
    worn.opening = { high: 0.08, wide: 0.06, back: -0.15, front: -0.05 };
    expect(open.value.x).toBeLessThan(0.03);
    expect(open.value.x).toBeGreaterThan(0.025);
    expect([open.value.y, open.value.z]).toEqual([0.08, -0.1]);
    expect(way.value.clone().normalize().y).toBeCloseTo(1, 6);
    worn.legWay = null;
    expect([over.visible, inside.visible]).toEqual([false, false]);
    world.shoes = [];
    await run(200);
    expect(worn.object.visible).toBe(false);
    worn.dispose();
    shoes.close();
  });

  it('stretches a model to the width of what is under it, and no further than a quarter', () => {
    const size: [number, number, number] = [0.1, 0.12, 0.3];
    expect(WornShoe.scaleOver({ width: 0.1, length: 0.3 }, size, 1)).toEqual([1, 1, 1]);
    expect(WornShoe.scaleOver({ width: 0.12, length: 0.3 }, size, 1)[0]).toBeCloseTo(1.2, 6);
    expect(WornShoe.scaleOver({ width: 0.2, length: 0.3 }, size, 1)[0]).toBeCloseTo(1.24, 6);
    expect(WornShoe.scaleOver({ width: 0.05, length: 0.3 }, size, 1)[0]).toBe(1);
  });

  it('says what is missing', async () => {
    await expect(Shoes.create({ session: {} as ShoesCamera, objectron: { folder: '/' } })).rejects.toThrow(/session/);
    await expect(Shoes.create({ session: { onFrame: () => () => undefined, cameraFrame: () => null }, objectron: { folder: '' } })).rejects.toThrow(/Objectron/);
  });
});
