/**
 * The tracker in a worker: the page's side (`TrackerWorker`) and the
 * worker's (`serveTracker`), joined here by a stand-in worker that passes
 * messages between them the way a browser does (later, in order).
 *
 * The engine is a stand-in that notes what it was given and in what order.
 * That the real engine gives the same poses in a worker as on the page is
 * for the tests of the built package (`tests/wasm`), and that the demos work
 * with it for the site's tests.
 */

import { TrackerWorker } from '../../session/engine/remote';
import { serveTracker, type FrameResult, type FrameUnread, type FromWorker, type ToWorker, type WorkerScope } from '../../session/engine/worker';
import { keepsItsWorld, type EngineModule } from '../../session/engine/tracker';
import type { Grey } from '../../session/engine/videoframe';
import type { Landing, Surface } from '../../ar/Tracker6DoF';
import { FakeFrame, scene, unturned } from './cameraFrames';

/** What the stand-in engine was given, in order. */
let heard: string[] = [];
/** Engine numbers the stand-in gives out; a place with x over 1000 is refused. */
let engineAnchors: Array<[number, number, number] | null> = [];
/** Throw on the next frame. */
let breakNextFrame = false;
/** The pixels of the last frame the stand-in engine was given. */
let lastPixels: Uint8Array | null = null;

class StandInTracker {
  frames = 0;
  upSource = 'assumed';
  surfacesChanged = 1;
  /** The lens it goes by; asked to, it finds with the second frame that it is 66 degrees. */
  lens = 70;
  finds = false;
  /**
   * With the fourth frame the stand-in puts its world in metres, every
   * position made 0.8 as large; with the sixth it measures the part it
   * stands on again, and makes it 1.1 times as large.
   */
  metric = false;
  applied = 0;
  again = 0;
  /** The typical point of the scene is this far away. */
  scale = 1.5;

  constructor(readonly width: number, readonly height: number) {
    heard.push(`made ${width}x${height}`);
  }

  set_field_of_view(degrees: number): boolean {
    heard.push(`lens ${degrees}`);
    this.lens = degrees;
    return true;
  }

  set_finding_the_lens(within: number): void {
    heard.push(`finds the lens within ${within}`);
    this.finds = within > 0;
  }

  get_field_of_view(): number {
    return this.lens;
  }

  lens_doubt(): number {
    return this.finds && this.frames >= 2 ? 0.02 : NaN;
  }

  frames_turned(): number {
    return 0;
  }

  set_gyro_reading(order: string, delay: number): boolean {
    heard.push(`reading ${order} ${delay}`);
    return true;
  }

  push_rotation_rate(t: number): void {
    heard.push(`motion ${t}`);
  }

  push_orientation(t: number): void {
    heard.push(`orientation ${t}`);
    this.upSource = 'sensor';
  }

  push_acceleration(t: number, x: number, _y: number, _z: number, gx: number): void {
    heard.push(`acceleration ${t} ${x} ${gx}`);
  }

  units(): string {
    return this.metric ? 'metres' : 'assumed';
  }

  metres_waiting_for(): string {
    return this.metric ? '' : 'motion';
  }

  metres_progress(): number {
    return this.metric ? 1 : 0.5;
  }

  metres_measured_again(): number {
    return this.again;
  }

  metres_per_unit(): number {
    return this.metric ? 1.02 : this.frames >= 2 ? 0.8 : NaN;
  }

  frame_report() {
    return { metres_applied: this.applied };
  }

  process_frame_at(rgba: Uint8Array, width: number, height: number, t: number) {
    if (breakNextFrame) {
      breakNextFrame = false;
      throw new Error('unreachable');
    }
    heard.push(`frame ${t} ${rgba.length} ${width}x${height}`);
    lastPixels = rgba.slice();
    this.frames += 1;
    this.applied = 0;
    if (this.finds && this.frames === 2) this.lens = 66;
    if (this.frames === 4) {
      this.metric = true;
      this.applied = 0.8;
    }
    if (this.frames === 6) {
      this.again += 1;
      this.applied = 1.1;
    }
    return this.frames === 1 ? null : { rotation: [0, 0, 0, 1], translation: [0.1 * this.frames, 0, 0] };
  }

  hit_test(x: number, _y: number): Landing | null {
    if (this.frames < 2) return null;
    return { kind: 'surface', surface: 3, position: [x / 100, 1, 2], normal: [0, -1, 0], distance: 2, upright: false, points: 12 };
  }

  place_anchor(x: number, y: number, z: number): number | undefined {
    if (x > 1000) return undefined;
    engineAnchors.push([x, y, z]);
    return engineAnchors.length - 1;
  }

  anchor_pose(id: number) {
    const place = engineAnchors[id];
    // Each frame the engine puts its map right by a centimetre.
    return place
      ? { position: [place[0] + 0.01 * this.frames, place[1], place[2]], rotation: [0, 0, 0, 1], scale: this.metric ? 0.8 : 1, located: id % 2 === 0 }
      : null;
  }

  remove_anchor(id: number): boolean {
    heard.push(`remove ${id}`);
    engineAnchors[id] = null;
    return true;
  }

  surfaces(): Surface[] {
    return [{ id: 7, upright: false, floor: true, centre: [0, 1, 2], normal: [0, -1, 0], outline: [], area: 1, points: 20, thickness: 0.01, changed: this.surfacesChanged, took_over: [] }];
  }

  get_up(): number[] {
    return this.upSource === 'assumed' ? [0, -1, 0] : [0, -0.8, 0.6];
  }

  up_source(): string {
    return this.upSource;
  }

  tracked_points(): number {
    return 90;
  }

  map_point_count(): number {
    return 10 * this.frames;
  }

  get_scale(): number {
    return this.scale;
  }

  set_scale(scale: number): void {
    heard.push(`scale ${scale}`);
    this.scale = scale;
  }

  gyro_status(): string {
    return this.frames > 2 ? 'used' : 'checking';
  }

  gyro_waiting_for(): string {
    return this.frames > 2 ? '' : 'turning';
  }

  gyro_axis_order(): string {
    return 'webkit';
  }

  gyro_delay_ms(): number {
    return 41.5;
  }

  free(): void {
    heard.push('freed');
  }
}

const standInEngine = { Tracker6DoFHandle: StandInTracker, version: () => 'stand-in' } as unknown as EngineModule;

/** Let everything posted so far be delivered, both ways. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A worker's global scope, as `serveTracker` sees it, whose messages go to `page`. */
class StandInScope implements WorkerScope {
  onmessage: ((event: MessageEvent) => void) | null = null;
  sent: FromWorker[] = [];
  page: ((message: FromWorker) => void) | null = null;

  postMessage(message: unknown): void {
    this.sent.push(message as FromWorker);
    setTimeout(() => this.page?.(message as FromWorker), 0);
  }

  /** As if the page had posted `message`. */
  give(message: ToWorker): void {
    setTimeout(() => this.onmessage?.({ data: message } as MessageEvent), 0);
  }
}

/** The engine each new stand-in worker serves, if not the stand-in engine. */
let engineForWorkers: EngineModule | Promise<EngineModule> = standInEngine;
let workers: StandInWorker[] = [];

/** A `Worker` that runs `serveTracker` in this thread. */
class StandInWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly scope = new StandInScope();
  posted: ToWorker[] = [];
  terminated = false;

  constructor(readonly url: string | URL, readonly options: WorkerOptions) {
    workers.push(this);
    this.scope.page = (message) => {
      if (!this.terminated) this.onmessage?.({ data: message } as MessageEvent);
    };
    serveTracker(engineForWorkers, this.scope);
  }

  postMessage(message: ToWorker): void {
    if (this.terminated) return;
    this.posted.push(message);
    this.scope.give(message);
  }

  terminate(): void {
    this.terminated = true;
  }
}

beforeEach(() => {
  heard = [];
  engineAnchors = [];
  breakNextFrame = false;
  lastPixels = null;
  workers = [];
  engineForWorkers = standInEngine;
  (globalThis as unknown as { Worker: unknown }).Worker = StandInWorker;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** A frame of the given size, its pixels all grey. */
function frame(width = 4, height = 2) {
  return { data: new Uint8ClampedArray(width * height * 4).fill(128), width, height };
}

/** Hand a frame over and wait for what the worker says about it. */
async function track(remote: TrackerWorker, time: number, size = frame()): Promise<FrameResult> {
  let result: FrameResult | null = null;
  remote.track(size, time, (said) => {
    result = said;
  });
  expect(remote.busy).toBe(true);
  await settle();
  await settle();
  if (!result) throw new Error('No result came back');
  return result;
}

describe('TrackerWorker with serveTracker', () => {
  it('starts once the worker has loaded the engine, and says which engine', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    expect(remote.version).toBe('stand-in');
    expect(workers[0].options).toEqual({ type: 'module' });
  });

  it('starts from a function that makes the worker, as a page built with a bundler hands it', async () => {
    const made: Worker[] = [];
    const remote = await TrackerWorker.start(() => {
      const worker = new Worker('bundled-worker.js', { type: 'module' });
      made.push(worker);
      return worker;
    });
    expect(remote.version).toBe('stand-in');
    expect(made).toHaveLength(1);
    expect(workers).toHaveLength(1);
  });

  it('hands the tracker the sensors\' readings before a frame given after them, in the order they came', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.push_rotation_rate(5, 1, 2, 3, 0); // before there is a tracker: let go, as on the page
    remote.begin(4, 2, 68, 0, { order: 'webkit', delay: 40 });
    remote.push_rotation_rate(10, 1, 2, 3, 0);
    remote.push_acceleration(10, 0.5, 0, 0, Number.NaN, 0, 0, 0);
    remote.push_orientation(12, 0, 80, 0, 0);
    remote.push_rotation_rate(15, 1, 2, 3, 0);
    await track(remote, 20);
    remote.push_rotation_rate(25, 1, 2, 3, 0);
    await track(remote, 30);
    expect(heard).toEqual([
      'made 4x2',
      'lens 68',
      'reading webkit 40',
      'motion 10',
      'acceleration 10 0.5 NaN',
      'orientation 12',
      'motion 15',
      'frame 20 32 4x2',
      'motion 25',
      'frame 30 32 4x2',
    ]);
    expect(remote.busy).toBe(false);
  });

  it('says what lens a frame was tracked with, and how sure of it the engine is where it was asked to find it', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 72, 0.05, null);
    await track(remote, 20);
    expect(heard).toEqual(['made 4x2', 'lens 72', 'finds the lens within 0.05', 'frame 20 32 4x2']);
    expect(remote.latest?.fieldOfView).toBe(72);
    expect(remote.gyro.lens_doubt()).toBeNaN();
    await track(remote, 30);
    expect(remote.latest?.fieldOfView).toBe(66);
    expect(remote.gyro.lens_doubt()).toBe(0.02);
    expect(remote.gyro.get_field_of_view()).toBe(66);
    // The next tracker is another: it has found nothing yet.
    remote.begin(4, 2, 72, 0, null);
    expect(remote.gyro.lens_doubt()).toBeNaN();
    await settle();
  });

  it('waits for the engine to load before it does anything asked of it, and then does it all in order', async () => {
    let load: (engine: EngineModule) => void = () => undefined;
    const scope = new StandInScope();
    serveTracker(new Promise<EngineModule>((resolve) => { load = resolve; }), scope);
    scope.give({ type: 'begin', generation: 1, width: 4, height: 2, fieldOfView: 70, lensWithin: 0, gyroReading: null });
    scope.give({ type: 'motion', t: 3, alpha: 0, beta: 0, gamma: 0, angle: 0 });
    scope.give({ type: 'frame', generation: 1, seq: 1, data: new ArrayBuffer(32), width: 4, height: 2, time: 8, hits: [] });
    await settle();
    expect(heard).toEqual([]);
    expect(scope.sent).toEqual([]);
    load(standInEngine);
    await settle();
    expect(scope.sent.map((message) => message.type)).toEqual(['ready', 'result']);
    expect(heard).toEqual(['made 4x2', 'lens 70', 'motion 3', 'frame 8 32 4x2']);
  });

  it('says after each frame where the camera is, which way is up and how the gyroscope is read', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    const first = await track(remote, 10);
    expect(first.pose).toBeNull();
    expect(first.upSource).toBe('assumed');
    expect(remote.upSource).toBe('assumed');
    remote.push_orientation(15, 0, 80, 0, 0);
    const second = await track(remote, 20);
    expect(second.pose).toEqual({ rotation: [0, 0, 0, 1], translation: [0.2, 0, 0] });
    expect(remote.upSource).toBe('sensor');
    expect(remote.up).toEqual([0, -0.8, 0.6]);
    expect(remote.mapPoints).toBe(20);
    expect(remote.scale).toBe(1.5);
    expect(second.points).toBe(90);
    expect(remote.gyro.gyro_status()).toBe('checking');
    expect(remote.gyro.gyro_waiting_for()).toBe('turning');
    await track(remote, 30);
    expect(remote.gyro.gyro_status()).toBe('used');
    expect(remote.gyro.gyro_axis_order()).toBe('webkit');
    expect(remote.gyro.gyro_delay_ms()).toBe(41.5);
  });

  it('says how the measure of metres stands, and the frames in which the world was put in metres and measured again', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    expect(remote.metres).toEqual({ units: 'assumed', waiting: 'readings', progress: 0, applied: 0, again: 0, perUnit: NaN }); // before any frame
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    remote.place_anchor(1, 2, 3);
    const before = await track(remote, 20);
    expect(before.metres).toEqual({ units: 'assumed', waiting: 'motion', progress: 0.5, applied: 0, again: 0, perUnit: 0.8 });
    expect(remote.anchor_pose(0)?.scale).toBe(1);
    await track(remote, 30);
    const measured = await track(remote, 40);
    expect(measured.metres).toEqual({ units: 'metres', waiting: '', progress: 1, applied: 0.8, again: 0, perUnit: 1.02 });
    expect(remote.metres.units).toBe('metres');
    // The anchor was made smaller with the world.
    expect(remote.anchor_pose(0)?.scale).toBe(0.8);
    // Only in that frame.
    expect((await track(remote, 50)).metres.applied).toBe(0);
    // The part of the map it stands on measured again, in its own frame.
    expect((await track(remote, 60)).metres).toEqual({ units: 'metres', waiting: '', progress: 1, applied: 1.1, again: 1, perUnit: 1.02 });
    expect((await track(remote, 70)).metres).toEqual({ units: 'metres', waiting: '', progress: 1, applied: 0, again: 1, perUnit: 1.02 });
  });

  it('makes the world larger between frames when the page asks, before the frame asked after it', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    remote.rescale(2);
    remote.rescale(Number.NaN); // not a factor: not even sent
    remote.rescale(0);
    const after = await track(remote, 20);
    expect(heard.slice(-2)).toEqual(['scale 3', 'frame 20 32 4x2']);
    expect(workers[0].posted.filter((message) => message.type === 'rescale')).toHaveLength(1);
    expect(after.scale).toBe(3);
    expect(remote.scale).toBe(3);
    // The engine's own measure did not change it: the page, which asked, knows.
    expect(after.metres.applied).toBe(0);
  });

  it('sends the surfaces when they change, and not otherwise', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    expect((await track(remote, 10)).surfaces).toHaveLength(1);
    expect((await track(remote, 20)).surfaces).toBeNull();
    expect(remote.surfaces.map((surface) => surface.id)).toEqual([7]);
    // The engine changes the surface's outline.
    jest.spyOn(StandInTracker.prototype, 'surfaces').mockImplementation(function (this: StandInTracker) {
      return [{ id: 7, upright: false, floor: true, centre: [0, 1, 2], normal: [0, -1, 0], outline: [], area: 2, points: 30, thickness: 0.01, changed: 3, took_over: [] }];
    });
    const changed = await track(remote, 30);
    expect(changed.surfaces?.[0].area).toBe(2);
    expect(remote.surfaces[0].area).toBe(2);
  });

  it('answers a hit test from the next frame on, and for as long as it keeps being asked', async () => {
    let now = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    expect(remote.landing(180, 320)).toBeNull(); // not asked about before
    await track(remote, 20);
    const landing = remote.landing(180.1, 319.9); // the same pixel, as near as matters
    expect(landing).toEqual({ kind: 'surface', surface: 3, position: [1.8, 1, 2], normal: [0, -1, 0], distance: 2, upright: false, points: 12 });
    now += 500;
    await track(remote, 30);
    expect(workers[0].posted.filter((m) => m.type === 'frame').map((m) => (m as { hits: number[] }).hits)).toEqual([[], [180, 320], [180, 320]]);
    now += 1500; // not asked about for a second and a half
    await track(remote, 40);
    const frames = workers[0].posted.filter((m) => m.type === 'frame') as Array<{ hits: number[] }>;
    expect(frames[frames.length - 1].hits).toEqual([]);
    expect(remote.landing(180, 320)).toBeNull();
  });

  it('keeps anchors under the page\'s own numbers, moves them as the engine does, and lets go of one refused', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    const refused = remote.place_anchor(2000, 0, 0); // the stand-in engine refuses it
    const first = remote.place_anchor(1, 2, 3);
    const second = remote.place_anchor(4, 5, 6);
    expect(remote.place_anchor(Number.NaN, 0, 0)).toBeUndefined(); // not a place: not even sent
    expect([refused, first, second]).toEqual([0, 1, 2]);
    // Answered at once, as placed, until the worker has said otherwise.
    expect(remote.anchor_pose(1)).toEqual({ position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: 1, located: true });
    expect(remote.anchor_pose(refused as number)?.position).toEqual([2000, 0, 0]);
    await track(remote, 20);
    expect(remote.anchor_pose(refused as number)).toBeNull();
    // The engine numbered them 0 and 1; the page knows them as 1 and 2.
    const one = remote.anchor_pose(1);
    const two = remote.anchor_pose(2);
    expect(one?.position[0]).toBeCloseTo(1.02, 12);
    expect(one?.position.slice(1)).toEqual([2, 3]);
    expect(one?.rotation).toEqual([0, 0, 0, 1]);
    expect(one?.located).toBe(true);
    expect(two?.position[0]).toBeCloseTo(4.02, 12);
    expect(two?.located).toBe(false);
    expect(remote.remove_anchor(1)).toBe(true);
    expect(remote.anchor_pose(1)).toBeNull();
    await track(remote, 30);
    expect(heard).toContain('remove 0');
    expect(remote.anchor_pose(1)).toBeNull();
    expect(remote.anchor_pose(2)?.position[0]).toBeCloseTo(4.03, 12);
  });

  it('answers at once for an anchor just placed, as the engine on the page does until its next frame', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    expect(remote.anchor_pose(0)).toBeNull(); // not a number in use
    const id = remote.place_anchor(0.25, -0.5, 1.5) as number;
    // Where it was placed, the world neither turned under it nor made
    // larger, and on the part of the map the tracker stands on.
    expect(remote.anchor_pose(id)).toEqual({ position: [0.25, -0.5, 1.5], rotation: [0, 0, 0, 1], scale: 1, located: true });
    // A place the engine measures as no length at all: refused, as there.
    expect(remote.place_anchor(1e200, 0, 0)).toBeUndefined();
    expect(remote.place_anchor(0, Number.POSITIVE_INFINITY, 0)).toBeUndefined();
    expect(workers[0].posted.filter((message) => message.type === 'place')).toHaveLength(1);
    // The worker's answer for the next frame replaces it: the stand-in
    // engine puts its map right by a centimetre a frame.
    await track(remote, 20);
    expect(remote.anchor_pose(id)?.position[0]).toBeCloseTo(0.27, 12);
    expect(remote.anchor_pose(id)?.position.slice(1)).toEqual([-0.5, 1.5]);
  });

  it('keeps an anchor placed while a frame is with the worker through that frame\'s answer, which does not list it', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    // A frame on its way when something is placed: the worker tracks it
    // before it places the anchor, and its answer does not list it.
    let answer: FrameResult | null = null;
    remote.track(frame(), 20, (said) => {
      answer = said;
    });
    const id = remote.place_anchor(1, 2, 3) as number;
    await settle();
    await settle();
    expect((answer as FrameResult | null)?.anchors).toEqual([]);
    expect(remote.anchor_pose(id)).toEqual({ position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: 1, located: true });
    // The answer for the frame after it does.
    const next = await track(remote, 30);
    expect(next.anchors.map((anchor) => anchor.id)).toEqual([id]);
    expect(remote.anchor_pose(id)?.position[0]).toBeCloseTo(1.03, 12);
  });

  it('keeps a thing where it was put, and its size, when it is placed while the frame that resizes the world is with the worker', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    const seen: Array<{ position: number[]; scale: number }> = [];
    const look = (id: number) => {
      const pose = remote.anchor_pose(id) as { position: ArrayLike<number>; scale: number };
      seen.push({ position: Array.from(pose.position), scale: pose.scale });
    };
    // Twice as large before the next frame; the page still draws the world as it was.
    remote.rescale(2);
    remote.track(frame(), 20, () => undefined);
    const id = remote.place_anchor(1, 2, 3) as number;
    look(id);
    await settle();
    await settle();
    // That frame's answer does not list it, but the world is twice as large in it.
    look(id);
    await track(remote, 30);
    look(id);
    expect(seen[0]).toEqual({ position: [1, 2, 3], scale: 1 });
    expect(seen[1]).toEqual({ position: [2, 4, 6], scale: 2 });
    expect(seen[2].position[0]).toBeCloseTo(2.03, 12);
    expect(seen[2].position.slice(1)).toEqual([4, 6]);
    expect(seen[2].scale).toBe(2);
    // One placed in the world as the page now has it is where it was put.
    const after = remote.place_anchor(1, 2, 3) as number;
    await track(remote, 40);
    expect(remote.anchor_pose(after)?.position[1]).toBe(2);
  });

  it('lets go of an anchor just placed when it is removed, and when a new tracker begins', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    const removed = remote.place_anchor(1, 2, 3) as number;
    expect(remote.anchor_pose(removed)).not.toBeNull();
    expect(remote.remove_anchor(removed)).toBe(true);
    expect(remote.anchor_pose(removed)).toBeNull();
    await track(remote, 20);
    expect(remote.anchor_pose(removed)).toBeNull();
    // Placed, then a new world before the worker has said anything of it.
    const forgotten = remote.place_anchor(4, 5, 6) as number;
    expect(remote.anchor_pose(forgotten)).not.toBeNull();
    remote.begin(4, 2, 70, 0, null);
    expect(remote.anchor_pose(forgotten)).toBeNull();
    await track(remote, 30);
    expect(remote.anchor_pose(forgotten)).toBeNull();
  });

  it('starts a new world with a new tracker, and lets go of what the old one held', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    await track(remote, 10);
    remote.place_anchor(1, 2, 3);
    await track(remote, 20);
    expect(remote.anchor_pose(0)).not.toBeNull();
    // A frame is with the worker when the phone is turned: its result is
    // for the old world, and is not taken.
    let late: FrameResult | null = null;
    remote.track(frame(), 30, (said) => {
      late = said;
    });
    remote.begin(2, 4, 70, 0, null);
    expect(remote.busy).toBe(false);
    expect(remote.anchor_pose(0)).toBeNull();
    await settle();
    await settle();
    expect(late).toBeNull();
    expect(remote.latest).toBeNull();
    const fresh = await track(remote, 40, frame(2, 4));
    expect(fresh.pose).toBeNull(); // the new tracker's first frame
    expect(heard.slice(-4)).toEqual(['freed', 'made 2x4', 'lens 70', 'frame 40 32 2x4']);
  });

  it('lets go of frames for a tracker that has gone, in the worker as well', async () => {
    const scope = new StandInScope();
    serveTracker(standInEngine, scope);
    await settle();
    scope.give({ type: 'begin', generation: 2, width: 4, height: 2, fieldOfView: 70, lensWithin: 0, gyroReading: null });
    scope.give({ type: 'frame', generation: 1, seq: 1, data: new ArrayBuffer(32), width: 4, height: 2, time: 8, hits: [] });
    scope.give({ type: 'place', generation: 1, id: 0, x: 0, y: 0, z: 0 });
    scope.give({ type: 'rescale', generation: 1, factor: 2 });
    await settle();
    expect(scope.sent.map((message) => message.type)).toEqual(['ready']);
    expect(engineAnchors).toEqual([]);
    expect(heard.filter((said) => said.startsWith('scale'))).toEqual([]);
  });

  it('says what went wrong in the worker, and is ready for the next frame', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    const errors: string[] = [];
    remote.onError = (err) => errors.push(err.message);
    remote.begin(4, 2, 70, 0, null);
    breakNextFrame = true;
    remote.track(frame(), 10, () => undefined);
    await settle();
    await settle();
    expect(errors).toEqual(['unreachable']);
    expect(remote.busy).toBe(false);
  });

  it('does not start if the worker cannot load the engine', async () => {
    engineForWorkers = Promise.reject(new Error('404'));
    await expect(TrackerWorker.start('tracker-worker.js')).rejects.toThrow('The tracking engine did not load in the worker (404).');
    expect(workers[0].terminated).toBe(true);
  });

  it('does not wait for ever for a worker that never says it is ready', async () => {
    engineForWorkers = new Promise<EngineModule>(() => undefined);
    jest.useFakeTimers();
    const starting = TrackerWorker.start('tracker-worker.js', 2000);
    jest.advanceTimersByTime(2001);
    await expect(starting).rejects.toThrow('did not load the tracking engine in time');
    expect(workers[0].terminated).toBe(true);
  });

  it('hands over a frame\'s pixels without copying them, unless they share their buffer', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(4, 2, 70, 0, null);
    const post = jest.spyOn(workers[0], 'postMessage');
    const own = frame();
    remote.track(own, 10, () => undefined);
    const [message, transfer] = post.mock.calls[0] as unknown as [{ data: ArrayBuffer }, ArrayBuffer[]];
    expect(message.data).toBe(own.data.buffer);
    expect(transfer).toEqual([own.data.buffer]);
    await settle();
    await settle();
    const shared = new Uint8ClampedArray(64);
    remote.track({ data: shared.subarray(0, 32), width: 4, height: 2 }, 20, () => undefined);
    const [copied] = post.mock.calls[1] as unknown as [{ data: ArrayBuffer }];
    expect(copied.data).not.toBe(shared.buffer);
    expect(copied.data.byteLength).toBe(32);
    // Done with before the next test begins.
    await settle();
    await settle();
  });
});

describe('the camera\'s own frames, read in the worker', () => {
  // What the page shows, 32 by 18, and its small picture of it.
  const shown = scene(32, 18);
  const thumbnail: Grey = shown;
  /** The frame as a phone's camera might hand it over: stored on its side, saying nothing of it. */
  const onItsSide = () => new FakeFrame(unturned(shown, { rotation: 90, flip: false }), 'RGBA');

  /** A camera frame for the worker, with the page's picture of it or not. */
  const videoFrame = (frame: FakeFrame, time: number, generation = 1, withThumbnail = false): ToWorker => ({
    type: 'videoframe',
    generation,
    seq: time,
    frame,
    thumbnail: withThumbnail ? thumbnail : null,
    width: 32,
    height: 18,
    time,
    hits: [],
  });

  /** The red of each pixel given to the engine: the grey picture it was given. */
  const greyGiven = () => Array.from({ length: (lastPixels?.length ?? 0) / 4 }, (_, i) => (lastPixels as Uint8Array)[i * 4]);

  it('gives the tracker no frame until the page\'s picture has told which way up they come, then the right way up', async () => {
    const scope = new StandInScope();
    serveTracker(standInEngine, scope);
    scope.give({ type: 'begin', generation: 1, width: 32, height: 18, fieldOfView: 70, lensWithin: 0, gyroReading: null });
    const first = onItsSide();
    scope.give(videoFrame(first, 10));
    await settle();
    await settle();
    expect(first.closed).toBe(true);
    expect(scope.sent[1]).toMatchObject({ type: 'unread', reason: 'turn', generation: 1, seq: 10 });
    expect(heard.filter((line) => line.startsWith('frame'))).toEqual([]);

    scope.give(videoFrame(onItsSide(), 20, 1, true));
    scope.give(videoFrame(onItsSide(), 30)); // told once, for every frame of this tracker
    await settle();
    await settle();
    const results = scope.sent.filter((message): message is FrameResult => message.type === 'result');
    expect(results.map((result) => result.turned)).toEqual([{ rotation: 90, flip: false }, { rotation: 90, flip: false }]);
    expect(results[0].readMs).toBeGreaterThanOrEqual(0);
    expect(heard.filter((line) => line.startsWith('frame'))).toEqual(['frame 20 2304 32x18', 'frame 30 2304 32x18']);
    expect(greyGiven()).toEqual(Array.from(shown.grey));

    // A frame that says it comes otherwise is told afresh.
    const turnedOver = new FakeFrame(unturned(shown, { rotation: 270, flip: false }), 'RGBA', 270);
    scope.give(videoFrame(turnedOver, 40));
    await settle();
    await settle();
    expect(scope.sent[scope.sent.length - 1]).toMatchObject({ type: 'unread', reason: 'turn', seq: 40 });
    expect(turnedOver.closed).toBe(true);
  });

  it('does what came after a camera frame only once the frame has been read and tracked', async () => {
    const scope = new StandInScope();
    serveTracker(standInEngine, scope);
    scope.give({ type: 'begin', generation: 1, width: 32, height: 18, fieldOfView: 70, lensWithin: 0, gyroReading: null });
    const slow = onItsSide();
    slow.delay = 20;
    scope.give(videoFrame(slow, 10, 1, true));
    scope.give({ type: 'motion', t: 12, alpha: 0, beta: 0, gamma: 0, angle: 0 });
    // However long a busy machine takes over it.
    for (let waited = 0; heard.length < 4 && waited < 5000; waited += 10) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(heard).toEqual(['made 32x18', 'lens 70', 'frame 10 2304 32x18', 'motion 12']);
  });

  it('says when the camera\'s frames cannot be read, and lets them go', async () => {
    const scope = new StandInScope();
    serveTracker(standInEngine, scope);
    scope.give({ type: 'begin', generation: 1, width: 32, height: 18, fieldOfView: 70, lensWithin: 0, gyroReading: null });
    const unreadable = new FakeFrame(shown, 'NV21');
    scope.give(videoFrame(unreadable, 10, 1, true));
    const stale = onItsSide();
    scope.give(videoFrame(stale, 20, 0, true)); // for a tracker that has gone
    await settle();
    await settle();
    expect(scope.sent.slice(1)).toEqual([
      { type: 'unread', generation: 1, seq: 10, reason: 'format', message: expect.stringContaining('NV21') },
    ]);
    expect(unreadable.closed).toBe(true);
    expect(stale.closed).toBe(true);
  });

  it('on the page\'s side: knows the way up once the worker has told it, and asks again when told to', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    const unread: FrameUnread[] = [];
    remote.onUnread = (said) => unread.push(said);
    remote.begin(32, 18, 70, 0, null);
    expect(remote.turnKnown).toBe(false);

    remote.trackVideoFrame(onItsSide() as unknown as VideoFrame, 32, 18, 10, null, () => undefined);
    expect(remote.busy).toBe(true);
    await settle();
    await settle();
    expect(remote.busy).toBe(false);
    expect(unread.map((said) => said.reason)).toEqual(['turn']);

    let result: FrameResult | null = null;
    remote.trackVideoFrame(onItsSide() as unknown as VideoFrame, 32, 18, 20, thumbnail, (said) => {
      result = said;
    });
    await settle();
    await settle();
    expect(result).not.toBeNull();
    expect(remote.turnKnown).toBe(true);
    const sent = workers[0].posted[workers[0].posted.length - 1] as Extract<ToWorker, { type: 'videoframe' }>;
    expect(sent.thumbnail).toBe(thumbnail);

    // A new tracker: told afresh.
    remote.begin(32, 18, 70, 0, null);
    expect(remote.turnKnown).toBe(false);
  });

  it('goes on with the same tracker when the phone is turned on its side, and has the way up told afresh', async () => {
    await settle(); // (what the test before asked last)
    heard = [];
    const remote = await TrackerWorker.start('tracker-worker.js');
    expect(remote.keepsItsWorld).toBe(true);
    remote.begin(32, 18, 70, 0, null);
    const results: FrameResult[] = [];
    const said = (result: FrameResult) => results.push(result);
    remote.trackVideoFrame(onItsSide() as unknown as VideoFrame, 32, 18, 10, thumbnail, said);
    // Turned while a frame is with the worker: what that one says of the way
    // up is not true of the next.
    remote.turned();
    for (let k = 0; k < 4; k += 1) await settle();
    expect(results).toHaveLength(1);
    expect(remote.turnKnown).toBe(false);

    const upright = scene(18, 32, 11);
    const turned = () => new FakeFrame(unturned(upright, { rotation: 0, flip: false }), 'RGBA') as unknown as VideoFrame;
    remote.trackVideoFrame(turned(), 18, 32, 20, null, said);
    for (let k = 0; k < 4; k += 1) await settle();
    expect(results).toHaveLength(1);
    remote.trackVideoFrame(turned(), 18, 32, 30, upright, said);
    for (let k = 0; k < 4; k += 1) await settle();
    expect(results).toHaveLength(2);
    expect(remote.turnKnown).toBe(true);
    expect(results[1].turned).toEqual({ rotation: 0, flip: false });
    expect(greyGiven()).toEqual(Array.from(upright.grey));
    expect(heard.filter((line) => line.startsWith('made'))).toEqual(['made 32x18']);
    expect(heard.filter((line) => line.startsWith('frame'))).toEqual(['frame 10 2304 32x18', 'frame 30 2304 18x32']);
  });

  it('knows an engine that begins again when its frames come turned', () => {
    class Older {}
    expect(keepsItsWorld({ Tracker6DoFHandle: Older } as unknown as EngineModule)).toBe(false);
    expect(keepsItsWorld(standInEngine)).toBe(true);
  });

  it('on the page\'s side: closes a frame the browser will not hand over, and says so', async () => {
    const remote = await TrackerWorker.start('tracker-worker.js');
    remote.begin(32, 18, 70, 0, null);
    jest.spyOn(workers[0], 'postMessage').mockImplementation(() => {
      throw new Error('DataCloneError');
    });
    const frame = onItsSide();
    expect(() => remote.trackVideoFrame(frame as unknown as VideoFrame, 32, 18, 10, thumbnail, () => undefined)).toThrow('DataCloneError');
    expect(frame.closed).toBe(true);
    expect(remote.busy).toBe(false);
  });
});
