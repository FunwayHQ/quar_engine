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
};

// Stand-in for the engine's Tracker6DoFHandle
const createMockWasmTracker = () => {
  const handle = {
    process_frame: jest.fn().mockReturnValue(POSE),
    process_frame_at: jest.fn().mockReturnValue(POSE),
    push_rotation_rate: jest.fn(),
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

  describe('getStats', () => {
    it('returns comprehensive stats', () => {
      const stats = new Tracker6DoF(createMockWasmTracker()).getStats();

      expect(stats).toEqual({
        trackedPoints: 50,
        mapPointCount: 200,
        mapPointsInUse: 80,
        mode: 'travelled',
        sceneDistance: 1.5,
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
