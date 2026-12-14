/**
 * IMU Manager for DeviceMotion API integration.
 *
 * Handles sensor access, iOS permission flow, and data preprocessing.
 *
 * Two kinds of consumer are served. The engine's tracker wants the
 * gyroscope exactly as the browser reports it (`feedTracker`): it works out
 * for itself which axis each rate is about and how late the camera's frames
 * are stamped. It wants the orientation sensor the same way, to learn which
 * way is up, and the accelerometer, to measure distances in metres, and
 * `feedTracker` hands those over too. Everything else gets
 * readings in the device's axes, in SI units, filtered and with the bias
 * taken off (`onReading`).
 *
 * @module imu/IMUManager
 */

import {
  IMUReading,
  IMUBias,
  IMUConfig,
  IMUState,
  CalibrationState,
  PermissionState,
  Vector3,
  Orientation,
  GyroAxisOrder,
  RawRotationRate,
  RawAcceleration,
  RawOrientation,
  isDeviceMotionSupported,
  requiresPermission,
  zeroVector3,
  zeroBias,
  add,
  scale,
  subtract,
} from './types';
import { IMURingBuffer } from './RingBuffer';
import { IMUFilter } from './LowPassFilter';

/**
 * Default IMU configuration.
 */
const DEFAULT_CONFIG: Required<IMUConfig> = {
  sampleRate: 60,
  bufferSize: 120,
  enableFiltering: true,
  filterCutoff: 20,
  autoCalibrate: true,
  calibrationDuration: 2000,
  axisOrder: 'standard',
};

/**
 * What takes raw gyroscope readings, and raw orientation and accelerometer
 * readings if it has a use for them: `Tracker6DoF` takes all three.
 */
export interface RotationRateSink {
  pushRotationRate(
    timeMs: number,
    alpha: number,
    beta: number,
    gamma: number,
    screenAngle?: number
  ): void;
  pushAcceleration?(
    timeMs: number,
    x: number,
    y: number,
    z: number,
    gx: number,
    gy: number,
    gz: number,
    screenAngle?: number
  ): void;
  pushOrientation?(
    timeMs: number,
    alpha: number | null,
    beta: number | null,
    gamma: number | null,
    screenAngle?: number
  ): void;
}

/**
 * Ask for the orientation sensor where a browser wants to be asked (an
 * iPhone, from a tap). Resolves to whether its readings may be had.
 */
function askForOrientation(): Promise<boolean> {
  if (typeof DeviceOrientationEvent === 'undefined') return Promise.resolve(false);
  const asks = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> })
    .requestPermission;
  if (typeof asks !== 'function') return Promise.resolve(true);
  return asks.call(DeviceOrientationEvent).then(
    (answer) => answer === 'granted',
    () => false
  );
}

/** The screen's angle, where the browser says. */
function currentScreenAngle(): number {
  const orientation = typeof screen !== 'undefined' ? screen.orientation : undefined;
  if (orientation && typeof orientation.angle === 'number') return orientation.angle;
  const legacy = (globalThis as { orientation?: unknown }).orientation;
  return typeof legacy === 'number' ? legacy : 0;
}

/**
 * IMU Manager class.
 *
 * Handles DeviceMotion API access, iOS permission flow,
 * sensor preprocessing, and calibration.
 */
export class IMUManager {
  private config: Required<IMUConfig>;
  private state: IMUState = IMUState.Uninitialized;
  private permissionState: PermissionState = PermissionState.NotRequested;
  private calibrationState: CalibrationState = CalibrationState.Uncalibrated;

  private buffer: IMURingBuffer;
  private filter: IMUFilter;
  private bias: IMUBias = zeroBias();

  private eventHandler: ((event: DeviceMotionEvent) => void) | null = null;
  private orientationHandler: ((event: DeviceOrientationEvent) => void) | null = null;
  private lastReading: IMUReading | null = null;

  // Calibration state
  private calibrationSamples: Vector3[] = [];
  private calibrationGyroSamples: Vector3[] = [];
  private calibrationStartTime: number = 0;
  private calibrationResolve: ((bias: IMUBias) => void) | null = null;
  private calibrationReject: ((error: Error) => void) | null = null;

  // Timer IDs for cleanup
  private calibrationTimerId: ReturnType<typeof setTimeout> | null = null;

  // Event callbacks
  private onReadingCallbacks: ((reading: IMUReading) => void)[] = [];
  private onStateChangeCallbacks: ((state: IMUState) => void)[] = [];
  private onCalibrationCallbacks: ((state: CalibrationState, bias?: IMUBias) => void)[] = [];
  private onErrorCallbacks: ((error: Error) => void)[] = [];
  private onRawRotationCallbacks: ((raw: RawRotationRate) => void)[] = [];
  private onRawOrientationCallbacks: ((raw: RawOrientation) => void)[] = [];
  private onRawAccelerationCallbacks: ((raw: RawAcceleration) => void)[] = [];

  constructor(config: IMUConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.buffer = new IMURingBuffer(this.config.bufferSize);
    this.filter = new IMUFilter(this.config.filterCutoff, this.config.sampleRate);
  }

  /**
   * Check if DeviceMotion is supported.
   */
  static isSupported(): boolean {
    return isDeviceMotionSupported();
  }

  /**
   * Check if permission is required (iOS 13+).
   */
  static requiresPermission(): boolean {
    return requiresPermission();
  }

  /**
   * Request permission for DeviceMotion (iOS 13+).
   * Must be called from a user gesture (click/tap).
   *
   * The orientation sensor is asked for in the same breath, while the tap
   * still counts: the tracker learns from it which way is up. Its answer
   * does not change what this returns, which is about the motion sensor.
   */
  async requestPermission(): Promise<boolean> {
    if (!isDeviceMotionSupported()) {
      this.permissionState = PermissionState.NotSupported;
      this.setState(IMUState.Error);
      return false;
    }

    if (!requiresPermission()) {
      // No permission needed (Android, older iOS)
      this.permissionState = PermissionState.Granted;
      return true;
    }

    this.setState(IMUState.WaitingPermission);

    try {
      const DeviceMotionEventWithPermission = DeviceMotionEvent as unknown as {
        requestPermission: () => Promise<'granted' | 'denied'>;
      };

      // Both asked before either is awaited: a browser only lets a page
      // ask from inside the tap.
      const asked = DeviceMotionEventWithPermission.requestPermission();
      const orientation = askForOrientation();
      const result = await asked;
      await orientation;

      if (result === 'granted') {
        this.permissionState = PermissionState.Granted;
        // Store permission state
        try {
          localStorage.setItem('imu-permission', 'granted');
        } catch {
          // localStorage not available
        }
        return true;
      } else {
        this.permissionState = PermissionState.Denied;
        this.setState(IMUState.PermissionDenied);
        return false;
      }
    } catch (error) {
      this.permissionState = PermissionState.Denied;
      this.setState(IMUState.Error);
      this.emitError(error instanceof Error ? error : new Error(String(error)));
      return false;
    }
  }

  /**
   * Start listening to IMU sensor data.
   */
  async start(): Promise<void> {
    if (!isDeviceMotionSupported()) {
      throw new Error('DeviceMotion API not supported');
    }

    // Check permission state
    if (requiresPermission() && this.permissionState !== PermissionState.Granted) {
      throw new Error('Permission not granted. Call requestPermission() first.');
    }

    // Create event handler
    this.eventHandler = (event: DeviceMotionEvent) => this.handleDeviceMotion(event);

    // Add event listener
    window.addEventListener('devicemotion', this.eventHandler);

    // The orientation sensor too, where there is one. (Where the page was
    // refused it, no events come.)
    if (typeof DeviceOrientationEvent !== 'undefined') {
      this.orientationHandler = (event: DeviceOrientationEvent) =>
        this.handleDeviceOrientation(event);
      window.addEventListener('deviceorientation', this.orientationHandler);
    }

    this.setState(IMUState.Running);

    // Auto-calibrate if configured
    if (this.config.autoCalibrate && this.calibrationState === CalibrationState.Uncalibrated) {
      // Start calibration after a short delay to collect initial samples
      this.calibrationTimerId = setTimeout(() => {
        this.calibrationTimerId = null;
        this.calibrate().catch((err) => {
          console.warn('Auto-calibration failed:', err);
        });
      }, 100);
    }
  }

  /**
   * Stop listening to IMU sensor data.
   */
  stop(): void {
    if (this.calibrationTimerId !== null) {
      clearTimeout(this.calibrationTimerId);
      this.calibrationTimerId = null;
    }
    if (this.eventHandler) {
      window.removeEventListener('devicemotion', this.eventHandler);
      this.eventHandler = null;
    }
    if (this.orientationHandler) {
      window.removeEventListener('deviceorientation', this.orientationHandler);
      this.orientationHandler = null;
    }

    this.setState(IMUState.Paused);
  }

  /**
   * Perform calibration.
   * Device should be held still during calibration.
   */
  async calibrate(): Promise<IMUBias> {
    if (this.state !== IMUState.Running) {
      throw new Error('IMU must be running to calibrate');
    }

    if (this.calibrationState === CalibrationState.Calibrating) {
      throw new Error('Calibration already in progress');
    }

    this.calibrationState = CalibrationState.Calibrating;
    this.emitCalibration(CalibrationState.Calibrating);

    this.calibrationSamples = [];
    this.calibrationGyroSamples = [];
    this.calibrationStartTime = performance.now();

    const timeoutMs = this.config.calibrationDuration * 2;

    return new Promise((resolve, reject) => {
      this.calibrationResolve = resolve;
      this.calibrationReject = reject;

      setTimeout(() => {
        if (this.calibrationState === CalibrationState.Calibrating) {
          this.calibrationState = CalibrationState.Failed;
          this.emitCalibration(CalibrationState.Failed);
          this.calibrationReject?.(new Error(`Calibration timed out after ${timeoutMs}ms`));
          this.calibrationResolve = null;
          this.calibrationReject = null;
        }
      }, timeoutMs);
    });
  }

  /**
   * Get the latest IMU reading.
   */
  getLatestReading(): IMUReading | null {
    return this.lastReading;
  }

  /**
   * Get IMU readings for a duration (in milliseconds).
   */
  getBuffer(durationMs: number): IMUReading[] {
    return this.buffer.getBuffer(durationMs);
  }

  /**
   * Get all buffered readings.
   */
  getAllReadings(): IMUReading[] {
    return this.buffer.toArray();
  }

  /**
   * Get current state.
   */
  getState(): IMUState {
    return this.state;
  }

  /**
   * Get permission state.
   */
  getPermissionState(): PermissionState {
    return this.permissionState;
  }

  /**
   * Get calibration state.
   */
  getCalibrationState(): CalibrationState {
    return this.calibrationState;
  }

  /**
   * Get current bias estimates.
   */
  getBias(): IMUBias {
    return this.bias;
  }

  /**
   * Get actual sample rate.
   */
  getSampleRate(): number {
    return this.buffer.getSampleRate();
  }

  /**
   * Register callback for new readings.
   * @returns Unsubscribe function
   */
  onReading(callback: (reading: IMUReading) => void): () => void {
    this.onReadingCallbacks.push(callback);
    return () => {
      this.onReadingCallbacks = this.onReadingCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Register callback for state changes.
   * @returns Unsubscribe function
   */
  onStateChange(callback: (state: IMUState) => void): () => void {
    this.onStateChangeCallbacks.push(callback);
    return () => {
      this.onStateChangeCallbacks = this.onStateChangeCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Register callback for calibration state changes.
   * @returns Unsubscribe function
   */
  onCalibration(callback: (state: CalibrationState, bias?: IMUBias) => void): () => void {
    this.onCalibrationCallbacks.push(callback);
    return () => {
      this.onCalibrationCallbacks = this.onCalibrationCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Register callback for errors.
   * @returns Unsubscribe function
   */
  onError(callback: (error: Error) => void): () => void {
    this.onErrorCallbacks.push(callback);
    return () => {
      this.onErrorCallbacks = this.onErrorCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Register callback for gyroscope readings as the browser reports them
   * (degrees per second, unfiltered, with the event's own time stamp).
   * @returns Unsubscribe function
   */
  onRawRotationRate(callback: (raw: RawRotationRate) => void): () => void {
    this.onRawRotationCallbacks.push(callback);
    return () => {
      this.onRawRotationCallbacks = this.onRawRotationCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Register callback for accelerometer readings as the browser reports
   * them (`acceleration` and `accelerationIncludingGravity`, unfiltered,
   * with the sign the browser gives them and the event's own time stamp).
   * @returns Unsubscribe function
   */
  onRawAcceleration(callback: (raw: RawAcceleration) => void): () => void {
    this.onRawAccelerationCallbacks.push(callback);
    return () => {
      this.onRawAccelerationCallbacks = this.onRawAccelerationCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Register callback for orientation readings as the browser reports them
   * (`deviceorientation`: degrees, with the event's own time stamp).
   * @returns Unsubscribe function
   */
  onRawOrientation(callback: (raw: RawOrientation) => void): () => void {
    this.onRawOrientationCallbacks.push(callback);
    return () => {
      this.onRawOrientationCallbacks = this.onRawOrientationCallbacks.filter(cb => cb !== callback);
    };
  }

  /**
   * Hand every gyroscope reading to a tracker, raw, and every orientation
   * and accelerometer reading too if the tracker takes them
   * (`pushOrientation`: which way is up; `pushAcceleration`: distances in
   * metres). Frames must then go to the tracker with their capture time, on
   * the same clock.
   * @returns A function that stops the feed
   */
  feedTracker(tracker: RotationRateSink): () => void {
    const stopRates = this.onRawRotationRate((raw) => {
      tracker.pushRotationRate(raw.timeMs, raw.alpha, raw.beta, raw.gamma, raw.screenAngle);
    });
    const stopOrientation = this.onRawOrientation((raw) => {
      if (tracker.pushOrientation) {
        tracker.pushOrientation(raw.timeMs, raw.alpha, raw.beta, raw.gamma, raw.screenAngle);
      }
    });
    const stopAcceleration = this.onRawAcceleration((raw) => {
      if (tracker.pushAcceleration) {
        tracker.pushAcceleration(raw.timeMs, raw.x, raw.y, raw.z, raw.gx, raw.gy, raw.gz, raw.screenAngle);
      }
    });
    return () => {
      stopRates();
      stopOrientation();
      stopAcceleration();
    };
  }

  /**
   * Which axis each rotation rate is taken to be about.
   */
  getAxisOrder(): GyroAxisOrder {
    return this.config.axisOrder;
  }

  /**
   * Say which axis each rotation rate is about, as the tracker found it.
   * Readings from here on follow it. The gyroscope's bias, if it was
   * calibrated under the other order, is carried over.
   */
  setAxisOrder(order: GyroAxisOrder): void {
    if (order === this.config.axisOrder) return;
    const was = this.config.axisOrder;
    this.config.axisOrder = order;
    // The bias is stored in device axes; put it back the way it was read,
    // and read it again under the new order.
    const b = this.bias.gyroscope;
    const reported = was === 'standard' ? { alpha: b.z, beta: b.x, gamma: b.y } : { alpha: b.x, beta: b.y, gamma: b.z };
    this.bias = { ...this.bias, gyroscope: this.toDeviceAxes(reported.alpha, reported.beta, reported.gamma) };
    this.filter.reset();
  }

  /**
   * Clear all callbacks.
   */
  clearCallbacks(): void {
    this.onReadingCallbacks = [];
    this.onStateChangeCallbacks = [];
    this.onCalibrationCallbacks = [];
    this.onErrorCallbacks = [];
    this.onRawRotationCallbacks = [];
    this.onRawOrientationCallbacks = [];
    this.onRawAccelerationCallbacks = [];
  }

  /**
   * Reset the buffer and filters.
   */
  reset(): void {
    this.buffer.clear();
    this.filter.reset();
    this.lastReading = null;
  }

  /**
   * Destroy the manager and clean up resources.
   */
  destroy(): void {
    this.stop();
    this.clearCallbacks();
    this.reset();
    this.calibrationResolve = null;
    this.calibrationReject = null;
  }

  // Private methods

  /**
   * Rates named alpha, beta, gamma (any unit) as rates about the device's
   * X, Y and Z axes, under the axis order in force.
   */
  private toDeviceAxes(alpha: number, beta: number, gamma: number): Vector3 {
    return this.config.axisOrder === 'webkit'
      ? { x: alpha, y: beta, z: gamma }
      : { x: beta, y: gamma, z: alpha };
  }

  private handleDeviceOrientation(event: DeviceOrientationEvent): void {
    // Without a tilt there is nothing to say about which way is up.
    if (typeof event.beta !== 'number' || typeof event.gamma !== 'number') return;
    // The same clock as the motion events (see `handleDeviceMotion`).
    const arrived = performance.now();
    const stamped = event.timeStamp;
    const raw: RawOrientation = {
      timeMs: typeof stamped === 'number' && Math.abs(stamped - arrived) < 1000 ? stamped : arrived,
      alpha: typeof event.alpha === 'number' ? event.alpha : null,
      beta: event.beta,
      gamma: event.gamma,
      screenAngle: currentScreenAngle(),
    };
    for (const callback of this.onRawOrientationCallbacks) {
      callback(raw);
    }
  }

  private handleDeviceMotion(event: DeviceMotionEvent): void {
    // One clock for everything: the event's own time stamp, which is on the
    // clock of performance.now() in current browsers. (An old one that
    // stamps events with the time of day gets the time of arrival instead.)
    const arrived = performance.now();
    const stamped = event.timeStamp;
    const timestamp =
      typeof stamped === 'number' && Math.abs(stamped - arrived) < 1000 ? stamped : arrived;

    // Extract raw sensor data
    let acceleration: Vector3 = zeroVector3();
    let accelerationIncludingGravity: Vector3 = zeroVector3();
    let rotationRate: Vector3 = zeroVector3();
    let rawRotationRate: RawRotationRate | null = null;
    const orientation: Orientation | null = null;

    if (event.acceleration) {
      acceleration = {
        x: event.acceleration.x ?? 0,
        y: event.acceleration.y ?? 0,
        z: event.acceleration.z ?? 0,
      };
    }

    if (event.accelerationIncludingGravity) {
      // WebKit reports this with the opposite sign to the standard's.
      const sign = this.config.axisOrder === 'webkit' ? -1 : 1;
      accelerationIncludingGravity = {
        x: sign * (event.accelerationIncludingGravity.x ?? 0),
        y: sign * (event.accelerationIncludingGravity.y ?? 0),
        z: sign * (event.accelerationIncludingGravity.z ?? 0),
      };
    }

    const rates = event.rotationRate;
    if (rates && rates.alpha !== null && rates.beta !== null && rates.gamma !== null) {
      rawRotationRate = {
        timeMs: timestamp,
        alpha: rates.alpha,
        beta: rates.beta,
        gamma: rates.gamma,
        screenAngle: currentScreenAngle(),
      };
      // To the device's axes, and from deg/s to rad/s.
      rotationRate = scale(this.toDeviceAxes(rates.alpha, rates.beta, rates.gamma), Math.PI / 180);
    }

    // The tracker's feed first, untouched by bias and filtering.
    if (rawRotationRate) {
      for (const callback of this.onRawRotationCallbacks) {
        callback(rawRotationRate);
      }
    }
    if (event.acceleration || event.accelerationIncludingGravity) {
      const reported = (value: number | null | undefined) => (typeof value === 'number' ? value : Number.NaN);
      const rawAcceleration: RawAcceleration = {
        timeMs: timestamp,
        x: reported(event.acceleration?.x),
        y: reported(event.acceleration?.y),
        z: reported(event.acceleration?.z),
        gx: reported(event.accelerationIncludingGravity?.x),
        gy: reported(event.accelerationIncludingGravity?.y),
        gz: reported(event.accelerationIncludingGravity?.z),
        screenAngle: currentScreenAngle(),
      };
      for (const callback of this.onRawAccelerationCallbacks) {
        callback(rawAcceleration);
      }
    }

    // Apply bias correction
    if (this.calibrationState === CalibrationState.Calibrated) {
      acceleration = subtract(acceleration, this.bias.accelerometer);
      accelerationIncludingGravity = subtract(accelerationIncludingGravity, this.bias.accelerometer);
      rotationRate = subtract(rotationRate, this.bias.gyroscope);
    }

    // Apply filtering if enabled
    if (this.config.enableFiltering) {
      acceleration = this.filter.filterAcceleration(acceleration);
      accelerationIncludingGravity = this.filter.filterAccelerationGravity(
        accelerationIncludingGravity
      );
      rotationRate = this.filter.filterRotationRate(rotationRate);
    }

    // Create reading. (WebKit gives the interval in seconds; nothing
    // samples slower than once a second, so a value under 1 is seconds.)
    const interval = event.interval ?? 16.67;
    const reading: IMUReading = {
      timestamp,
      acceleration,
      accelerationIncludingGravity,
      rotationRate,
      rawRotationRate,
      orientation,
      interval: interval > 0 && interval < 1 ? interval * 1000 : interval,
    };

    // Store reading
    this.buffer.push(reading);
    this.lastReading = reading;

    // Handle calibration
    if (this.calibrationState === CalibrationState.Calibrating) {
      this.updateCalibration(event, timestamp);
    }

    // Emit reading event
    for (const callback of this.onReadingCallbacks) {
      callback(reading);
    }
  }

  private updateCalibration(event: DeviceMotionEvent, timestamp: number): void {
    // Collect raw (unfiltered) samples for calibration
    if (event.acceleration) {
      this.calibrationSamples.push({
        x: event.acceleration.x ?? 0,
        y: event.acceleration.y ?? 0,
        z: event.acceleration.z ?? 0,
      });
    }

    if (event.rotationRate) {
      const rates = event.rotationRate;
      this.calibrationGyroSamples.push(
        scale(this.toDeviceAxes(rates.alpha ?? 0, rates.beta ?? 0, rates.gamma ?? 0), Math.PI / 180)
      );
    }

    // Check if calibration duration has elapsed
    const elapsed = timestamp - this.calibrationStartTime;
    if (elapsed >= this.config.calibrationDuration) {
      this.finishCalibration();
    }
  }

  private finishCalibration(): void {
    if (this.calibrationSamples.length < 10 || this.calibrationGyroSamples.length < 10) {
      this.calibrationState = CalibrationState.Failed;
      this.emitCalibration(CalibrationState.Failed);
      if (this.calibrationReject) {
        this.calibrationReject(new Error('Not enough samples for calibration'));
        this.calibrationReject = null;
        this.calibrationResolve = null;
      }
      return;
    }

    // Calculate average bias
    const accelBias = this.calculateMean(this.calibrationSamples);
    const gyroBias = this.calculateMean(this.calibrationGyroSamples);

    // For accelerometer, we expect ~9.81 m/s² in one axis (gravity)
    // We don't remove gravity from the bias, just the offset

    this.bias = {
      gyroscope: gyroBias,
      accelerometer: accelBias,
      timestamp: performance.now(),
    };

    this.calibrationState = CalibrationState.Calibrated;
    this.emitCalibration(CalibrationState.Calibrated, this.bias);

    // Reset filter to use calibrated values
    this.filter.reset();

    if (this.calibrationResolve) {
      this.calibrationResolve(this.bias);
      this.calibrationResolve = null;
      this.calibrationReject = null;
    }
  }

  private calculateMean(samples: Vector3[]): Vector3 {
    if (samples.length === 0) return zeroVector3();

    let sum = zeroVector3();
    for (const sample of samples) {
      sum = add(sum, sample);
    }

    return scale(sum, 1 / samples.length);
  }

  private setState(state: IMUState): void {
    if (this.state !== state) {
      this.state = state;
      for (const callback of this.onStateChangeCallbacks) {
        callback(state);
      }
    }
  }

  private emitCalibration(state: CalibrationState, bias?: IMUBias): void {
    for (const callback of this.onCalibrationCallbacks) {
      callback(state, bias);
    }
  }

  private emitError(error: Error): void {
    for (const callback of this.onErrorCallbacks) {
      callback(error);
    }
  }
}
