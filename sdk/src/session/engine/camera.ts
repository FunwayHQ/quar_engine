/**
 * The camera, as the engine back end uses it: a visible video behind a
 * transparent canvas, and a callback for every new frame with the time the
 * frame was captured.
 *
 * This is the path the site's demos proved on an iPhone: a visible, muted,
 * inline video keeps delivering frames on iOS, letting the browser composite
 * it costs nothing next to redrawing it on a canvas every frame, and
 * `requestVideoFrameCallback` gives a steadier capture time than the moment
 * the page happens to be told.
 */

import { ARSessionError } from '../errors';

/** A message for the person holding the phone, from what `getUserMedia` threw. */
export function cameraErrorMessage(err: unknown): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access is blocked. Allow the camera for this site in the browser settings, then reload.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is in use by another app. Close it and try again.';
    default: {
      const message = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err);
      return `The camera did not start (${message}).`;
    }
  }
}

export interface CameraOptions {
  /** Which camera: the one on the back ('environment', the default) or the front ('user'). */
  facingMode?: string;
  /** The size asked for (the camera gives what it has nearest to it). */
  width?: number;
  height?: number;
  /** Class names for the video element ('stage-layer backdrop', which the site's style sheet knows, unless given). */
  className?: string;
}

/**
 * Start the camera and return a playing `<video>` element with its stream.
 *
 * The element is meant to be shown as the backdrop: put it in the page,
 * behind the canvas that is drawn on. It is styled to cover its container
 * without being stretched.
 */
export async function startCamera(options: CameraOptions = {}): Promise<{ video: HTMLVideoElement; stream: MediaStream }> {
  const { facingMode = 'environment', width = 1280, height = 720, className = 'stage-layer backdrop' } = options;
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new ARSessionError('The camera only works on a secure page. Open this page over https, or on localhost.');
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facingMode }, width: { ideal: width }, height: { ideal: height } },
    });
  } catch (err) {
    throw new ARSessionError(cameraErrorMessage(err), err);
  }

  const video = document.createElement('video');
  video.className = className;
  // The same as the site's style sheet says for a backdrop, so that the
  // picture covers its container on any page.
  Object.assign(video.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' });
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.srcObject = stream;

  try {
    await video.play();
    if (!video.videoWidth) {
      await new Promise((resolve) => video.addEventListener('loadedmetadata', resolve, { once: true }));
    }
  } catch (err) {
    stopCamera(stream);
    throw new ARSessionError('The camera started but its picture could not be shown. Reload the page and try again.', err);
  }

  return { video, stream };
}

/**
 * Watch over a camera that runs. Another app or a call may take it: the
 * browser then ends its track for good (`onGone` is told, once), or mutes it
 * for a while, and some leave the video paused when it is back, or when the
 * page is shown again: it is played on. Returns a function that stops
 * watching.
 */
export function watchCamera(video: HTMLVideoElement, stream: MediaStream, onGone: (err: ARSessionError) => void): () => void {
  const tracks = typeof stream.getVideoTracks === 'function' ? stream.getVideoTracks() : [];
  const playOn = () => {
    if (video.paused && !document.hidden) void Promise.resolve(video.play()).catch(() => undefined);
  };
  const stop = () => {
    for (const track of tracks) {
      track.removeEventListener?.('ended', gone);
      track.removeEventListener?.('unmute', playOn);
    }
    document.removeEventListener('visibilitychange', playOn);
  };
  const gone = () => {
    stop();
    onGone(new ARSessionError('The camera stopped: another app or a call may have taken it. Start again to go on.'));
  };
  for (const track of tracks) {
    // (Not told of a track this page stops itself.)
    track.addEventListener?.('ended', gone);
    track.addEventListener?.('unmute', playOn);
  }
  document.addEventListener('visibilitychange', playOn);
  return stop;
}

/** Stop every track of a camera stream. */
export function stopCamera(stream: MediaStream | null | undefined): void {
  if (stream) stream.getTracks().forEach((track) => track.stop());
}

/**
 * Call `onChange` whenever the camera's frame changes shape, which happens
 * when a phone is turned between portrait and landscape. Anything sized from
 * the video (the frame grabber, the tracker) has to be made again then.
 * Returns a function that stops listening.
 */
export function onVideoResize(video: HTMLVideoElement, onChange: () => void): () => void {
  let width = video.videoWidth;
  let height = video.videoHeight;
  const listener = () => {
    if (video.videoWidth === width && video.videoHeight === height) return;
    width = video.videoWidth;
    height = video.videoHeight;
    if (width && height) onChange();
  };
  video.addEventListener('resize', listener);
  return () => video.removeEventListener('resize', listener);
}

/** What the browser says about a video frame (`requestVideoFrameCallback`), as far as it is used here. */
export interface VideoFrameInfo {
  captureTime?: number;
  presentedFrames?: number;
  [more: string]: unknown;
}

/**
 * Call `onFrame(at, metadata)` once per new camera frame, not once per
 * display refresh. `at` is the time on the page's clock; `metadata` is what
 * the browser knows about the frame (capture and presentation times), or
 * null where it does not say. If `onFrame` throws, the frames stop and
 * `onError` is told. Returns a function that stops the frames.
 */
export function onVideoFrame(
  video: HTMLVideoElement,
  onFrame: (at: number, metadata: VideoFrameInfo | null) => void,
  onError?: (err: unknown) => void
): () => void {
  let stopped = false;
  const run = (at: number, metadata: VideoFrameInfo | null): boolean => {
    if (stopped) return false;
    try {
      onFrame(at, metadata);
      return true;
    } catch (err) {
      stopped = true;
      if (onError) onError(err);
      else console.error(err);
      return false;
    }
  };

  type WithFrameCallback = HTMLVideoElement & {
    requestVideoFrameCallback(callback: (now: number, metadata: VideoFrameInfo) => void): number;
  };
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const withCallback = video as WithFrameCallback;
    const step = (at: number, metadata: VideoFrameInfo) => {
      if (run(at, metadata)) withCallback.requestVideoFrameCallback(step);
    };
    withCallback.requestVideoFrameCallback(step);
  } else {
    let lastTime = -1;
    const step = () => {
      if (stopped) return;
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        if (!run(performance.now(), null)) return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  return () => {
    stopped = true;
  };
}

/**
 * When the camera captured a frame, on the page's clock, as far as the
 * browser says. `at` and `metadata` are what `onVideoFrame` hands over.
 * Browsers that report a capture time give a steadier clock than the moment
 * the page happened to be told (on an iPhone the latter wanders by 10 ms and
 * more), and the gyroscope has to be lined up with the picture to within a
 * few milliseconds.
 */
export function frameTime(at: number, metadata: VideoFrameInfo | null | undefined): number {
  const captured = metadata ? metadata.captureTime : undefined;
  // A capture time on some other clock would be worse than none.
  return typeof captured === 'number' && captured <= at + 50 && captured >= at - 500 ? captured : at;
}
