/**
 * Tests for QuarEngine: the camera, the engine's tracker and the motion
 * sensor put together.
 */

import { QuarEngine, GYRO_READING_KEY, loadGyroReading, saveGyroReading, forgetGyroReading } from '../index';
import { QuarErrorCode } from '../types';
import type { WasmTracker6DoF } from '../ar/Tracker6DoF';
import { createMockGetUserMedia, setupMediaDevicesMock } from './setup';

const POSE = { rotation: [0.1, 0.2, 0.3, 0.9] as [number, number, number, number], translation: [1, 2, 3] as [number, number, number] };

/** A stand-in for the engine's module, with a handle that records what it is given. */
function createEngineModule() {
  const handle = {
    process_frame: jest.fn().mockReturnValue(POSE),
    process_frame_at: jest.fn().mockReturnValue(POSE),
    push_rotation_rate: jest.fn(),
    frame_report: jest.fn().mockReturnValue({ mode: 'turned', map_points: 0 }),
    gyro_status: jest.fn().mockReturnValue('checking'),
    gyro_agreement: jest.fn().mockReturnValue(0),
    gyro_delay_ms: jest.fn().mockReturnValue(NaN),
    gyro_axis_order: jest.fn().mockReturnValue(''),
    set_gyro_reading: jest.fn().mockReturnValue(true),
    reset: jest.fn(),
    tracked_points: jest.fn().mockReturnValue(120),
    get_pose: jest.fn().mockReturnValue(POSE),
    get_field_of_view: jest.fn().mockReturnValue(70),
    set_field_of_view: jest.fn().mockReturnValue(true),
    set_intrinsics: jest.fn().mockReturnValue(true),
    get_smoothing: jest.fn().mockReturnValue(0),
    set_smoothing: jest.fn(),
    get_scale: jest.fn().mockReturnValue(1.5),
    set_scale: jest.fn(),
    get_last_parallax: jest.fn().mockReturnValue(0),
    map_point_count: jest.fn().mockReturnValue(0),
    get_map_points: jest.fn().mockReturnValue(new Float64Array(0)),
    get_settled_map_points: jest.fn().mockReturnValue(new Float64Array(0)),
    clear_map_points: jest.fn(),
    free: jest.fn(),
  };
  const typed: WasmTracker6DoF = handle;
  void typed;
  const Tracker6DoFHandle = jest.fn().mockImplementation(() => handle);
  return {
    handle,
    Tracker6DoFHandle,
    module: {
      Tracker6DoFHandle: Tracker6DoFHandle as unknown as new (w: number, h: number) => WasmTracker6DoF,
      version: () => '0.4.0-test',
    },
  };
}

describe('QuarEngine', () => {
  let canvas: HTMLCanvasElement;
  let frames: Array<() => void>;
  let drawn: Array<{ target: HTMLCanvasElement; args: unknown[] }>;

  /** Run the tracking loop once, as the browser would for one frame. */
  const step = () => {
    const callbacks = frames.splice(0);
    callbacks.forEach((callback) => callback());
  };

  beforeEach(() => {
    setupMediaDevicesMock(createMockGetUserMedia());
    frames = [];
    drawn = [];
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(() => callback(performance.now()));
      return frames.length;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    // jsdom has no canvas: a context that records what is drawn on which
    // canvas and hands back pixels of the canvas's own size.
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const target = this;
      return {
        drawImage: (...args: unknown[]) => drawn.push({ target, args }),
        getImageData: (_x: number, _y: number, width: number, height: number) => ({
          data: new Uint8ClampedArray(width * height * 4),
          width,
          height,
        }),
      } as unknown as CanvasRenderingContext2D;
    } as never);
    canvas = document.createElement('canvas');
    canvas.width = 390;
    canvas.height = 844;
    // No motion sensor unless a test adds one.
    delete (window as { DeviceMotionEvent?: unknown }).DeviceMotionEvent;
    // Nothing remembered from an earlier visit unless a test puts it there.
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('refuses to start without a canvas', async () => {
    await expect(QuarEngine.init({ canvas: null as unknown as HTMLCanvasElement })).rejects.toMatchObject({
      code: QuarErrorCode.INITIALIZATION_FAILED,
    });
  });

  it('without an engine shows the camera but tracks nothing, and says why', async () => {
    const engine = await QuarEngine.init({ canvas, debug: { logLevel: 'none' } });

    expect(engine.getTracker()).toBeNull();
    expect(engine.getLoadError()).toMatchObject({ code: QuarErrorCode.WASM_LOAD_FAILED, recoverable: true });
    expect(engine.getLoadError()!.message).toContain('wasmUrl');

    engine.start();
    step();
    // The picture went to the page's canvas; the state does not claim tracking.
    expect(drawn.some((d) => d.target === canvas)).toBe(true);
    expect(engine.getTrackingState()).toBe('initializing');
    expect(engine.getPose()).toBeNull();
    engine.destroy();
  });

  it('gives the tracker the whole picture at the camera\'s own shape', async () => {
    const { module, handle, Tracker6DoFHandle } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    expect(engine.getLoadError()).toBeNull();

    engine.start();
    step();

    // The mock camera is 1280x720: scaled to 640 on the long side, not
    // cropped to the canvas's 390x844.
    expect(Tracker6DoFHandle).toHaveBeenCalledWith(640, 360);
    expect(handle.process_frame_at).toHaveBeenCalledTimes(1);
    const [data, width, height, time] = handle.process_frame_at.mock.calls[0];
    expect([width, height]).toEqual([640, 360]);
    expect(data.length).toBe(640 * 360 * 4);
    // With the time it was taken, on the clock of performance.now().
    expect(Math.abs(time - performance.now())).toBeLessThan(1000);
    // The frame was drawn whole onto a canvas of that size.
    const processing = drawn.find((d) => d.target !== canvas)!;
    expect([processing.target.width, processing.target.height]).toEqual([640, 360]);
    expect(processing.args.slice(1)).toEqual([0, 0, 640, 360]);
    engine.destroy();
  });

  it('reports the pose and the tracking state', async () => {
    const { module } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    const states: string[] = [];
    const poses: unknown[] = [];
    engine.on('tracking', (state) => states.push(state));
    engine.on('pose', (pose) => poses.push(pose));

    engine.start();
    step();

    expect(states).toEqual(['initializing', 'tracking']);
    // In the engine's own axes.
    expect(poses[0]).toEqual({ x: 1, y: 2, z: 3, qx: 0.1, qy: 0.2, qz: 0.3, qw: 0.9 });
    expect(engine.getPose()).toEqual(poses[0]);
    expect(engine.getTrackedPointCount()).toBe(120);
    engine.destroy();
  });

  it('applies the pose and the field of view to a connected camera', async () => {
    const { module } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    const camera = {
      position: { set: jest.fn() },
      quaternion: { set: jest.fn() },
      fov: 50,
      aspect: 1,
      updateProjectionMatrix: jest.fn(),
    };

    engine.connectCamera(camera as never);
    engine.start();
    step();

    // Y and Z change sign for Three.js.
    expect(camera.position.set).toHaveBeenCalledWith(1, -2, -3);
    expect(camera.quaternion.set).toHaveBeenCalledWith(0.1, -0.2, -0.3, 0.9);
    // The canvas is portrait and the picture landscape: the picture is
    // scaled to the canvas's height and cropped at the sides, so the camera
    // sees the picture's full height: 2 atan(180 / focal), focal for 70
    // degrees across 640 pixels.
    const focal = 320 / Math.tan((35 * Math.PI) / 180);
    expect(camera.fov).toBeCloseTo((2 * Math.atan(180 / focal) * 180) / Math.PI, 6);
    expect(camera.aspect).toBeCloseTo(390 / 844);
    expect(camera.updateProjectionMatrix).toHaveBeenCalled();
    engine.destroy();
  });

  it('leaves the tracker\'s settings to the engine unless they are given', async () => {
    const { module, handle } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    engine.start();
    step();

    expect(handle.set_field_of_view).not.toHaveBeenCalled();
    expect(handle.set_scale).not.toHaveBeenCalled();
    // Smoothing is off unless asked for.
    expect(handle.set_smoothing).toHaveBeenCalledWith(0);
    engine.destroy();
  });

  it('applies the settings it is given', async () => {
    const { module, handle, Tracker6DoFHandle } = createEngineModule();
    const engine = await QuarEngine.init({
      canvas,
      engineModule: module,
      tracking: { smoothing: 0.4, fieldOfView: 65, sceneDistance: 2.5, processingSize: 480 },
      debug: { logLevel: 'none' },
    });
    engine.start();
    step();

    expect(Tracker6DoFHandle).toHaveBeenCalledWith(480, 270);
    expect(handle.set_field_of_view).toHaveBeenCalledWith(65);
    expect(handle.set_scale).toHaveBeenCalledWith(2.5);
    expect(handle.set_smoothing).toHaveBeenCalledWith(0.4);
    engine.destroy();
  });

  it('hands the gyroscope to the tracker, raw', async () => {
    (window as { DeviceMotionEvent?: unknown }).DeviceMotionEvent = class {};
    const listen = jest.spyOn(window, 'addEventListener');
    const { module, handle } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    const onMotion = listen.mock.calls.find((call) => call[0] === 'devicemotion')![1] as (event: unknown) => void;

    engine.start();
    step();
    const stamp = performance.now();
    onMotion({ rotationRate: { alpha: 1.5, beta: -2.5, gamma: 3.5 }, timeStamp: stamp, interval: 16 });

    expect(handle.push_rotation_rate).toHaveBeenCalledWith(stamp, 1.5, -2.5, 3.5, 0);
    engine.destroy();
  });

  it('keeps how the gyroscope is read for the next visit, and forgets it if the engine drops it', async () => {
    const { module, handle } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    engine.start();

    // Still being checked: nothing to keep.
    for (let i = 0; i < 30; i += 1) step();
    expect(loadGyroReading()).toBeNull();

    // In use: kept within a second.
    handle.gyro_status.mockReturnValue('used');
    handle.gyro_axis_order.mockReturnValue('webkit');
    handle.gyro_delay_ms.mockReturnValue(38.24);
    for (let i = 0; i < 30; i += 1) step();
    expect(loadGyroReading()).toEqual({ axisOrder: 'webkit', delayMs: 38.2 });
    expect(JSON.parse(window.localStorage.getItem(GYRO_READING_KEY)!)).toEqual({ order: 'webkit', delay: 38.2 });

    // Dropped by the engine: no longer worth handing to the next tracker.
    handle.gyro_status.mockReturnValue('checking');
    handle.gyro_axis_order.mockReturnValue('');
    handle.gyro_delay_ms.mockReturnValue(NaN);
    for (let i = 0; i < 30; i += 1) step();
    expect(loadGyroReading()).toBeNull();
    engine.destroy();
  });

  it('gives a new tracker the reading kept from an earlier visit', async () => {
    expect(saveGyroReading({ axisOrder: 'webkit', delayMs: 41 })).toBe(true);
    const { module, handle } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    engine.start();
    step();

    expect(handle.set_gyro_reading).toHaveBeenCalledWith('webkit', 41);
    engine.destroy();
  });

  it('neither keeps nor gives a reading when told not to remember', async () => {
    saveGyroReading({ axisOrder: 'webkit', delayMs: 41 });
    const { module, handle } = createEngineModule();
    const engine = await QuarEngine.init({
      canvas,
      engineModule: module,
      tracking: { rememberGyroscope: false },
      debug: { logLevel: 'none' },
    });
    engine.start();
    handle.gyro_status.mockReturnValue('used');
    handle.gyro_axis_order.mockReturnValue('standard');
    handle.gyro_delay_ms.mockReturnValue(60);
    for (let i = 0; i < 31; i += 1) step();

    expect(handle.set_gyro_reading).not.toHaveBeenCalled();
    expect(loadGyroReading()).toEqual({ axisOrder: 'webkit', delayMs: 41 });
    engine.destroy();
  });

  it('reads nothing sensible from storage as nothing', () => {
    for (const text of ['not json', '{"order":"sideways","delay":40}', '{"order":"webkit","delay":900}', '{"order":"webkit"}', 'null']) {
      window.localStorage.setItem(GYRO_READING_KEY, text);
      expect(loadGyroReading()).toBeNull();
    }
    forgetGyroReading();
    expect(window.localStorage.getItem(GYRO_READING_KEY)).toBeNull();
  });

  it('does not listen to the motion sensor when told not to', async () => {
    (window as { DeviceMotionEvent?: unknown }).DeviceMotionEvent = class {};
    const listen = jest.spyOn(window, 'addEventListener');
    const { module } = createEngineModule();
    const engine = await QuarEngine.init({
      canvas,
      engineModule: module,
      tracking: { enableIMU: false },
      debug: { logLevel: 'none' },
    });

    expect(listen.mock.calls.some((call) => call[0] === 'devicemotion')).toBe(false);
    engine.destroy();
  });

  it('says so when the tracker loses the picture', async () => {
    const { module, handle } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    const lost = jest.fn();
    engine.on('lost', lost);
    engine.start();
    step();

    handle.process_frame_at.mockReturnValue(undefined);
    step();

    expect(lost).toHaveBeenCalledTimes(1);
    expect(engine.getTrackingState()).toBe('lost');
    engine.destroy();
  });

  it('resets the tracker and frees it when destroyed', async () => {
    const { module, handle } = createEngineModule();
    const engine = await QuarEngine.init({ canvas, engineModule: module, debug: { logLevel: 'none' } });
    engine.start();
    step();

    engine.resetTracker();
    expect(handle.reset).toHaveBeenCalled();
    expect(engine.getPose()).toBeNull();
    expect(engine.getTrackingState()).toBe('initializing');

    engine.destroy();
    expect(handle.free).toHaveBeenCalledTimes(1);
    expect(engine.getTracker()).toBeNull();
  });
});
