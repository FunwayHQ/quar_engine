/**
 * Recording a tracking session to a file.
 *
 * A recording holds exactly what the engine was given (every camera frame, as
 * the grey image the engine works on, and every gyroscope reading, with which
 * frame it arrived before) together with everything else the phone's motion
 * sensors said at the time and what the engine answered. Replaying it through
 * the engine (tools/replay.mjs) reproduces the session bit for bit, on any
 * machine, so a tracking problem seen on a phone can be studied without it.
 *
 * The file is an ordinary zip: `session.json` plus one `.pgm` image per frame.
 *
 * The packing functions touch no DOM, so the same code writes recordings
 * under Node (the tests do).
 */

export const RECORDING_FORMAT = 'quar-recording';
export const RECORDING_VERSION = 4;

/**
 * The grey level the engine computes for each RGBA pixel:
 * (77 r + 150 g + 29 b) >> 8, as in src/features/grayscale.rs. The weights
 * add up to 256, so a grey pixel fed back as r = g = b comes out unchanged.
 */
export function greyFromRgba(rgba, out = new Uint8Array(rgba.length >> 2)) {
  for (let i = 0, o = 0; o < out.length; i += 4, o += 1) {
    out[o] = (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) >> 8;
  }
  return out;
}

/** A grey image as a binary PGM file, which most image tools can open. */
export function pgm(grey, width, height) {
  const header = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
  const file = new Uint8Array(header.length + grey.length);
  file.set(header, 0);
  file.set(grey, header.length);
  return file;
}

// ------------------------------------------------------------------- zip

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Raw DEFLATE through the browser's own compressor; null where it has none. */
async function deflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (err) {
    return null; // this browser's CompressionStream does not offer raw deflate
  }
}

/** Writes a zip file entry by entry. Files stay under 4 GB, so no zip64. */
export class ZipWriter {
  constructor() {
    this.parts = [];
    this.directory = [];
    this.offset = 0;
    const now = new Date();
    this.dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    this.dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  }

  /** Add a file. `compress: false` stores it as it is. */
  async add(name, bytes, { compress = true } = {}) {
    const nameBytes = new TextEncoder().encode(name);
    const packed = compress ? await deflateRaw(bytes) : null;
    const useDeflate = packed !== null && packed.length < bytes.length;
    const data = useDeflate ? packed : bytes;
    const entry = {
      nameBytes,
      method: useDeflate ? 8 : 0,
      crc: crc32(bytes),
      compressedSize: data.length,
      size: bytes.length,
      offset: this.offset,
    };

    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    this.writeCommon(header, 4, entry);
    this.parts.push(new Uint8Array(header.buffer), nameBytes, data);
    this.offset += 30 + nameBytes.length + data.length;
    this.directory.push(entry);
  }

  /** The fields shared by an entry's local header and its directory record. */
  writeCommon(view, at, entry) {
    view.setUint16(at, 20, true);                 // version needed: 2.0
    view.setUint16(at + 2, 0x0800, true);         // names are UTF-8
    view.setUint16(at + 4, entry.method, true);
    view.setUint16(at + 6, this.dosTime, true);
    view.setUint16(at + 8, this.dosDate, true);
    view.setUint32(at + 10, entry.crc, true);
    view.setUint32(at + 14, entry.compressedSize, true);
    view.setUint32(at + 18, entry.size, true);
    view.setUint16(at + 22, entry.nameBytes.length, true);
    view.setUint16(at + 24, 0, true);             // no extra field
  }

  /** Finish the file and return it as a Blob. */
  finish() {
    const start = this.offset;
    let size = 0;
    for (const entry of this.directory) {
      const record = new DataView(new ArrayBuffer(46));
      record.setUint32(0, 0x02014b50, true);
      record.setUint16(4, 20, true);              // made by: 2.0
      this.writeCommon(record, 6, entry);
      record.setUint32(42, entry.offset, true);
      this.parts.push(new Uint8Array(record.buffer), entry.nameBytes);
      size += 46 + entry.nameBytes.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.directory.length, true);
    end.setUint16(10, this.directory.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, start, true);
    this.parts.push(new Uint8Array(end.buffer));
    return new Blob(this.parts, { type: 'application/zip' });
  }
}

/**
 * Pack a session into a zip Blob.
 *
 * `session` is the object that becomes `session.json` (see SessionRecorder
 * for its fields); `frames` is an array of grey images (Uint8Array, one byte
 * per pixel, `session.processing.width` x `height`). Frames are released as
 * they are packed, to keep memory down on a phone.
 */
export async function packRecording(session, frames, onProgress = () => {}) {
  const zip = new ZipWriter();
  const { width, height } = session.processing;
  const json = new TextEncoder().encode(JSON.stringify(session));
  await zip.add('session.json', json);
  for (let i = 0; i < frames.length; i += 1) {
    await zip.add(`frames/${String(i).padStart(5, '0')}.pgm`, pgm(frames[i], width, height));
    frames[i] = null;
    onProgress((i + 1) / frames.length);
  }
  return zip.finish();
}

// -------------------------------------------------------------- sensors

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * Keeps the last forty seconds of raw sensor events (a recording lasts thirty
 * at most, and wants the half second before it), exactly as the browser
 * reports them (device axes, the browser's own units and signs). Making sense
 * of them is left to whoever replays the recording.
 */
export class SensorLog {
  constructor() {
    this.started = false;
    this.motion = [];
    this.orientation = [];
    this.screen = [];
    /** Motion events seen so far. Each logged sample carries its own number. */
    this.seq = 0;
    /** The same for orientation events. */
    this.orientationSeq = 0;
    /**
     * Log a motion event. `reading`, `fed` and `handed` are what the page's
     * motion watcher made of it: the rates handed to the engine, whether a
     * tracker took anything of it, and the time and screen angle its rates
     * and acceleration were handed over with.
     */
    this.onMotion = (event, reading = null, fed = false, handed = reading) => {
      const a = event.acceleration || {};
      const g = event.accelerationIncludingGravity || {};
      const r = event.rotationRate || {};
      this.seq += 1;
      this.push(this.motion, [
        event.timeStamp, performance.now(),
        num(r.alpha), num(r.beta), num(r.gamma),
        num(a.x), num(a.y), num(a.z),
        num(g.x), num(g.y), num(g.z),
        num(event.interval),
        this.seq, fed && handed ? handed.t : null, handed ? handed.angle : SensorLog.screenAngle(),
      ]);
    };
    /**
     * Log an orientation event. `reading` and `fed` are what the page's
     * orientation watcher made of it: the values handed to the engine, and
     * whether a tracker took them.
     */
    this.onOrientation = (event, reading = null, fed = false) => {
      this.orientationSeq += 1;
      this.push(this.orientation, [
        event.timeStamp, performance.now(),
        num(event.alpha), num(event.beta), num(event.gamma),
        event.absolute === true, num(event.webkitCompassHeading),
        this.orientationSeq, fed && reading ? reading.t : null, reading ? reading.angle : SensorLog.screenAngle(),
        this.seq,
      ]);
    };
    this.onScreen = () => this.push(this.screen, [performance.now(), SensorLog.screenAngle()]);
  }

  static screenAngle() {
    if (typeof screen !== 'undefined' && screen.orientation) return screen.orientation.angle;
    return typeof window.orientation === 'number' ? window.orientation : 0;
  }

  push(list, sample) {
    list.push(sample);
    // Receipt time is the second field for sensor events, the first for screen turns.
    const receivedAt = (s) => (list === this.screen ? s[0] : s[1]);
    const cutoff = receivedAt(sample) - 40000;
    while (list.length > 1 && receivedAt(list[0]) < cutoff) list.shift();
  }

  /**
   * Start listening. Pass the page's gyroscope watcher (`watchMotion()` in
   * quar-demo.js) and its orientation watcher (`watchOrientation()`), and
   * the log records exactly which readings the engine was given, which is
   * what lets a replay repeat the session. Without them, the events are
   * logged on their own.
   */
  start(motion = null, orientation = null) {
    if (this.started) return; // a second try, after a camera refused
    this.started = true;
    if (motion) motion.onEvent(this.onMotion);
    else window.addEventListener('devicemotion', (event) => this.onMotion(event));
    if (orientation) orientation.onEvent(this.onOrientation);
    else window.addEventListener('deviceorientation', (event) => this.onOrientation(event));
    if (screen.orientation && screen.orientation.addEventListener) {
      screen.orientation.addEventListener('change', this.onScreen);
    } else {
      window.addEventListener('orientationchange', this.onScreen);
    }
    this.onScreen();
  }

  /** Samples received between two `performance.now()` times. */
  between(from, to) {
    const cut = (list, timeIndex) => list.filter((s) => s[timeIndex] >= from && s[timeIndex] <= to);
    // The screen's angle at the start counts too, even if it was set long before.
    const screenBefore = this.screen.filter((s) => s[0] < from).slice(-1);
    return {
      // `seq` numbers the motion events; `fedTime` is the time a reading was
      // given to the engine with (null if it was not given), `screenAngle`
      // the screen's angle it was given with. Its rates and its acceleration
      // were given with the same (the acceleration only where the settings
      // say `acceleration`).
      motionFields: ['eventTime', 'receivedAt', 'rateAlpha', 'rateBeta', 'rateGamma',
        'accelX', 'accelY', 'accelZ', 'gravityAccelX', 'gravityAccelY', 'gravityAccelZ', 'interval',
        'seq', 'fedTime', 'screenAngle'],
      motion: cut(this.motion, 1),
      // `seq`, `fedTime` and `screenAngle` as for the motion events: what
      // the engine was given to learn which way is up. `motionSeq` is the
      // last motion event before it: the order in which the engine was told
      // both changes its poses, and their times can be the same.
      orientationFields: ['eventTime', 'receivedAt', 'alpha', 'beta', 'gamma', 'absolute', 'compassHeading',
        'seq', 'fedTime', 'screenAngle', 'motionSeq'],
      orientation: cut(this.orientation, 1),
      screenFields: ['at', 'angle'],
      screen: [...screenBefore, ...cut(this.screen, 0)],
    };
  }
}

// ------------------------------------------------------------- recorder

/** What `requestVideoFrameCallback` says about a frame, where it says it. */
function frameTimes(metadata) {
  if (!metadata) return {};
  const times = {};
  for (const key of ['mediaTime', 'presentationTime', 'expectedDisplayTime', 'captureTime', 'receiveTime',
    'processingDuration', 'presentedFrames']) {
    if (typeof metadata[key] === 'number') times[key] = metadata[key];
  }
  return times;
}

/**
 * Collects one session: frames, sensor readings and the engine's answers.
 *
 * Start a recording with a freshly created tracker, so that the recording is
 * complete in itself: replaying it from its first frame then gives the same
 * poses the phone showed.
 */
export class SessionRecorder {
  /**
   * @param {object} about            fixed facts written to session.json
   * @param {number} about.width      processing width of the frames
   * @param {number} about.height     processing height of the frames
   * @param {string} about.engine     engine version
   * @param {object} about.settings   tracker settings in force (scale, smoothing,
   *                                  fieldOfView, and gyro: true if the page
   *                                  hands the gyroscope to the tracker)
   * @param {object} about.camera     camera track settings
   * @param {SensorLog} sensors
   */
  constructor(about, sensors) {
    this.about = about;
    this.sensors = sensors;
    this.frames = [];
    this.log = [];
    this.active = false;
    this.startedAt = 0;
  }

  begin() {
    this.frames = [];
    this.log = [];
    this.active = true;
    this.startedAt = performance.now();
    // Motion and orientation events up to here went to an earlier tracker,
    // not to this one.
    this.motionSeqAtStart = this.sensors.seq;
    this.orientationSeqAtStart = this.sensors.orientationSeq;
  }

  /** Milliseconds since `begin`. */
  get elapsed() {
    return this.active ? performance.now() - this.startedAt : 0;
  }

  /**
   * Record one frame, as given to the engine, with the engine's answer. Call
   * it straight after the engine has processed the frame. `at` is
   * `performance.now()` when the frame callback ran; `time` is the capture
   * time the frame was given to the engine with (`process_frame_at`), if it
   * was given one; `gyro` is the engine's gyroscope status after the frame;
   * `up` is which way the engine took to be up after it (`get_up()`), and
   * `surfaces` how many surfaces it had found (`surface_count()`): a replay
   * that was given the same orientation readings arrives at the same.
   */
  addFrame(imageData, { at, metadata, time, pose, points, ms, gyro, up = null, surfaces = null }) {
    if (!this.active) return;
    this.frames.push(greyFromRgba(imageData.data));
    this.log.push({
      at,
      ...frameTimes(metadata),
      time: typeof time === 'number' ? time : null,
      // The engine had been given every motion event up to this one, and
      // every orientation event up to that one.
      motionSeq: this.sensors.seq,
      orientationSeq: this.sensors.orientationSeq,
      pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
      points,
      ms,
      gyro,
      up: up ? Array.from(up) : null,
      surfaces,
    });
  }

  stop() {
    this.active = false;
  }

  /** Pack what was recorded into a zip File. */
  async pack(onProgress) {
    const first = this.log.length ? this.log[0].at : this.startedAt;
    const last = this.log.length ? this.log[this.log.length - 1].at : this.startedAt;
    const session = {
      format: RECORDING_FORMAT,
      version: RECORDING_VERSION,
      created: new Date().toISOString(),
      engine: this.about.engine,
      processing: { width: this.about.width, height: this.about.height },
      settings: this.about.settings,
      camera: this.about.camera,
      device: {
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        pixelRatio: window.devicePixelRatio || 1,
        screen: { width: screen.width, height: screen.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      },
      // Times are milliseconds on the page's clock (`performance.now()`).
      frames: this.log,
      motionSeqAtStart: this.motionSeqAtStart,
      orientationSeqAtStart: this.orientationSeqAtStart,
      // Half a second of sensor readings before the recording began, so that
      // motion can be integrated up to the first frame.
      sensors: this.sensors.between(Math.min(first, this.startedAt) - 500, last + 200),
    };
    const blob = await packRecording(session, this.frames, onProgress);
    const stamp = session.created.replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    return new File([blob], `quar-recording-${stamp}.zip`, { type: 'application/zip' });
  }
}
