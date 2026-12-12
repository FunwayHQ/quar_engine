/**
 * QUAR SDK - TypeScript SDK for QUAR WebAR SLAM Engine
 * @packageDocumentation
 */

import type { PerspectiveCamera, Scene } from 'three';
import type {
  QuarConfig,
  Pose3D,
  TrackingState,
  HitResult,
  DebugInfo,
  QuarEvents,
  CompatibilityResult,
  LightEstimate,
  EngineModule,
} from './types';
import { QuarError, QuarErrorCode, trackerPoseToPose3D } from './types';
import { CameraManager, ResolutionPresets, FrameCapture } from './camera';
import { Tracker6DoF, createTracker6DoF } from './ar/Tracker6DoF';
import type { GyroReading } from './ar/Tracker6DoF';
import { loadGyroReading, saveGyroReading, forgetGyroReading } from './utils/GyroMemory';
import { IMUManager } from './imu/IMUManager';
import { coverFieldOfViewY } from './utils/CoordinateSystem';

// Re-export all types
export * from './types';

// Re-export camera module
export * from './camera';

// Re-export worker module
export * from './worker';

// Re-export performance module
export * from './performance';

// Re-export IMU module
export * from './imu';

// Re-export AR module
export * from './ar';

// Re-export Three.js integration module
export * from './three';

// Re-export debug module
export * from './debug';

// Re-export lighting module
export * from './lighting';

// Re-export utilities module (as namespace to avoid conflicts with imu)
export * as CoordinateUtils from './utils';

// Keeping the gyroscope's reading from one visit to the next
export { GYRO_READING_KEY, loadGyroReading, saveGyroReading, forgetGyroReading } from './utils/GyroMemory';

/** The engine's module as a dynamic import gives it: it has to be initialised first. */
interface LoadedEngineModule extends EngineModule {
  default: () => Promise<unknown>;
}

/** The configuration with every default filled in. */
type FullConfig = Required<Omit<QuarConfig, 'wasmUrl' | 'engineModule'>> &
  Pick<QuarConfig, 'wasmUrl' | 'engineModule'>;

/**
 * Check browser compatibility for QUAR Engine.
 * @returns Compatibility check results
 */
export function checkCompatibility(): CompatibilityResult {
  const camera = !!(navigator.mediaDevices?.getUserMedia);
  const imu = 'DeviceMotionEvent' in window;
  const sharedBuffer = typeof SharedArrayBuffer !== 'undefined';
  const wasm = typeof WebAssembly !== 'undefined';
  const worker = typeof Worker !== 'undefined';

  return {
    camera,
    imu,
    sharedBuffer,
    wasm,
    worker,
    // Workers and the motion sensor are used where they are there (the
    // worker pipeline, the gyroscope) but the engine runs without either.
    supported: camera && wasm,
  };
}

/**
 * Main class for the QUAR WebAR Engine.
 *
 * @example
 * ```typescript
 * import { QuarEngine } from '@quar/sdk';
 *
 * // From a tap, so that an iPhone grants the motion sensor.
 * const engine = await QuarEngine.init({
 *   canvas: document.getElementById('ar-canvas'),
 *   camera: { facing: 'environment' },
 *   // The engine is built separately (wasm-pack build --target web).
 *   wasmUrl: new URL('./pkg/quar_engine.js', location.href),
 * });
 *
 * engine.connectCamera(threeCamera); // pose and field of view are applied to it
 * engine.start();
 * ```
 */
export class QuarEngine {
  private config: FullConfig;
  private canvas: HTMLCanvasElement;
  private state: TrackingState = 'initializing';
  private currentPose: Pose3D | null = null;
  private connectedCamera: PerspectiveCamera | null = null;
  private eventHandlers: Map<keyof QuarEvents, Set<(...args: unknown[]) => void>> = new Map();
  private animationFrameId: number | null = null;
  private engineModule: EngineModule | null = null;
  private tracker: Tracker6DoF | null = null;
  private imu: IMUManager | null = null;
  private stopGyroFeed: (() => void) | null = null;
  // Keeping the gyroscope's reading from visit to visit.
  private gyroFramesSeen = 0;
  private gyroWasUsed = false;
  private gyroKept: GyroReading | null = null;
  private loadError: QuarError | null = null;
  private isRunning = false;

  // The frame as the tracker gets it: the whole camera picture at its own
  // aspect ratio, scaled down. (The canvas the page gave shows the picture
  // cropped to its own shape; the tracker must not be given that.)
  private processingCanvas: HTMLCanvasElement | null = null;
  private processingCtx: CanvasRenderingContext2D | null = null;

  // Camera and frame capture
  private cameraManager: CameraManager;
  private frameCapture: FrameCapture;
  private frameCount = 0;
  private lastFpsTime = 0;
  private currentFps = 0;

  // Canvas rendering
  private canvasCtx: CanvasRenderingContext2D | null = null;

  private constructor(config: FullConfig) {
    this.config = config;
    this.canvas = config.canvas;
    this.cameraManager = new CameraManager();
    this.frameCapture = new FrameCapture();

    // Get canvas context for rendering camera feed
    this.canvasCtx = this.canvas.getContext('2d');
  }

  /**
   * Initialize the QUAR Engine.
   * @param config - Engine configuration
   * @returns Promise resolving to initialized engine
   * @throws QuarError if initialization fails
   */
  static async init(config: QuarConfig): Promise<QuarEngine> {
    // Validate required config
    if (!config.canvas) {
      throw new QuarError(
        QuarErrorCode.INITIALIZATION_FAILED,
        'Canvas element is required',
        false,
        'Pass a valid HTMLCanvasElement in the config'
      );
    }

    // Check compatibility
    const compat = checkCompatibility();
    if (!compat.supported) {
      const missing: string[] = [];
      if (!compat.camera) missing.push('Camera API');
      if (!compat.wasm) missing.push('WebAssembly');

      throw new QuarError(
        QuarErrorCode.INITIALIZATION_FAILED,
        `Browser missing required features: ${missing.join(', ')}`,
        false,
        'Please use a modern browser like Chrome, Safari, or Firefox'
      );
    }

    // Apply defaults
    const fullConfig: FullConfig = {
      canvas: config.canvas,
      wasmUrl: config.wasmUrl,
      engineModule: config.engineModule,
      camera: {
        facing: 'environment',
        resolution: 'hd',
        frameRate: 30,
        ...config.camera,
      },
      // The field of view and the scene distance are left to the engine
      // unless they are given.
      tracking: {
        enableIMU: true,
        smoothing: 0,
        processingSize: 640,
        rememberGyroscope: true,
        ...config.tracking,
      },
      performance: {
        targetFPS: 60,
        adaptiveQuality: true,
        ...config.performance,
      },
      debug: {
        showFeatures: false,
        showFPS: false,
        logLevel: 'error',
        ...config.debug,
      },
    };

    const engine = new QuarEngine(fullConfig);

    // The motion sensor is asked for first: an iPhone grants it only while
    // the tap that started all this still counts as a gesture.
    if (fullConfig.tracking.enableIMU) {
      await engine.startGyroscope();
    }

    // Initialize camera
    try {
      const resName = fullConfig.camera.resolution;
      const resolution = typeof resName === 'string' && resName in ResolutionPresets
        ? ResolutionPresets[resName as keyof typeof ResolutionPresets]
        : fullConfig.camera.resolution;

      await engine.cameraManager.init({
        facingMode: fullConfig.camera.facing,
        resolution: resolution as { width: number; height: number },
        frameRate: fullConfig.camera.frameRate ?? 30,
      });
      engine.log('info', `Camera initialized: ${engine.cameraManager.getResolution().width}x${engine.cameraManager.getResolution().height}`);
    } catch (error) {
      if (error instanceof QuarError) {
        throw error;
      }
      throw new QuarError(
        QuarErrorCode.CAMERA_NOT_AVAILABLE,
        `Failed to initialize camera: ${error}`,
        false
      );
    }

    // Load WASM module (errors handled internally, falls back to camera-only mode)
    await engine.loadWasm();

    engine.log('info', 'QUAR Engine initialized');
    return engine;
  }

  /**
   * Connect a Three.js camera. It receives the pose on every frame, and
   * its field of view and aspect ratio are set to match the picture as the
   * canvas shows it, so that virtual objects sit on the picture.
   * @param camera - Three.js PerspectiveCamera
   */
  connectCamera(camera: PerspectiveCamera): void {
    this.connectedCamera = camera;
    this.fitConnectedCamera();
    this.log('info', 'Camera connected');
  }

  /**
   * The tracker, for its settings and readings (`gyroStatus`,
   * `frameReport()`, the map). Null until the first camera frame has been
   * processed, and for good if the engine did not load.
   */
  getTracker(): Tracker6DoF | null {
    return this.tracker;
  }

  /**
   * Why the engine did not load, if it did not: the camera picture is then
   * shown on the canvas, but nothing is tracked and the state stays
   * 'initializing'. Null if the engine is there.
   */
  getLoadError(): QuarError | null {
    return this.loadError;
  }

  /**
   * Start the tracking loop.
   */
  start(): void {
    if (this.isRunning) {
      this.log('warn', 'Engine already running');
      return;
    }

    this.isRunning = true;
    this.state = 'initializing';
    this.emit('tracking', this.state);

    this.startTrackingLoop();
    this.log('info', 'Tracking started');
  }

  /**
   * Pause tracking (keeps camera active).
   */
  pause(): void {
    if (!this.isRunning) return;

    this.isRunning = false;
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    this.log('info', 'Tracking paused');
  }

  /**
   * Resume tracking after pause.
   */
  resume(): void {
    if (this.isRunning) return;

    this.isRunning = true;
    this.startTrackingLoop();
    this.log('info', 'Tracking resumed');
  }

  /**
   * Clean up resources and stop tracking.
   */
  destroy(): void {
    this.pause();
    this.cameraManager.destroy();
    this.frameCapture.destroy();
    this.stopGyroFeed?.();
    this.stopGyroFeed = null;
    if (this.imu) {
      this.imu.destroy();
      this.imu = null;
    }
    // Free the WASM tracker to prevent a memory leak
    if (this.tracker) {
      try {
        this.tracker.destroy();
      } catch (_) {
        /* WASM may already be cleaned up */
      }
      this.tracker = null;
    }
    this.processingCanvas = null;
    this.processingCtx = null;
    this.connectedCamera = null;
    this.engineModule = null;
    this.eventHandlers.clear();
    this.log('info', 'Engine destroyed');
  }

  /**
   * Get the camera manager for direct camera control.
   */
  getCameraManager(): CameraManager {
    return this.cameraManager;
  }

  /**
   * Get current camera resolution.
   */
  getCameraResolution(): { width: number; height: number } {
    return this.cameraManager.getResolution();
  }

  /**
   * Get current tracking state.
   */
  getTrackingState(): TrackingState {
    return this.state;
  }

  /**
   * Get current pose if tracking.
   */
  getPose(): Pose3D | null {
    return this.currentPose;
  }

  /**
   * Get debug information.
   */
  getDebugInfo(): DebugInfo {
    return {
      fps: this.currentFps,
      processingTime: this.frameCapture.getFrameDelta(),
      featureCount: this.tracker?.getTrackedPointCount() ?? 0,
      confidence: this.state === 'tracking' ? 1.0 : 0.0,
      memoryUsage: 0,
    };
  }

  /**
   * Get the number of currently tracked feature points.
   */
  getTrackedPointCount(): number {
    return this.tracker?.getTrackedPointCount() ?? 0;
  }

  /**
   * Reset the tracker state.
   * Call this to re-initialize tracking from scratch.
   */
  resetTracker(): void {
    this.tracker?.reset();
    this.currentPose = null;
    this.state = 'initializing';
    this.emit('tracking', this.state);
    this.log('info', 'Tracker reset');
  }

  /**
   * Perform a raycast hit test against the scene.
   * @param screenX - Screen X coordinate (0-1)
   * @param screenY - Screen Y coordinate (0-1)
   * @returns Hit result or null if no hit
   */
  raycast(_screenX: number, _screenY: number): HitResult | null {
    // TODO: Implement hit testing
    return null;
  }

  /**
   * Enable lighting estimation for a scene.
   * @param scene - Three.js Scene to add lights to
   */
  enableLightEstimation(_scene: Scene): void {
    // TODO: Implement light estimation
    this.log('info', 'Light estimation enabled');
  }

  /**
   * Get current lighting estimate.
   */
  getLightEstimate(): LightEstimate | null {
    // TODO: Implement light estimation
    return null;
  }

  /**
   * Subscribe to an engine event.
   * @param event - Event name
   * @param handler - Event handler
   */
  on<E extends keyof QuarEvents>(event: E, handler: QuarEvents[E]): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, new Set());
    }
    this.eventHandlers.get(event)!.add(handler as (...args: unknown[]) => void);
  }

  /**
   * Unsubscribe from an engine event.
   * @param event - Event name
   * @param handler - Event handler
   */
  off<E extends keyof QuarEvents>(event: E, handler: QuarEvents[E]): void {
    this.eventHandlers.get(event)?.delete(handler as (...args: unknown[]) => void);
  }

  // Private methods

  /**
   * Ask for the motion sensor and start listening. Refusal, or a device
   * without one, is not an error: tracking is then by camera alone.
   */
  private async startGyroscope(): Promise<void> {
    if (!IMUManager.isSupported()) return;
    // Raw readings are all the tracker wants: no filtering, no calibration.
    const imu = new IMUManager({ enableFiltering: false, autoCalibrate: false });
    try {
      if (await imu.requestPermission()) {
        await imu.start();
        this.imu = imu;
        this.log('info', 'Gyroscope available');
        return;
      }
      this.log('warn', 'The motion sensor was refused; tracking by camera alone.');
    } catch (error) {
      this.log('warn', `The motion sensor is not available (${error}); tracking by camera alone.`);
    }
    imu.destroy();
  }

  private async loadWasm(): Promise<void> {
    try {
      let module = this.config.engineModule ?? null;
      if (!module) {
        if (!this.config.wasmUrl) {
          throw new Error(
            'no engine given: pass wasmUrl (where quar_engine.js is) or engineModule in the config'
          );
        }
        const loaded = (await import(
          /* webpackIgnore: true */ /* @vite-ignore */ String(this.config.wasmUrl)
        )) as LoadedEngineModule;
        await loaded.default();
        module = loaded;
      }
      this.engineModule = module;
      this.log('info', `WASM loaded (v${module.version()})`);
    } catch (error) {
      // Emit error event so users know WASM failed, then continue in camera-only mode
      this.log('warn', `WASM not available: ${error}. Running in camera-only mode.`);
      this.engineModule = null;
      this.tracker = null;
      this.loadError = new QuarError(
        QuarErrorCode.WASM_LOAD_FAILED,
        `WASM module failed to load: ${error}`,
        true, // recoverable - camera-only mode still works
        'Build the engine (wasm-pack build --target web) and pass the URL of its quar_engine.js as wasmUrl'
      );
      this.emit('error', this.loadError);
    }
  }

  /**
   * Size of the frames the tracker is given: the camera's own aspect ratio,
   * with the longer side `processingSize` pixels.
   */
  private processingSizeFor(videoWidth: number, videoHeight: number): { width: number; height: number } {
    const longest = Math.max(videoWidth, videoHeight);
    const k = Math.min(1, (this.config.tracking.processingSize ?? 640) / longest);
    return {
      width: Math.max(2, Math.round(videoWidth * k)),
      height: Math.max(2, Math.round(videoHeight * k)),
    };
  }

  /**
   * Make (or remake, if the camera's picture has changed shape) the
   * tracker and the canvas its frames are drawn on.
   */
  private ensureTracker(videoWidth: number, videoHeight: number): boolean {
    if (!this.engineModule || videoWidth <= 0 || videoHeight <= 0) return false;
    const { width, height } = this.processingSizeFor(videoWidth, videoHeight);
    if (
      this.tracker &&
      this.processingCanvas &&
      this.processingCanvas.width === width &&
      this.processingCanvas.height === height
    ) {
      return true;
    }

    this.tracker?.destroy();
    this.tracker = createTracker6DoF(this.engineModule, {
      width,
      height,
      fieldOfView: this.config.tracking.fieldOfView,
      sceneDistance: this.config.tracking.sceneDistance,
      smoothing: this.config.tracking.smoothing,
      // How this device's gyroscope was read the last time, if that was kept.
      gyroReading: (this.config.tracking.rememberGyroscope && loadGyroReading()) || undefined,
    });
    this.gyroFramesSeen = 0;
    this.gyroWasUsed = false;
    this.gyroKept = null;
    // The gyroscope goes to every tracker made here. (The feed of a tracker
    // that has been destroyed must be cut first, or it would be written to.)
    this.stopGyroFeed?.();
    this.stopGyroFeed = this.imu ? this.imu.feedTracker(this.tracker) : null;

    this.processingCanvas = document.createElement('canvas');
    this.processingCanvas.width = width;
    this.processingCanvas.height = height;
    this.processingCtx = this.processingCanvas.getContext('2d', { willReadFrequently: true });
    this.fitConnectedCamera();
    return this.processingCtx !== null;
  }

  /**
   * Set the connected camera's field of view and aspect ratio to what the
   * canvas shows of the camera picture.
   */
  private fitConnectedCamera(): void {
    const camera = this.connectedCamera;
    if (!camera || !this.processingCanvas) return;
    const { width, height } = this.canvas;
    if (width <= 0 || height <= 0) return;
    camera.aspect = width / height;
    camera.fov = coverFieldOfViewY(
      this.processingCanvas.width,
      this.processingCanvas.height,
      width,
      height,
      this.tracker?.fieldOfView ?? this.config.tracking.fieldOfView ?? 70
    );
    camera.updateProjectionMatrix();
  }

  /**
   * Once a second, keep how the tracker has come to read the gyroscope for
   * the next visit; and forget what was kept if the tracker has dropped it.
   */
  private rememberGyroscope(): void {
    if (!this.tracker || !this.config.tracking.rememberGyroscope) return;
    this.gyroFramesSeen += 1;
    if (this.gyroFramesSeen % 30 !== 0) return;
    const reading = this.tracker.gyroReading;
    if (reading) {
      const kept = this.gyroKept;
      const changed = !kept || kept.axisOrder !== reading.axisOrder || Math.abs(kept.delayMs - reading.delayMs) >= 1;
      if (changed && saveGyroReading(reading)) this.gyroKept = reading;
      this.gyroWasUsed = true;
    } else if (this.gyroWasUsed) {
      forgetGyroReading();
      this.gyroKept = null;
      this.gyroWasUsed = false;
    }
  }

  private startTrackingLoop(): void {
    const loop = () => {
      if (!this.isRunning) return;

      this.processFrame();
      this.animationFrameId = requestAnimationFrame(loop);
    };

    this.animationFrameId = requestAnimationFrame(loop);
  }

  private processFrame(): void {
    // Update FPS counter
    this.frameCount++;
    const now = performance.now();
    if (now - this.lastFpsTime >= 1000) {
      this.currentFps = this.frameCount;
      this.frameCount = 0;
      this.lastFpsTime = now;
    }

    // Capture frame from camera
    if (!this.cameraManager.isReady()) {
      return;
    }

    try {
      // Draw camera feed to canvas
      this.renderCameraFeed();

      // Process frame through WASM tracker if available
      const video = this.cameraManager.getVideoElement();
      const { width: videoWidth, height: videoHeight } = this.cameraManager.getResolution();
      if (video && this.ensureTracker(videoWidth, videoHeight) && this.tracker && this.processingCanvas && this.processingCtx) {
        // The whole picture at its own shape, with the time it was taken
        // (the clock the motion sensor's events are stamped with).
        const { width, height } = this.processingCanvas;
        const takenAt = performance.now();
        this.processingCtx.drawImage(video, 0, 0, width, height);
        const imageData = this.processingCtx.getImageData(0, 0, width, height);

        // Run tracker
        const trackerPose = this.tracker.processFrame(imageData, takenAt);
        this.rememberGyroscope();

        if (trackerPose) {
          // Convert tracker pose to Pose3D
          this.currentPose = trackerPoseToPose3D(trackerPose);

          // Update state
          if (this.state !== 'tracking') {
            this.state = 'tracking';
            this.emit('tracking', this.state);
          }

          // Update connected Three.js camera
          if (this.connectedCamera) {
            this.updateCameraPose(this.currentPose);
          }

          this.emit('pose', this.currentPose);
        } else if (this.state === 'tracking') {
          // Lost tracking
          this.state = 'lost';
          this.emit('tracking', this.state);
          this.emit('lost');
        }
      }
      // Without the engine the camera picture is still shown, and the state
      // stays 'initializing': nothing is being tracked.
    } catch (error) {
      this.log('error', `Frame processing error: ${error}`);
      if (this.state === 'tracking') {
        this.state = 'lost';
        this.emit('tracking', this.state);
        this.emit('lost');
      }
    }
  }

  /**
   * Render the camera feed to the canvas.
   */
  private renderCameraFeed(): void {
    if (!this.canvasCtx) return;

    const video = this.cameraManager.getVideoElement();
    if (!video) return;

    const { width: canvasWidth, height: canvasHeight } = this.canvas;
    const { width: videoWidth, height: videoHeight } = this.cameraManager.getResolution();

    // Calculate scaling to cover canvas while maintaining aspect ratio
    const videoAspect = videoWidth / videoHeight;
    const canvasAspect = canvasWidth / canvasHeight;

    let drawWidth: number;
    let drawHeight: number;
    let offsetX: number;
    let offsetY: number;

    if (videoAspect > canvasAspect) {
      // Video is wider - fit height, crop width
      drawHeight = canvasHeight;
      drawWidth = canvasHeight * videoAspect;
      offsetX = (canvasWidth - drawWidth) / 2;
      offsetY = 0;
    } else {
      // Video is taller - fit width, crop height
      drawWidth = canvasWidth;
      drawHeight = canvasWidth / videoAspect;
      offsetX = 0;
      offsetY = (canvasHeight - drawHeight) / 2;
    }

    // Draw video frame to canvas
    this.canvasCtx.drawImage(video, offsetX, offsetY, drawWidth, drawHeight);
  }

  private updateCameraPose(pose: Pose3D): void {
    if (!this.connectedCamera) return;

    // Apply pose to Three.js camera
    // Note: Coordinate system conversion from CV (Y down) to Three.js (Y up)
    this.connectedCamera.position.set(pose.x, -pose.y, -pose.z);
    this.connectedCamera.quaternion.set(pose.qx, -pose.qy, -pose.qz, pose.qw);
  }

  private emit<E extends keyof QuarEvents>(
    event: E,
    ...args: Parameters<QuarEvents[E]>
  ): void {
    const handlers = this.eventHandlers.get(event);
    if (handlers) {
      for (const handler of handlers) {
        try {
          (handler as (...a: unknown[]) => void)(...args);
        } catch (error) {
          this.log('error', `Error in event handler for ${event}: ${error}`);
        }
      }
    }
  }

  private log(level: string, message: string): void {
    const logLevel = this.config.debug.logLevel ?? 'error';
    const levels = ['none', 'error', 'warn', 'info', 'debug'];
    const currentLevel = levels.indexOf(logLevel);
    const messageLevel = levels.indexOf(level);

    if (currentLevel >= messageLevel) {
      const prefix = '[QUAR]';
      switch (level) {
        case 'error':
          console.error(prefix, message);
          break;
        case 'warn':
          console.warn(prefix, message);
          break;
        case 'info':
          console.info(prefix, message);
          break;
        case 'debug':
          console.debug(prefix, message);
          break;
      }
    }
  }
}
