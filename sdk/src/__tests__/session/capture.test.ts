/**
 * Photos and recordings of the AR view: the kind of video chosen, photos
 * taken from the next frame drawn (and waiting while there is no picture),
 * a recording paced by its frame rate and sized by its first frame; and how
 * the way up of the browser's camera picture is told from its motion.
 */

import {
  PHOTO_LONGEST,
  PHOTO_PATIENCE,
  SessionCapture,
  VIDEO_LONGEST,
  containRect,
  videoTypeFor,
  type Composer,
} from '../../session/capture';
import {
  WAY_UP_CLEAR,
  WAY_UP_KEY,
  WAY_UP_LONGEST,
  WAY_UP_VOTES,
  WayUp,
  shiftBetween,
  shiftFromTurn,
  vote,
  type GreyPicture,
} from '../../session/webxr/wayUp';
import type { Quat } from '../../session/world';

type Globals = { MediaRecorder?: unknown };

/** What a blob holds, as text (jsdom's Blob has no `text()`). */
const textOf = (blob: Blob): Promise<string> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob);
  });
const globals = globalThis as unknown as Globals;

/** A stand-in for the browser's MediaRecorder that can make `kinds`. */
function fakeRecorder(kinds: string[]) {
  const made: FakeRecorder[] = [];
  class FakeRecorder extends EventTarget {
    static isTypeSupported(type: string): boolean {
      return kinds.includes(type);
    }
    state: 'inactive' | 'recording' = 'inactive';
    mimeType: string;
    timeslice: number | undefined;
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    constructor(public stream: unknown, public options: { mimeType: string; videoBitsPerSecond: number }) {
      super();
      this.mimeType = options.mimeType;
      made.push(this);
    }
    start(timeslice?: number): void {
      this.state = 'recording';
      this.timeslice = timeslice;
    }
    stop(): void {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['frames'], { type: this.mimeType }) });
      this.dispatchEvent(new Event('stop'));
    }
  }
  return { Recorder: FakeRecorder, made };
}

/** A 2D context that notes what is drawn. */
function fakeContext() {
  return { fillStyle: '', drawImage: jest.fn(), fillRect: jest.fn() };
}

describe('the kind of video', () => {
  afterEach(() => {
    delete globals.MediaRecorder;
  });

  it('is MP4 where the browser can make it, else WebM, else none', () => {
    globals.MediaRecorder = fakeRecorder(['video/webm;codecs=vp8', 'video/mp4']).Recorder;
    expect(videoTypeFor()).toBe('video/mp4');
    globals.MediaRecorder = fakeRecorder(['video/webm', 'video/webm;codecs=vp8']).Recorder;
    expect(videoTypeFor()).toBe('video/webm;codecs=vp8');
    globals.MediaRecorder = fakeRecorder([]).Recorder;
    expect(videoTypeFor()).toBeNull();
    delete globals.MediaRecorder;
    expect(videoTypeFor()).toBeNull();
  });

  it('is the one asked for only where it can be made', () => {
    globals.MediaRecorder = fakeRecorder(['video/webm']).Recorder;
    expect(videoTypeFor(['video/webm'])).toBe('video/webm');
    expect(videoTypeFor(['video/mp4'])).toBeNull();
  });
});

describe('a frame of another shape in a recording', () => {
  it('is drawn whole and centred', () => {
    expect(containRect(1080, 1920, 1280, 720)).toEqual({ x: 437.5, y: 0, w: 405, h: 720 });
    expect(containRect(100, 50, 100, 50)).toEqual({ x: 0, y: 0, w: 100, h: 50 });
  });
});

describe('photos', () => {
  let toBlob: jest.SpyInstance;

  beforeEach(() => {
    toBlob = jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback: BlobCallback, type?: string) {
      callback(new Blob([`${this.width}x${this.height}`], { type: type ?? 'image/png' }));
    });
  });

  afterEach(() => toBlob.mockRestore());

  const sized = (width: number, height: number): jest.MockedFunction<Composer> =>
    jest.fn((canvas: HTMLCanvasElement) => {
      canvas.width = width;
      canvas.height = height;
      return true;
    });

  it('are taken from the next frame drawn, as JPEG unless asked otherwise', async () => {
    const capture = new SessionCapture();
    expect(capture.wanted).toBe(false);
    const photo = capture.photo();
    const png = capture.photo({ type: 'image/png', longest: 640 });
    expect(capture.wanted).toBe(true);
    const compose = sized(1080, 1920);
    capture.drawn(compose, 0);
    expect(compose.mock.calls.map((call) => call[1])).toEqual([PHOTO_LONGEST, 640]);
    const [first, second] = await Promise.all([photo, png]);
    expect(first.type).toBe('image/jpeg');
    expect(await textOf(first)).toBe('1080x1920');
    expect(second.type).toBe('image/png');
    expect(capture.wanted).toBe(false);
  });

  it('wait while there is no picture to put together, for so many frames', async () => {
    const capture = new SessionCapture();
    const photo = capture.photo();
    const nothing = jest.fn(() => false);
    for (let i = 0; i < PHOTO_PATIENCE - 1; i += 1) capture.drawn(nothing, i);
    expect(capture.wanted).toBe(true);
    capture.drawn(sized(10, 20), PHOTO_PATIENCE);
    expect(await textOf(await photo)).toBe('10x20');

    const never = capture.photo();
    for (let i = 0; i < PHOTO_PATIENCE; i += 1) capture.drawn(nothing, i);
    await expect(never).rejects.toThrow('did not come');
    expect(capture.wanted).toBe(false);
  });

  it('are refused when putting them together fails, or the session ends first', async () => {
    const capture = new SessionCapture();
    const broken = capture.photo();
    capture.drawn(() => {
      throw new Error('lost context');
    }, 0);
    await expect(broken).rejects.toThrow('No photo could be taken');
    const late = capture.photo();
    capture.ended();
    await expect(late).rejects.toThrow('ended before the photo was taken');
  });
});

describe('a recording', () => {
  let recorder: ReturnType<typeof fakeRecorder>;
  let contexts: ReturnType<typeof fakeContext>[];
  let requested: number;
  const restore: Array<() => void> = [];

  beforeEach(() => {
    recorder = fakeRecorder(['video/webm;codecs=vp8', 'video/webm']);
    globals.MediaRecorder = recorder.Recorder;
    contexts = [];
    requested = 0;
    const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
    const getContext = proto.getContext;
    proto.getContext = function () {
      const context = fakeContext();
      contexts.push(context);
      return context;
    };
    proto.captureStream = function () {
      const track = { requestFrame: () => (requested += 1), stop: () => undefined };
      return { getVideoTracks: () => [track], getTracks: () => [track] };
    };
    restore.push(() => {
      proto.getContext = getContext;
      delete proto.captureStream;
      delete globals.MediaRecorder;
    });
  });

  afterEach(() => {
    while (restore.length) restore.pop()?.();
  });

  const sized = (width: number, height: number): jest.MockedFunction<Composer> =>
    jest.fn((canvas: HTMLCanvasElement) => {
      canvas.width = width;
      canvas.height = height;
      return true;
    });

  it('begins with the first frame, at its size, and takes frames at its frame rate', async () => {
    const capture = new SessionCapture();
    const recording = capture.record({ frameRate: 30 });
    expect(recording.type).toBe('video/webm;codecs=vp8');
    expect(capture.recording).toBe(recording);
    expect(capture.wanted).toBe(true);
    const compose = sized(720, 1280);
    capture.drawn(compose, 1000);
    expect(compose).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), VIDEO_LONGEST);
    expect(recorder.made).toHaveLength(1);
    expect(recorder.made[0].options.mimeType).toBe('video/webm;codecs=vp8');
    expect(recorder.made[0].state).toBe('recording');
    expect(requested).toBe(1);
    // A frame drawn 16 ms later is not wanted at 30 a second; one 33 ms later is.
    capture.drawn(compose, 1016);
    expect(compose).toHaveBeenCalledTimes(1);
    capture.drawn(compose, 1033);
    expect(compose).toHaveBeenCalledTimes(2);
    expect(requested).toBe(2);

    const video = await recording.stop();
    expect(video.type).toBe('video/webm;codecs=vp8');
    expect(await textOf(video)).toBe('frames');
    expect(recording.recording).toBe(false);
    expect(capture.recording).toBeNull();
    expect(capture.wanted).toBe(false);
    // Asked again, the same video.
    expect(await recording.stop()).toBe(video);
  });

  it('fits frames of another shape into its size', () => {
    const capture = new SessionCapture();
    capture.record();
    capture.drawn(sized(720, 1280), 0);
    capture.drawn(sized(1280, 720), 100);
    // The second frame is drawn into the recording's canvas with a border.
    const drawnInto = contexts.find((context) => context.fillRect.mock.calls.length > 0);
    expect(drawnInto).toBeDefined();
    const last = drawnInto!.drawImage.mock.calls[drawnInto!.drawImage.mock.calls.length - 1];
    expect(last.slice(1)).toEqual([0, 437.5, 720, 405]);
  });

  it('is one at a time, and stops when the session ends, its video still to be had', async () => {
    const capture = new SessionCapture();
    const recording = capture.record();
    expect(() => capture.record()).toThrow('being made already');
    capture.drawn(sized(100, 100), 0);
    capture.ended();
    expect(recording.recording).toBe(false);
    expect((await recording.stop()).size).toBeGreaterThan(0);
    // A new one may begin.
    expect(capture.record().recording).toBe(true);
  });

  it('is refused where the browser cannot make the kind asked for, and gives nothing where no frame came', async () => {
    const capture = new SessionCapture();
    expect(() => capture.record({ type: 'video/mp4' })).toThrow('cannot record video/mp4');
    const empty = capture.record();
    await expect(empty.stop()).rejects.toThrow('Nothing was recorded');
  });
});

/** A made-up picture with detail everywhere: blobs of grey over a ramp. */
function scenery(width: number, height: number, seed = 7): (x: number, y: number) => number {
  let s = seed;
  const random = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const blobs = Array.from({ length: 60 }, () => ({ x: random() * width * 3 - width, y: random() * height * 3 - height, r: 3 + random() * 9, v: random() * 200 - 100 }));
  return (x, y) => {
    let v = 128 + 0.2 * x;
    for (const b of blobs) {
      const d = (x - b.x) ** 2 + (y - b.y) ** 2;
      v += b.v * Math.exp(-d / (2 * b.r * b.r));
    }
    return Math.max(0, Math.min(255, v));
  };
}

/** The scenery seen with its content moved by (dx, dy), `width` x `height`, upside down if `turned`. */
function seen(at: (x: number, y: number) => number, width: number, height: number, dx: number, dy: number, turned = false): GreyPicture {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const row = turned ? height - 1 - y : y;
      data[row * width + x] = at(x - dx, y - dy);
    }
  }
  return { data, width, height };
}

/** A turn about the camera's X axis (tilting up) by `a` radians. */
const tilted = (a: number): Quat => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
/** A turn about the camera's Y axis (turning left) by `a` radians. */
const turned = (a: number): Quat => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

describe('the shift of a picture', () => {
  const at = scenery(58, 128);

  it('is measured to a fraction of a pixel where there is detail', () => {
    const before = seen(at, 58, 128, 0, 0);
    for (const [dx, dy] of [
      [3, -5],
      [-7.4, 2.6],
      [0, 11],
    ]) {
      const shift = shiftBetween(before, seen(at, 58, 128, dx, dy));
      expect(shift).not.toBeNull();
      expect(Math.abs(shift!.dx - dx)).toBeLessThan(0.5);
      expect(Math.abs(shift!.dy - dy)).toBeLessThan(0.5);
      expect(shift!.clear).toBeLessThan(0.5);
    }
  });

  it('is not clear on a plain picture, nor on one that repeats itself', () => {
    const plain = seen(() => 90, 58, 128, 0, 0);
    const shift = shiftBetween(plain, plain);
    expect(shift === null || shift.clear > WAY_UP_CLEAR).toBe(true);
    // Tiles 4 pixels across: one repeat along matches as well as the truth.
    const tiles = (x: number, y: number) => (((Math.floor(x / 4) + Math.floor(y / 4)) & 1) === 0 ? 60 : 190);
    const tiled = shiftBetween(seen(tiles, 58, 128, 0, 0), seen(tiles, 58, 128, 3, -5));
    expect(tiled === null || tiled.clear > WAY_UP_CLEAR).toBe(true);
  });

  it('follows from the turn: tilting up moves the picture down, turning left moves it right', () => {
    const tilt = shiftFromTurn([0, 0, 0, 1], tilted(0.05), 100, 100)!;
    expect(tilt.dy).toBeCloseTo(100 * Math.tan(0.05), 6);
    expect(tilt.dx).toBeCloseTo(0, 6);
    const left = shiftFromTurn(turned(0.3), [0, 0, 0, 1], 100, 100)!;
    expect(left.dx).toBeLessThan(0);
    const back = shiftFromTurn([0, 0, 0, 1], turned(0.05), 100, 100)!;
    expect(back.dx).toBeCloseTo(100 * Math.tan(0.05), 6);
    expect(shiftFromTurn([0, 0, 0, 1], turned(Math.PI / 2), 100, 100)).toBeNull();
  });

  it('counts for one way up or the other only where it is clear and agrees with the turn', () => {
    const turn = { dx: 1, dy: 6 };
    expect(vote({ dx: 1.2, dy: 5.6, clear: 0.2 }, turn)).toBe('as-read');
    expect(vote({ dx: 0.8, dy: -6.3, clear: 0.2 }, turn)).toBe('turned-over');
    expect(vote({ dx: 1, dy: 0.5, clear: 0.2 }, turn)).toBeNull(); // neither
    expect(vote({ dx: -4, dy: 6, clear: 0.2 }, turn)).toBeNull(); // sideways wrong
    expect(vote({ dx: 1, dy: 6, clear: 0.75 }, turn)).toBeNull(); // not clear
    expect(vote({ dx: 0, dy: 1, clear: 0.2 }, { dx: 0, dy: 1 })).toBeNull(); // too little turn
  });
});

describe('the way up of the browser\'s camera picture', () => {
  beforeEach(() => localStorage.clear());

  /** A phone tilting up and down, its picture read the right way up or not. */
  function watch(wayUp: WayUp, upsideDown: boolean, steps: number): void {
    const at = scenery(58, 128, 11);
    const f = 110;
    let pitch = 0;
    for (let i = 0; i < steps; i += 1) {
      // Up 3 degrees a step, then down again, and so on.
      pitch += ((i % 6 < 3 ? 3 : -3) * Math.PI) / 180;
      const shift = shiftFromTurn([0, 0, 0, 1], tilted(pitch), f, f)!;
      wayUp.note(seen(at, 58, 128, shift.dx, shift.dy, upsideDown), tilted(pitch), f, f);
    }
  }

  it('is told from the motion, and kept on the device', () => {
    const wayUp = new WayUp();
    expect(wayUp.known).toBe(false);
    expect(wayUp.learning).toBe(true);
    watch(wayUp, true, WAY_UP_VOTES + 2);
    expect(wayUp.known).toBe(true);
    expect(wayUp.turnedOver).toBe(true);
    expect(wayUp.from).toBe('motion');
    expect(wayUp.learning).toBe(false);
    expect(localStorage.getItem(WAY_UP_KEY)).toBe('turned-over');

    const right = new WayUp();
    // Remembered, but checked again by the motion.
    expect(right.known).toBe(true);
    expect(right.from).toBe('remembered');
    expect(right.learning).toBe(true);
    watch(right, false, WAY_UP_VOTES + 2);
    expect(right.turnedOver).toBe(false);
    expect(right.from).toBe('motion');
    expect(localStorage.getItem(WAY_UP_KEY)).toBe('as-read');
  });

  it('is not told by a phone held still, and reads its picture only now and then while it is', () => {
    const wayUp = new WayUp();
    const still = seen(scenery(58, 128, 3), 58, 128, 0, 0);
    let read = 0;
    for (let i = 0; i < 60; i += 1) {
      if (!wayUp.wants([0, 0, 0, 1], 110, 110)) continue;
      read += 1;
      wayUp.note(still, [0, 0, 0, 1], 110, 110);
    }
    expect(read).toBe(4);
    expect(wayUp.known).toBe(false);
    expect(wayUp.counted).toEqual({ asRead: 0, turnedOver: 0 });
    // A turn that moves the picture 2 pixels up or down is worth a look;
    // one that moves it sideways tells nothing.
    const fresh = new WayUp();
    fresh.note(still, [0, 0, 0, 1], 110, 110);
    expect(fresh.wants(turned(Math.atan(5 / 110)), 110, 110)).toBe(false);
    expect(fresh.wants(tilted(Math.atan(2.2 / 110)), 110, 110)).toBe(true);
  });

  it('adds up a slow turn until it is enough to tell', () => {
    const wayUp = new WayUp();
    const at = scenery(58, 128, 5);
    const f = 110;
    // Half a degree a look: about a pixel, too little for one pair alone.
    for (let i = 0, pitch = 0; i < 200 && !wayUp.known; i += 1) {
      pitch += ((i % 40 < 20 ? 0.5 : -0.5) * Math.PI) / 180;
      if (!wayUp.wants(tilted(pitch), f, f)) continue;
      const shift = shiftFromTurn([0, 0, 0, 1], tilted(pitch), f, f)!;
      wayUp.note(seen(at, 58, 128, shift.dx, shift.dy, false), tilted(pitch), f, f);
    }
    expect(wayUp.known).toBe(true);
    expect(wayUp.turnedOver).toBe(false);
  });

  it('is taken up from what the demos found by reading the picture both ways, at most once a second', () => {
    const wayUp = new WayUp();
    localStorage.setItem(WAY_UP_KEY, 'turned-over');
    wayUp.recall(500);
    expect(wayUp.known).toBe(true);
    expect(wayUp.turnedOver).toBe(true);
    localStorage.clear();
    const later = new WayUp();
    later.recall(0);
    localStorage.setItem(WAY_UP_KEY, 'as-read');
    later.recall(400);
    expect(later.known).toBe(false);
    later.recall(1200);
    expect(later.known).toBe(true);
    expect(WAY_UP_LONGEST).toBe(128);
  });
});
