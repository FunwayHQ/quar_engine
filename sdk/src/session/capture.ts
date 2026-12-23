/**
 * Photos and recordings of the AR view: the camera's picture with the scene
 * drawn over it, as the person sees them (the page's own buttons and words
 * left out).
 *
 * Both are taken from frames the session draws, right after the scene is
 * drawn: a WebGL canvas keeps its drawing only until the browser shows it,
 * and on WebXR the camera's picture of a frame is valid only during that
 * frame. The back end puts the picture and the scene together
 * (`Backend.compose`); this keeps the photos asked for and the recording.
 */

import { ARSessionError } from './errors';
import type { ARPhotoOptions, ARRecording, ARRecordingOptions } from './types';

/** The kinds of video tried, best first: MP4 (H.264), which phones play and keep; WebM where MP4 cannot be made. */
export const VIDEO_TYPES: readonly string[] = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

/** A photo's longer side at most, unless the page says. */
export const PHOTO_LONGEST = 1920;
/** A recording's longer side at most, unless the page says. */
export const VIDEO_LONGEST = 1280;
/** Frames a second recorded at most, unless the page says. */
export const VIDEO_FRAME_RATE = 30;
/** Bits a second a recording is made at, where the browser takes the hint. */
export const VIDEO_BITS = 4_000_000;
/** Frames drawn that a photo waits for a picture to be put together before it is given up. */
export const PHOTO_PATIENCE = 30;

/**
 * Puts the camera's picture and the scene together into `canvas` (sizing it,
 * its longer side `longest` at most), right after a frame was drawn: the back
 * end's `compose`. False where there is nothing to put together yet.
 */
export type Composer = (canvas: HTMLCanvasElement, longest: number) => boolean;

/** The first kind of video in `types` that this browser can record, or null. */
export function videoTypeFor(types: readonly string[] = VIDEO_TYPES): string | null {
  const Recorder = (globalThis as { MediaRecorder?: { isTypeSupported?: (type: string) => boolean } }).MediaRecorder;
  if (!Recorder || typeof Recorder.isTypeSupported !== 'function') return null;
  for (const type of types) {
    try {
      if (Recorder.isTypeSupported(type)) return type;
    } catch {
      // A browser that throws on a type it does not know: the next.
    }
  }
  return null;
}

/** Whether this browser can record a canvas: `MediaRecorder`, `captureStream` and a kind of video it can make. */
export function canRecord(): boolean {
  return (
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof (HTMLCanvasElement.prototype as { captureStream?: unknown }).captureStream === 'function' &&
    videoTypeFor() !== null
  );
}

/** The canvas a capture is put together in. */
function newCanvas(): HTMLCanvasElement {
  return document.createElement('canvas');
}

/** Where `source` (`sw` x `sh`) lands drawn whole and centred in `dw` x `dh`, as large as fits. */
export function containRect(sw: number, sh: number, dw: number, dh: number): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(dw / sw, dh / sh);
  const w = sw * scale;
  const h = sh * scale;
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h };
}

interface Asked {
  options: ARPhotoOptions;
  tries: number;
  resolve(blob: Blob): void;
  reject(err: unknown): void;
}

/** A track of a canvas's stream that can be told when a new frame is drawn (`captureStream(0)`). */
interface CanvasTrack {
  requestFrame?: () => void;
}

/**
 * A recording being made. It begins with the first frame put together, which
 * sizes it: frames of another shape later (the phone turned between portrait
 * and landscape) are fitted into that size, since a video does not change
 * its size part of the way through.
 */
class Recording implements ARRecording {
  readonly type: string;
  private readonly interval: number;
  private readonly longest: number;
  private readonly bits: number;
  private readonly scratch = newCanvas();
  private canvas: HTMLCanvasElement | null = null;
  private recorder: MediaRecorder | null = null;
  private track: CanvasTrack | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private began: number | null = null;
  private ended: number | null = null;
  private lastFrame = -Infinity;
  private finished: Promise<Blob> | null = null;
  private failure: unknown = null;

  constructor(options: ARRecordingOptions) {
    const type = options.type ? videoTypeFor([options.type]) : videoTypeFor();
    if (!type) throw new ARSessionError(options.type ? `This browser cannot record ${options.type} video.` : 'This browser cannot record video.');
    this.type = type;
    this.interval = 1000 / (options.frameRate ?? VIDEO_FRAME_RATE);
    this.longest = options.longest ?? VIDEO_LONGEST;
    this.bits = options.bitsPerSecond ?? VIDEO_BITS;
  }

  get recording(): boolean {
    return this.ended === null && this.failure === null;
  }

  get seconds(): number {
    if (this.began === null) return 0;
    return ((this.ended ?? performance.now()) - this.began) / 1000;
  }

  /** A frame has been drawn: put it into the recording, as often as the frame rate allows. */
  frame(compose: Composer, time: number): void {
    if (!this.recording || time - this.lastFrame < this.interval - 4) return;
    let made = false;
    try {
      made = compose(this.scratch, this.longest);
    } catch (err) {
      this.fail(err);
      return;
    }
    if (!made) return;
    this.lastFrame = time;
    if (!this.canvas) this.begin();
    const canvas = this.canvas;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const { width, height } = this.scratch;
    if (width === canvas.width && height === canvas.height) {
      context.drawImage(this.scratch, 0, 0);
    } else {
      const at = containRect(width, height, canvas.width, canvas.height);
      context.fillStyle = '#000';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(this.scratch, at.x, at.y, at.w, at.h);
    }
    this.track?.requestFrame?.();
  }

  /** The first frame is in hand: the recording begins, at its size. */
  private begin(): void {
    const canvas = newCanvas();
    canvas.width = this.scratch.width;
    canvas.height = this.scratch.height;
    try {
      // Frames are handed over as they are drawn (`requestFrame`) where the
      // browser can; otherwise it looks at the canvas at the frame rate.
      const capture = canvas as HTMLCanvasElement & { captureStream(rate?: number): MediaStream };
      let stream = capture.captureStream(0);
      const track = stream.getVideoTracks()[0] as (MediaStreamTrack & CanvasTrack) | undefined;
      if (!track || typeof track.requestFrame !== 'function') {
        stream.getTracks().forEach((each) => each.stop());
        stream = capture.captureStream(1000 / this.interval);
        this.track = null;
      } else {
        this.track = track;
      }
      this.stream = stream;
      const recorder = new MediaRecorder(stream, { mimeType: this.type, videoBitsPerSecond: this.bits });
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.onerror = (event: Event) => this.fail((event as Event & { error?: unknown }).error ?? event);
      // A piece every second: no one buffer of the whole recording is needed.
      recorder.start(1000);
      this.recorder = recorder;
      this.canvas = canvas;
      this.began = performance.now();
    } catch (err) {
      this.fail(err);
    }
  }

  private fail(err: unknown): void {
    if (this.failure !== null) return;
    this.failure = err;
    this.ended ??= performance.now();
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      // Stopped already.
    }
  }

  stop(): Promise<Blob> {
    if (this.finished) return this.finished;
    this.ended ??= performance.now();
    const recorder = this.recorder;
    if (this.failure !== null && (!recorder || recorder.state === 'inactive')) {
      this.finished = Promise.reject(new ARSessionError('The recording could not be made.', this.failure));
    } else if (!recorder) {
      this.finished = Promise.reject(new ARSessionError('Nothing was recorded: no frame was drawn while recording.'));
    } else {
      this.finished = new Promise<Blob>((resolve, reject) => {
        const done = () => {
          const type = recorder.mimeType || this.type;
          const { chunks } = this;
          // The video is the page's from here on: nothing of it is kept.
          this.chunks = [];
          this.stream?.getTracks().forEach((each) => each.stop());
          this.stream = null;
          this.canvas = null;
          if (chunks.length === 0) reject(new ARSessionError('The browser made no video of the recording.', this.failure ?? undefined));
          else resolve(new Blob(chunks, { type }));
        };
        if (recorder.state === 'inactive') {
          // Stopped already (an error, or the session ended): its last piece
          // may still be on its way.
          setTimeout(done, 0);
          return;
        }
        recorder.addEventListener('stop', done, { once: true });
        recorder.stop();
      });
    }
    this.track = null;
    return this.finished;
  }
}

/** What the session keeps of the photos asked for and the recording being made. */
export class SessionCapture {
  private asked: Asked[] = [];
  private current: Recording | null = null;

  /** A photo from the next frame drawn. */
  photo(options: ARPhotoOptions = {}): Promise<Blob> {
    return new Promise<Blob>((resolve, reject) => {
      this.asked.push({ options, tries: 0, resolve, reject });
    });
  }

  /** Start recording; one recording at a time. */
  record(options: ARRecordingOptions = {}): ARRecording {
    if (this.current?.recording) throw new ARSessionError('A recording is being made already: stop it first.');
    this.current = new Recording(options);
    return this.current;
  }

  /** The recording being made, or null. */
  get recording(): ARRecording | null {
    return this.current?.recording ? this.current : null;
  }

  /** Whether the next frame drawn is wanted, by a photo or a recording. */
  get wanted(): boolean {
    return this.asked.length > 0 || Boolean(this.current?.recording);
  }

  /** A frame has just been drawn: the photos asked for are taken from it, and the recording gets it. */
  drawn(compose: Composer, time: number): void {
    const asked = this.asked;
    this.asked = [];
    for (const photo of asked) {
      const canvas = newCanvas();
      let made = false;
      try {
        made = compose(canvas, photo.options.longest ?? PHOTO_LONGEST);
      } catch (err) {
        photo.reject(new ARSessionError('No photo could be taken.', err));
        continue;
      }
      if (!made) {
        photo.tries += 1;
        if (photo.tries < PHOTO_PATIENCE) this.asked.push(photo);
        else photo.reject(new ARSessionError('No photo could be taken: the camera\'s picture did not come.'));
        continue;
      }
      canvas.toBlob(
        (blob) => (blob ? photo.resolve(blob) : photo.reject(new ARSessionError('The browser could not write the photo.'))),
        photo.options.type ?? 'image/jpeg',
        photo.options.quality ?? 0.92
      );
    }
    this.current?.frame(compose, time);
  }

  /** The session has ended: the photos still waiting are refused, and the recording stops (its video is still to be had). */
  ended(): void {
    const asked = this.asked;
    this.asked = [];
    for (const photo of asked) photo.reject(new ARSessionError('The AR view ended before the photo was taken.'));
    const recording = this.current;
    if (recording?.recording) recording.stop().catch(() => undefined);
  }
}
