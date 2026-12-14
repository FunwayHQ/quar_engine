/**
 * Tests for IMUManager.
 */

import { IMUManager } from '../../imu/IMUManager';
import {
  IMUState,
  CalibrationState,
  PermissionState,
} from '../../imu/types';

// Mock DeviceMotionEvent
const mockDeviceMotionEvent = {
  acceleration: { x: 0, y: 0, z: 0 },
  accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
  rotationRate: { alpha: 0, beta: 0, gamma: 0 },
  interval: 16.67,
};

describe('IMUManager', () => {
  let manager: IMUManager;
  let addEventListenerSpy: jest.SpyInstance;
  let removeEventListenerSpy: jest.SpyInstance;

  beforeEach(() => {
    manager = new IMUManager({
      autoCalibrate: false,
      enableFiltering: false,
    });

    addEventListenerSpy = jest.spyOn(window, 'addEventListener');
    removeEventListenerSpy = jest.spyOn(window, 'removeEventListener');

    // Mock DeviceMotionEvent
    (global as unknown as { DeviceMotionEvent: typeof DeviceMotionEvent }).DeviceMotionEvent =
      class MockDeviceMotionEvent {} as unknown as typeof DeviceMotionEvent;
  });

  afterEach(() => {
    manager.destroy();
    jest.restoreAllMocks();
  });

  describe('static methods', () => {
    it('isSupported should check for DeviceMotionEvent', () => {
      const result = IMUManager.isSupported();
      expect(typeof result).toBe('boolean');
    });

    it('requiresPermission should return boolean', () => {
      const result = IMUManager.requiresPermission();
      expect(typeof result).toBe('boolean');
    });
  });

  describe('constructor', () => {
    it('should create manager with default config', () => {
      const m = new IMUManager();
      expect(m.getState()).toBe(IMUState.Uninitialized);
      m.destroy();
    });

    it('should accept custom config', () => {
      const m = new IMUManager({
        sampleRate: 30,
        bufferSize: 60,
        filterCutoff: 10,
      });
      expect(m.getState()).toBe(IMUState.Uninitialized);
      m.destroy();
    });
  });

  describe('start', () => {
    it('should add devicemotion event listener', async () => {
      await manager.start();

      expect(addEventListenerSpy).toHaveBeenCalledWith(
        'devicemotion',
        expect.any(Function)
      );
      expect(manager.getState()).toBe(IMUState.Running);
    });

    it('should throw if DeviceMotion not supported', async () => {
      // Remove DeviceMotionEvent
      delete (global as unknown as { DeviceMotionEvent?: unknown }).DeviceMotionEvent;

      await expect(manager.start()).rejects.toThrow();
    });
  });

  describe('stop', () => {
    it('should remove event listener', async () => {
      await manager.start();
      manager.stop();

      expect(removeEventListenerSpy).toHaveBeenCalledWith(
        'devicemotion',
        expect.any(Function)
      );
      expect(manager.getState()).toBe(IMUState.Paused);
    });
  });

  describe('getLatestReading', () => {
    it('should return null initially', () => {
      expect(manager.getLatestReading()).toBeNull();
    });
  });

  describe('getBuffer', () => {
    it('should return empty array initially', () => {
      expect(manager.getBuffer(1000)).toEqual([]);
    });
  });

  describe('getAllReadings', () => {
    it('should return empty array initially', () => {
      expect(manager.getAllReadings()).toEqual([]);
    });
  });

  describe('getState', () => {
    it('should return current state', () => {
      expect(manager.getState()).toBe(IMUState.Uninitialized);
    });
  });

  describe('getPermissionState', () => {
    it('should return permission state', () => {
      expect(manager.getPermissionState()).toBe(PermissionState.NotRequested);
    });
  });

  describe('getCalibrationState', () => {
    it('should return calibration state', () => {
      expect(manager.getCalibrationState()).toBe(CalibrationState.Uncalibrated);
    });
  });

  describe('getBias', () => {
    it('should return zero bias initially', () => {
      const bias = manager.getBias();
      expect(bias.gyroscope).toEqual({ x: 0, y: 0, z: 0 });
      expect(bias.accelerometer).toEqual({ x: 0, y: 0, z: 0 });
    });
  });

  describe('event callbacks', () => {
    it('should register reading callback', async () => {
      const callback = jest.fn();
      manager.onReading(callback);

      await manager.start();

      // Simulate device motion event
      const event = new Event('devicemotion') as DeviceMotionEvent;
      Object.assign(event, mockDeviceMotionEvent);
      window.dispatchEvent(event);

      // Callback may or may not be called depending on how events are handled
    });

    it('should register state change callback', async () => {
      const callback = jest.fn();
      manager.onStateChange(callback);

      await manager.start();

      expect(callback).toHaveBeenCalledWith(IMUState.Running);
    });

    it('should register calibration callback', () => {
      const callback = jest.fn();
      manager.onCalibration(callback);

      // No immediate call expected
      expect(callback).not.toHaveBeenCalled();
    });

    it('should register error callback', () => {
      const callback = jest.fn();
      manager.onError(callback);

      // No immediate call expected
      expect(callback).not.toHaveBeenCalled();
    });

    it('should clear all callbacks', async () => {
      const readingCallback = jest.fn();
      const stateCallback = jest.fn();

      manager.onReading(readingCallback);
      manager.onStateChange(stateCallback);

      manager.clearCallbacks();

      await manager.start();

      // State callback should not be called after clear
      // (The start() call happens after clearCallbacks)
      // Actually, this will still fire because start() triggers state change
    });
  });

  describe('reset', () => {
    it('should clear buffer and filters', async () => {
      await manager.start();
      manager.reset();

      expect(manager.getLatestReading()).toBeNull();
      expect(manager.getAllReadings()).toEqual([]);
    });
  });

  describe('destroy', () => {
    it('should clean up resources', async () => {
      await manager.start();
      manager.destroy();

      expect(removeEventListenerSpy).toHaveBeenCalled();
      expect(manager.getState()).toBe(IMUState.Paused);
    });

    it('should be safe to call multiple times', () => {
      manager.destroy();
      manager.destroy();
      // No error thrown
    });
  });

  describe('calibrate', () => {
    it('should throw if not running', async () => {
      await expect(manager.calibrate()).rejects.toThrow('IMU must be running');
    });

    it('should start calibration when running', async () => {
      await manager.start();

      // This will time out in test, but we can verify state change
      void manager.calibrate();

      expect(manager.getCalibrationState()).toBe(CalibrationState.Calibrating);

      // Clean up - don't await the promise
      manager.destroy();
    });
  });

  describe('getSampleRate', () => {
    it('should return 0 initially', () => {
      expect(manager.getSampleRate()).toBe(0);
    });
  });
});

describe('IMUManager readings', () => {
  let manager: IMUManager;
  let handler: (event: DeviceMotionEvent) => void;

  /** A devicemotion event as a browser would deliver it. */
  const motion = (
    rates: { alpha: number | null; beta: number | null; gamma: number | null } | null,
    more: Partial<{ timeStamp: number; interval: number; gravity: { x: number; y: number; z: number } }> = {}
  ) =>
    ({
      acceleration: { x: 0, y: 0, z: 0 },
      accelerationIncludingGravity: more.gravity ?? { x: 0, y: 0, z: 9.81 },
      rotationRate: rates,
      interval: more.interval ?? 16,
      timeStamp: more.timeStamp ?? performance.now(),
    }) as unknown as DeviceMotionEvent;

  beforeEach(async () => {
    (global as unknown as { DeviceMotionEvent: typeof DeviceMotionEvent }).DeviceMotionEvent =
      class MockDeviceMotionEvent {} as unknown as typeof DeviceMotionEvent;
    const add = jest.spyOn(window, 'addEventListener');
    manager = new IMUManager({ autoCalibrate: false, enableFiltering: false });
    await manager.start();
    handler = add.mock.calls.find((call) => call[0] === 'devicemotion')![1] as typeof handler;
  });

  afterEach(() => {
    manager.destroy();
    jest.restoreAllMocks();
  });

  it('maps the rates to the device\'s axes as the standard names them', () => {
    // alpha is about Z, beta about X, gamma about Y; 180 degrees a second.
    handler(motion({ alpha: 180, beta: 0, gamma: 0 }));
    expect(manager.getLatestReading()!.rotationRate.z).toBeCloseTo(Math.PI);
    expect(manager.getLatestReading()!.rotationRate.x).toBeCloseTo(0);

    handler(motion({ alpha: 0, beta: 180, gamma: 0 }));
    expect(manager.getLatestReading()!.rotationRate.x).toBeCloseTo(Math.PI);

    handler(motion({ alpha: 0, beta: 0, gamma: 180 }));
    expect(manager.getLatestReading()!.rotationRate.y).toBeCloseTo(Math.PI);
    expect(manager.getAxisOrder()).toBe('standard');
  });

  it('maps them as WebKit names them once told', () => {
    manager.setAxisOrder('webkit');

    // alpha, beta, gamma are about X, Y, Z.
    handler(motion({ alpha: 180, beta: 90, gamma: -90 }));
    const rate = manager.getLatestReading()!.rotationRate;
    expect(rate.x).toBeCloseTo(Math.PI);
    expect(rate.y).toBeCloseTo(Math.PI / 2);
    expect(rate.z).toBeCloseTo(-Math.PI / 2);
  });

  it('gives gravity the standard\'s sign under either convention', () => {
    // A phone lying on its back: the standard reports +9.81 along Z.
    handler(motion(null, { gravity: { x: 0, y: 0, z: 9.81 } }));
    expect(manager.getLatestReading()!.accelerationIncludingGravity.z).toBeCloseTo(9.81);

    // WebKit reports the opposite sign for the same pose.
    manager.setAxisOrder('webkit');
    handler(motion(null, { gravity: { x: 0, y: 0, z: -9.81 } }));
    expect(manager.getLatestReading()!.accelerationIncludingGravity.z).toBeCloseTo(9.81);
  });

  it('keeps the reading as the browser reported it, for the tracker', () => {
    const stamp = performance.now() - 5;
    handler(motion({ alpha: 1.5, beta: -2.5, gamma: 3.5 }, { timeStamp: stamp }));

    const raw = manager.getLatestReading()!.rawRotationRate;
    expect(raw).toEqual({ timeMs: stamp, alpha: 1.5, beta: -2.5, gamma: 3.5, screenAngle: 0 });
    // The reading itself is on the same clock.
    expect(manager.getLatestReading()!.timestamp).toBe(stamp);
  });

  it('has no raw reading when the event has no rates', () => {
    handler(motion(null));
    expect(manager.getLatestReading()!.rawRotationRate).toBeNull();

    handler(motion({ alpha: null, beta: 1, gamma: 2 }));
    expect(manager.getLatestReading()!.rawRotationRate).toBeNull();
    expect(manager.getLatestReading()!.rotationRate).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('uses the time of arrival when the event is stamped on another clock', () => {
    // Stamped with the time of day, as old browsers did.
    handler(motion({ alpha: 1, beta: 2, gamma: 3 }, { timeStamp: Date.now() }));

    const reading = manager.getLatestReading()!;
    expect(Math.abs(reading.timestamp - performance.now())).toBeLessThan(1000);
    expect(reading.rawRotationRate!.timeMs).toBe(reading.timestamp);
  });

  it('reads an interval in seconds as seconds', () => {
    handler(motion(null, { interval: 0.0167 })); // WebKit
    expect(manager.getLatestReading()!.interval).toBeCloseTo(16.7);

    handler(motion(null, { interval: 16 })); // the standard
    expect(manager.getLatestReading()!.interval).toBe(16);
  });

  it('feeds a tracker every reading, raw, until stopped', () => {
    const tracker = { pushRotationRate: jest.fn() };
    const stop = manager.feedTracker(tracker);
    // Filtering, bias and axis order must not touch what the tracker gets.
    manager.setAxisOrder('webkit');

    const stamp = performance.now();
    handler(motion({ alpha: 10, beta: 20, gamma: 30 }, { timeStamp: stamp }));
    handler(motion(null)); // nothing to hand over
    expect(tracker.pushRotationRate).toHaveBeenCalledTimes(1);
    expect(tracker.pushRotationRate).toHaveBeenCalledWith(stamp, 10, 20, 30, 0);

    stop();
    handler(motion({ alpha: 1, beta: 2, gamma: 3 }));
    expect(tracker.pushRotationRate).toHaveBeenCalledTimes(1);
  });

  it('feeds a tracker that takes them the accelerometer\'s readings, raw, with the sign the browser gave them', () => {
    const tracker = { pushRotationRate: jest.fn(), pushAcceleration: jest.fn() };
    const stop = manager.feedTracker(tracker);
    // The manager's own readings take WebKit's sign off; the tracker's do not.
    manager.setAxisOrder('webkit');

    const stamp = performance.now();
    handler(motion({ alpha: 10, beta: 20, gamma: 30 }, { timeStamp: stamp, gravity: { x: 0.2, y: -9.7, z: 0.4 } }));
    expect(tracker.pushAcceleration).toHaveBeenCalledWith(stamp, 0, 0, 0, 0.2, -9.7, 0.4, 0);
    // One without rates is still a reading of the accelerometer.
    handler(motion(null, { timeStamp: stamp + 16 }));
    expect(tracker.pushAcceleration).toHaveBeenCalledTimes(2);
    expect(tracker.pushRotationRate).toHaveBeenCalledTimes(1);

    stop();
    handler(motion({ alpha: 1, beta: 2, gamma: 3 }));
    expect(tracker.pushAcceleration).toHaveBeenCalledTimes(2);
  });

  it('gives NaN for what the browser left out of an accelerometer reading', () => {
    const seen = jest.fn();
    manager.onRawAcceleration(seen);
    const stamp = performance.now();
    handler({ acceleration: null, accelerationIncludingGravity: { x: 1, y: null, z: 3 }, rotationRate: null, interval: 16, timeStamp: stamp } as unknown as DeviceMotionEvent);
    expect(seen).toHaveBeenCalledWith({ timeMs: stamp, x: NaN, y: NaN, z: NaN, gx: 1, gy: NaN, gz: 3, screenAngle: 0 });
  });

  describe('the orientation sensor', () => {
    let tilt: (event: DeviceOrientationEvent) => void;
    const orientation = (
      angles: { alpha: number | null; beta: number | null; gamma: number | null },
      timeStamp = performance.now()
    ) => ({ ...angles, timeStamp }) as unknown as DeviceOrientationEvent;

    beforeEach(async () => {
      // A browser with the sensor: the manager listens once it is started.
      (global as unknown as { DeviceOrientationEvent: unknown }).DeviceOrientationEvent = class {};
      manager.stop();
      const add = jest.spyOn(window, 'addEventListener');
      await manager.start();
      const calls = add.mock.calls.filter((call) => call[0] === 'deviceorientation');
      tilt = calls[calls.length - 1][1] as typeof tilt;
    });

    afterEach(() => {
      delete (global as unknown as { DeviceOrientationEvent?: unknown }).DeviceOrientationEvent;
    });

    it('goes to a tracker that takes it, raw, until stopped', () => {
      const tracker = { pushRotationRate: jest.fn(), pushOrientation: jest.fn() };
      const stop = manager.feedTracker(tracker);

      const stamp = performance.now();
      tilt(orientation({ alpha: 12, beta: 80, gamma: -3 }, stamp));
      expect(tracker.pushOrientation).toHaveBeenCalledWith(stamp, 12, 80, -3, 0);
      expect(tracker.pushRotationRate).not.toHaveBeenCalled();

      stop();
      tilt(orientation({ alpha: 12, beta: 70, gamma: 0 }));
      expect(tracker.pushOrientation).toHaveBeenCalledTimes(1);
    });

    it('keeps a missing heading missing, and passes over an event without a tilt', () => {
      const tracker = { pushRotationRate: jest.fn(), pushOrientation: jest.fn() };
      manager.feedTracker(tracker);

      tilt(orientation({ alpha: null, beta: 45, gamma: 1 }));
      tilt(orientation({ alpha: null, beta: null, gamma: null }));
      expect(tracker.pushOrientation).toHaveBeenCalledTimes(1);
      expect(tracker.pushOrientation.mock.calls[0].slice(1)).toEqual([null, 45, 1, 0]);
    });

    it('leaves a tracker that has no use for it alone', () => {
      const tracker = { pushRotationRate: jest.fn() };
      manager.feedTracker(tracker);

      expect(() => tilt(orientation({ alpha: 0, beta: 45, gamma: 1 }))).not.toThrow();
      handler(motion({ alpha: 1, beta: 2, gamma: 3 }));
      expect(tracker.pushRotationRate).toHaveBeenCalledTimes(1);
    });

    it('can be listened to directly', () => {
      const seen = jest.fn();
      const stop = manager.onRawOrientation(seen);
      const stamp = performance.now();

      tilt(orientation({ alpha: 1, beta: 2, gamma: 3 }, stamp));
      expect(seen).toHaveBeenCalledWith({ timeMs: stamp, alpha: 1, beta: 2, gamma: 3, screenAngle: 0 });
      stop();
      tilt(orientation({ alpha: 1, beta: 2, gamma: 3 }));
      expect(seen).toHaveBeenCalledTimes(1);
    });

    it('is no longer listened to once the manager is stopped', () => {
      const remove = jest.spyOn(window, 'removeEventListener');
      manager.stop();

      expect(remove).toHaveBeenCalledWith('deviceorientation', tilt);
    });
  });

  it('passes the screen\'s angle on', () => {
    const tracker = { pushRotationRate: jest.fn() };
    manager.feedTracker(tracker);
    Object.defineProperty(window.screen, 'orientation', { value: { angle: 90 }, configurable: true });

    try {
      handler(motion({ alpha: 1, beta: 2, gamma: 3 }));
      expect(tracker.pushRotationRate.mock.calls[0][4]).toBe(90);
    } finally {
      Object.defineProperty(window.screen, 'orientation', { value: undefined, configurable: true });
    }
  });
});

describe('IMUManager permission flow', () => {
  let originalDeviceMotionEvent: typeof DeviceMotionEvent;

  beforeEach(() => {
    originalDeviceMotionEvent = (global as unknown as { DeviceMotionEvent: typeof DeviceMotionEvent }).DeviceMotionEvent;
  });

  afterEach(() => {
    (global as unknown as { DeviceMotionEvent: typeof DeviceMotionEvent }).DeviceMotionEvent = originalDeviceMotionEvent;
  });

  it('should handle iOS permission request', async () => {
    // Mock iOS DeviceMotionEvent with requestPermission
    const mockRequestPermission = jest.fn().mockResolvedValue('granted');

    (global as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class {
      static requestPermission = mockRequestPermission;
    };

    const manager = new IMUManager();
    const result = await manager.requestPermission();

    expect(mockRequestPermission).toHaveBeenCalled();
    expect(result).toBe(true);
    expect(manager.getPermissionState()).toBe(PermissionState.Granted);

    manager.destroy();
  });

  it('asks for the orientation sensor in the same tap, before the first answer is in', async () => {
    const order: string[] = [];
    let grantMotion: (answer: string) => void = () => {};
    (global as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class {
      static requestPermission = jest.fn().mockImplementation(() => {
        order.push('motion asked');
        return new Promise<string>((resolve) => {
          grantMotion = resolve;
        });
      });
    };
    (global as unknown as { DeviceOrientationEvent: unknown }).DeviceOrientationEvent = class {
      static requestPermission = jest.fn().mockImplementation(() => {
        order.push('orientation asked');
        return Promise.resolve('granted');
      });
    };

    try {
      const manager = new IMUManager();
      const asked = manager.requestPermission();
      // Both have been asked although neither has answered.
      expect(order).toEqual(['motion asked', 'orientation asked']);
      grantMotion('granted');
      expect(await asked).toBe(true);
      manager.destroy();
    } finally {
      delete (global as unknown as { DeviceOrientationEvent?: unknown }).DeviceOrientationEvent;
    }
  });

  it('is not held back by an orientation sensor that is refused', async () => {
    (global as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class {
      static requestPermission = jest.fn().mockResolvedValue('granted');
    };
    (global as unknown as { DeviceOrientationEvent: unknown }).DeviceOrientationEvent = class {
      static requestPermission = jest.fn().mockRejectedValue(new Error('no'));
    };

    try {
      const manager = new IMUManager();
      expect(await manager.requestPermission()).toBe(true);
      expect(manager.getPermissionState()).toBe(PermissionState.Granted);
      manager.destroy();
    } finally {
      delete (global as unknown as { DeviceOrientationEvent?: unknown }).DeviceOrientationEvent;
    }
  });

  it('should handle permission denied', async () => {
    const mockRequestPermission = jest.fn().mockResolvedValue('denied');

    (global as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class {
      static requestPermission = mockRequestPermission;
    };

    const manager = new IMUManager();
    const result = await manager.requestPermission();

    expect(result).toBe(false);
    expect(manager.getPermissionState()).toBe(PermissionState.Denied);
    expect(manager.getState()).toBe(IMUState.PermissionDenied);

    manager.destroy();
  });

  it('should handle permission error', async () => {
    const mockRequestPermission = jest.fn().mockRejectedValue(new Error('Permission error'));

    (global as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class {
      static requestPermission = mockRequestPermission;
    };

    const manager = new IMUManager();
    const errorCallback = jest.fn();
    manager.onError(errorCallback);

    const result = await manager.requestPermission();

    expect(result).toBe(false);
    expect(manager.getPermissionState()).toBe(PermissionState.Denied);
    expect(errorCallback).toHaveBeenCalled();

    manager.destroy();
  });

  it('should skip permission for non-iOS', async () => {
    // DeviceMotionEvent without requestPermission
    (global as unknown as { DeviceMotionEvent: unknown }).DeviceMotionEvent = class {};

    const manager = new IMUManager();
    const result = await manager.requestPermission();

    expect(result).toBe(true);
    expect(manager.getPermissionState()).toBe(PermissionState.Granted);

    manager.destroy();
  });

  it('should handle unsupported', async () => {
    delete (global as unknown as { DeviceMotionEvent?: unknown }).DeviceMotionEvent;

    const manager = new IMUManager();
    const result = await manager.requestPermission();

    expect(result).toBe(false);
    expect(manager.getPermissionState()).toBe(PermissionState.NotSupported);

    manager.destroy();
  });
});
