/**
 * Tests for Tracker6DoF module
 *
 * The handle here is a stand-in with the engine's real interface (the one
 * `docs/pkg/quar_engine.d.ts` declares; `src/contract/engine.ts` holds the
 * wrapper to it at compile time).
 */

import {
  Tracker6DoF,
  Pose6DoF,
  FrameReport,
  Surface,
  Landing,
  EngineAnchor,
  WasmTracker6DoF,
  createTracker6DoF,
} from '../../ar/Tracker6DoF';

const POSE: Pose6DoF = { rotation: [0, 0, 0, 1], translation: [1, 2, 3] };

const REPORT: FrameReport = {
  mode: 'travelled',
  new_keyframe: false,
  matches: 120,
  turn_inliers: 40,
  travel_inliers: 110,
  parallax_deg: 1.2,
  travel_share: 1,
  gyro_gap_deg: 0.05,
  gyro_used: true,
  gyro_evidence: 'matches',
  map_points: 80,
  map_refound: 3,
  map_size: 200,
  map_reseated: 0,
  map_parted: 0,
  relocalized: false,
  reckoned: false,
  metres_doubt: 0,
  metres_slipped: 0,
  metres_applied: 0,
  metres_again: false,
  spread_over: 0,
  eased_px: 0,
};

// A floor 1.2 below the camera and a wall 3 ahead, as the engine gives them
// (Y points down, Z forward).
const FLOOR: Surface = {
  id: 0,
  upright: false,
  floor: true,
  centre: [0, 1.2, 2],
  normal: [0, -1, 0],
  outline: [-1, 1.2, 1, 1, 1.2, 1, 1, 1.2, 3, -1, 1.2, 3],
  area: 4,
  points: 40,
  thickness: 0.02,
  changed: 12,
  took_over: [],
};
const WALL: Surface = {
  id: 1,
  upright: true,
  floor: false,
  centre: [0, 0, 3],
  normal: [0, 0, -1],
  outline: [-1, -1, 3, 1, -1, 3, 1, 1, 3, -1, 1, 3],
  area: 4,
  points: 30,
  thickness: 0.03,
  changed: 18,
  took_over: [4],
};
const LANDING: Landing = {
  kind: 'surface',
  surface: 1,
  position: [0.1, -0.2, 3],
  normal: [0, 0, -1],
  distance: 3.01,
  upright: true,
  points: 30,
};

const ANCHOR: EngineAnchor = {
  position: [0.1, -0.2, 3],
  // A quarter turn about the engine's Y axis (which points down).
  rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
  // The world was made 0.8 as large under it (put in metres).
  scale: 0.8,
  located: true,
};

// Stand-in for the engine's Tracker6DoFHandle
const createMockWasmTracker = () => {
  const handle = {
    process_frame: jest.fn().mockReturnValue(POSE),
    process_frame_at: jest.fn().mockReturnValue(POSE),
    push_rotation_rate: jest.fn(),
    push_acceleration: jest.fn(),
    units: jest.fn().mockReturnValue('assumed'),
    metres_waiting_for: jest.fn().mockReturnValue('motion'),
    metres_progress: jest.fn().mockReturnValue(0.25),
    metres_per_unit: jest.fn().mockReturnValue(NaN),
    metres_measured_again: jest.fn().mockReturnValue(0),
    frame_report: jest.fn().mockReturnValue(REPORT),
    gyro_status: jest.fn().mockReturnValue('checking'),
    gyro_waiting_for: jest.fn().mockReturnValue(''),
    gyro_agreement: jest.fn().mockReturnValue(0.93),
    gyro_delay_ms: jest.fn().mockReturnValue(NaN),
    gyro_axis_order: jest.fn().mockReturnValue(''),
    set_gyro_reading: jest
      .fn()
      .mockImplementation((order: string, delay: number) => (order === 'standard' || order === 'webkit') && delay >= -20 && delay <= 150),
    reset: jest.fn(),
    tracked_points: jest.fn().mockReturnValue(50),
    get_pose: jest.fn().mockReturnValue(POSE),
    get_field_of_view: jest.fn().mockReturnValue(70),
    set_finding_the_lens: jest.fn(),
    lens_doubt: jest.fn().mockReturnValue(NaN),
    frames_turned: jest.fn().mockReturnValue(0),
    set_field_of_view: jest.fn().mockImplementation((degrees: number) => degrees >= 20 && degrees <= 150),
    set_intrinsics: jest.fn().mockImplementation((fx: number, fy: number) => fx > 0 && fy > 0),
    get_smoothing: jest.fn().mockReturnValue(0),
    set_smoothing: jest.fn(),
    get_scale: jest.fn().mockReturnValue(1.5),
    set_scale: jest.fn(),
    get_last_parallax: jest.fn().mockReturnValue(1.2),
    map_point_count: jest.fn().mockReturnValue(200),
    get_map_points: jest.fn().mockReturnValue(new Float64Array([0, 0, 1, 1, 0.5, 2, 0, -1, 3])),
    get_settled_map_points: jest.fn().mockReturnValue(new Float64Array([1, 0.5, 2, 0, -1, 3])),
    clear_map_points: jest.fn(),
    push_orientation: jest.fn(),
    get_up: jest.fn().mockReturnValue(new Float64Array([0, -0.8, -0.6])),
    set_up: jest.fn().mockImplementation((x: number, y: number, z: number) => Math.hypot(x, y, z) > 1e-9),
    up_source: jest.fn().mockReturnValue('sensor'),
    surfaces: jest.fn().mockReturnValue([FLOOR, WALL]),
    surface_count: jest.fn().mockReturnValue(2),
    hit_test: jest.fn().mockReturnValue(LANDING),
    hit_test_ray: jest.fn().mockReturnValue(LANDING),
    place_anchor: jest
      .fn()
      .mockImplementation((x: number, y: number, z: number) => (Number.isFinite(x + y + z) ? 3 : undefined)),
    anchor_pose: jest.fn().mockImplementation((id: number) => (id === 3 ? ANCHOR : null)),
    get_anchor_easing: jest.fn().mockReturnValue(0.5),
    set_anchor_easing: jest.fn(),
    remove_anchor: jest.fn().mockImplementation((id: number) => id === 3),
    anchor_count: jest.fn().mockReturnValue(1),
    free: jest.fn(),
  };
  // If the wrapper's interface grows, this line stops compiling.
  const typed: WasmTracker6DoF = handle;
  void typed;
  return handle;
};

const createFrame = (width = 640, height = 480) => ({
  data: new Uint8ClampedArray(width * height * 4),
  width,
  height,
});

// Mock Three.js Camera
const createMockCamera = () => ({
  position: { x: 0, y: 0, z: 0, set: jest.fn() },
  quaternion: { x: 0, y: 0, z: 0, w: 1, set: jest.fn() },
});

describe('Tracker6DoF', () => {
  describe('constructor', () => {
    it('creates tracker with WASM handle', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      expect(tracker).toBeInstanceOf(Tracker6DoF);
      expect(tracker.confidence).toBe('lost'); // Initial state
      expect(tracker.lastPose).toBeNull();
    });

    it('leaves the engine at its defaults when given no options', () => {
      const handle = createMockWasmTracker();
      new Tracker6DoF(handle);

      expect(handle.set_field_of_view).not.toHaveBeenCalled();
      expect(handle.set_scale).not.toHaveBeenCalled();
      expect(handle.set_smoothing).not.toHaveBeenCalled();
    });

    it('applies the options it is given, the field of view first', () => {
      const handle = createMockWasmTracker();
      new Tracker6DoF(handle, { fieldOfView: 65, sceneDistance: 2, smoothing: 0.3 });

      expect(handle.set_field_of_view).toHaveBeenCalledWith(65);
      expect(handle.set_scale).toHaveBeenCalledWith(2);
      expect(handle.set_smoothing).toHaveBeenCalledWith(0.3);
      // Setting the field of view restarts tracking, so it must come first.
      expect(handle.set_field_of_view.mock.invocationCallOrder[0]).toBeLessThan(
        handle.set_scale.mock.invocationCallOrder[0]
      );
    });
  });

  describe('processFrame', () => {
    it('processes a frame without a time', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);
      const frame = createFrame();

      const pose = tracker.processFrame(frame);

      expect(handle.process_frame).toHaveBeenCalledWith(frame.data, 640, 480);
      expect(handle.process_frame_at).not.toHaveBeenCalled();
      expect(pose).toEqual(POSE);
      expect(tracker.lastPose).toEqual(POSE);
    });

    it('passes the capture time on when there is one, in milliseconds', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);
      const frame = createFrame(360, 640);

      tracker.processFrame(frame, 12345.5);

      expect(handle.process_frame_at).toHaveBeenCalledWith(frame.data, 360, 640, 12345.5);
      expect(handle.process_frame).not.toHaveBeenCalled();
    });

    it('a time of zero is still a time', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      tracker.processFrame(createFrame(), 0);

      expect(handle.process_frame_at).toHaveBeenCalled();
    });

    it('returns null when the engine gives no pose', () => {
      const handle = createMockWasmTracker();
      handle.process_frame.mockReturnValue(undefined);
      const tracker = new Tracker6DoF(handle);

      expect(tracker.processFrame(createFrame())).toBeNull();
      expect(tracker.lastPose).toBeNull();
    });

    it('updates confidence from the number of tracked points', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      for (const [points, confidence] of [
        [0, 'lost'],
        [10, 'low'],
        [30, 'medium'],
        [100, 'high'],
      ] as const) {
        handle.tracked_points.mockReturnValue(points);
        tracker.processFrame(createFrame());
        expect(tracker.confidence).toBe(confidence);
      }
    });
  });

  describe('the accelerometer and distances in metres', () => {
    it('hands readings over exactly as given', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      tracker.pushAcceleration(1000.25, 0.1, NaN, -0.3, 0.2, -9.7, 0.8, 90);
      expect(handle.push_acceleration).toHaveBeenCalledWith(1000.25, 0.1, NaN, -0.3, 0.2, -9.7, 0.8, 90);
      tracker.pushAcceleration(1, 2, 3, 4, 5, 6, 7);
      expect(handle.push_acceleration).toHaveBeenLastCalledWith(1, 2, 3, 4, 5, 6, 7, 0);
    });

    it('says how the measure stands before the world is in metres', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      expect(tracker.units).toBe('assumed');
      expect(tracker.metresWaitingFor).toBe('motion');
      expect(tracker.metresProgress).toBe(0.25);
      expect(tracker.metresPerUnit).toBeNull(); // nothing is known yet
      expect(tracker.metresMeasuredAgain).toBe(0);
    });

    it('and once it is', () => {
      const handle = createMockWasmTracker();
      handle.units.mockReturnValue('metres');
      handle.metres_waiting_for.mockReturnValue('');
      handle.metres_progress.mockReturnValue(1);
      handle.metres_per_unit.mockReturnValue(1.02);
      handle.metres_measured_again.mockReturnValue(2);
      const tracker = new Tracker6DoF(handle);

      expect(tracker.units).toBe('metres');
      expect(tracker.metresWaitingFor).toBeNull();
      expect(tracker.metresProgress).toBe(1);
      expect(tracker.metresPerUnit).toBe(1.02);
      expect(tracker.metresMeasuredAgain).toBe(2);
      expect(tracker.getStats().units).toBe('metres');
    });

    it('takes anything else the engine might say for no units of its own', () => {
      const handle = createMockWasmTracker();
      handle.units.mockReturnValue('furlongs');
      handle.metres_waiting_for.mockReturnValue('something new');

      const tracker = new Tracker6DoF(handle);
      expect(tracker.units).toBe('assumed');
      expect(tracker.metresWaitingFor).toBeNull();
    });
  });

  describe('the gyroscope', () => {
    it('hands readings over exactly as given', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      tracker.pushRotationRate(1000.25, 1.5, -2.5, 3.5, 90);

      expect(handle.push_rotation_rate).toHaveBeenCalledWith(1000.25, 1.5, -2.5, 3.5, 90);
    });

    it('takes the screen to be upright unless told', () => {
      const handle = createMockWasmTracker();
      new Tracker6DoF(handle).pushRotationRate(1, 2, 3, 4);

      expect(handle.push_rotation_rate).toHaveBeenCalledWith(1, 2, 3, 4, 0);
    });

    it('reports where the check stands', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.gyroStatus).toBe('checking');
      expect(tracker.gyroAgreement).toBeCloseTo(0.93);
      // Not in use yet: no delay, no axis order.
      expect(tracker.gyroDelayMs).toBeNull();
      expect(tracker.gyroAxisOrder).toBeNull();

      handle.gyro_status.mockReturnValue('used');
      handle.gyro_delay_ms.mockReturnValue(41.5);
      handle.gyro_axis_order.mockReturnValue('webkit');
      expect(tracker.gyroStatus).toBe('used');
      expect(tracker.gyroDelayMs).toBe(41.5);
      expect(tracker.gyroAxisOrder).toBe('webkit');
    });

    it('says what the check is waiting for', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);
      // Frames are being weighed: nothing is waited for.
      expect(tracker.gyroWaitingFor).toBeNull();
      for (const waiting of ['turning', 'readings', 'matches', 'times'] as const) {
        handle.gyro_waiting_for.mockReturnValue(waiting);
        expect(tracker.gyroWaitingFor).toBe(waiting);
      }
      handle.gyro_waiting_for.mockReturnValue('something new');
      expect(tracker.gyroWaitingFor).toBeNull();
    });

    it('gives the reading as one thing to keep, once there is one', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.gyroReading).toBeNull();

      handle.gyro_delay_ms.mockReturnValue(38.2);
      handle.gyro_axis_order.mockReturnValue('webkit');
      expect(tracker.gyroReading).toEqual({ axisOrder: 'webkit', delayMs: 38.2 });
    });

    it('hands a remembered reading to the engine, from the options or later', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle, { gyroReading: { axisOrder: 'webkit', delayMs: 38 } });

      expect(handle.set_gyro_reading).toHaveBeenCalledWith('webkit', 38);

      expect(tracker.setGyroReading({ axisOrder: 'standard', delayMs: 60 })).toBe(true);
      expect(handle.set_gyro_reading).toHaveBeenLastCalledWith('standard', 60);
      // The engine refuses a delay it would never find itself.
      expect(tracker.setGyroReading({ axisOrder: 'standard', delayMs: 900 })).toBe(false);
    });

    it('gives the remembered reading after the field of view, which restarts tracking', () => {
      const handle = createMockWasmTracker();
      new Tracker6DoF(handle, { fieldOfView: 64, gyroReading: { axisOrder: 'webkit', delayMs: 38 } });

      const fov = handle.set_field_of_view.mock.invocationCallOrder[0];
      const reading = handle.set_gyro_reading.mock.invocationCallOrder[0];
      expect(fov).toBeLessThan(reading);
    });

    it('reads an unknown status as none', () => {
      const handle = createMockWasmTracker();
      handle.gyro_status.mockReturnValue('something new');

      expect(new Tracker6DoF(handle).gyroStatus).toBe('none');
    });
  });

  describe('frameReport', () => {
    it('returns what the engine made of the last frame', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      const report = tracker.frameReport();

      expect(report.mode).toBe('travelled');
      expect(report.map_points).toBe(80);
      expect(report.gyro_evidence).toBe('matches');
    });
  });

  describe('getPose', () => {
    it('gets current pose from WASM', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.getPose()).toEqual(POSE);
      expect(handle.get_pose).toHaveBeenCalled();
    });
  });

  describe('reset', () => {
    it('resets tracker state', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);
      tracker.processFrame(createFrame());

      tracker.reset();

      expect(handle.reset).toHaveBeenCalled();
      expect(tracker.lastPose).toBeNull();
      expect(tracker.confidence).toBe('lost');
    });
  });

  describe('settings', () => {
    it('gets and sets the scene distance', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.sceneDistance).toBe(1.5);
      tracker.sceneDistance = 2.5;
      expect(handle.set_scale).toHaveBeenCalledWith(2.5);
    });

    it('gets and sets smoothing', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.smoothing).toBe(0);
      tracker.smoothing = 0.4;
      expect(handle.set_smoothing).toHaveBeenCalledWith(0.4);
    });

    it('finds the lens where it is asked to, and says how sure it is of it', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle, { fieldOfView: 65, findTheLens: true });
      expect(handle.set_finding_the_lens).toHaveBeenCalledWith(0.05);
      expect(tracker.lensDoubt).toBeNull();
      handle.lens_doubt.mockReturnValue(0.021);
      expect(tracker.lensDoubt).toBe(0.021);
      expect(tracker.framesTurned).toBe(0);
      handle.frames_turned.mockReturnValue(90);
      expect(tracker.framesTurned).toBe(90);

      const other = createMockWasmTracker();
      new Tracker6DoF(other, { fieldOfView: 65 });
      expect(other.set_finding_the_lens).not.toHaveBeenCalled();

      const next = createMockWasmTracker();
      new Tracker6DoF(next, { fieldOfView: 68.8, findTheLens: 0.021 });
      expect(next.set_finding_the_lens).toHaveBeenCalledWith(0.021);
    });

    it('sets the field of view and says whether it was taken', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);
      tracker.processFrame(createFrame());

      expect(tracker.fieldOfView).toBe(70);
      expect(tracker.setFieldOfView(500)).toBe(false);
      // Refused: nothing restarts.
      expect(tracker.lastPose).toEqual(POSE);

      expect(tracker.setFieldOfView(60)).toBe(true);
      // Taken: tracking starts afresh.
      expect(tracker.lastPose).toBeNull();
      expect(tracker.confidence).toBe('lost');
    });

    it('sets the intrinsics', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.setIntrinsics(500, 500, 320, 240)).toBe(true);
      expect(handle.set_intrinsics).toHaveBeenCalledWith(500, 500, 320, 240);
      expect(tracker.setIntrinsics(-1, 500, 320, 240)).toBe(false);
    });
  });

  describe('the map', () => {
    it('gets map point count', () => {
      expect(new Tracker6DoF(createMockWasmTracker()).getMapPointCount()).toBe(200);
    });

    it('gets the points in the engine\'s axes', () => {
      const points = new Tracker6DoF(createMockWasmTracker()).getMapPoints();

      expect(points).toBeInstanceOf(Float64Array);
      expect(Array.from(points)).toEqual([0, 0, 1, 1, 0.5, 2, 0, -1, 3]);
    });

    it('gets the points in Three.js axes: Y and Z change sign', () => {
      const handle = createMockWasmTracker();
      const points = new Tracker6DoF(handle).getMapPointsForThreeJS();

      expect(Array.from(points).map((v) => v + 0)).toEqual([0, 0, -1, 1, -0.5, -2, 0, 1, -3]);
      // The engine's own array is left as it was.
      expect(Array.from(handle.get_map_points())).toEqual([0, 0, 1, 1, 0.5, 2, 0, -1, 3]);
    });

    it('accepts a plain array from the engine', () => {
      const handle = createMockWasmTracker();
      handle.get_map_points.mockReturnValue([1, 2, 3] as unknown as Float64Array);

      expect(Array.from(new Tracker6DoF(handle).getMapPoints())).toEqual([1, 2, 3]);
    });

    it('gets the points whose place is known well, in either set of axes', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(Array.from(tracker.getSettledMapPoints())).toEqual([1, 0.5, 2, 0, -1, 3]);
      expect(Array.from(tracker.getSettledMapPointsForThreeJS()).map((v) => v + 0)).toEqual([1, -0.5, -2, 0, 1, -3]);
      // The engine's own array is left as it was.
      expect(Array.from(handle.get_settled_map_points())).toEqual([1, 0.5, 2, 0, -1, 3]);
    });

    it('clears map points', () => {
      const handle = createMockWasmTracker();
      new Tracker6DoF(handle).clearMapPoints();

      expect(handle.clear_map_points).toHaveBeenCalled();
    });
  });

  describe('which way is up', () => {
    it('hands orientation readings over exactly as given', () => {
      const handle = createMockWasmTracker();
      new Tracker6DoF(handle).pushOrientation(1234.5, 10, 80, -3, 90);

      expect(handle.push_orientation).toHaveBeenCalledWith(1234.5, 10, 80, -3, 90);
    });

    it('passes what the browser gives as null on as not a number, and takes the screen to be upright unless told', () => {
      const handle = createMockWasmTracker();
      new Tracker6DoF(handle).pushOrientation(5, null, 80, -3);

      const [time, alpha, beta, gamma, screen] = handle.push_orientation.mock.calls[0];
      expect([time, beta, gamma, screen]).toEqual([5, 80, -3, 0]);
      expect(Number.isNaN(alpha)).toBe(true);
    });

    it('gives up in the engine\'s axes and in Three.js axes', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      expect(tracker.up).toEqual([0, -0.8, -0.6]);
      expect(tracker.getUpForThreeJS().map((v) => v + 0)).toEqual([0, 0.8, 0.6]);
    });

    it('says on whose word', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.upSource).toBe('sensor');
      handle.up_source.mockReturnValue('told');
      expect(tracker.upSource).toBe('told');
      handle.up_source.mockReturnValue('assumed');
      expect(tracker.upSource).toBe('assumed');
      handle.up_source.mockReturnValue('something new');
      expect(tracker.upSource).toBe('assumed');
    });

    it('can be told, and says whether that was a direction', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.setUp(0, -1, 0)).toBe(true);
      expect(handle.set_up).toHaveBeenCalledWith(0, -1, 0);
      expect(tracker.setUp(0, 0, 0)).toBe(false);
    });
  });

  describe('surfaces', () => {
    it('gives the surfaces the engine has found, as it gives them', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      expect(tracker.getSurfaceCount()).toBe(2);
      expect(tracker.getSurfaces()).toEqual([FLOOR, WALL]);
    });

    it('gives them in Three.js axes: Y and Z change sign in every position and direction', () => {
      const [floor, wall] = new Tracker6DoF(createMockWasmTracker()).getSurfacesForThreeJS();
      const plain = (values: number[]) => values.map((v) => v + 0);

      expect(plain(floor.centre)).toEqual([0, -1.2, -2]);
      expect(plain(floor.normal)).toEqual([0, 1, 0]); // a floor faces up
      expect(plain(floor.outline)).toEqual([-1, -1.2, -1, 1, -1.2, -1, 1, -1.2, -3, -1, -1.2, -3]);
      expect(plain(wall.normal)).toEqual([0, 0, 1]); // towards the viewer
      // Everything else is as it was, and the engine's own are untouched.
      expect({ ...wall, centre: 0, normal: 0, outline: 0 }).toEqual({ ...WALL, centre: 0, normal: 0, outline: 0 });
      expect(FLOOR.centre).toEqual([0, 1.2, 2]);
      expect(FLOOR.outline[1]).toBe(1.2);
    });

    it('says what a line of sight through the picture lands on', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.hitTest(180, 320)).toEqual(LANDING);
      expect(handle.hit_test).toHaveBeenCalledWith(180, 320);

      const there = tracker.hitTestForThreeJS(180, 320);
      expect(there?.position.map((v) => v + 0)).toEqual([0.1, 0.2, -3]);
      expect(there?.normal.map((v) => v + 0)).toEqual([0, 0, 1]);
      expect(there?.upright).toBe(true);
      expect(LANDING.position).toEqual([0.1, -0.2, 3]);
    });

    it('takes any line of sight in the world', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.hitTestRay([0, 0, 0], [0, 0.5, 1])).toEqual(LANDING);
      expect(handle.hit_test_ray).toHaveBeenCalledWith(0, 0, 0, 0, 0.5, 1);
    });

    it('gives null where the line lands on nothing', () => {
      const handle = createMockWasmTracker();
      handle.hit_test.mockReturnValue(null);
      handle.hit_test_ray.mockReturnValue(undefined);
      const tracker = new Tracker6DoF(handle);

      expect(tracker.hitTest(1, 1)).toBeNull();
      expect(tracker.hitTestForThreeJS(1, 1)).toBeNull();
      expect(tracker.hitTestRay([0, 0, 0], [0, -1, 0])).toBeNull();
    });
  });

  describe('anchors', () => {
    it('asks the engine to keep a place, in its own axes', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.placeAnchor([0.1, -0.2, 3])).toBe(3);
      expect(handle.place_anchor).toHaveBeenLastCalledWith(0.1, -0.2, 3);
      expect(tracker.getAnchorCount()).toBe(1);
    });

    it('takes a place in Three.js axes: Y and Z change sign', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.placeAnchorForThreeJS([0.1, 0.2, -3])).toBe(3);
      expect(handle.place_anchor).toHaveBeenLastCalledWith(0.1, -0.2, 3);
    });

    it('gives null for a place that is not one', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      expect(tracker.placeAnchor([NaN, 0, 1])).toBeNull();
    });

    it('says where an anchor is now, and how the world has turned under it', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.getAnchor(3)).toEqual(ANCHOR);
      expect(handle.anchor_pose).toHaveBeenLastCalledWith(3);

      const there = tracker.getAnchorForThreeJS(3);
      expect(there?.position.map((v) => v + 0)).toEqual([0.1, 0.2, -3]);
      // The same turn about Three.js's Y axis, which points up, runs the other way.
      expect(there?.rotation.map((v) => v + 0)).toEqual([0, -Math.SQRT1_2, 0, Math.SQRT1_2]);
      expect(there?.located).toBe(true);
      // How much larger the world was made under it is the same in either axes.
      expect(there?.scale).toBe(0.8);
      // The engine's own answer is untouched.
      expect(ANCHOR.position).toEqual([0.1, -0.2, 3]);
    });

    it('gives null for a number that is not in use', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      expect(tracker.getAnchor(7)).toBeNull();
      expect(tracker.getAnchorForThreeJS(7)).toBeNull();
    });

    it('lets an anchor go', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.removeAnchor(3)).toBe(true);
      expect(tracker.removeAnchor(7)).toBe(false);
      expect(handle.remove_anchor).toHaveBeenCalledTimes(2);
    });

    it('says and sets how long an anchor takes to glide to its place', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      expect(tracker.anchorEasing).toBe(0.5);
      tracker.anchorEasing = 0;
      expect(handle.set_anchor_easing).toHaveBeenCalledWith(0);
    });
  });

  describe('getStats', () => {
    it('returns comprehensive stats', () => {
      const stats = new Tracker6DoF(createMockWasmTracker()).getStats();

      expect(stats).toEqual({
        trackedPoints: 50,
        mapPointCount: 200,
        mapPointsInUse: 80,
        mode: 'travelled',
        sceneDistance: 1.5,
        units: 'assumed',
        gyroStatus: 'checking',
      });
    });

    it('reports the parallax', () => {
      expect(new Tracker6DoF(createMockWasmTracker()).getLastParallax()).toBe(1.2);
    });
  });

  describe('applyToCamera', () => {
    it('applies pose to camera with coordinate conversion', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());
      const camera = createMockCamera();
      const pose: Pose6DoF = { rotation: [0.1, 0.2, 0.3, 0.9], translation: [1, 2, 3] };

      expect(tracker.applyToCamera(camera as any, pose)).toBe(true);
      // Y and Z are negated for CV to Three.js conversion
      expect(camera.position.set).toHaveBeenCalledWith(1, -2, -3);
      expect(camera.quaternion.set).toHaveBeenCalledWith(0.1, -0.2, -0.3, 0.9);
    });

    it('uses last pose if not provided', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());
      const camera = createMockCamera();
      tracker.processFrame(createFrame());

      expect(tracker.applyToCamera(camera as any)).toBe(true);
      expect(camera.position.set).toHaveBeenCalledWith(1, -2, -3);
    });

    it('returns false when no pose available', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());

      expect(tracker.applyToCamera(createMockCamera() as any)).toBe(false);
    });
  });

  describe('getPoseForThreeJS', () => {
    it('returns Three.js compatible pose', () => {
      const tracker = new Tracker6DoF(createMockWasmTracker());
      const pose: Pose6DoF = { rotation: [0.1, 0.2, 0.3, 0.9], translation: [1, 2, 3] };

      expect(tracker.getPoseForThreeJS(pose)).toEqual({
        position: { x: 1, y: -2, z: -3 },
        quaternion: { x: 0.1, y: -0.2, z: -0.3, w: 0.9 },
      });
    });

    it('returns null when no pose available', () => {
      expect(new Tracker6DoF(createMockWasmTracker()).getPoseForThreeJS()).toBeNull();
    });
  });

  describe('destroy', () => {
    it('frees the handle once and refuses further use', () => {
      const handle = createMockWasmTracker();
      const tracker = new Tracker6DoF(handle);

      tracker.destroy();
      tracker.destroy();

      expect(handle.free).toHaveBeenCalledTimes(1);
      expect(tracker.isDisposed).toBe(true);
      expect(() => tracker.processFrame(createFrame())).toThrow('destroyed');
      expect(() => tracker.gyroStatus).toThrow('destroyed');
    });
  });
});

describe('createTracker6DoF', () => {
  it('creates the handle at the frame size and applies the options', () => {
    const handle = createMockWasmTracker();
    const Tracker6DoFHandle = jest.fn().mockImplementation(() => handle);

    const tracker = createTracker6DoF(
      { Tracker6DoFHandle: Tracker6DoFHandle as unknown as new (w: number, h: number) => WasmTracker6DoF },
      { width: 360, height: 640, fieldOfView: 72, sceneDistance: 2 }
    );

    expect(Tracker6DoFHandle).toHaveBeenCalledWith(360, 640);
    expect(tracker).toBeInstanceOf(Tracker6DoF);
    expect(handle.set_field_of_view).toHaveBeenCalledWith(72);
    expect(handle.set_scale).toHaveBeenCalledWith(2);
    expect(handle.set_smoothing).not.toHaveBeenCalled();
  });
});
