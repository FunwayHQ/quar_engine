// Built from sdk/src/modules/face by `npm run build:site` (in sdk/). Do not edit by hand.
/**
 * An error whose message is written for the person holding the phone: it
 * says what happened and what to do, and can be shown as it is.
 */
class ARSessionError extends Error {
    constructor(message, cause) {
        super(message);
        this.name = 'ARSessionError';
        this.cause = cause;
    }
}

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
/** The kinds of video tried, best first: MP4 (H.264), which phones play and keep; WebM where MP4 cannot be made. */
const VIDEO_TYPES = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
];
/** A photo's longer side at most, unless the page says. */
const PHOTO_LONGEST = 1920;
/** A recording's longer side at most, unless the page says. */
const VIDEO_LONGEST = 1280;
/** Frames a second recorded at most, unless the page says. */
const VIDEO_FRAME_RATE = 30;
/** Bits a second a recording is made at, where the browser takes the hint. */
const VIDEO_BITS = 4000000;
/** Frames drawn that a photo waits for a picture to be put together before it is given up. */
const PHOTO_PATIENCE = 30;
/** The first kind of video in `types` that this browser can record, or null. */
function videoTypeFor(types = VIDEO_TYPES) {
    const Recorder = globalThis.MediaRecorder;
    if (!Recorder || typeof Recorder.isTypeSupported !== 'function')
        return null;
    for (const type of types) {
        try {
            if (Recorder.isTypeSupported(type))
                return type;
        }
        catch {
            // A browser that throws on a type it does not know: the next.
        }
    }
    return null;
}
/** Whether this browser can record a canvas: `MediaRecorder`, `captureStream` and a kind of video it can make. */
function canRecord() {
    return (typeof HTMLCanvasElement !== 'undefined' &&
        typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
        videoTypeFor() !== null);
}
/** The canvas a capture is put together in. */
function newCanvas() {
    return document.createElement('canvas');
}
/** Where `source` (`sw` x `sh`) lands drawn whole and centred in `dw` x `dh`, as large as fits. */
function containRect(sw, sh, dw, dh) {
    const scale = Math.min(dw / sw, dh / sh);
    const w = sw * scale;
    const h = sh * scale;
    return { x: (dw - w) / 2, y: (dh - h) / 2, w, h };
}
/**
 * A recording being made. It begins with the first frame put together, which
 * sizes it: frames of another shape later (the phone turned between portrait
 * and landscape) are fitted into that size, since a video does not change
 * its size part of the way through.
 */
class Recording {
    constructor(options) {
        this.scratch = newCanvas();
        this.canvas = null;
        this.recorder = null;
        this.track = null;
        this.stream = null;
        this.chunks = [];
        this.began = null;
        this.ended = null;
        this.lastFrame = -Infinity;
        this.finished = null;
        this.failure = null;
        const type = options.type ? videoTypeFor([options.type]) : videoTypeFor();
        if (!type)
            throw new ARSessionError(options.type ? `This browser cannot record ${options.type} video.` : 'This browser cannot record video.');
        this.type = type;
        this.interval = 1000 / (options.frameRate ?? VIDEO_FRAME_RATE);
        this.longest = options.longest ?? VIDEO_LONGEST;
        this.bits = options.bitsPerSecond ?? VIDEO_BITS;
    }
    get recording() {
        return this.ended === null && this.failure === null;
    }
    get seconds() {
        if (this.began === null)
            return 0;
        return ((this.ended ?? performance.now()) - this.began) / 1000;
    }
    /** A frame has been drawn: put it into the recording, as often as the frame rate allows. */
    frame(compose, time) {
        if (!this.recording || time - this.lastFrame < this.interval - 4)
            return;
        let made = false;
        try {
            made = compose(this.scratch, this.longest);
        }
        catch (err) {
            this.fail(err);
            return;
        }
        if (!made)
            return;
        this.lastFrame = time;
        if (!this.canvas)
            this.begin();
        const canvas = this.canvas;
        const context = canvas?.getContext('2d');
        if (!canvas || !context)
            return;
        const { width, height } = this.scratch;
        if (width === canvas.width && height === canvas.height) {
            context.drawImage(this.scratch, 0, 0);
        }
        else {
            const at = containRect(width, height, canvas.width, canvas.height);
            context.fillStyle = '#000';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(this.scratch, at.x, at.y, at.w, at.h);
        }
        this.track?.requestFrame?.();
    }
    /** The first frame is in hand: the recording begins, at its size. */
    begin() {
        const canvas = newCanvas();
        canvas.width = this.scratch.width;
        canvas.height = this.scratch.height;
        try {
            // Frames are handed over as they are drawn (`requestFrame`) where the
            // browser can; otherwise it looks at the canvas at the frame rate.
            const capture = canvas;
            let stream = capture.captureStream(0);
            const track = stream.getVideoTracks()[0];
            if (!track || typeof track.requestFrame !== 'function') {
                stream.getTracks().forEach((each) => each.stop());
                stream = capture.captureStream(1000 / this.interval);
                this.track = null;
            }
            else {
                this.track = track;
            }
            this.stream = stream;
            const recorder = new MediaRecorder(stream, { mimeType: this.type, videoBitsPerSecond: this.bits });
            recorder.ondataavailable = (event) => {
                if (event.data && event.data.size > 0)
                    this.chunks.push(event.data);
            };
            recorder.onerror = (event) => this.fail(event.error ?? event);
            // A piece every second: no one buffer of the whole recording is needed.
            recorder.start(1000);
            this.recorder = recorder;
            this.canvas = canvas;
            this.began = performance.now();
        }
        catch (err) {
            this.fail(err);
        }
    }
    fail(err) {
        if (this.failure !== null)
            return;
        this.failure = err;
        this.ended ?? (this.ended = performance.now());
        try {
            if (this.recorder && this.recorder.state !== 'inactive')
                this.recorder.stop();
        }
        catch {
            // Stopped already.
        }
    }
    stop() {
        if (this.finished)
            return this.finished;
        this.ended ?? (this.ended = performance.now());
        const recorder = this.recorder;
        if (this.failure !== null && (!recorder || recorder.state === 'inactive')) {
            this.finished = Promise.reject(new ARSessionError('The recording could not be made.', this.failure));
        }
        else if (!recorder) {
            this.finished = Promise.reject(new ARSessionError('Nothing was recorded: no frame was drawn while recording.'));
        }
        else {
            this.finished = new Promise((resolve, reject) => {
                const done = () => {
                    const type = recorder.mimeType || this.type;
                    const { chunks } = this;
                    // The video is the page's from here on: nothing of it is kept.
                    this.chunks = [];
                    this.stream?.getTracks().forEach((each) => each.stop());
                    this.stream = null;
                    this.canvas = null;
                    if (chunks.length === 0)
                        reject(new ARSessionError('The browser made no video of the recording.', this.failure ?? undefined));
                    else
                        resolve(new Blob(chunks, { type }));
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
class SessionCapture {
    constructor() {
        this.asked = [];
        this.current = null;
    }
    /** A photo from the next frame drawn. */
    photo(options = {}) {
        return new Promise((resolve, reject) => {
            this.asked.push({ options, tries: 0, resolve, reject });
        });
    }
    /** Start recording; one recording at a time. */
    record(options = {}) {
        if (this.current?.recording)
            throw new ARSessionError('A recording is being made already: stop it first.');
        this.current = new Recording(options);
        return this.current;
    }
    /** The recording being made, or null. */
    get recording() {
        return this.current?.recording ? this.current : null;
    }
    /** Whether the next frame drawn is wanted, by a photo or a recording. */
    get wanted() {
        return this.asked.length > 0 || Boolean(this.current?.recording);
    }
    /** A frame has just been drawn: the photos asked for are taken from it, and the recording gets it. */
    drawn(compose, time) {
        const asked = this.asked;
        this.asked = [];
        for (const photo of asked) {
            const canvas = newCanvas();
            let made = false;
            try {
                made = compose(canvas, photo.options.longest ?? PHOTO_LONGEST);
            }
            catch (err) {
                photo.reject(new ARSessionError('No photo could be taken.', err));
                continue;
            }
            if (!made) {
                photo.tries += 1;
                if (photo.tries < PHOTO_PATIENCE)
                    this.asked.push(photo);
                else
                    photo.reject(new ARSessionError('No photo could be taken: the camera\'s picture did not come.'));
                continue;
            }
            canvas.toBlob((blob) => (blob ? photo.resolve(blob) : photo.reject(new ARSessionError('The browser could not write the photo.'))), photo.options.type ?? 'image/jpeg', photo.options.quality ?? 0.92);
        }
        this.current?.frame(compose, time);
    }
    /** The session has ended: the photos still waiting are refused, and the recording stops (its video is still to be had). */
    ended() {
        const asked = this.asked;
        this.asked = [];
        for (const photo of asked)
            photo.reject(new ARSessionError('The AR view ended before the photo was taken.'));
        const recording = this.current;
        if (recording?.recording)
            recording.stop().catch(() => undefined);
    }
}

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
/** A message for the person holding the phone, from what `getUserMedia` threw. */
function cameraErrorMessage(err) {
    const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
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
            const message = err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
            return `The camera did not start (${message}).`;
        }
    }
}
/**
 * Start the camera and return a playing `<video>` element with its stream.
 *
 * The element is meant to be shown as the backdrop: put it in the page,
 * behind the canvas that is drawn on. It is styled to cover its container
 * without being stretched.
 */
async function startCamera(options = {}) {
    const { facingMode = 'environment', width = 1280, height = 720, className = 'stage-layer backdrop' } = options;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new ARSessionError('The camera only works on a secure page. Open this page over https, or on localhost.');
    }
    let stream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: facingMode }, width: { ideal: width }, height: { ideal: height } },
        });
    }
    catch (err) {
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
    }
    catch (err) {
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
function watchCamera(video, stream, onGone) {
    const tracks = typeof stream.getVideoTracks === 'function' ? stream.getVideoTracks() : [];
    const playOn = () => {
        if (video.paused && !document.hidden)
            void Promise.resolve(video.play()).catch(() => undefined);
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
function stopCamera(stream) {
    if (stream)
        stream.getTracks().forEach((track) => track.stop());
}
/**
 * Call `onChange` whenever the camera's frame changes shape, which happens
 * when a phone is turned between portrait and landscape. Anything sized from
 * the video (the frame grabber, the tracker) has to be made again then.
 * Returns a function that stops listening.
 */
function onVideoResize(video, onChange) {
    let width = video.videoWidth;
    let height = video.videoHeight;
    const listener = () => {
        if (video.videoWidth === width && video.videoHeight === height)
            return;
        width = video.videoWidth;
        height = video.videoHeight;
        if (width && height)
            onChange();
    };
    video.addEventListener('resize', listener);
    return () => video.removeEventListener('resize', listener);
}
/**
 * Call `onFrame(at, metadata)` once per new camera frame, not once per
 * display refresh. `at` is the time on the page's clock; `metadata` is what
 * the browser knows about the frame (capture and presentation times), or
 * null where it does not say. If `onFrame` throws, the frames stop and
 * `onError` is told. Returns a function that stops the frames.
 */
function onVideoFrame(video, onFrame, onError) {
    let stopped = false;
    const run = (at, metadata) => {
        if (stopped)
            return false;
        try {
            onFrame(at, metadata);
            return true;
        }
        catch (err) {
            stopped = true;
            if (onError)
                onError(err);
            else
                console.error(err);
            return false;
        }
    };
    if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
        const withCallback = video;
        const step = (at, metadata) => {
            if (run(at, metadata))
                withCallback.requestVideoFrameCallback(step);
        };
        withCallback.requestVideoFrameCallback(step);
    }
    else {
        let lastTime = -1;
        const step = () => {
            if (stopped)
                return;
            if (video.currentTime !== lastTime) {
                lastTime = video.currentTime;
                if (!run(performance.now(), null))
                    return;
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
function frameTime(at, metadata) {
    const captured = metadata ? metadata.captureTime : undefined;
    // A capture time on some other clock would be worse than none.
    return typeof captured === 'number' && captured <= at + 50 && captured >= at - 500 ? captured : at;
}

/**
 * Small pieces the optional modules share.
 */
/** A set of callbacks, each added with a function that takes it away again. */
class Callbacks {
    constructor() {
        this.list = new Set();
    }
    add(callback) {
        this.list.add(callback);
        return () => {
            this.list.delete(callback);
        };
    }
    call(...args) {
        for (const callback of [...this.list])
            callback(...args);
    }
    /** As `call`, but a callback that throws keeps neither the others nor the caller from going on. */
    callSafely(...args) {
        for (const callback of [...this.list]) {
            try {
                callback(...args);
            }
            catch (err) {
                console.error(err);
            }
        }
    }
    get size() {
        return this.list.size;
    }
}
/** Times over the last second, for a readout. */
class LastSecond {
    constructor() {
        this.times = [];
        this.values = [];
    }
    /** Something happened at `time`; `value` null where it happened but does not count towards the average. */
    note(time, value = 0) {
        this.times.push(time);
        this.values.push(value);
        while (this.times.length && this.times[0] < time - 1000) {
            this.times.shift();
            this.values.shift();
        }
    }
    /** How many a second, as of `now`. */
    rate(now) {
        const recent = this.times.filter((t) => t >= now - 1000);
        return recent.length;
    }
    /** The average value. */
    average() {
        const counted = this.values.filter((v) => v !== null);
        return counted.length ? counted.reduce((sum, v) => sum + v, 0) / counted.length : 0;
    }
    clear() {
        this.times.length = 0;
        this.values.length = 0;
    }
}

/**
 * What the optional modules (faces, hands) share of Google's MediaPipe:
 * where the page hosts it, what the browser needs to run it, and fetching
 * its WebAssembly and a model while saying how far they have come.
 *
 * Nothing of MediaPipe is bundled into a module: the page names its three
 * files (the module, the WebAssembly and its loader) and the model, and they
 * are fetched only when a module is made. The site hosts MediaPipe 0.10.35,
 * the last release that sends Google no metrics from the visitor's browser
 * (from 1.0.0 on it does, and asks the page for its visitors' consent).
 */
/** The smallest module that uses SIMD, as MediaPipe's own check has it. */
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
/** Whether this browser's WebAssembly has SIMD, which MediaPipe's runtime as hosted needs (Safari from 16.4, Chrome from 91). */
async function hasWasmSimd() {
    if (typeof WebAssembly === 'undefined')
        return false;
    try {
        await WebAssembly.instantiate(SIMD_PROBE);
        return true;
    }
    catch {
        return false;
    }
}
/** Whether this browser draws with WebGL 2, which MediaPipe's graphics-chip path needs. */
function hasWebGL2() {
    try {
        const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
        const gl = canvas.getContext('webgl2');
        if (!gl)
            return false;
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return true;
    }
    catch {
        return false;
    }
}
/** MediaPipe's module, imported once per address. */
const modules = new Map();
/** MediaPipe's module (`vision_bundle.js`), from the page's address for it. */
function mediaPipeModule(address) {
    let loading = modules.get(address);
    if (!loading) {
        loading = import(/* webpackIgnore: true */ /* @vite-ignore */ address);
        modules.set(address, loading);
        // A failed import may be tried again (the visitor went offline for a moment).
        loading.catch(() => modules.delete(address));
    }
    return loading;
}
/** An address the page gave, as the page means it (an import from a module would otherwise read it against the module's own address). */
function fromThePage(address) {
    return new URL(address, document.baseURI).href;
}
/**
 * MediaPipe's fileset for the page's copy of it. WebAssembly fetched already
 * (`wasm`) is handed over from memory, through a `blob:` address, since
 * MediaPipe takes it from whatever address it is given and would fetch it
 * again: call `free` once the task has been made.
 */
function fileset(files, wasm) {
    const fetched = wasm ? URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })) : null;
    return {
        wasmLoaderPath: fromThePage(files.loader),
        wasmBinaryPath: fetched ?? fromThePage(files.wasm),
        free: () => {
            if (fetched)
                URL.revokeObjectURL(fetched);
        },
    };
}
/**
 * The length of what the page will read from `response`, where the server
 * says it: not where it compressed what it sent, since its length is then
 * the compressed one.
 */
function lengthToRead(response) {
    const headers = response.headers;
    if (!headers || typeof headers.get !== 'function')
        return null;
    const encoding = headers.get('content-encoding');
    if (encoding && encoding.trim().toLowerCase() !== 'identity')
        return null;
    const length = Number(headers.get('content-length'));
    return Number.isFinite(length) && length > 0 ? length : null;
}
/**
 * Fetch a file's bytes, telling `progress` as they come. `what` names the
 * file in the message for people where it cannot be fetched; `size` is its
 * length where the page knows it (see `MediaPipeFiles.wasmSize`).
 */
async function fetchBytes(address, what, { size, progress } = {}) {
    const failed = (err) => new ARSessionError(`${what} could not be fetched. Check the connection and reload the page.`, err);
    let response;
    try {
        response = await fetch(address);
    }
    catch (err) {
        throw failed(err);
    }
    if (!response.ok)
        throw new ARSessionError(`${what} could not be fetched (${response.status} for ${address}).`);
    const total = size && size > 0 ? size : lengthToRead(response);
    const reader = response.body && typeof response.body.getReader === 'function' ? response.body.getReader() : null;
    if (!reader) {
        let bytes;
        try {
            bytes = new Uint8Array(await response.arrayBuffer());
        }
        catch (err) {
            throw failed(err);
        }
        progress?.(bytes.length, Math.max(total ?? 0, bytes.length));
        return bytes;
    }
    progress?.(0, total);
    const chunks = [];
    let received = 0;
    for (;;) {
        let chunk;
        try {
            chunk = await reader.read();
        }
        catch (err) {
            throw failed(err);
        }
        if (chunk.done)
            break;
        chunks.push(chunk.value);
        received += chunk.value.length;
        // A total that was wrong is not let stand below what has come.
        progress?.(received, total === null ? null : Math.max(total, received));
    }
    if (chunks.length === 1)
        return chunks[0];
    const bytes = new Uint8Array(received);
    let at = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, at);
        at += chunk.length;
    }
    return bytes;
}
/**
 * MediaPipe's runtime and one model, fetched side by side and counted as
 * they come, then the model started on the graphics chip or the processor.
 * Whoever loads says when the model is in use (`settle`), so that a page told
 * 'ready' finds it there.
 */
class ModelLoad {
    constructor(options) {
        this.options = options;
        this.stageNow = 'fetching';
        /** Bytes of each file so far, and of how many where known. */
        this.bytes = {
            wasm: { received: 0, total: null },
            model: { received: 0, total: null },
        };
        this.listeners = new Callbacks();
        this.modelBytes = null;
    }
    /** "the face model", as a message to people names it. */
    get what() {
        return `the ${this.options.name} model`;
    }
    /**
     * Fetch the WebAssembly and the model, and start the model where it is to
     * run. The WebAssembly is fetched here, rather than by MediaPipe, so that
     * it can be counted; MediaPipe is then handed these bytes. Rejects with a
     * message for people.
     */
    async load() {
        const name = this.options.name;
        if (!(await hasWasmSimd())) {
            throw new ARSessionError(`This browser cannot run ${this.what}: it needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later).`);
        }
        const { files } = this.options;
        const [model, wasm] = await Promise.all([
            fetchBytes(this.options.model, `The ${name} model`, { size: this.options.modelSize, progress: (received, total) => this.came('model', received, total) }),
            fetchBytes(files.wasm, `What runs ${this.what}`, { size: files.wasmSize, progress: (received, total) => this.came('wasm', received, total) }),
        ]);
        this.modelBytes = model;
        this.settle('starting');
        const asked = this.options.delegate;
        if (asked !== 'auto')
            return this.make(asked, wasm);
        if (hasWebGL2()) {
            try {
                return await this.make('gpu', wasm);
            }
            catch (err) {
                console.warn(`The ${name} model did not start on the graphics chip, so it runs on the processor.`, err);
            }
        }
        return this.make('cpu', wasm);
    }
    /**
     * Start the model again from the bytes fetched (on the processor, after
     * the graphics chip failed); the WebAssembly is fetched by MediaPipe, from
     * the browser's cache.
     */
    async make(delegate, wasm) {
        if (!this.modelBytes)
            throw new ARSessionError(`The ${this.options.name} model has not been fetched.`);
        try {
            return await this.options.make({ model: this.modelBytes, wasm }, delegate);
        }
        catch (err) {
            if (err instanceof ARSessionError)
                throw err;
            const message = err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
            throw new ARSessionError(`The ${this.options.name} model did not start (${message}).`, err);
        }
    }
    came(file, received, total) {
        this.bytes[file] = { received, total };
        if (this.listeners.size)
            this.listeners.callSafely(this.loading);
    }
    /** Where loading has got to: 'ready' once the model is in use, 'failed' when it cannot be. */
    settle(stage) {
        this.stageNow = stage;
        if (this.listeners.size)
            this.listeners.callSafely(this.loading);
    }
    /** How far the runtime and the model have come. */
    get loading() {
        const { wasm, model } = this.bytes;
        const received = wasm.received + model.received;
        const stage = this.stageNow;
        if (stage === 'starting' || stage === 'ready')
            return { stage, received, total: received, share: 1 };
        const total = wasm.total !== null && model.total !== null ? wasm.total + model.total : null;
        return { stage, received, total, share: total ? Math.min(1, received / total) : null };
    }
    /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
    onLoading(callback) {
        const stop = this.listeners.add(callback);
        try {
            callback(this.loading);
        }
        catch (err) {
            console.error(err);
        }
        return stop;
    }
}

// MediaPipe's canonical face: the mean face that the face landmarker's
// 468 points belong to, in centimetres (x across to the face's left, y up,
// z out of the face towards whoever looks at it), with a texture coordinate
// for each point (u across to the face's left, v down) and the triangles
// between them; and the outlines MediaPipe names.
//
// Written by scripts/canonical_face.py from MediaPipe v0.10.35 (commit
// f8ef212d5c96): mediapipe/modules/face_geometry/data/
// geometry_pipeline_metadata_landmarks.pbtxt and
// mediapipe/python/solutions/face_mesh_connections.py. Do not edit by hand.
//
// Copyright 2020 The MediaPipe Authors. Licensed under the Apache License,
// Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at
// http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable
// law or agreed to in writing, software distributed under the License is
// distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied. See the License for the specific language
// governing permissions and limitations under the License.
/** The face's points (not the irises): 468. */
const FACE_POINTS = 468;
/** With the irises (a middle and four round each): 478, as the landmarker gives them. */
const FACE_POINTS_WITH_IRISES = 478;
/** Where each point lies on the mean face, in centimetres: x, y, z for each of the 468. */
const CANONICAL_POSITIONS = [0, -3.4064, 5.9795, 0, -1.1269, 7.4756, 0, -2.089, 6.0583, -0.4639, 0.9554, 6.6336, 0, -0.4632, 7.5866, 0, 0.3657, 7.2429, 0, 2.4733, 5.7886, -4.2531, 2.5776, 3.2797, 0, 4.019, 5.2848, 0, 4.886, 5.3853, 0, 8.2618, 4.4815, 0, -3.7068, 5.8649, 0, -3.9183, 5.5694, 0, -3.9944, 5.2195, 0, -4.5424, 5.4048, 0, -4.7456, 5.5295, 0, -5.0196, 5.6014, 0, -5.3651, 5.5354, 0, -6.1496, 5.0714, 0, -1.5011, 7.1122, -0.4161, -1.4664, 6.4477, -7.088, 5.4348, 0.0996, -2.6286, 2.0359, 3.8481, -3.1984, 1.9858, 3.797, -3.7752, 2.0394, 3.6462, -4.4658, 2.423, 3.1552, -2.1643, 2.1899, 3.8518, -3.2082, 3.2239, 4.1158, -2.6738, 3.2053, 4.0922, -3.7452, 3.1653, 3.9724, -4.161, 3.0591, 3.7196, -5.062, 1.9344, 2.7761, -2.2667, -7.4258, 4.3898, -4.4459, 2.664, 3.1734, -7.2145, 2.263, 0.0732, -5.7998, 2.3495, 2.2041, -2.8449, -0.7209, 4.4331, -0.7115, -3.3294, 5.877, -0.606, -3.9246, 5.4449, -1.4316, -3.501, 5.4962, -1.9149, -3.8031, 5.0289, -1.131, -3.9739, 5.1896, -1.5635, -4.0828, 4.8423, -2.6501, -5.0036, 4.1885, -0.427, -1.0941, 7.3605, -0.4964, -0.4757, 7.4404, -5.2533, 3.8816, 3.3632, -1.7187, 0.9746, 4.5584, -1.6086, -0.9425, 5.8142, -1.6513, -0.6109, 5.5813, -4.7655, -0.7016, 3.5346, -0.4783, 0.2958, 7.101, -3.735, 4.5082, 4.5505, -4.5886, 4.302, 4.0485, -6.2793, 6.6154, 1.4259, -1.2209, 4.1422, 5.106, -2.1935, 3.1003, 4.0006, -3.1026, -4.353, 4.0959, -6.7197, -4.7886, -1.7454, -1.1938, -1.3068, 5.7377, -0.7298, -1.5937, 5.8332, -2.4562, -4.3426, 4.2839, -2.2048, -4.3045, 4.1625, -4.9859, 4.8025, 3.752, -1.5923, -1.2577, 5.4569, -2.6445, 4.5247, 4.9216, -2.7603, 5.101, 5.016, -3.524, 8.006, 3.7292, -5.5998, 5.7155, 2.7243, -3.0639, 6.5661, 4.53, -5.721, 4.2546, 2.8309, -6.3744, 4.7856, 1.5917, -0.6727, -3.688, 5.7378, -1.2626, -3.7877, 5.4178, -1.7326, -3.9528, 5.0006, -1.0436, -1.465, 5.6625, -2.3212, -4.3291, 4.2582, -2.0568, -4.4777, 4.5209, -2.1531, -4.2763, 4.0381, -0.9469, -1.0352, 6.5123, -1.4691, -4.0364, 4.6049, -1.0243, -3.9899, 4.9267, -0.5334, -3.9932, 5.1382, -0.7697, -6.0954, 4.9859, -0.6996, -5.2919, 5.4483, -0.6697, -4.9498, 5.5096, -0.6309, -4.6951, 5.4494, -0.5832, -4.518, 5.3399, -1.5372, -4.4232, 4.7455, -1.6156, -4.4759, 4.8136, -1.7291, -4.6187, 4.8545, -1.8386, -4.8287, 4.8237, -2.3683, -3.1062, 4.8681, -7.5422, -1.0493, -2.4313, 0, -1.724, 6.6014, -1.8266, -4.3995, 4.399, -1.9296, -4.4118, 4.4971, -0.5974, -2.0137, 5.8665, -1.4056, -1.7142, 5.2411, -0.6624, -1.8193, 5.8638, -2.3423, 0.5722, 4.2943, -3.3273, 0.1049, 4.1139, -1.7262, -0.9192, 5.2734, -5.1332, 7.4856, 2.6604, -4.5386, 6.3199, 3.6834, -3.9866, 5.1095, 4.4663, -2.1697, -5.4404, 4.4559, -1.3956, 5.012, 5.316, -1.6195, 6.5992, 4.9211, -1.8914, 8.2364, 4.275, -4.1958, 2.2352, 3.3751, -5.7333, 1.4117, 2.4317, -1.8599, 2.3558, 3.8432, -4.9886, 3.0747, 3.0839, -1.3033, 1.4165, 4.8311, -1.3058, -0.6728, 6.416, -6.4652, 0.9371, 1.6899, -5.2587, 0.9458, 2.9743, -4.4323, 0.7221, 3.5226, -3.3007, 0.8616, 3.8728, -2.4302, 1.1315, 4.039, -1.8207, 1.468, 4.2241, -0.5632, 2.3077, 5.5668, -6.3381, -0.5293, 1.8812, -5.5877, 3.2081, 2.6878, -0.2426, -1.4629, 7.0715, -1.6113, 0.3393, 4.8954, -7.7431, 2.365, -2.0052, -1.3911, 1.851, 4.449, -1.7858, -0.9783, 4.8505, -4.671, 2.6645, 3.0841, -1.334, -0.2838, 6.097, -7.2709, -2.8909, -2.2525, -1.8564, 2.5852, 3.7579, -0.9234, 0.0731, 6.6719, -5.0006, -6.1351, 1.8925, -5.0853, -7.1786, 0.7147, -7.1593, -0.8118, -0.072, -5.8431, -5.248, 0.9241, -6.8473, 3.6629, 0.7247, -2.4129, -8.2589, 4.1192, -0.1799, -1.6899, 6.5733, -2.1037, -0.1639, 4.5661, -6.4076, 2.236, 1.5608, -3.6701, 2.3602, 3.6352, -3.1772, 2.2943, 3.7757, -2.1961, -4.5983, 4.4798, -6.2349, -1.9444, 1.6635, -1.2929, -9.2959, 4.0941, -3.2107, -8.5333, 2.802, -4.0689, -7.9931, 1.9251, 0, 6.5454, 5.0273, 0, -9.4034, 4.2645, -2.724, 2.3158, 3.7772, -2.2885, 2.3989, 3.6976, -1.9983, 2.4965, 3.6891, -6.13, 3.3993, 2.0385, -2.2885, 2.8865, 3.775, -2.724, 2.9618, 3.8718, -3.1772, 2.9641, 3.877, -3.6701, 2.9277, 3.7243, -4.0184, 2.8574, 3.483, -7.5558, 4.1068, -0.9919, -4.0184, 2.4837, 3.4409, 0, -2.5219, 5.9323, -1.7762, -2.6839, 5.2131, -1.2222, -1.1824, 5.9525, -0.7315, -2.5367, 5.8153, 0, 3.271, 5.236, -4.1353, -6.9966, 2.672, -3.3118, -7.6608, 3.383, -1.3137, -8.64, 4.7025, -5.9405, -6.2236, -0.6315, -1.9983, 2.7438, 3.744, -0.9014, 1.237, 5.7543, 0, -8.7652, 4.8914, -2.309, -8.9742, 3.6091, -6.9542, -2.4398, -0.1312, -1.0988, -4.4588, 5.1207, -1.1811, -4.58, 5.1896, -1.2558, -4.7879, 5.2371, -1.3251, -5.1065, 5.205, -1.5464, -5.8194, 4.7579, -1.9538, -4.1839, 4.4317, -2.1178, -4.1371, 4.5551, -2.2853, -4.0512, 4.5824, -2.8502, -3.6657, 4.485, -5.2785, -2.2389, 2.8612, -0.9467, 1.9076, 5.1968, -1.3142, 3.1049, 4.2314, -1.78, 2.86, 3.8816, -1.8451, -4.0989, 4.2473, -5.4362, -4.0305, 2.1099, -0.7664, 3.1821, 4.8615, -1.9386, -6.6144, 4.5211, 0, 1.0594, 6.7746, -0.5166, 1.5836, 6.1484, 0, 1.7284, 6.3167, -1.2468, 0.2303, 5.681, 0, -7.9422, 5.1812, 0, -6.9915, 5.1535, -0.9978, -6.9309, 4.9796, -3.2888, -5.3825, 3.7958, -2.3116, -1.5662, 4.5901, -2.6803, -6.1116, 4.0962, -3.8329, -1.5373, 4.1377, -2.9619, -2.2742, 4.4409, -4.3869, -2.6833, 3.6439, -1.2173, -7.8345, 4.9693, -1.5424, -0.1368, 5.201, -3.8784, -6.0418, 3.3111, -3.084, -6.8098, 3.8142, -3.7473, -4.5035, 3.7265, -6.0941, -3.206, 1.4735, -4.589, -4.7287, 2.9832, -6.5832, -3.9413, 0.0703, -3.4926, -3.1958, 4.1302, -1.2555, 0.8023, 5.3076, -1.1261, -0.9336, 6.5388, -1.4431, -1.1428, 5.9051, -0.923, -0.529, 7.0034, -1.7554, 3.5291, 4.3277, -2.6326, 3.7138, 4.3646, -3.3881, 3.722, 4.309, -4.0758, 3.6754, 4.0761, -4.6229, 3.4747, 3.6463, -5.1718, 2.5358, 2.6709, -7.2973, 0.7632, -0.0488, -4.7068, 1.651, 3.1095, -4.0717, 1.4768, 3.4769, -3.2698, 1.4707, 3.7319, -2.5276, 1.6173, 3.8654, -1.9709, 1.8585, 3.9618, -1.5795, 2.0979, 4.085, -7.6642, 0.6731, -2.4359, -1.397, -1.3401, 5.6304, -0.8848, 0.6587, 6.2332, -0.7671, -0.968, 7.0779, -0.4602, -1.3341, 6.7874, -0.7486, -1.068, 6.7983, -1.2364, -1.5856, 5.4805, -0.3873, -1.41, 6.9577, -0.3199, -1.6079, 6.5087, -1.6396, 2.5563, 3.8637, -1.2556, 2.4671, 4.2038, -1.0314, 2.3827, 4.6158, -4.2531, 2.7723, 3.3153, -4.53, 2.91, 3.3397, 0.4639, 0.9554, 6.6336, 4.2531, 2.5776, 3.2797, 0.4161, -1.4664, 6.4477, 7.088, 5.4348, 0.0996, 2.6286, 2.0359, 3.8481, 3.1984, 1.9858, 3.797, 3.7752, 2.0394, 3.6462, 4.4658, 2.423, 3.1552, 2.1643, 2.1899, 3.8518, 3.2082, 3.2239, 4.1158, 2.6738, 3.2053, 4.0922, 3.7452, 3.1653, 3.9724, 4.161, 3.0591, 3.7196, 5.062, 1.9344, 2.7761, 2.2667, -7.4258, 4.3898, 4.4459, 2.664, 3.1734, 7.2145, 2.263, 0.0732, 5.7998, 2.3495, 2.2041, 2.8449, -0.7209, 4.4331, 0.7115, -3.3294, 5.877, 0.606, -3.9246, 5.4449, 1.4316, -3.501, 5.4962, 1.9149, -3.8031, 5.0289, 1.131, -3.9739, 5.1896, 1.5635, -4.0828, 4.8423, 2.6501, -5.0036, 4.1885, 0.427, -1.0941, 7.3605, 0.4964, -0.4757, 7.4404, 5.2533, 3.8816, 3.3632, 1.7187, 0.9746, 4.5584, 1.6086, -0.9425, 5.8142, 1.6513, -0.6109, 5.5813, 4.7655, -0.7016, 3.5346, 0.4783, 0.2958, 7.101, 3.735, 4.5082, 4.5505, 4.5886, 4.302, 4.0485, 6.2793, 6.6154, 1.4259, 1.2209, 4.1422, 5.106, 2.1935, 3.1003, 4.0006, 3.1026, -4.353, 4.0959, 6.7197, -4.7886, -1.7454, 1.1938, -1.3068, 5.7377, 0.7298, -1.5937, 5.8332, 2.4562, -4.3426, 4.2839, 2.2048, -4.3045, 4.1625, 4.9859, 4.8025, 3.752, 1.5923, -1.2577, 5.4569, 2.6445, 4.5247, 4.9216, 2.7603, 5.101, 5.016, 3.524, 8.006, 3.7292, 5.5998, 5.7155, 2.7243, 3.0639, 6.5661, 4.53, 5.721, 4.2546, 2.8309, 6.3744, 4.7856, 1.5917, 0.6727, -3.688, 5.7378, 1.2626, -3.7877, 5.4178, 1.7326, -3.9528, 5.0006, 1.0436, -1.465, 5.6625, 2.3212, -4.3291, 4.2582, 2.0568, -4.4777, 4.5209, 2.1531, -4.2763, 4.0381, 0.9469, -1.0352, 6.5123, 1.4691, -4.0364, 4.6049, 1.0243, -3.9899, 4.9267, 0.5334, -3.9932, 5.1382, 0.7697, -6.0954, 4.9859, 0.6996, -5.2919, 5.4483, 0.6697, -4.9498, 5.5096, 0.6309, -4.6951, 5.4494, 0.5832, -4.518, 5.3399, 1.5372, -4.4232, 4.7455, 1.6156, -4.4759, 4.8136, 1.7291, -4.6187, 4.8545, 1.8386, -4.8287, 4.8237, 2.3683, -3.1062, 4.8681, 7.5422, -1.0493, -2.4313, 1.8266, -4.3995, 4.399, 1.9296, -4.4118, 4.4971, 0.5974, -2.0137, 5.8665, 1.4056, -1.7142, 5.2411, 0.6624, -1.8193, 5.8638, 2.3423, 0.5722, 4.2943, 3.3273, 0.1049, 4.1139, 1.7262, -0.9192, 5.2734, 5.1332, 7.4856, 2.6604, 4.5386, 6.3199, 3.6834, 3.9866, 5.1095, 4.4663, 2.1697, -5.4404, 4.4559, 1.3956, 5.012, 5.316, 1.6195, 6.5992, 4.9211, 1.8914, 8.2364, 4.275, 4.1958, 2.2352, 3.3751, 5.7333, 1.4117, 2.4317, 1.8599, 2.3558, 3.8432, 4.9886, 3.0747, 3.0839, 1.3033, 1.4165, 4.8311, 1.3058, -0.6728, 6.416, 6.4652, 0.9371, 1.6899, 5.2587, 0.9458, 2.9743, 4.4323, 0.7221, 3.5226, 3.3007, 0.8616, 3.8728, 2.4302, 1.1315, 4.039, 1.8207, 1.468, 4.2241, 0.5632, 2.3077, 5.5668, 6.3381, -0.5293, 1.8812, 5.5877, 3.2081, 2.6878, 0.2426, -1.4629, 7.0715, 1.6113, 0.3393, 4.8954, 7.7431, 2.365, -2.0052, 1.3911, 1.851, 4.449, 1.7858, -0.9783, 4.8505, 4.671, 2.6645, 3.0841, 1.334, -0.2838, 6.097, 7.2709, -2.8909, -2.2525, 1.8564, 2.5852, 3.7579, 0.9234, 0.0731, 6.6719, 5.0006, -6.1351, 1.8925, 5.0853, -7.1786, 0.7147, 7.1593, -0.8118, -0.072, 5.8431, -5.248, 0.9241, 6.8473, 3.6629, 0.7247, 2.4129, -8.2589, 4.1192, 0.1799, -1.6899, 6.5733, 2.1037, -0.1639, 4.5661, 6.4076, 2.236, 1.5608, 3.6701, 2.3602, 3.6352, 3.1772, 2.2943, 3.7757, 2.1961, -4.5983, 4.4798, 6.2349, -1.9444, 1.6635, 1.2929, -9.2959, 4.0941, 3.2107, -8.5333, 2.802, 4.0689, -7.9931, 1.9251, 2.724, 2.3158, 3.7772, 2.2885, 2.3989, 3.6976, 1.9983, 2.4965, 3.6891, 6.13, 3.3993, 2.0385, 2.2885, 2.8865, 3.775, 2.724, 2.9618, 3.8718, 3.1772, 2.9641, 3.877, 3.6701, 2.9277, 3.7243, 4.0184, 2.8574, 3.483, 7.5558, 4.1068, -0.9919, 4.0184, 2.4837, 3.4409, 1.7762, -2.6839, 5.2131, 1.2222, -1.1824, 5.9525, 0.7315, -2.5367, 5.8153, 4.1353, -6.9966, 2.672, 3.3118, -7.6608, 3.383, 1.3137, -8.64, 4.7025, 5.9405, -6.2236, -0.6315, 1.9983, 2.7438, 3.744, 0.9014, 1.237, 5.7543, 2.309, -8.9742, 3.6091, 6.9542, -2.4398, -0.1312, 1.0988, -4.4588, 5.1207, 1.1811, -4.58, 5.1896, 1.2558, -4.7879, 5.2371, 1.3251, -5.1065, 5.205, 1.5464, -5.8194, 4.7579, 1.9538, -4.1839, 4.4317, 2.1178, -4.1371, 4.5551, 2.2853, -4.0512, 4.5824, 2.8502, -3.6657, 4.485, 5.2785, -2.2389, 2.8612, 0.9467, 1.9076, 5.1968, 1.3142, 3.1049, 4.2314, 1.78, 2.86, 3.8816, 1.8451, -4.0989, 4.2473, 5.4362, -4.0305, 2.1099, 0.7664, 3.1821, 4.8615, 1.9386, -6.6144, 4.5211, 0.5166, 1.5836, 6.1484, 1.2468, 0.2303, 5.681, 0.9978, -6.9309, 4.9796, 3.2888, -5.3825, 3.7958, 2.3116, -1.5662, 4.5901, 2.6803, -6.1116, 4.0962, 3.8329, -1.5373, 4.1377, 2.9619, -2.2742, 4.4409, 4.3869, -2.6833, 3.6439, 1.2173, -7.8345, 4.9693, 1.5424, -0.1368, 5.201, 3.8784, -6.0418, 3.3111, 3.084, -6.8098, 3.8142, 3.7473, -4.5035, 3.7265, 6.0941, -3.206, 1.4735, 4.589, -4.7287, 2.9832, 6.5832, -3.9413, 0.0703, 3.4926, -3.1958, 4.1302, 1.2555, 0.8023, 5.3076, 1.1261, -0.9336, 6.5388, 1.4431, -1.1428, 5.9051, 0.923, -0.529, 7.0034, 1.7554, 3.5291, 4.3277, 2.6326, 3.7138, 4.3646, 3.3881, 3.722, 4.309, 4.0758, 3.6754, 4.0761, 4.6229, 3.4747, 3.6463, 5.1718, 2.5358, 2.6709, 7.2973, 0.7632, -0.0488, 4.7068, 1.651, 3.1095, 4.0717, 1.4768, 3.4769, 3.2698, 1.4707, 3.7319, 2.5276, 1.6173, 3.8654, 1.9709, 1.8585, 3.9618, 1.5795, 2.0979, 4.085, 7.6642, 0.6731, -2.4359, 1.397, -1.3401, 5.6304, 0.8848, 0.6587, 6.2332, 0.7671, -0.968, 7.0779, 0.4602, -1.3341, 6.7874, 0.7486, -1.068, 6.7983, 1.2364, -1.5856, 5.4805, 0.3873, -1.41, 6.9577, 0.3199, -1.6079, 6.5087, 1.6396, 2.5563, 3.8637, 1.2556, 2.4671, 4.2038, 1.0314, 2.3827, 4.6158, 4.2531, 2.7723, 3.3153, 4.53, 2.91, 3.3397];
/** Each point's texture coordinate: u, v for each of the 468 (u across to the face's left, v down, both 0 to 1). */
const CANONICAL_UVS = [0.49998, 0.65253, 0.50003, 0.54749, 0.49997, 0.60237, 0.48211, 0.47198, 0.50015, 0.52716, 0.49991, 0.49825, 0.49952, 0.40106, 0.28971, 0.38076, 0.49995, 0.3124, 0.49999, 0.26992, 0.50002, 0.10705, 0.50002, 0.66623, 0.50002, 0.67922, 0.50002, 0.69235, 0.49998, 0.69528, 0.49998, 0.70593, 0.49998, 0.71939, 0.49998, 0.73702, 0.49997, 0.78137, 0.49982, 0.56298, 0.47377, 0.57391, 0.10491, 0.25414, 0.36593, 0.40958, 0.33876, 0.41302, 0.31112, 0.40946, 0.27466, 0.38913, 0.39336, 0.40371, 0.34523, 0.34401, 0.37009, 0.34608, 0.31932, 0.34726, 0.2979, 0.35359, 0.24779, 0.41081, 0.39689, 0.84276, 0.2801, 0.3756, 0.10631, 0.39996, 0.20993, 0.39135, 0.35581, 0.53441, 0.47175, 0.6504, 0.47415, 0.68019, 0.43978, 0.65723, 0.41462, 0.66654, 0.45037, 0.68086, 0.42877, 0.68269, 0.37497, 0.72781, 0.48672, 0.54763, 0.4853, 0.52739, 0.25777, 0.31449, 0.40122, 0.45517, 0.42982, 0.54861, 0.42135, 0.53374, 0.2769, 0.53206, 0.48337, 0.49959, 0.33721, 0.28288, 0.29639, 0.29324, 0.1693, 0.19381, 0.44758, 0.30261, 0.39239, 0.35389, 0.35449, 0.69678, 0.06731, 0.73011, 0.44274, 0.57283, 0.4571, 0.58479, 0.38197, 0.69471, 0.39239, 0.6942, 0.27708, 0.27193, 0.42255, 0.56323, 0.38592, 0.28136, 0.3831, 0.25584, 0.33143, 0.11971, 0.22992, 0.232, 0.3645, 0.18911, 0.22962, 0.29954, 0.17329, 0.27875, 0.47288, 0.6662, 0.44683, 0.66853, 0.42276, 0.67389, 0.44531, 0.58007, 0.3881, 0.69396, 0.40304, 0.70654, 0.40363, 0.69395, 0.46004, 0.55714, 0.43116, 0.69237, 0.45218, 0.69237, 0.47539, 0.69237, 0.46583, 0.77919, 0.47233, 0.73623, 0.47309, 0.71786, 0.47312, 0.70463, 0.47303, 0.69528, 0.42794, 0.69528, 0.42648, 0.70354, 0.42316, 0.71185, 0.41831, 0.72006, 0.3901, 0.63957, 0.01395, 0.56003, 0.49991, 0.58015, 0.4132, 0.6954, 0.40963, 0.70182, 0.46808, 0.60154, 0.42273, 0.58598, 0.46308, 0.59378, 0.37212, 0.47341, 0.33456, 0.49607, 0.41167, 0.54697, 0.24218, 0.14768, 0.29078, 0.20145, 0.32734, 0.25653, 0.39951, 0.74892, 0.44173, 0.26168, 0.42977, 0.18783, 0.4122, 0.1089, 0.28896, 0.39895, 0.21894, 0.43541, 0.41278, 0.39897, 0.25714, 0.35544, 0.42768, 0.43796, 0.44834, 0.53694, 0.17856, 0.45755, 0.24731, 0.45719, 0.28627, 0.46768, 0.33283, 0.46071, 0.36876, 0.44721, 0.39896, 0.43266, 0.47641, 0.40581, 0.18924, 0.52392, 0.22896, 0.34895, 0.49073, 0.5624, 0.40467, 0.48513, 0.01947, 0.40156, 0.42624, 0.42043, 0.39699, 0.5488, 0.26647, 0.37698, 0.43912, 0.51896, 0.03231, 0.64436, 0.41905, 0.38716, 0.46278, 0.50575, 0.23898, 0.77975, 0.19822, 0.83194, 0.10755, 0.54075, 0.18361, 0.74026, 0.13441, 0.33368, 0.38576, 0.88315, 0.49097, 0.57938, 0.38238, 0.50857, 0.1744, 0.39767, 0.31878, 0.39624, 0.34336, 0.4006, 0.3961, 0.71022, 0.18788, 0.58854, 0.43099, 0.94407, 0.31899, 0.89829, 0.26625, 0.8697, 0.50002, 0.19058, 0.49998, 0.95445, 0.36617, 0.39882, 0.39321, 0.39554, 0.41037, 0.39108, 0.19499, 0.3421, 0.38866, 0.36228, 0.36596, 0.35597, 0.34336, 0.35536, 0.31878, 0.35834, 0.30141, 0.36316, 0.05813, 0.31908, 0.30141, 0.38745, 0.49999, 0.61843, 0.41584, 0.6242, 0.44568, 0.56608, 0.46584, 0.62064, 0.49992, 0.35152, 0.28872, 0.81995, 0.33528, 0.85282, 0.44051, 0.90242, 0.12829, 0.79194, 0.40877, 0.37389, 0.45561, 0.4518, 0.49988, 0.90899, 0.37544, 0.92419, 0.11421, 0.61502, 0.44866, 0.69528, 0.44802, 0.70463, 0.44711, 0.71581, 0.44483, 0.73079, 0.43001, 0.76681, 0.40679, 0.68567, 0.40074, 0.68107, 0.3924, 0.6777, 0.36786, 0.66392, 0.24792, 0.60133, 0.45277, 0.42085, 0.43639, 0.35989, 0.41616, 0.36871, 0.41339, 0.69237, 0.22802, 0.68357, 0.46827, 0.35267, 0.41136, 0.80433, 0.49999, 0.46982, 0.47915, 0.44265, 0.49997, 0.43964, 0.43211, 0.49359, 0.49989, 0.86692, 0.49991, 0.82173, 0.45655, 0.8192, 0.34455, 0.74544, 0.37891, 0.57401, 0.37429, 0.78019, 0.31969, 0.57074, 0.35716, 0.60427, 0.29528, 0.62158, 0.44775, 0.86248, 0.41099, 0.50872, 0.31395, 0.77531, 0.35413, 0.81255, 0.32455, 0.70399, 0.1891, 0.6463, 0.27978, 0.71466, 0.13382, 0.6827, 0.33677, 0.64473, 0.42988, 0.46652, 0.45553, 0.54862, 0.43711, 0.5589, 0.46729, 0.52992, 0.41471, 0.33522, 0.37705, 0.32278, 0.34411, 0.32015, 0.31288, 0.32233, 0.28353, 0.33319, 0.24125, 0.38279, 0.10299, 0.46876, 0.26761, 0.42456, 0.29788, 0.43318, 0.33343, 0.43388, 0.36643, 0.42612, 0.39601, 0.4167, 0.42012, 0.41023, 0.00756, 0.48078, 0.43295, 0.56952, 0.45864, 0.47909, 0.47347, 0.54574, 0.47609, 0.56383, 0.46847, 0.55506, 0.43399, 0.58236, 0.48352, 0.56298, 0.48248, 0.57785, 0.42645, 0.3898, 0.439, 0.39649, 0.45007, 0.40043, 0.28971, 0.36825, 0.27667, 0.36337, 0.51786, 0.47195, 0.71029, 0.38076, 0.52623, 0.57391, 0.89509, 0.25414, 0.63407, 0.40958, 0.66124, 0.41302, 0.68888, 0.40946, 0.72534, 0.38913, 0.60663, 0.4037, 0.65477, 0.34401, 0.62991, 0.34608, 0.68068, 0.34726, 0.7021, 0.35359, 0.75221, 0.4108, 0.60292, 0.84286, 0.7199, 0.3756, 0.89369, 0.39996, 0.79008, 0.39135, 0.644, 0.53449, 0.52825, 0.6504, 0.52585, 0.68019, 0.56022, 0.65723, 0.58538, 0.66654, 0.54963, 0.68086, 0.57123, 0.68269, 0.62485, 0.7281, 0.51305, 0.54728, 0.5151, 0.52725, 0.74225, 0.31451, 0.59863, 0.45498, 0.57034, 0.54858, 0.57863, 0.53362, 0.72309, 0.53205, 0.51645, 0.49964, 0.6628, 0.28292, 0.70362, 0.29327, 0.83071, 0.19381, 0.55239, 0.30257, 0.60761, 0.35389, 0.64543, 0.69671, 0.9327, 0.73011, 0.55726, 0.57283, 0.5429, 0.58479, 0.61803, 0.69471, 0.60759, 0.6942, 0.72294, 0.27196, 0.57741, 0.56317, 0.61408, 0.28139, 0.61691, 0.25589, 0.66851, 0.11991, 0.77009, 0.23202, 0.63554, 0.18925, 0.77039, 0.29956, 0.82672, 0.27875, 0.52712, 0.6662, 0.55317, 0.66853, 0.57724, 0.67389, 0.55469, 0.58007, 0.6119, 0.69396, 0.59696, 0.70654, 0.59637, 0.69395, 0.53996, 0.55714, 0.56884, 0.69237, 0.54782, 0.69237, 0.52461, 0.69237, 0.53409, 0.77914, 0.52767, 0.73623, 0.52691, 0.71786, 0.52688, 0.70463, 0.52697, 0.69528, 0.57206, 0.69528, 0.57352, 0.70354, 0.57684, 0.71185, 0.58169, 0.72006, 0.60994, 0.63991, 0.98605, 0.56003, 0.5868, 0.6954, 0.59037, 0.70182, 0.53192, 0.60154, 0.57727, 0.58593, 0.53692, 0.59379, 0.62754, 0.47335, 0.66559, 0.49595, 0.58835, 0.54686, 0.75782, 0.14768, 0.70925, 0.20151, 0.67268, 0.25658, 0.60041, 0.74901, 0.55827, 0.26167, 0.5703, 0.18787, 0.58817, 0.10904, 0.71105, 0.39895, 0.78107, 0.4354, 0.58725, 0.39893, 0.74287, 0.35545, 0.57216, 0.43765, 0.55187, 0.53657, 0.82144, 0.45756, 0.7527, 0.45718, 0.71376, 0.46763, 0.66711, 0.46067, 0.6311, 0.44715, 0.60086, 0.43247, 0.52348, 0.40563, 0.81075, 0.52393, 0.77105, 0.34896, 0.50913, 0.56272, 0.59529, 0.48502, 0.98053, 0.40156, 0.5735, 0.42, 0.60299, 0.54869, 0.73353, 0.37698, 0.56061, 0.51902, 0.96769, 0.64436, 0.58098, 0.38716, 0.53773, 0.50538, 0.76097, 0.77975, 0.80178, 0.83194, 0.89244, 0.54076, 0.81635, 0.74026, 0.8656, 0.33369, 0.61407, 0.88325, 0.50895, 0.57944, 0.61794, 0.50832, 0.82561, 0.39768, 0.68122, 0.39624, 0.65664, 0.4006, 0.6039, 0.71022, 0.81209, 0.58854, 0.56801, 0.94456, 0.68101, 0.89829, 0.73375, 0.8697, 0.63383, 0.39882, 0.60679, 0.39554, 0.58966, 0.39106, 0.80502, 0.34211, 0.61133, 0.36228, 0.63404, 0.35597, 0.65664, 0.35536, 0.68122, 0.35834, 0.69859, 0.36316, 0.94187, 0.31908, 0.69859, 0.38745, 0.58418, 0.62411, 0.55432, 0.56608, 0.53415, 0.62064, 0.71122, 0.81998, 0.66463, 0.85287, 0.5591, 0.90263, 0.87171, 0.79194, 0.59123, 0.37389, 0.54434, 0.45158, 0.62456, 0.92419, 0.88577, 0.61503, 0.55134, 0.69528, 0.55198, 0.70463, 0.55289, 0.71581, 0.55517, 0.73079, 0.56994, 0.76704, 0.5932, 0.68568, 0.59926, 0.68107, 0.6076, 0.6777, 0.63194, 0.6635, 0.75203, 0.60132, 0.54723, 0.4204, 0.56354, 0.35983, 0.58384, 0.36871, 0.58661, 0.69237, 0.77192, 0.68358, 0.5316, 0.35248, 0.58837, 0.80444, 0.5208, 0.44256, 0.56798, 0.49348, 0.54328, 0.81925, 0.65532, 0.74552, 0.62101, 0.57402, 0.62556, 0.78031, 0.6802, 0.57072, 0.64276, 0.60434, 0.70466, 0.62153, 0.55201, 0.86259, 0.58907, 0.50864, 0.68595, 0.77536, 0.64573, 0.81264, 0.67534, 0.70398, 0.81086, 0.64631, 0.72012, 0.71467, 0.86615, 0.68271, 0.66319, 0.6446, 0.57008, 0.46633, 0.54456, 0.54838, 0.56276, 0.55878, 0.53199, 0.53014, 0.58527, 0.33518, 0.62295, 0.32278, 0.6559, 0.32016, 0.68713, 0.32235, 0.71648, 0.3332, 0.75876, 0.38279, 0.89701, 0.46877, 0.73239, 0.42455, 0.70211, 0.43316, 0.66653, 0.43387, 0.6335, 0.42609, 0.60388, 0.41659, 0.57966, 0.40995, 0.99244, 0.48078, 0.56719, 0.56942, 0.54137, 0.4789, 0.52656, 0.54612, 0.52391, 0.56383, 0.53153, 0.55506, 0.56604, 0.58233, 0.51631, 0.56305, 0.51747, 0.57788, 0.57359, 0.38981, 0.5607, 0.39533, 0.54976, 0.39975, 0.71029, 0.36825, 0.72333, 0.36337];
/** The triangles of the face, its eyes and mouth left open: three points each, facing out of the face. */
const FACE_TRIANGLES = [356, 389, 264, 127, 34, 162, 368, 264, 389, 139, 162, 34, 267, 0, 302, 37, 72, 0, 11, 302, 0, 11, 0, 72, 349, 451, 350, 120, 121, 231, 452, 350, 451, 232, 231, 121, 267, 302, 269, 37, 39, 72, 303, 269, 302, 73, 72, 39, 357, 343, 350, 128, 121, 114, 277, 350, 343, 47, 114, 121, 350, 452, 357, 121, 128, 232, 453, 357, 452, 233, 232, 128, 299, 333, 297, 69, 67, 104, 332, 297, 333, 103, 104, 67, 175, 152, 396, 175, 171, 152, 377, 396, 152, 148, 152, 171, 280, 347, 330, 50, 101, 118, 348, 330, 347, 119, 118, 101, 269, 303, 270, 39, 40, 73, 304, 270, 303, 74, 73, 40, 9, 336, 151, 9, 151, 107, 337, 151, 336, 108, 107, 151, 344, 278, 360, 115, 131, 48, 279, 360, 278, 49, 48, 131, 262, 431, 418, 32, 194, 211, 424, 418, 431, 204, 211, 194, 304, 408, 270, 74, 40, 184, 409, 270, 408, 185, 184, 40, 272, 310, 407, 42, 183, 80, 415, 407, 310, 191, 80, 183, 322, 270, 410, 92, 186, 40, 409, 410, 270, 185, 40, 186, 347, 449, 348, 118, 119, 229, 450, 348, 449, 230, 229, 119, 434, 432, 430, 214, 210, 212, 422, 430, 432, 202, 212, 210, 313, 314, 18, 83, 18, 84, 17, 18, 314, 17, 84, 18, 307, 375, 306, 77, 76, 146, 291, 306, 375, 61, 146, 76, 259, 387, 260, 29, 30, 160, 388, 260, 387, 161, 160, 30, 286, 414, 384, 56, 157, 190, 398, 384, 414, 173, 190, 157, 418, 424, 406, 194, 182, 204, 335, 406, 424, 106, 204, 182, 367, 416, 364, 138, 135, 192, 434, 364, 416, 214, 192, 135, 391, 423, 327, 165, 98, 203, 358, 327, 423, 129, 203, 98, 298, 301, 284, 68, 54, 71, 251, 284, 301, 21, 71, 54, 4, 275, 5, 4, 5, 45, 281, 5, 275, 51, 45, 5, 254, 373, 253, 24, 23, 144, 374, 253, 373, 145, 144, 23, 320, 321, 307, 90, 77, 91, 375, 307, 321, 146, 91, 77, 280, 425, 411, 50, 187, 205, 427, 411, 425, 207, 205, 187, 421, 313, 200, 201, 200, 83, 18, 200, 313, 18, 83, 200, 335, 321, 406, 106, 182, 91, 405, 406, 321, 181, 91, 182, 405, 321, 404, 181, 180, 91, 320, 404, 321, 90, 91, 180, 17, 314, 16, 17, 16, 84, 315, 16, 314, 85, 84, 16, 425, 266, 426, 205, 206, 36, 423, 426, 266, 203, 36, 206, 369, 396, 400, 140, 176, 171, 377, 400, 396, 148, 171, 176, 391, 269, 322, 165, 92, 39, 270, 322, 269, 40, 39, 92, 417, 465, 413, 193, 189, 245, 464, 413, 465, 244, 245, 189, 257, 258, 386, 27, 159, 28, 385, 386, 258, 158, 28, 159, 260, 388, 467, 30, 247, 161, 466, 467, 388, 246, 161, 247, 248, 456, 419, 3, 196, 236, 399, 419, 456, 174, 236, 196, 333, 298, 332, 104, 103, 68, 284, 332, 298, 54, 68, 103, 285, 8, 417, 55, 193, 8, 168, 417, 8, 168, 8, 193, 340, 261, 346, 111, 117, 31, 448, 346, 261, 228, 31, 117, 285, 417, 441, 55, 221, 193, 413, 441, 417, 189, 193, 221, 327, 460, 326, 98, 97, 240, 328, 326, 460, 99, 240, 97, 277, 355, 329, 47, 100, 126, 371, 329, 355, 142, 126, 100, 309, 392, 438, 79, 218, 166, 439, 438, 392, 219, 166, 218, 381, 382, 256, 154, 26, 155, 341, 256, 382, 112, 155, 26, 360, 279, 420, 131, 198, 49, 429, 420, 279, 209, 49, 198, 365, 364, 379, 136, 150, 135, 394, 379, 364, 169, 135, 150, 355, 277, 437, 126, 217, 47, 343, 437, 277, 114, 47, 217, 443, 444, 282, 223, 52, 224, 283, 282, 444, 53, 224, 52, 281, 275, 363, 51, 134, 45, 440, 363, 275, 220, 45, 134, 431, 262, 395, 211, 170, 32, 369, 395, 262, 140, 32, 170, 337, 299, 338, 108, 109, 69, 297, 338, 299, 67, 69, 109, 335, 273, 321, 106, 91, 43, 375, 321, 273, 146, 43, 91, 348, 450, 349, 119, 120, 230, 451, 349, 450, 231, 230, 120, 467, 359, 342, 247, 113, 130, 446, 342, 359, 226, 130, 113, 282, 283, 334, 52, 105, 53, 293, 334, 283, 63, 53, 105, 250, 458, 462, 20, 242, 238, 461, 462, 458, 241, 238, 242, 276, 353, 300, 46, 70, 124, 383, 300, 353, 156, 124, 70, 325, 292, 324, 96, 95, 62, 308, 324, 292, 78, 62, 95, 283, 276, 293, 53, 63, 46, 300, 293, 276, 70, 46, 63, 447, 264, 345, 227, 116, 34, 372, 345, 264, 143, 34, 116, 352, 345, 346, 123, 117, 116, 340, 346, 345, 111, 116, 117, 1, 19, 274, 1, 44, 19, 354, 274, 19, 125, 19, 44, 248, 281, 456, 3, 236, 51, 363, 456, 281, 134, 51, 236, 425, 426, 427, 205, 207, 206, 436, 427, 426, 216, 206, 207, 380, 381, 252, 153, 22, 154, 256, 252, 381, 26, 154, 22, 391, 393, 269, 165, 39, 167, 267, 269, 393, 37, 167, 39, 199, 428, 200, 199, 200, 208, 421, 200, 428, 201, 208, 200, 330, 329, 266, 101, 36, 100, 371, 266, 329, 142, 100, 36, 422, 432, 273, 202, 43, 212, 287, 273, 432, 57, 212, 43, 290, 250, 328, 60, 99, 20, 462, 328, 250, 242, 20, 99, 258, 286, 385, 28, 158, 56, 384, 385, 286, 157, 56, 158, 342, 446, 353, 113, 124, 226, 265, 353, 446, 35, 226, 124, 257, 386, 259, 27, 29, 159, 387, 259, 386, 160, 159, 29, 430, 422, 431, 210, 211, 202, 424, 431, 422, 204, 202, 211, 445, 342, 276, 225, 46, 113, 353, 276, 342, 124, 113, 46, 424, 422, 335, 204, 106, 202, 273, 335, 422, 43, 202, 106, 306, 292, 307, 76, 77, 62, 325, 307, 292, 96, 62, 77, 366, 447, 352, 137, 123, 227, 345, 352, 447, 116, 227, 123, 302, 268, 303, 72, 73, 38, 271, 303, 268, 41, 38, 73, 371, 358, 266, 142, 36, 129, 423, 266, 358, 203, 129, 36, 327, 294, 460, 98, 240, 64, 455, 460, 294, 235, 64, 240, 294, 331, 278, 64, 48, 102, 279, 278, 331, 49, 102, 48, 303, 271, 304, 73, 74, 41, 272, 304, 271, 42, 41, 74, 427, 436, 434, 207, 214, 216, 432, 434, 436, 212, 216, 214, 304, 272, 408, 74, 184, 42, 407, 408, 272, 183, 42, 184, 394, 430, 395, 169, 170, 210, 431, 395, 430, 211, 210, 170, 395, 369, 378, 170, 149, 140, 400, 378, 369, 176, 140, 149, 296, 334, 299, 66, 69, 105, 333, 299, 334, 104, 105, 69, 417, 168, 351, 193, 122, 168, 6, 351, 168, 6, 168, 122, 280, 411, 352, 50, 123, 187, 376, 352, 411, 147, 187, 123, 319, 320, 325, 89, 96, 90, 307, 325, 320, 77, 90, 96, 285, 295, 336, 55, 107, 65, 296, 336, 295, 66, 65, 107, 404, 320, 403, 180, 179, 90, 319, 403, 320, 89, 90, 179, 330, 348, 329, 101, 100, 119, 349, 329, 348, 120, 119, 100, 334, 293, 333, 105, 104, 63, 298, 333, 293, 68, 63, 104, 323, 454, 366, 93, 137, 234, 447, 366, 454, 227, 234, 137, 16, 315, 15, 16, 15, 85, 316, 15, 315, 86, 85, 15, 429, 279, 358, 209, 129, 49, 331, 358, 279, 102, 49, 129, 15, 316, 14, 15, 14, 86, 317, 14, 316, 87, 86, 14, 8, 285, 9, 8, 9, 55, 336, 9, 285, 107, 55, 9, 329, 349, 277, 100, 47, 120, 350, 277, 349, 121, 120, 47, 252, 253, 380, 22, 153, 23, 374, 380, 253, 145, 23, 153, 402, 403, 318, 178, 88, 179, 319, 318, 403, 89, 179, 88, 351, 6, 419, 122, 196, 6, 197, 419, 6, 197, 6, 196, 324, 318, 325, 95, 96, 88, 319, 325, 318, 89, 88, 96, 397, 367, 365, 172, 136, 138, 364, 365, 367, 135, 138, 136, 288, 435, 397, 58, 172, 215, 367, 397, 435, 138, 215, 172, 438, 439, 344, 218, 115, 219, 278, 344, 439, 48, 219, 115, 271, 311, 272, 41, 42, 81, 310, 272, 311, 80, 81, 42, 5, 281, 195, 5, 195, 51, 248, 195, 281, 3, 51, 195, 273, 287, 375, 43, 146, 57, 291, 375, 287, 61, 57, 146, 396, 428, 175, 171, 175, 208, 199, 175, 428, 199, 208, 175, 268, 312, 271, 38, 41, 82, 311, 271, 312, 81, 82, 41, 444, 445, 283, 224, 53, 225, 276, 283, 445, 46, 225, 53, 254, 339, 373, 24, 144, 110, 390, 373, 339, 163, 110, 144, 295, 282, 296, 65, 66, 52, 334, 296, 282, 105, 52, 66, 346, 448, 347, 117, 118, 228, 449, 347, 448, 229, 228, 118, 454, 356, 447, 234, 227, 127, 264, 447, 356, 34, 127, 227, 336, 296, 337, 107, 108, 66, 299, 337, 296, 69, 66, 108, 151, 337, 10, 151, 10, 108, 338, 10, 337, 109, 108, 10, 278, 439, 294, 48, 64, 219, 455, 294, 439, 235, 219, 64, 407, 415, 292, 183, 62, 191, 308, 292, 415, 78, 191, 62, 358, 371, 429, 129, 209, 142, 355, 429, 371, 126, 142, 209, 345, 372, 340, 116, 111, 143, 265, 340, 372, 35, 143, 111, 352, 346, 280, 123, 50, 117, 347, 280, 346, 118, 117, 50, 295, 442, 282, 65, 52, 222, 443, 282, 442, 223, 222, 52, 19, 94, 354, 19, 125, 94, 370, 354, 94, 141, 94, 125, 295, 285, 442, 65, 222, 55, 441, 442, 285, 221, 55, 222, 419, 197, 248, 196, 3, 197, 195, 248, 197, 195, 197, 3, 359, 263, 255, 130, 25, 33, 249, 255, 263, 7, 33, 25, 275, 274, 440, 45, 220, 44, 457, 440, 274, 237, 44, 220, 300, 383, 301, 70, 71, 156, 368, 301, 383, 139, 156, 71, 417, 351, 465, 193, 245, 122, 412, 465, 351, 188, 122, 245, 466, 263, 467, 246, 247, 33, 359, 467, 263, 130, 33, 247, 389, 251, 368, 162, 139, 21, 301, 368, 251, 71, 21, 139, 379, 394, 378, 150, 149, 169, 395, 378, 394, 170, 169, 149, 351, 419, 412, 122, 188, 196, 399, 412, 419, 174, 196, 188, 426, 322, 436, 206, 216, 92, 410, 436, 322, 186, 92, 216, 393, 326, 164, 167, 164, 97, 2, 164, 326, 2, 97, 164, 354, 370, 461, 125, 241, 141, 462, 461, 370, 242, 141, 241, 0, 267, 164, 0, 164, 37, 393, 164, 267, 167, 37, 164, 11, 12, 302, 11, 72, 12, 268, 302, 12, 38, 12, 72, 12, 13, 268, 12, 38, 13, 312, 268, 13, 82, 13, 38, 293, 300, 298, 63, 68, 70, 301, 298, 300, 71, 70, 68, 340, 265, 261, 111, 31, 35, 446, 261, 265, 226, 35, 31, 280, 330, 425, 50, 205, 101, 266, 425, 330, 36, 101, 205, 423, 391, 426, 203, 206, 165, 322, 426, 391, 92, 165, 206, 429, 355, 420, 209, 198, 126, 437, 420, 355, 217, 126, 198, 391, 327, 393, 165, 167, 98, 326, 393, 327, 97, 98, 167, 457, 438, 440, 237, 220, 218, 344, 440, 438, 115, 218, 220, 382, 362, 341, 155, 112, 133, 463, 341, 362, 243, 133, 112, 457, 461, 459, 237, 239, 241, 458, 459, 461, 238, 241, 239, 434, 430, 364, 214, 135, 210, 394, 364, 430, 169, 210, 135, 414, 463, 398, 190, 173, 243, 362, 398, 463, 133, 243, 173, 262, 428, 369, 32, 140, 208, 396, 369, 428, 171, 208, 140, 457, 274, 461, 237, 241, 44, 354, 461, 274, 125, 44, 241, 316, 403, 317, 86, 87, 179, 402, 317, 403, 178, 179, 87, 315, 404, 316, 85, 86, 180, 403, 316, 404, 179, 180, 86, 314, 405, 315, 84, 85, 181, 404, 315, 405, 180, 181, 85, 313, 406, 314, 83, 84, 182, 405, 314, 406, 181, 182, 84, 418, 406, 421, 194, 201, 182, 313, 421, 406, 83, 182, 201, 366, 401, 323, 137, 93, 177, 361, 323, 401, 132, 177, 93, 408, 407, 306, 184, 76, 183, 292, 306, 407, 62, 183, 76, 408, 306, 409, 184, 185, 76, 291, 409, 306, 61, 76, 185, 410, 409, 287, 186, 57, 185, 291, 287, 409, 61, 185, 57, 436, 410, 432, 216, 212, 186, 287, 432, 410, 57, 186, 212, 434, 416, 427, 214, 207, 192, 411, 427, 416, 187, 192, 207, 264, 368, 372, 34, 143, 139, 383, 372, 368, 156, 139, 143, 457, 459, 438, 237, 218, 239, 309, 438, 459, 79, 239, 218, 352, 376, 366, 123, 137, 147, 401, 366, 376, 177, 147, 137, 4, 1, 275, 4, 45, 1, 274, 275, 1, 44, 1, 45, 428, 262, 421, 208, 201, 32, 418, 421, 262, 194, 32, 201, 327, 358, 294, 98, 64, 129, 331, 294, 358, 102, 129, 64, 367, 435, 416, 138, 192, 215, 433, 416, 435, 213, 215, 192, 455, 439, 289, 235, 59, 219, 392, 289, 439, 166, 219, 59, 328, 462, 326, 99, 97, 242, 370, 326, 462, 141, 242, 97, 326, 370, 2, 97, 2, 141, 94, 2, 370, 94, 141, 2, 460, 455, 305, 240, 75, 235, 289, 305, 455, 59, 235, 75, 448, 339, 449, 228, 229, 110, 254, 449, 339, 24, 110, 229, 261, 446, 255, 31, 25, 226, 359, 255, 446, 130, 226, 25, 449, 254, 450, 229, 230, 24, 253, 450, 254, 23, 24, 230, 450, 253, 451, 230, 231, 23, 252, 451, 253, 22, 23, 231, 451, 252, 452, 231, 232, 22, 256, 452, 252, 26, 22, 232, 256, 341, 452, 26, 232, 112, 453, 452, 341, 233, 112, 232, 413, 464, 414, 189, 190, 244, 463, 414, 464, 243, 244, 190, 441, 413, 286, 221, 56, 189, 414, 286, 413, 190, 189, 56, 441, 286, 442, 221, 222, 56, 258, 442, 286, 28, 56, 222, 442, 258, 443, 222, 223, 28, 257, 443, 258, 27, 28, 223, 444, 443, 259, 224, 29, 223, 257, 259, 443, 27, 223, 29, 259, 260, 444, 29, 224, 30, 445, 444, 260, 225, 30, 224, 260, 467, 445, 30, 225, 247, 342, 445, 467, 113, 247, 225, 250, 309, 458, 20, 238, 79, 459, 458, 309, 239, 79, 238, 290, 305, 392, 60, 166, 75, 289, 392, 305, 59, 75, 166, 460, 305, 328, 240, 99, 75, 290, 328, 305, 60, 75, 99, 376, 433, 401, 147, 177, 213, 435, 401, 433, 215, 213, 177, 250, 290, 309, 20, 79, 60, 392, 309, 290, 166, 60, 79, 411, 416, 376, 187, 147, 192, 433, 376, 416, 213, 192, 147, 341, 463, 453, 112, 233, 243, 464, 453, 463, 244, 243, 233, 453, 464, 357, 233, 128, 244, 465, 357, 464, 245, 244, 128, 412, 343, 465, 188, 245, 114, 357, 465, 343, 128, 114, 245, 437, 343, 399, 217, 174, 114, 412, 399, 343, 188, 114, 174, 363, 440, 360, 134, 131, 220, 344, 360, 440, 115, 220, 131, 456, 420, 399, 236, 174, 198, 437, 399, 420, 217, 198, 174, 456, 363, 420, 236, 198, 134, 360, 420, 363, 131, 134, 198, 361, 401, 288, 132, 58, 177, 435, 288, 401, 215, 177, 58, 353, 265, 383, 124, 156, 35, 372, 383, 265, 143, 35, 156, 255, 249, 339, 25, 110, 7, 390, 339, 249, 163, 7, 110, 261, 255, 448, 31, 228, 25, 339, 448, 255, 110, 25, 228];
/** The triangles that close the eyes, right then left. */
const EYE_TRIANGLES = [173, 155, 133, 246, 33, 7, 154, 155, 157, 173, 157, 155, 161, 246, 163, 7, 163, 246, 145, 153, 159, 158, 159, 153, 160, 161, 144, 163, 144, 161, 159, 160, 145, 144, 145, 160, 153, 154, 158, 157, 158, 154, 382, 398, 362, 263, 466, 249, 381, 384, 382, 398, 382, 384, 388, 390, 466, 249, 466, 390, 374, 386, 380, 385, 380, 386, 387, 373, 388, 390, 388, 373, 386, 374, 387, 373, 387, 374, 380, 385, 381, 384, 381, 385];
/** The triangles that close the mouth, between the lips. */
const MOUTH_TRIANGLES = [308, 415, 324, 78, 95, 191, 14, 317, 13, 14, 13, 87, 312, 13, 317, 82, 87, 13, 317, 402, 312, 87, 82, 178, 311, 312, 402, 81, 178, 82, 402, 318, 311, 178, 81, 88, 310, 311, 318, 80, 88, 81, 318, 324, 310, 88, 80, 95, 415, 310, 324, 191, 95, 80];
/**
 * Outlines of the face's parts, as MediaPipe names them: closed ones are
 * listed once round (the first point is not repeated at the end). Left and
 * right are the face's own, as MediaPipe has them: the right eye is on the
 * left of a picture of someone facing the camera.
 */
const FACE_PARTS = {
    /** The lips' outer edge, closed. */
    lipsOuter: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
    /** Where the lips meet, closed: the mouth's opening. */
    lipsInner: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
    rightEye: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
    leftEye: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
    /** A brow's upper and lower edge, each from the end nearer the nose. */
    rightBrowUpper: [107, 66, 105, 63, 70],
    rightBrowLower: [55, 65, 52, 53, 46],
    leftBrowUpper: [336, 296, 334, 293, 300],
    leftBrowLower: [285, 295, 282, 283, 276],
    /** Round each iris (its middle is 468 for the right, 473 for the left). */
    rightIris: [469, 470, 471, 472],
    leftIris: [474, 475, 476, 477],
    /** The face's outline. */
    oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
};

/**
 * Where a face found by MediaPipe lies in the face session's world, and how
 * the session's camera has to see for what is drawn to line up with the
 * camera's picture.
 *
 * The world is the camera's own space, in metres: the camera at the origin
 * looking down -Z, Y up, X to the right of the picture as the camera takes
 * it (the session shows the picture mirrored, as a mirror would, but keeps
 * its world as the camera sees). MediaPipe works out a face's place from how
 * large it looks next to its mean face, with a camera that sees 63 degrees
 * from the top of its frame to the bottom; the session's camera sees the
 * same, so the drawing lines up whatever the real lens, and distances are
 * those of an average face.
 */
/** How far MediaPipe takes its camera to see from the top of its frame to the bottom, in degrees. */
const MEDIAPIPE_FIELD_OF_VIEW = 63;
/** Where point `i` (0 to 467) of MediaPipe's mean face lies, in metres, in the face's own axes. */
function canonicalPoint(i) {
    if (!(i >= 0 && i < FACE_POINTS))
        throw new RangeError(`The mean face has points 0 to ${FACE_POINTS - 1}, not ${i}.`);
    return [CANONICAL_POSITIONS[i * 3] / 100, CANONICAL_POSITIONS[i * 3 + 1] / 100, CANONICAL_POSITIONS[i * 3 + 2] / 100];
}
/**
 * Where point `i` (0 to 467) lies in MediaPipe's texture layout of the face,
 * [u, v]: u across (0 at the face's right, its left at 1, as a face looking
 * out of a picture has them), v down (0 at the top of the forehead). A
 * picture painted for the face (`FaceMesh`) is laid out so: the point's
 * place in it is u times its width across and v times its height down.
 */
function canonicalUv(i) {
    if (!(i >= 0 && i < FACE_POINTS))
        throw new RangeError(`The mean face has points 0 to ${FACE_POINTS - 1}, not ${i}.`);
    return [CANONICAL_UVS[i * 2], CANONICAL_UVS[i * 2 + 1]];
}
/**
 * A face's pose from MediaPipe's matrix (column-major, centimetres): its
 * place in metres, its turn as a quaternion [x, y, z, w], and the matrix in
 * metres (for Three.js's `Matrix4.fromArray`). The turn is taken from the
 * matrix's columns made unit length, in case it carries a scale.
 */
function poseFromMatrix(m) {
    const columns = [0, 4, 8].map((c) => {
        const x = m[c];
        const y = m[c + 1];
        const z = m[c + 2];
        const length = Math.hypot(x, y, z) || 1;
        return [x / length, y / length, z / length];
    });
    const [r00, r10, r20] = columns[0];
    const [r01, r11, r21] = columns[1];
    const [r02, r12, r22] = columns[2];
    const position = [m[12] / 100, m[13] / 100, m[14] / 100];
    const matrix = new Float32Array([r00, r10, r20, 0, r01, r11, r21, 0, r02, r12, r22, 0, position[0], position[1], position[2], 1]);
    return { position, rotation: quaternionFromRotation(r00, r01, r02, r10, r11, r12, r20, r21, r22), matrix };
}
/** The quaternion [x, y, z, w] of a rotation matrix given by its rows. */
function quaternionFromRotation(r00, r01, r02, r10, r11, r12, r20, r21, r22) {
    const trace = r00 + r11 + r22;
    let q;
    if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1);
        q = [(r21 - r12) * s, (r02 - r20) * s, (r10 - r01) * s, 0.25 / s];
    }
    else if (r00 > r11 && r00 > r22) {
        const s = 2 * Math.sqrt(1 + r00 - r11 - r22);
        q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
    }
    else if (r11 > r22) {
        const s = 2 * Math.sqrt(1 + r11 - r00 - r22);
        q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s];
    }
    else {
        const s = 2 * Math.sqrt(1 + r22 - r00 - r11);
        q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s];
    }
    const length = Math.hypot(...q) || 1;
    return q.map((v) => v / length);
}
/** The two eyes' outlines, for the depth of the irises. */
const RIGHT_EYE = FACE_PARTS.rightEye;
const LEFT_EYE = FACE_PARTS.leftEye;
/**
 * The face's 478 points in the session's world, in metres (x, y, z for
 * each), from the model's points in the picture and the face's pose
 * (MediaPipe's matrix, centimetres).
 *
 * Each point lies on the line of sight through where the model saw it, at
 * the distance the same point of the mean face has once posed: exactly over
 * the picture, so that paint on the face stays on it whatever the face
 * does, and as deep as an average face. The irises (468 to 477) are as deep
 * as their eye's outline. `frameAspect` is the frame's width over its
 * height.
 */
function facePoints(landmarks, matrix, frameAspect, fieldOfView = MEDIAPIPE_FIELD_OF_VIEW, into = new Float32Array(FACE_POINTS_WITH_IRISES * 3)) {
    const tanY = Math.tan((fieldOfView * Math.PI) / 360);
    const tanX = tanY * frameAspect;
    // How far in front of the camera each point of the posed mean face is, in
    // centimetres: the posed point's -z.
    const depth = new Float64Array(FACE_POINTS);
    for (let i = 0; i < FACE_POINTS; i += 1) {
        const x = CANONICAL_POSITIONS[i * 3];
        const y = CANONICAL_POSITIONS[i * 3 + 1];
        const z = CANONICAL_POSITIONS[i * 3 + 2];
        depth[i] = -(matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]);
    }
    const average = (ring) => ring.reduce((sum, i) => sum + depth[i], 0) / ring.length;
    const rightEye = average(RIGHT_EYE);
    const leftEye = average(LEFT_EYE);
    const count = Math.min(landmarks.length, FACE_POINTS_WITH_IRISES);
    for (let i = 0; i < count; i += 1) {
        const point = landmarks[i];
        const d = (i < FACE_POINTS ? depth[i] : i < 473 ? rightEye : leftEye) / 100;
        into[i * 3] = (2 * point.x - 1) * d * tanX;
        into[i * 3 + 1] = (1 - 2 * point.y) * d * tanY;
        into[i * 3 + 2] = -d;
    }
    return into;
}
/**
 * The field of view (degrees, from the top of the view to the bottom) for
 * the session's camera, for a camera frame of `frameWidth` by `frameHeight`
 * shown to cover a stage of `stageWidth` by `stageHeight`, cut at the sides
 * or at the top and bottom as it must be: MediaPipe's 63 degrees over the
 * frame's height, as much of it as the stage shows.
 */
function stageFieldOfView(frameWidth, frameHeight, stageWidth, stageHeight, fieldOfView = MEDIAPIPE_FIELD_OF_VIEW) {
    const scale = Math.max(stageWidth / frameWidth, stageHeight / frameHeight);
    const shownHeight = stageHeight / scale;
    const focal = frameHeight / 2 / Math.tan((fieldOfView * Math.PI) / 360);
    return (2 * Math.atan(shownHeight / 2 / focal) * 180) / Math.PI;
}
/**
 * The part of a camera frame a stage shows when the frame covers it: where
 * it starts and how much of the frame it takes each way, as a texture's
 * `offset` and `repeat` (texture coordinates, 0 to 1, from the bottom left).
 */
function coverCrop(frameWidth, frameHeight, stageWidth, stageHeight) {
    const scale = Math.max(stageWidth / frameWidth, stageHeight / frameHeight);
    const across = Math.min(1, stageWidth / scale / frameWidth);
    const down = Math.min(1, stageHeight / scale / frameHeight);
    return { offset: [(1 - across) / 2, (1 - down) / 2], repeat: [across, down] };
}

/**
 * Google's MediaPipe face landmarker, loaded from wherever the page hosts it.
 *
 * Nothing of MediaPipe is bundled into the face module: the page names its
 * three files (the module, the WebAssembly and its loader) and the model,
 * and they are fetched only when a face session is made. The site hosts
 * MediaPipe 0.10.35, the last release that sends Google no metrics from the
 * visitor's browser (from 1.0.0 on it does, and asks the page for its
 * visitors' consent).
 */
/** MediaPipe's face landmarker, made from the page's copy of MediaPipe. */
const loadMediaPipe = async (options) => {
    const vision = await mediaPipeModule(fromThePage(options.files.bundle));
    const files = fileset(options.files, options.wasm);
    try {
        const landmarker = await vision.FaceLandmarker.createFromOptions({ wasmLoaderPath: files.wasmLoaderPath, wasmBinaryPath: files.wasmBinaryPath }, {
            // A copy each time: the bytes are needed again if the graphics chip fails and the processor is tried.
            baseOptions: { modelAssetBuffer: options.model.slice(), delegate: options.delegate === 'gpu' ? 'GPU' : 'CPU' },
            runningMode: 'VIDEO',
            numFaces: options.faces,
            outputFaceBlendshapes: options.expressions,
            outputFacialTransformationMatrixes: true,
        });
        return {
            delegate: options.delegate,
            detect: (source, timeMs) => landmarker.detectForVideo(source, timeMs),
            close: () => landmarker.close(),
        };
    }
    finally {
        files.free();
    }
};

/**
 * A face session: the front camera's picture, mirrored, with the faces in it
 * found by Google's MediaPipe, and a Three.js scene drawn over them.
 *
 * Shaped like the AR session (`ARSession`): made before the tap, started
 * from it, `onFrame` with every frame drawn, `end()`, photos and videos. It
 * runs the same on every browser: MediaPipe's model runs in the page, on the
 * graphics chip where it can, else on the processor. The camera's picture is
 * looked at in the page and goes nowhere.
 *
 * Its world is the camera's space, in metres (see `geometry.ts`): the camera
 * at the origin looking down -Z, Y up. The view is shown mirrored, as a
 * mirror would show it, by turning the drawing over on the screen; the world
 * and everything in it stay as the camera sees, so a thing put on the left
 * eye is on the left eye.
 *
 * The camera's picture is drawn by the renderer, as the scene's background,
 * in the same frame as the faces that were found in it: what is drawn on a
 * face stays on it however the face moves, a frame later than the camera
 * if the model is slow, never beside it.
 */
/** The most faces the session follows. */
const MOST_FACES = 4;
class FaceSession {
    /**
     * Make a session before the tap that starts it. MediaPipe's runtime and
     * its model begin to load at once (15 MB the first time, about 7 MB over
     * the wire where the server compresses the WebAssembly), so that they are
     * likely there by the time the camera has been allowed.
     */
    static async create(options) {
        const session = new FaceSession(options);
        // A failure is told at start(), or through onError once started.
        session.prepare().catch(() => undefined);
        return session;
    }
    constructor(options) {
        this.current = 'idle';
        this.isRunning = false;
        this.starting = false;
        this.found = [];
        this.landmarker = null;
        /** The landmarker on its way, from when `prepare` began it. */
        this.coming = null;
        this.loadError = null;
        /** While the processor is being tried after the graphics chip failed. */
        this.switching = false;
        /** The end was asked for while the camera was being asked for (`end`), or the session is closed. */
        this.endAsked = false;
        this.closed = false;
        this.video = null;
        this.stream = null;
        this.picture = null;
        this.frameAspect = 4 / 3;
        this.stops = [];
        this.restore = null;
        /** A camera frame came that has not been looked at, and when it was captured. */
        this.fresh = false;
        this.freshAt = 0;
        this.lastLook = -Infinity;
        this.lastFrame = 0;
        /** The camera's frame looked at in the frame being drawn, for modules (`cameraFrame`). */
        this.frameNow = null;
        this.looks = new LastSecond();
        this.cameraFrames = new LastSecond();
        this.capture = new SessionCapture();
        this.attached = new Map();
        this.frames = new Callbacks();
        this.ends = new Callbacks();
        this.errors = new Callbacks();
        /** The drawing as it stands, straight after it was drawn, scaled to `longest` at most. */
        this.compose = (canvas, longest) => {
            const source = this.renderer.domElement;
            const { width, height } = source;
            if (!width || !height || !this.picture || this.picture.version === 0)
                return false;
            const scale = Math.min(1, longest / Math.max(width, height));
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            const context = canvas.getContext('2d');
            if (!context)
                return false;
            context.drawImage(source, 0, 0, canvas.width, canvas.height);
            return true;
        };
        const { THREE, renderer, scene, camera } = options;
        if (!THREE || !renderer || !scene || !camera)
            throw new ARSessionError('A face session needs THREE, a renderer, a scene and a camera.');
        const most = Math.max(0, Math.min(MOST_FACES, Math.round(options.faces ?? 1)));
        if (most > 0 && (!options.mediapipe || !options.model)) {
            throw new ARSessionError('A face session needs where MediaPipe (mediapipe) and the face model (model) are hosted.');
        }
        const stage = options.stage ?? renderer.domElement.parentElement;
        if (!stage)
            throw new ARSessionError('The renderer\'s canvas is not in the page, so there is no stage for the camera\'s picture.');
        this.options = options;
        this.THREE = THREE;
        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;
        this.stage = stage;
        this.facing = options.facing ?? 'user';
        this.mirrored = options.mirror ?? this.facing === 'user';
        this.pageLoop = options.loop === 'page';
        this.most = most;
        this.factory = options.landmarker ?? loadMediaPipe;
        this.load =
            most > 0
                ? new ModelLoad({
                    name: 'face',
                    files: options.mediapipe,
                    model: options.model,
                    modelSize: options.modelSize,
                    delegate: options.delegate ?? 'auto',
                    make: ({ model, wasm }, delegate) => this.factory({ files: options.mediapipe, model, wasm, delegate, faces: most, expressions: options.expressions ?? true }),
                })
                : null;
        this.can = { photo: Boolean(options.capture), video: Boolean(options.capture) && canRecord() };
    }
    // ------------------------------------------------------------ the model
    /**
     * Load MediaPipe and the model, if that has not begun yet (`create`
     * begins it). Resolves once the model is ready to look at faces.
     */
    prepare() {
        const load = this.load;
        if (!load)
            return Promise.resolve();
        if (!this.coming) {
            this.coming = load.load();
            this.coming.then((landmarker) => {
                if (this.closed) {
                    landmarker.close();
                    return;
                }
                this.landmarker = landmarker;
                if (this.isRunning && this.current === 'loading')
                    this.current = 'searching';
                load.settle('ready');
            }, (err) => {
                this.loadError = err;
                load.settle('failed');
                if (this.isRunning)
                    this.fail(err);
            });
        }
        return this.coming.then(() => undefined);
    }
    /** Whether the model is ready (always, where no faces are looked for). */
    get loaded() {
        return this.landmarker !== null || !this.load;
    }
    /**
     * How far MediaPipe's runtime and the model have come: they begin to load
     * when the session is made, and the camera can be started before they are
     * here (the state is then 'loading'). Where no faces are looked for
     * (`faces: 0`), nothing loads, and it is 'ready' from the start.
     */
    get loading() {
        return this.load ? this.load.loading : { stage: 'ready', received: 0, total: 0, share: 1 };
    }
    /**
     * Called at once with how loading stands (`loading`), then whenever that
     * changes, until it is 'ready' or 'failed': for a page that shows how far
     * it has come. Returns a function that stops it.
     */
    onLoading(callback) {
        if (this.load)
            return this.load.onLoading(callback);
        try {
            callback(this.loading);
        }
        catch (err) {
            console.error(err);
        }
        return () => undefined;
    }
    /** The model failed on a frame: on the graphics chip, chosen by the session, the processor is tried; otherwise the session stops. */
    modelFailed(landmarker, err) {
        const chosen = (this.options.delegate ?? 'auto') === 'auto';
        if (landmarker.delegate === 'gpu' && chosen && !this.switching) {
            console.warn('The face model failed on the graphics chip, so it runs on the processor from now on.', err);
            this.switching = true;
            this.landmarker = null;
            try {
                landmarker.close();
            }
            catch {
                // It failed already.
            }
            this.load.make('cpu').then((cpu) => {
                this.switching = false;
                if (this.closed)
                    cpu.close();
                else
                    this.landmarker = cpu;
            }, (failed) => {
                // Neither runs it: another start says so, rather than wait for it.
                this.switching = false;
                this.loadError = failed;
                this.fail(failed);
            });
            return;
        }
        this.fail(err);
    }
    // ------------------------------------------------------------ starting and ending
    /** Where the session stands. */
    get state() {
        return this.current;
    }
    get running() {
        return this.isRunning;
    }
    /**
     * Start the camera and the looking for faces. Call it from a tap: the
     * camera is asked for first, before anything else is waited for. Rejects
     * with a message for the person holding the phone (`ARSessionError`) where
     * the camera is refused or the model cannot run here.
     */
    async start() {
        if (this.isRunning || this.starting)
            return;
        if (this.closed)
            throw new ARSessionError('This face session is closed: make another.');
        this.starting = true;
        this.endAsked = false;
        try {
            // First, while the tap still counts.
            const { video, stream } = await startCamera({ facingMode: this.facing, width: 1280, height: 720 });
            if (this.endAsked) {
                stopCamera(stream);
                throw new ARSessionError('The session was ended before it had started.');
            }
            if (this.loadError) {
                stopCamera(stream);
                throw this.loadError;
            }
            this.video = video;
            this.stream = stream;
            this.begin(video);
            this.stops.push(watchCamera(video, stream, (err) => this.fail(err)));
        }
        finally {
            this.starting = false;
        }
    }
    begin(video) {
        const THREE = this.THREE;
        const canvas = this.renderer.domElement;
        if (this.mirrored)
            video.style.transform = 'scaleX(-1)';
        this.stage.prepend(video);
        this.restore = { background: this.scene.background, transform: canvas.style.transform };
        if (this.mirrored)
            canvas.style.transform = 'scaleX(-1)';
        // The camera's picture, uploaded when the scene is drawn, in the task
        // its faces are found in. A video texture: Three.js uploads it at the
        // video's own size, where a plain texture is given storage the size of
        // the element's width and height attributes, which a camera's video
        // does not have (nothing was uploaded, and the picture stayed black).
        const picture = new THREE.VideoTexture(video);
        picture.colorSpace = THREE.SRGBColorSpace;
        picture.minFilter = THREE.LinearFilter;
        picture.magFilter = THREE.LinearFilter;
        picture.generateMipmaps = false;
        this.picture = picture;
        this.scene.background = picture;
        // The camera stands at the origin, unturned, and sees as MediaPipe's does.
        this.camera.position.set(0, 0, 0);
        this.camera.quaternion.set(0, 0, 0, 1);
        this.camera.updateMatrixWorld();
        this.fit();
        const fit = () => this.fit();
        window.addEventListener('resize', fit);
        this.stops.push(() => window.removeEventListener('resize', fit));
        if (typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(fit);
            observer.observe(this.stage);
            this.stops.push(() => observer.disconnect());
        }
        this.stops.push(onVideoResize(video, fit));
        this.stops.push(onVideoFrame(video, (at, metadata) => {
            this.fresh = true;
            this.freshAt = frameTime(at, metadata);
            this.cameraFrames.note(at);
        }, (err) => this.fail(err)));
        this.isRunning = true;
        this.current = this.loaded ? 'searching' : 'loading';
        this.lastFrame = 0;
        this.looks.clear();
        this.cameraFrames.clear();
        if (!this.pageLoop)
            this.renderer.setAnimationLoop((time) => this.loop(time));
    }
    /** Size the drawing to the stage, and the camera's view to the picture as shown. */
    fit() {
        const video = this.video;
        if (!video || !this.picture)
            return;
        const width = this.stage.clientWidth || window.innerWidth;
        const height = this.stage.clientHeight || window.innerHeight;
        const frameWidth = video.videoWidth;
        const frameHeight = video.videoHeight;
        if (!width || !height || !frameWidth || !frameHeight)
            return;
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.camera.fov = stageFieldOfView(frameWidth, frameHeight, width, height);
        this.camera.updateProjectionMatrix();
        const { offset, repeat } = coverCrop(frameWidth, frameHeight, width, height);
        this.picture.offset.set(offset[0], offset[1]);
        this.picture.repeat.set(repeat[0], repeat[1]);
        this.frameAspect = frameWidth / frameHeight;
    }
    /**
     * Stop the camera; the model stays loaded for another start (`close` lets
     * it go too). While the camera is still being asked for, it is stopped as
     * soon as it is granted, and `start()` rejects.
     */
    async end() {
        if (this.starting)
            this.endAsked = true;
        if (!this.isRunning)
            return;
        this.stopLoop();
        this.ends.call();
    }
    /** Stop for good: the camera, and the model with the memory it takes. A page that goes on without the session calls this. */
    async close() {
        if (this.closed)
            return;
        this.closed = true;
        await this.end();
        const { landmarker } = this;
        this.landmarker = null;
        try {
            landmarker?.close();
        }
        catch {
            // It failed already.
        }
        this.attached.clear();
    }
    stopLoop() {
        this.isRunning = false;
        this.current = 'idle';
        if (!this.pageLoop)
            this.renderer.setAnimationLoop(null);
        for (const stop of this.stops.splice(0))
            stop();
        stopCamera(this.stream);
        this.stream = null;
        if (this.video)
            this.video.remove();
        this.video = null;
        if (this.restore) {
            this.scene.background = this.restore.background;
            this.renderer.domElement.style.transform = this.restore.transform;
            this.restore = null;
        }
        if (this.picture)
            this.picture.dispose();
        this.picture = null;
        this.found = [];
        this.fresh = false;
        for (const object of this.attached.keys())
            object.visible = false;
        this.capture.ended();
    }
    fail(err) {
        const wasRunning = this.isRunning;
        if (wasRunning)
            this.stopLoop();
        if (this.errors.size)
            this.errors.call(err);
        else
            console.error(err);
        if (wasRunning)
            this.ends.call();
    }
    // ------------------------------------------------------------ frames
    loop(time) {
        if (!this.frameBegins(time))
            return;
        this.renderer.render(this.scene, this.camera);
        this.frameEnds(time);
    }
    /**
     * For a page that runs the frame loop itself (`loop: 'page'`): call this
     * every frame before drawing the scene. The faces are looked for in the
     * camera's new frame, if one came, what is attached to them is moved, and
     * `onFrame` is called. False while the session is not running.
     */
    beforeDraw(time) {
        this.mustRunOnPage('beforeDraw');
        return this.frameBegins(time);
    }
    /** For a page that runs the frame loop itself: call this every frame once the scene is drawn. Photos and videos are taken from it. */
    afterDraw(time) {
        this.mustRunOnPage('afterDraw');
        this.frameEnds(time);
    }
    mustRunOnPage(what) {
        if (!this.pageLoop)
            throw new ARSessionError(`${what}() is for a page that runs the frame loop itself (loop: 'page'); this session runs its own.`);
    }
    frameBegins(time) {
        this.frameNow = null;
        if (!this.isRunning)
            return false;
        let detected = false;
        const video = this.video;
        if (this.fresh && video && this.picture) {
            this.fresh = false;
            // Uploaded when the scene is drawn, in this same task: the frame the faces are found in.
            this.picture.needsUpdate = true;
            // MediaPipe needs its times to grow from one frame to the next.
            const at = Math.max(this.freshAt, this.lastLook + 1);
            this.lastLook = at;
            this.frameNow = this.frameOf(video, at);
            const landmarker = this.landmarker;
            if (landmarker && !this.switching) {
                const began = performance.now();
                let result = null;
                try {
                    result = landmarker.detect(video, at);
                }
                catch (err) {
                    this.modelFailed(landmarker, err);
                }
                if (!this.isRunning)
                    return false;
                if (result) {
                    this.looks.note(performance.now(), performance.now() - began);
                    this.found = this.facesFrom(result);
                    this.current = this.found.length ? 'found' : 'searching';
                    detected = true;
                }
            }
        }
        this.follow();
        const delta = this.lastFrame ? time - this.lastFrame : 0;
        this.lastFrame = time;
        this.frames.call({ time, delta, detected, faces: this.found });
        return true;
    }
    frameEnds(time) {
        this.frameNow = null;
        if (this.isRunning && this.capture.wanted)
            this.capture.drawn(this.compose, time);
    }
    /** The camera's frame as MediaPipe's camera sees it: 63 degrees over its height, from the origin. */
    frameOf(video, time) {
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (!width || !height)
            return null;
        const focal = height / 2 / Math.tan((MEDIAPIPE_FIELD_OF_VIEW * Math.PI) / 360);
        return { image: video, width, height, fx: focal, fy: focal, cx: width / 2, cy: height / 2, position: [0, 0, 0], rotation: [0, 0, 0, 1], time };
    }
    /**
     * The camera's new frame, for a module that looks at it beside the faces
     * (the hands module): in a frame drawn in which a new camera frame came,
     * from `onFrame` (or between `beforeDraw` and drawing); null in the
     * others. The camera stands at the world's origin, and sees as MediaPipe's
     * does: 63 degrees from the top of the frame to the bottom.
     */
    cameraFrame() {
        return this.frameNow;
    }
    /** The faces in what the model said of a frame. */
    facesFrom(result) {
        const faces = [];
        const all = result.faceLandmarks ?? [];
        for (let i = 0; i < all.length; i += 1) {
            const landmarks = all[i];
            const matrix = result.facialTransformationMatrixes?.[i]?.data;
            if (!matrix || landmarks.length < FACE_POINTS)
                continue;
            const pose = poseFromMatrix(matrix);
            const picture = new Float32Array(landmarks.length * 3);
            landmarks.forEach((point, k) => {
                picture[k * 3] = point.x;
                picture[k * 3 + 1] = point.y;
                picture[k * 3 + 2] = point.z;
            });
            const expressions = {};
            for (const shape of result.faceBlendshapes?.[i]?.categories ?? [])
                expressions[shape.categoryName] = shape.score;
            faces.push({
                index: faces.length,
                position: pose.position,
                rotation: pose.rotation,
                matrix: pose.matrix,
                points: facePoints(landmarks, matrix, this.frameAspect),
                landmarks: picture,
                expressions,
            });
        }
        return faces;
    }
    /** The faces found in the camera's latest frame looked at. */
    get faces() {
        return this.found;
    }
    /** A face found in the latest frame looked at (the first unless given), or null. */
    face(index = 0) {
        return this.found[index] ?? null;
    }
    /** How the model is doing. */
    get details() {
        const now = performance.now();
        const video = this.video;
        return {
            delegate: this.landmarker ? this.landmarker.delegate : null,
            modelMs: this.looks.average(),
            fps: this.looks.rate(now),
            cameraFps: this.cameraFrames.rate(now),
            frame: video && video.videoWidth ? { width: video.videoWidth, height: video.videoHeight } : null,
        };
    }
    // ------------------------------------------------------------ things on faces
    /**
     * Keep `object` on a face (the first unless given), or on one of its
     * points, turned as the face is, in every frame. It is shown while that
     * face is found and hidden otherwise, so attach a group and show or hide
     * what is in it as the page wants. It must be a child of the scene itself
     * (its position is taken for its place in the world). Its children are in
     * the face's own axes, in metres: x towards the face's left, y up, z out of
     * the face, from the face's origin (see `Face.position`) or the point.
     */
    attach(object, { face = 0, point = null } = {}) {
        if (point !== null && !(point >= 0 && point < 478))
            throw new ARSessionError(`A face has points 0 to 477, not ${point}.`);
        this.attached.set(object, { face, point });
        object.visible = false;
        if (this.isRunning)
            this.follow();
    }
    /** Stop keeping `object` on a face; it stays where it was. */
    detach(object) {
        this.attached.delete(object);
    }
    /** Whether `object` is kept on a face. */
    attaches(object) {
        return this.attached.has(object);
    }
    follow() {
        for (const [object, at] of this.attached) {
            const face = this.found[at.face];
            object.visible = Boolean(face);
            if (!face)
                continue;
            if (at.point !== null)
                object.position.fromArray(face.points, at.point * 3);
            else
                object.position.fromArray(face.position);
            object.quaternion.fromArray(face.rotation);
        }
    }
    // ------------------------------------------------------------ photos and videos
    /**
     * A photo of the view as the next frame is drawn: the camera's picture and
     * the scene, as others see the face (not mirrored). Needs the session made
     * with `capture: true`.
     */
    photo(options = {}) {
        if (!this.isRunning)
            return Promise.reject(new ARSessionError('The camera has not started: there is nothing to take a photo of.'));
        if (!this.can.photo)
            return Promise.reject(new ARSessionError('Photos need the session made with capture: true.'));
        return this.capture.photo(options);
    }
    /** Start recording the view as a video (as `photo`, frame by frame), until `stop()` on what is returned or the end of the session. */
    record(options = {}) {
        if (!this.isRunning)
            throw new ARSessionError('The camera has not started: there is nothing to record.');
        if (!this.can.video)
            throw new ARSessionError(this.can.photo ? 'This browser cannot record video.' : 'Videos need the session made with capture: true.');
        return this.capture.record(options);
    }
    /** The recording being made, or null. */
    get recording() {
        return this.capture.recording;
    }
    // ------------------------------------------------------------ callbacks
    /** Called with every frame drawn, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback) {
        return this.frames.add(callback);
    }
    /** Called when the session ends, by `end()` or by an error. */
    onEnd(callback) {
        return this.ends.add(callback);
    }
    /** Called when the session stops after an error (the camera lost, the model failing). */
    onError(callback) {
        return this.errors.add(callback);
    }
}

/**
 * What a page draws a face with: the face's own mesh, to paint (make-up, a
 * mask), and what hides the parts of things that are behind the head (the
 * arms of a pair of glasses, the back of a hat's brim).
 *
 * Three.js is passed in (`new FaceMesh(THREE)`), so that these are made by
 * the page's own copy of it; the module imports none.
 */
/**
 * The face's own surface: 468 points and the triangles between them, moved
 * with the face in every frame (`update`), so that whatever is painted on it
 * stays on the skin as the face talks, smiles and frowns. Add `object` to
 * the scene itself, and call `update(session.face())` from `onFrame`; it is
 * hidden while there is no face.
 */
class FaceMesh {
    constructor(THREE, { material, closeEyes = false, closeMouth = false, lift = 0 } = {}) {
        /** The points it was last laid on: a face followed between two camera frames has the same ones. */
        this.laidOn = null;
        const geometry = new THREE.BufferGeometry();
        const positions = new THREE.BufferAttribute(new Float32Array(FACE_POINTS * 3), 3);
        positions.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('position', positions);
        // Three.js reads a picture from its bottom row up: v turned over.
        const uvs = new Float32Array(FACE_POINTS * 2);
        for (let i = 0; i < FACE_POINTS; i += 1) {
            uvs[i * 2] = CANONICAL_UVS[i * 2];
            uvs[i * 2 + 1] = 1 - CANONICAL_UVS[i * 2 + 1];
        }
        geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geometry.setIndex([...FACE_TRIANGLES, ...(closeEyes ? EYE_TRIANGLES : []), ...(closeMouth ? MOUTH_TRIANGLES : [])]);
        this.geometry = geometry;
        this.positions = positions;
        this.lift = lift;
        this.own = material ? null : new THREE.MeshBasicMaterial({ color: 0xffffff });
        this.object = new THREE.Mesh(geometry, material ?? this.own);
        // It moves every frame: its bounds are never known in advance.
        this.object.frustumCulled = false;
        this.object.visible = false;
    }
    /** Lay the mesh on `face` (hidden if it is null). */
    update(face) {
        if (!face) {
            this.object.visible = false;
            return;
        }
        if (this.laidOn === face.points) {
            this.object.visible = true;
            return;
        }
        this.laidOn = face.points;
        const array = this.positions.array;
        array.set(face.points.subarray(0, FACE_POINTS * 3));
        this.positions.needsUpdate = true;
        this.geometry.computeVertexNormals();
        if (this.lift) {
            const normals = this.geometry.getAttribute('normal').array;
            for (let i = 0; i < array.length; i += 1)
                array[i] += normals[i] * this.lift;
        }
        this.object.visible = true;
    }
    dispose() {
        this.geometry.dispose();
        this.own?.dispose();
    }
}
/**
 * The rest of an average head, as far as it hides things: an ellipsoid in
 * the face's own axes, in metres, 15 cm wide, its top 12.5 cm above the
 * face's origin and its back 12.5 cm behind it, kept at least 4.8 mm behind
 * every point of MediaPipe's mean face (which hides what is in front).
 */
const HEAD_SHAPE = {
    centre: [0, 0.02, -0.045],
    radii: [0.074, 0.105, 0.08],
};
/**
 * What hides the parts of things that are behind the head: the face's own
 * surface, and an ellipsoid the size of an average head, drawn into the
 * depth only (nothing of them is seen) and before everything else. Add
 * `object` to the scene itself, and call `update(session.face())` from
 * `onFrame`.
 */
class FaceOccluder {
    constructor(THREE, { face = true, head = true } = {}) {
        const hide = () => new THREE.MeshBasicMaterial({ colorWrite: false });
        this.object = new THREE.Group();
        this.surface = face ? new FaceMesh(THREE, { material: hide(), closeEyes: true, closeMouth: true }) : null;
        if (this.surface) {
            this.surface.object.renderOrder = -1;
            this.object.add(this.surface.object);
        }
        if (head) {
            const geometry = new THREE.SphereGeometry(1, 32, 24);
            geometry.scale(HEAD_SHAPE.radii[0], HEAD_SHAPE.radii[1], HEAD_SHAPE.radii[2]);
            geometry.translate(HEAD_SHAPE.centre[0], HEAD_SHAPE.centre[1], HEAD_SHAPE.centre[2]);
            this.head = new THREE.Mesh(geometry, hide());
            this.head.renderOrder = -1;
            this.head.visible = false;
            this.object.add(this.head);
        }
        else {
            this.head = null;
        }
    }
    /** Put it on `face` (hidden if it is null). */
    update(face) {
        this.surface?.update(face);
        if (this.head) {
            this.head.visible = Boolean(face);
            if (face) {
                this.head.position.fromArray(face.position);
                this.head.quaternion.fromArray(face.rotation);
            }
        }
    }
    dispose() {
        this.surface?.dispose();
        this.head?.geometry.dispose();
        for (const part of [this.surface?.object, this.head])
            if (part)
                part.material.dispose();
    }
}

/**
 * What the A-Frame components of the AR session and of the optional modules
 * (faces) share: what they need of A-Frame, and how a scene is readied for a
 * session that moves its camera and draws in its frame loop.
 */
/**
 * Where a scene keeps its session (`quar-ar`'s or `quar-face`'s), for the
 * components of a module built into a file of its own (the hands), which
 * cannot reach the WeakMap of another file: a symbol from the browser's
 * registry is one and the same in every file.
 */
const SCENE_SESSION = Symbol.for('quar.session');
/** Note the scene's session (null when it is gone), before `quar-ready` is emitted. */
function keepSceneSession(scene, session) {
    const holder = scene;
    if (session)
        holder[SCENE_SESSION] = session;
    else
        delete holder[SCENE_SESSION];
}
/** The scene's camera, standing at the origin unturned, with nothing but the session to move it. */
function freeCamera(scene) {
    const entity = scene.camera?.el;
    if (!entity)
        return;
    // A-Frame's default camera looks round with the mouse, the keys and the
    // phone's own turning, and stands 1.6 m up; here the AR session moves the
    // camera's entity, from where the phone is, as A-Frame's own WebXR does
    // (its Three.js puts the browser's AR pose on the entity, not on the camera
    // in it), and the face session keeps it at the origin, where the camera
    // that took the picture is. The camera stands at the entity's origin.
    for (const controls of ['look-controls', 'wasd-controls']) {
        if (entity.hasAttribute(controls))
            entity.removeAttribute(controls);
    }
    entity.setAttribute('position', '0 0 0');
    entity.setAttribute('rotation', '0 0 0');
    entity.object3D.position.set(0, 0, 0);
    entity.object3D.quaternion.set(0, 0, 0, 1);
    scene.camera?.position.set(0, 0, 0);
    scene.camera?.quaternion.set(0, 0, 0, 1);
}
/**
 * Keep A-Frame from asking for what the session asks for itself, from a tap:
 * its buttons to enter AR or VR, and its dialog asking for the motion
 * sensors (on an iPhone). Put `xr-mode-ui="enabled: false"` and
 * `device-orientation-permission-ui="enabled: false"` on the scene too:
 * A-Frame may have shown them before this runs.
 */
function quietAFrame(scene) {
    scene.setAttribute('xr-mode-ui', 'enabled: false');
    if (scene.hasAttribute('device-orientation-permission-ui'))
        scene.removeAttribute('device-orientation-permission-ui');
}
/** Once the scene has loaded and has a camera. */
function sceneReady(scene) {
    return new Promise((resolve) => {
        const withCamera = () => {
            if (scene.camera)
                resolve();
            else
                scene.addEventListener('cameraready', () => resolve(), { once: true });
        };
        if (scene.hasLoaded)
            withCamera();
        else
            scene.addEventListener('loaded', withCamera, { once: true });
    });
}

/**
 * The face session in an A-Frame scene (tried with A-Frame 1.8). Four
 * components:
 *
 * - `quar-face`, on `<a-scene>`: makes the face session from the scene's
 *   renderer, scene and camera, and drives it from A-Frame's tick (before the
 *   scene is drawn) and tock (after). The camera stands at the origin, where
 *   the camera that took the picture is, without look-controls or
 *   wasd-controls. A scene has either `quar-face` or the AR session's
 *   `quar-ar`, never both.
 * - `quar-face-anchor`: keeps its entity on a face, or on a point of it,
 *   turned as the face is, and shows it only while that face is found. Its
 *   children are in the face's own axes, in metres (x towards the face's
 *   left, y up, z out of the face).
 * - `quar-face-paint`: the face's own surface, painted with a picture laid
 *   out as MediaPipe's mean face's texture (make-up, a mask).
 * - `quar-face-occluder`: hides what is behind the head (the arms of a pair
 *   of glasses), drawing nothing itself.
 *
 * Every one of them goes on an entity that is a child of the scene itself;
 * `quar-face-paint` and `quar-face-occluder` on one left at the origin,
 * unturned (their surfaces are laid in the world).
 *
 * Register them once, before A-Frame starts the scene: from a module script,
 * before anything is awaited. Then wait for the session
 * (`aframeFaceSession`), and start it from a tap.
 *
 * @example
 * ```html
 * <a-scene embedded quar-face xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-face-anchor="point: 4"><a-sphere radius="0.012" color="red"></a-sphere></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerFaceAFrame(AFRAME, { mediapipe, model });
 *   const session = await aframeFaceSession(document.querySelector('a-scene'));
 *   button.onclick = () => session.start(); // from a tap
 * </script>
 * ```
 */
/** The components' names. */
const FACE_AFRAME_COMPONENTS = ['quar-face', 'quar-face-anchor', 'quar-face-paint', 'quar-face-occluder'];
const made = new WeakMap();
const waiting = new WeakMap();
function waitingFor(scene) {
    let entry = waiting.get(scene);
    if (!entry) {
        let resolve = () => undefined;
        let reject = () => undefined;
        const promise = new Promise((yes, no) => {
            resolve = yes;
            reject = no;
        });
        // Nobody need be waiting when it fails: `quar-error` says so too.
        promise.catch(() => undefined);
        entry = { promise, resolve, reject };
        waiting.set(scene, entry);
    }
    return entry;
}
/**
 * The face session of a scene with `quar-face`, once it is made (A-Frame has
 * started the scene). Wait for it before the tap, so that the tap can start
 * it at once.
 */
function aframeFaceSession(scene) {
    const session = made.get(scene);
    return session ? Promise.resolve(session) : waitingFor(scene).promise;
}
function sessionOf(el) {
    const scene = el.sceneEl;
    return scene ? made.get(scene) ?? null : null;
}
const DELEGATES = ['auto', 'gpu', 'cpu'];
const BLENDS = ['normal', 'multiply'];
/**
 * Register the components with A-Frame (`AFRAME`), with the face session's
 * options for every scene that has `quar-face` (its own attributes `faces`,
 * `delegate`, `capture`, `facing` and `stage` come first). Call it once,
 * before A-Frame starts the scene; a second call changes nothing.
 */
function registerFaceAFrame(aframe, options) {
    if (aframe.components['quar-face'])
        return;
    const { THREE } = aframe;
    const face = {
        schema: {
            faces: { type: 'int', default: 0 },
            delegate: { type: 'string', default: '' },
            capture: { type: 'boolean', default: false },
            facing: { type: 'string', default: '' },
            stage: { type: 'selector', default: null },
        },
        sceneOnly: true,
        init() {
            this.session = null;
            this.gone = false;
            this.time = 0;
            const scene = this.el;
            const entry = waitingFor(scene);
            quietAFrame(scene);
            const make = async () => {
                if (scene.hasAttribute('quar-ar'))
                    throw new ARSessionError('A scene has quar-face or quar-ar, not both: each draws the camera\'s picture and moves the camera.');
                await sceneReady(scene);
                const camera = scene.camera;
                if (!camera)
                    throw new ARSessionError('The A-Frame scene has no camera.');
                freeCamera(scene);
                const { faces, delegate, capture, facing, stage } = this.data;
                const where = stage ?? options.stage ?? scene.parentElement;
                if (!where)
                    throw new ARSessionError('The A-Frame scene is not in the page, so there is no stage for the camera\'s picture.');
                if (delegate && !DELEGATES.includes(delegate))
                    throw new ARSessionError(`quar-face: delegate is 'auto', 'gpu' or 'cpu', not '${delegate}'.`);
                if (facing && facing !== 'user' && facing !== 'environment')
                    throw new ARSessionError(`quar-face: facing is 'user' or 'environment', not '${facing}'.`);
                return FaceSession.create({
                    ...options,
                    THREE,
                    renderer: scene.renderer,
                    scene: scene.object3D,
                    camera,
                    stage: where,
                    loop: 'page',
                    ...(faces > 0 ? { faces } : {}),
                    ...(delegate ? { delegate: delegate } : {}),
                    ...(capture ? { capture: true } : {}),
                    ...(facing ? { facing: facing } : {}),
                });
            };
            make().then((session) => {
                if (this.gone) {
                    // Removed from the scene while it was being made.
                    session.close().catch(() => undefined);
                    return;
                }
                this.session = session;
                made.set(scene, session);
                keepSceneSession(scene, session);
                entry.resolve(session);
                scene.emit('quar-ready', { session }, false);
            }, (err) => {
                entry.reject(err);
                scene.emit('quar-error', { error: err }, false);
                console.error(err);
            });
        },
        tick() {
            if (!this.session)
                return;
            this.time = performance.now();
            this.session.beforeDraw(this.time);
        },
        tock() {
            this.session?.afterDraw(this.time);
        },
        remove() {
            const session = this.session;
            this.gone = true;
            this.session = null;
            made.delete(this.el);
            waiting.delete(this.el);
            keepSceneSession(this.el, null);
            if (session)
                session.close().catch(() => undefined);
        },
    };
    const anchor = {
        schema: {
            // Which face: 0 the first.
            face: { type: 'int', default: 0 },
            // A point of the face (0 to 477), or -1 for the face's own origin.
            point: { type: 'int', default: -1 },
        },
        after: ['quar-face'],
        init() {
            this.on = null;
            this.as = '';
            this.el.object3D.visible = false;
        },
        tick() {
            const session = sessionOf(this.el);
            if (!session)
                return;
            const { face, point } = this.data;
            const as = `${face}:${point}`;
            if (this.on === session && this.as === as && session.attaches(this.el.object3D))
                return;
            this.on?.detach(this.el.object3D);
            session.attach(this.el.object3D, { face, point: point >= 0 ? point : null });
            this.on = session;
            this.as = as;
        },
        remove() {
            this.on?.detach(this.el.object3D);
            this.on = null;
        },
    };
    const paint = {
        schema: {
            // The picture, laid out as MediaPipe's mean face's texture: a URL or a selector to an <img>, <canvas> or <video>.
            src: { type: 'map', default: '' },
            colour: { type: 'color', default: '#ffffff' },
            opacity: { type: 'number', default: 1 },
            // Lit by the scene's lights, or drawn as it is.
            lit: { type: 'boolean', default: false },
            // 'normal', or 'multiply' (the camera's picture of the face multiplied by the paint, as make-up darkens skin).
            blend: { type: 'string', default: 'normal' },
            closeEyes: { type: 'boolean', default: false },
            closeMouth: { type: 'boolean', default: false },
            // How far it stands out from the face, in metres.
            lift: { type: 'number', default: 0 },
            face: { type: 'int', default: 0 },
        },
        after: ['quar-face'],
        init() {
            this.mesh = null;
            this.texture = null;
        },
        update() {
            const { src, colour, opacity, lit, blend, closeEyes, closeMouth, lift } = this.data;
            if (!BLENDS.includes(blend))
                console.warn(`quar-face-paint: blend is 'normal' or 'multiply', not '${blend}'; it is drawn as 'normal'.`);
            this.texture?.dispose();
            this.texture = null;
            if (src instanceof HTMLCanvasElement)
                this.texture = new THREE.CanvasTexture(src);
            else if (src instanceof HTMLVideoElement)
                this.texture = new THREE.VideoTexture(src);
            else if (src instanceof HTMLImageElement) {
                const texture = new THREE.Texture(src);
                if (src.complete)
                    texture.needsUpdate = true;
                else
                    src.addEventListener('load', () => (texture.needsUpdate = true), { once: true });
                this.texture = texture;
            }
            else if (typeof src === 'string' && src)
                this.texture = new THREE.TextureLoader().load(src);
            if (this.texture)
                this.texture.colorSpace = THREE.SRGBColorSpace;
            const multiply = blend === 'multiply';
            const settings = {
                color: new THREE.Color(colour),
                map: this.texture,
                transparent: multiply || opacity < 1 || Boolean(this.texture),
                opacity,
                depthWrite: !multiply,
                ...(multiply ? { blending: THREE.MultiplyBlending, premultipliedAlpha: true } : {}),
            };
            const material = lit ? new THREE.MeshStandardMaterial({ ...settings, roughness: 0.6 }) : new THREE.MeshBasicMaterial(settings);
            if (this.mesh) {
                this.el.removeObject3D('quar-face-paint');
                this.mesh.object.material.dispose();
                this.mesh.dispose();
            }
            this.mesh = new FaceMesh(THREE, { material, closeEyes, closeMouth, lift });
            this.el.setObject3D('quar-face-paint', this.mesh.object);
        },
        tick() {
            const session = sessionOf(this.el);
            this.mesh?.update(session && session.running ? session.face(this.data.face) : null);
        },
        remove() {
            this.el.removeObject3D('quar-face-paint');
            if (this.mesh) {
                this.mesh.object.material.dispose();
                this.mesh.dispose();
            }
            this.texture?.dispose();
            this.mesh = null;
            this.texture = null;
        },
    };
    const occluder = {
        schema: {
            face: { type: 'int', default: 0 },
            // The rest of the head as well as the face: an ellipsoid the size of an average head.
            head: { type: 'boolean', default: true },
        },
        after: ['quar-face'],
        update() {
            if (this.occluder) {
                this.el.removeObject3D('quar-face-occluder');
                this.occluder.dispose();
            }
            this.occluder = new FaceOccluder(THREE, { head: this.data.head });
            this.el.setObject3D('quar-face-occluder', this.occluder.object);
        },
        tick() {
            const session = sessionOf(this.el);
            this.occluder?.update(session && session.running ? session.face(this.data.face) : null);
        },
        remove() {
            this.el.removeObject3D('quar-face-occluder');
            this.occluder?.dispose();
            this.occluder = null;
        },
    };
    aframe.registerComponent('quar-face', face);
    aframe.registerComponent('quar-face-anchor', anchor);
    aframe.registerComponent('quar-face-paint', paint);
    aframe.registerComponent('quar-face-occluder', occluder);
}

export { ARSessionError, EYE_TRIANGLES, FACE_AFRAME_COMPONENTS, FACE_PARTS, FACE_POINTS, FACE_POINTS_WITH_IRISES, FACE_TRIANGLES, FaceMesh, FaceOccluder, FaceSession, HEAD_SHAPE, MEDIAPIPE_FIELD_OF_VIEW, MOST_FACES, MOUTH_TRIANGLES, aframeFaceSession, canonicalPoint, canonicalUv, coverCrop, facePoints, hasWasmSimd, hasWebGL2, loadMediaPipe, poseFromMatrix, registerFaceAFrame, stageFieldOfView };
