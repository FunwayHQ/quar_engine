/**
 * The phone's motion sensors, handed to the engine raw.
 *
 * Nothing is converted here, on purpose: browsers disagree about which axis
 * each gyroscope rate belongs to (WebKit names them in another order than
 * the standard), and the engine works that out itself against the picture.
 * The orientation sensor tells the engine which way is up.
 *
 * iOS grants the sensors only from inside a tap, and asks the person: the
 * first call that needs them (`requestSensorAccess`, which `watchMotion`
 * and `watchOrientation` make) has to come first thing in the handler of the
 * tap that starts the session.
 */

/** Takes the gyroscope's readings: the engine's tracker, or anything that forwards to one. */
export interface MotionSink {
  push_rotation_rate(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
}

/** Takes the orientation sensor's readings. */
export interface OrientationSink {
  push_orientation(timeMs: number, alpha: number, beta: number, gamma: number, screenAngle: number): void;
}

/** What a tracker says about its use of the gyroscope, for a readout. */
export interface GyroReporter {
  gyro_status(): string;
  gyro_waiting_for?(): string;
}

let sensorAccess: Promise<boolean> | null = null;

/**
 * Ask for the motion and orientation sensors, once. iOS grants them only
 * from inside a tap and asks the person; elsewhere there is nothing to ask.
 * Resolves to whether the sensors may be used.
 */
export function requestSensorAccess(): Promise<boolean> {
  if (!sensorAccess) {
    const asks: Promise<string>[] = [];
    type Askable = { requestPermission?: () => Promise<string> };
    const kinds = [
      typeof window !== 'undefined' ? (window.DeviceMotionEvent as unknown as Askable | undefined) : undefined,
      typeof window !== 'undefined' ? (window.DeviceOrientationEvent as unknown as Askable | undefined) : undefined,
    ];
    for (const kind of kinds) {
      if (kind && typeof kind.requestPermission === 'function') {
        asks.push(
          kind.requestPermission().catch((err: unknown) => {
            console.warn('Motion sensors not available', err);
            return 'denied';
          })
        );
      }
    }
    sensorAccess = Promise.all(asks).then((answers) => answers.every((answer) => answer === 'granted'));
  }
  return sensorAccess;
}

/** How far the screen is turned from the device's natural position, in degrees. */
export function screenAngle(): number {
  if (typeof screen !== 'undefined' && screen.orientation) return screen.orientation.angle;
  const legacy = typeof window !== 'undefined' ? (window as unknown as { orientation?: unknown }).orientation : undefined;
  return typeof legacy === 'number' ? legacy : 0;
}

/** A reading in the form the engine takes it: time, three angles or rates, screen angle. */
export interface SensorReading {
  t: number;
  alpha: number;
  beta: number;
  gamma: number;
  angle: number;
}

/**
 * What a `deviceorientation` event says, in the form the engine takes it
 * (`push_orientation`): the time, the three angles exactly as the browser
 * names them (NaN where it gives none) and the screen's angle. Null when
 * the event has no tilt to report.
 */
export function orientationReading(event: DeviceOrientationEvent, now = performance.now()): SensorReading | null {
  if (typeof event.beta !== 'number' || typeof event.gamma !== 'number') return null;
  const t = Math.abs(event.timeStamp - now) < 1000 ? event.timeStamp : now;
  return {
    t,
    alpha: typeof event.alpha === 'number' ? event.alpha : Number.NaN,
    beta: event.beta,
    gamma: event.gamma,
    angle: screenAngle(),
  };
}

/**
 * What a `devicemotion` event says about turning, in the form the engine
 * takes it (`push_rotation_rate`): the time, the three rates exactly as the
 * browser names them, and the screen's angle. Null when the event carries
 * no rates.
 */
export function rotationReading(event: DeviceMotionEvent, now = performance.now()): SensorReading | null {
  const rate = event.rotationRate;
  if (!rate || typeof rate.alpha !== 'number' || typeof rate.beta !== 'number' || typeof rate.gamma !== 'number') return null;
  // The event's own time, where it is on the page's clock (some browsers
  // have stamped these events with the time of day instead).
  const t = Math.abs(event.timeStamp - now) < 1000 ? event.timeStamp : now;
  return { t, alpha: rate.alpha, beta: rate.beta, gamma: rate.gamma, angle: screenAngle() };
}

/** Hands the orientation sensor's readings to every tracker fed. */
export interface OrientationWatcher {
  /** Number of readings handed on so far. */
  readings: number;
  feed(sink: OrientationSink): void;
  unfeed(sink: OrientationSink): void;
  /** Call `callback(event, reading, fed)` for every orientation event, after the trackers have had it. */
  onEvent(callback: (event: DeviceOrientationEvent, reading: SensorReading | null, fed: boolean) => void): void;
}

/** Hands the gyroscope's readings to every tracker fed. */
export interface MotionWatcher {
  /** Number of readings handed on so far. */
  readings: number;
  feed(sink: MotionSink): void;
  unfeed(sink: MotionSink): void;
  /** Call `callback(event, reading, fed)` for every motion event, after the trackers have had it. */
  onEvent(callback: (event: DeviceMotionEvent, reading: SensorReading | null, fed: boolean) => void): void;
  /** 'none' | 'checking' | 'used' | 'rejected', for a tracker that is being fed. */
  status(tracker: GyroReporter | null | undefined): string;
  /** The same in words for a readout, with what the check waits for while it checks. */
  label(tracker: GyroReporter | null | undefined): string;
  /**
   * How the readings have been coming in over the last two seconds:
   * `{ perSecond, longestGap }` (the gap in milliseconds, counting the time
   * since the latest one), or null if none came. A page that is busy with a
   * frame is not handed readings meanwhile, and the engine cannot follow a
   * turn across gaps of more than a tenth of a second.
   */
  rate(now?: number): { perSecond: number; longestGap: number } | null;
}

let orientationWatcher: OrientationWatcher | null = null;
let motionWatcher: MotionWatcher | null = null;

/** The orientation watcher, if `watchOrientation` has been called on this page. */
export function currentOrientationWatcher(): OrientationWatcher | null {
  return orientationWatcher;
}

/** The motion watcher, if `watchMotion` has been called on this page. */
export function currentMotionWatcher(): MotionWatcher | null {
  return motionWatcher;
}

/**
 * Hand the phone's orientation sensor to trackers, which learn from it which
 * way is up. Call this first thing in the handler of the tap that starts
 * things (iOS grants the sensor only from inside a tap), before making a
 * tracker. Every tracker made with `newTracker` afterwards gets the
 * readings, as does anything passed to `feed`.
 */
export async function watchOrientation(): Promise<OrientationWatcher> {
  if (orientationWatcher) return orientationWatcher;
  const sinks = new Set<OrientationSink>();
  const listeners: Array<(event: DeviceOrientationEvent, reading: SensorReading | null, fed: boolean) => void> = [];
  const watcher: OrientationWatcher = {
    readings: 0,
    feed(sink) {
      sinks.add(sink);
    },
    unfeed(sink) {
      sinks.delete(sink);
    },
    onEvent(callback) {
      listeners.push(callback);
    },
  };
  orientationWatcher = watcher;
  if (typeof window === 'undefined' || !window.DeviceOrientationEvent || !(await requestSensorAccess())) return watcher;

  window.addEventListener('deviceorientation', (event) => {
    const reading = orientationReading(event);
    let fed = false;
    if (reading) {
      for (const sink of sinks) {
        try {
          sink.push_orientation(reading.t, reading.alpha, reading.beta, reading.gamma, reading.angle);
          fed = true;
        } catch {
          sinks.delete(sink); // a tracker that has been freed
        }
      }
      if (fed) watcher.readings += 1;
    }
    for (const callback of listeners) callback(event, reading, fed);
  });
  return watcher;
}

/**
 * Words for the gyroscope's status in a readout. `waiting` is what the
 * engine's check is waiting for (`tracker.gyro_waiting_for()`), if anything.
 */
export function gyroLabel(status: string, waiting = ''): string {
  switch (status) {
    case 'used':
      return 'In use';
    case 'checking':
      switch (waiting) {
        case 'turning':
          return 'Checking: turn the phone a little';
        case 'readings':
          return 'Checking: its readings come too far apart';
        case 'matches':
          return 'Checking: too few points in view';
        case 'times':
          return 'Checking: frames come without their times';
        default:
          return 'Checking';
      }
    case 'rejected':
      return 'Left out';
    default:
      return 'None';
  }
}

/**
 * Hand the phone's gyroscope to trackers.
 *
 * The camera alone cannot tell a sideways step past a wall from a turn; the
 * gyroscope can, and it keeps the orientation going when the picture gives
 * nothing to hold on to. The engine does not take it on trust: it first
 * checks the readings against the picture, and says how that stands
 * (`tracker.gyro_status()`).
 *
 * Call this first thing in the handler of the tap that starts things,
 * before making a tracker. Frames must then be given with their capture
 * time (`trackFrame`), so that the engine knows when each was taken.
 */
export async function watchMotion(): Promise<MotionWatcher> {
  if (motionWatcher) return motionWatcher;
  const sinks = new Set<MotionSink>();
  const listeners: Array<(event: DeviceMotionEvent, reading: SensorReading | null, fed: boolean) => void> = [];
  const arrivals: number[] = []; // when the last readings were handed on, on the page's clock
  let firstArrival: number | null = null;
  const watcher: MotionWatcher = {
    readings: 0,
    feed(sink) {
      sinks.add(sink);
    },
    unfeed(sink) {
      sinks.delete(sink);
    },
    onEvent(callback) {
      listeners.push(callback);
    },
    status(tracker) {
      return watcher.readings > 0 && tracker ? tracker.gyro_status() : 'none';
    },
    label(tracker) {
      const status = watcher.status(tracker);
      const waiting = status === 'checking' && tracker && typeof tracker.gyro_waiting_for === 'function' ? tracker.gyro_waiting_for() : '';
      return gyroLabel(status, waiting);
    },
    rate(now = performance.now()) {
      while (arrivals.length && arrivals[0] < now - 2000) arrivals.shift();
      if (arrivals.length === 0 || firstArrival === null) return null;
      let longestGap = now - arrivals[arrivals.length - 1];
      for (let i = 1; i < arrivals.length; i += 1) longestGap = Math.max(longestGap, arrivals[i] - arrivals[i - 1]);
      // The readings of the last two seconds over two seconds (over the
      // time since the first, until two seconds have passed). Not over the
      // time since the oldest of them: a page that is busy is handed
      // readings in bunches, and where the oldest came late that would
      // make the rate look higher than it is.
      const span = Math.max(250, Math.min(2000, now - firstArrival));
      return { perSecond: (arrivals.length * 1000) / span, longestGap };
    },
  };
  motionWatcher = watcher;
  if (typeof window === 'undefined' || !window.DeviceMotionEvent || !(await requestSensorAccess())) return watcher;

  window.addEventListener('devicemotion', (event) => {
    const reading = rotationReading(event);
    let fed = false;
    if (reading) {
      for (const sink of sinks) {
        try {
          sink.push_rotation_rate(reading.t, reading.alpha, reading.beta, reading.gamma, reading.angle);
          fed = true;
        } catch {
          sinks.delete(sink); // a tracker that has been freed
        }
      }
      if (fed) {
        watcher.readings += 1;
        const at = performance.now();
        if (firstArrival === null) firstArrival = at;
        arrivals.push(at);
        if (arrivals.length > 400) arrivals.shift();
      }
    }
    for (const callback of listeners) callback(event, reading, fed);
  });
  return watcher;
}
