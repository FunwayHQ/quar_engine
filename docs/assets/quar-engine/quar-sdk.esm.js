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
 * What the gestures helper (`Gestures`) tells the rest of the session.
 * Internal: pages use `Gestures`.
 *
 * - A tap on the view is a select (`onSelect`); a press that became a drag
 *   or a pinch is not. On the browser's AR the page is shown over the view
 *   and its pointer events come as they do anywhere, but the browser also
 *   makes a "select" of the touch once it ends, whatever the finger did
 *   meanwhile, and it may come just before the page hears the finger lift
 *   or a little after. The session offers each select to the gate: while
 *   fingers are on the thing it waits, and is let through if they made a
 *   tap of it, dropped if a drag or a pinch; for `GESTURE_QUIET_MS` after a
 *   drag or a pinch, a select is taken for its end and dropped too.
 * - A press the helper takes (on the thing it moves) is not the desktop
 *   preview's to turn the view with, nor a wheel turn over it to walk with.
 */
/** How long after a gesture's fingers lift a select is still taken for its end, in milliseconds. */
const GESTURE_QUIET_MS = 400;
class SelectGate {
    constructor() {
        this.holding = false;
        this.quietUntil = -Infinity;
        /** A select that came while fingers were down: delivered if they made a tap. */
        this.waiting = null;
    }
    /** Fingers have taken something: no select until they are lifted. */
    hold() {
        this.holding = true;
        this.waiting = null;
    }
    /**
     * The fingers are lifted; selects pass again `quietMs` from `now` (0: at
     * once, as after a tap, and a select that came while they were down is
     * delivered now).
     */
    free(now, quietMs) {
        if (!this.holding)
            return;
        this.holding = false;
        this.quietUntil = now + quietMs;
        const waiting = this.waiting;
        this.waiting = null;
        if (waiting && quietMs <= 0)
            waiting();
    }
    /** Whether a select at `now` is a tap of its own, not the end of a gesture. */
    passes(now) {
        return !this.holding && now >= this.quietUntil;
    }
    /** A select at `now`: `deliver` is called now, when the fingers lift (if a tap), or never (the end of a gesture). */
    offer(now, deliver) {
        if (this.holding)
            this.waiting = deliver;
        else if (now >= this.quietUntil)
            deliver();
    }
}
const gates = new WeakMap();
/** The gate of a session, made the first time it is asked for. */
function selectGate(session) {
    let gate = gates.get(session);
    if (!gate) {
        gate = new SelectGate();
        gates.set(session, gate);
    }
    return gate;
}
const taken = new WeakSet();
/** A press (or a wheel turn) that the gestures helper has taken for itself. */
function takeEvent(event) {
    taken.add(event);
}
/** Whether the gestures helper took `event` (it sees events first: it listens as they come down). */
function eventTaken(event) {
    return taken.has(event);
}

/**
 * Things kept for the person's next visit: on a Meta Quest, the anchor a
 * held thing stands on is made lasting (WebXR's persistent anchors), and
 * its handle is written down on the device with what the page wants kept
 * with it (its words, its colour, its size). On the next visit the page
 * asks for it back (`ARSession.bringBack`) and the thing stands where it
 * stood, in the same room.
 *
 * The browser keeps at most eight such anchors for a site (`MOST_KEPT`, Meta's
 * own limit), forgets them in a private window and when the site's data is
 * cleared, and gives back only those of the room the headset is in.
 */
/** Where a page's kept things are written down: this, then the page's path. */
const KEPT_KEY_PREFIX = 'quar-kept:';
/** How many anchors a Meta Quest keeps for one site at a time. */
const MOST_KEPT = 8;
const storage$1 = () => {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    }
    catch {
        return null;
    }
};
/** Whether `value` is a record as `keep` writes one. */
function isRecord(value) {
    if (!value || typeof value !== 'object')
        return false;
    const r = value;
    const triple = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
    return typeof r.handle === 'string' && r.handle.length > 0 && Boolean(r.relative) && triple(r.relative?.p, 3) && triple(r.relative?.q, 4);
}
class Keeper {
    constructor(backend, key) {
        this.backend = backend;
        this.key = key;
        /** The name each thing brought back or kept goes by, in this session. */
        this.names = new Map();
        /** What the page keeps with each name, in this session: the record may not be written yet. */
        this.data = new Map();
        /** How often each name has been asked to be kept: only the last asking still counts. */
        this.asked = new Map();
        /** The last asking under each name, for those before it that it took the place of. */
        this.last = new Map();
        /** One change at a time: a thing held again while it is being kept waits its turn. */
        this.queue = Promise.resolve();
    }
    read() {
        const store = storage$1();
        if (!store)
            return {};
        try {
            const parsed = JSON.parse(store.getItem(this.key()) ?? '{}');
            const records = {};
            for (const [name, value] of Object.entries(parsed ?? {}))
                if (isRecord(value))
                    records[name] = value;
            return records;
        }
        catch {
            return {};
        }
    }
    write(records) {
        const store = storage$1();
        if (!store)
            return;
        try {
            if (Object.keys(records).length === 0)
                store.removeItem(this.key());
            else
                store.setItem(this.key(), JSON.stringify(records));
        }
        catch {
            // Full, or refused: the things are not kept.
        }
    }
    /** What is kept for this page, with what the page kept with each. */
    things() {
        return Object.entries(this.read()).map(([name, record]) => ({ name, data: record.data ?? null }));
    }
    serial(work) {
        const next = this.queue.then(work, work);
        this.queue = next.catch(() => undefined);
        return next;
    }
    /** Keep `object`, held, for next time under `name`, with `data`. */
    keep(object, name, data) {
        for (const [other, its] of this.names)
            if (its === name && other !== object)
                this.names.delete(other);
        this.names.set(object, name);
        this.data.set(name, data);
        const turn = (this.asked.get(name) ?? 0) + 1;
        this.asked.set(name, turn);
        const result = this.serial(() => this.keepNow(object, name, data, turn)).then((kept) => (kept === 'again' ? this.last.get(name) ?? false : kept));
        this.last.set(name, result);
        return result;
    }
    /**
     * Keep `object` where it is held now. 'again' where it has been asked for
     * once more since (it was moved meanwhile): that asking keeps it.
     */
    async keepNow(object, name, data, turn) {
        const backend = this.backend();
        const wanted = () => this.asked.get(name) === turn && this.names.get(object) === name && backend === this.backend() && backend.holds(object);
        const unwanted = () => (this.names.get(object) === name && (this.asked.get(name) ?? 0) > turn ? 'again' : false);
        if (!backend.keepAnchor)
            return false;
        if (!wanted())
            return unwanted();
        const old = this.read()[name] ?? null;
        let kept = await backend.keepAnchor(object);
        // At the browser's limit, perhaps: anchors no page wrote down make room first.
        if (!kept && wanted() && (await this.freeOrphans(backend)) && wanted())
            kept = await backend.keepAnchor(object);
        // Let go, moved again or the session over while its anchor was being
        // made: that is no word of the browser's, and what was kept stands.
        if (!kept && !wanted())
            return unwanted();
        if (!kept && old) {
            // At the browser's limit, perhaps: the thing's old anchor makes room.
            await backend.forgetAnchor?.(old.handle);
            kept = await backend.keepAnchor(object);
            if (!kept) {
                if (!wanted() && unwanted())
                    return 'again';
                const records = this.read();
                delete records[name];
                this.write(records);
                return false;
            }
        }
        if (!kept)
            return false;
        const records = this.read();
        const before = records[name];
        records[name] = { handle: kept.handle, relative: kept.relative, data: (this.data.has(name) ? this.data.get(name) : data) ?? null };
        this.write(records);
        if (before && before.handle !== kept.handle)
            await backend.forgetAnchor?.(before.handle);
        return true;
    }
    /**
     * Anchors the browser keeps for this site that no page of it has written
     * down (forgotten while no session ran, or written down in a tab since
     * closed), let go to make room. True if any were.
     */
    async freeOrphans(backend) {
        const handles = backend.keptHandles?.() ?? null;
        const store = storage$1();
        if (!handles || handles.length === 0 || !store || !backend.forgetAnchor)
            return false;
        const known = new Set();
        for (let i = 0; i < store.length; i += 1) {
            const key = store.key(i);
            if (!key || !key.startsWith(KEPT_KEY_PREFIX))
                continue;
            try {
                const parsed = JSON.parse(store.getItem(key) ?? '{}');
                for (const value of Object.values(parsed ?? {}))
                    if (isRecord(value))
                        known.add(value.handle);
            }
            catch {
                // Not ours to read.
            }
        }
        const orphans = handles.filter((handle) => !known.has(handle));
        for (const handle of orphans)
            await backend.forgetAnchor(handle);
        return orphans.length > 0;
    }
    /** What the page keeps with a thing kept, changed without moving it. */
    setData(name, data) {
        // (One being kept is written down with this.)
        if (this.data.has(name))
            this.data.set(name, data);
        const records = this.read();
        const record = records[name];
        if (!record)
            return false;
        record.data = data ?? null;
        this.write(records);
        return true;
    }
    /** Stand `object` where the thing kept as `name` stood, on its anchor. */
    bringBack(object, name) {
        return this.serial(async () => {
            const backend = this.backend();
            const record = this.read()[name];
            if (!record || !backend.bringBack)
                return false;
            const handles = backend.keptHandles?.() ?? null;
            const known = !handles || handles.includes(record.handle);
            const back = known && (await backend.bringBack(object, record));
            if (!back) {
                // The browser no longer keeps it (its data was cleared): neither does
                // the page. One it keeps and cannot give back here (another room,
                // perhaps) stays written down for where it stands.
                if (!known) {
                    const records = this.read();
                    delete records[name];
                    this.write(records);
                }
                return false;
            }
            for (const [other, its] of this.names)
                if (its === name && other !== object)
                    this.names.delete(other);
            this.names.set(object, name);
            this.data.set(name, record.data ?? null);
            return true;
        });
    }
    /** Forget the thing kept as `name`: its anchor too. */
    forget(name) {
        for (const [object, its] of this.names)
            if (its === name)
                this.names.delete(object);
        this.data.delete(name);
        return this.serial(async () => {
            const records = this.read();
            const record = records[name];
            if (!record)
                return;
            delete records[name];
            this.write(records);
            await this.backend().forgetAnchor?.(record.handle);
        });
    }
    /** `object` was held again (moved by a gesture, placed again): what is kept of it follows. */
    heldAgain(object) {
        const name = this.names.get(object);
        if (name === undefined)
            return;
        const data = this.data.has(name) ? this.data.get(name) : this.read()[name]?.data ?? null;
        void this.keep(object, name, data);
    }
    /** The name `object` is kept under, in this session; null if none. */
    nameOf(object) {
        return this.names.get(object) ?? null;
    }
    /** The session ended: what it held is no longer followed. */
    ended() {
        this.names.clear();
        this.data.clear();
        this.last.clear();
    }
}

/**
 * Lines of sight through points of the stage, and where a point of the world
 * is seen on the stage, from the camera the session moves. Every back end
 * gives that camera the view's projection over the whole stage (the engine
 * and the desktop preview set it to cover the stage; on the browser's AR,
 * Three.js puts the view's own projection on it as it draws), so a point of
 * the stage, 0 to 1 across and down, is a point of the camera's picture.
 *
 * Nothing here needs Three.js: the camera's matrices are read as the numbers
 * they hold.
 */
/** A 4x4 matrix as Three.js keeps it (column by column) times the point `[x, y, z, w]`. */
function times(m, x, y, z, w) {
    return [
        m[0] * x + m[4] * y + m[8] * z + m[12] * w,
        m[1] * x + m[5] * y + m[9] * z + m[13] * w,
        m[2] * x + m[6] * y + m[10] * z + m[14] * w,
        m[3] * x + m[7] * y + m[11] * z + m[15] * w,
    ];
}
/**
 * The line of sight from `camera` through the point (`x`, `y`) of the stage,
 * each from 0 to 1 across and down. Null where the camera's matrices say
 * nothing (none set yet).
 */
function lineOfSight(camera, x, y) {
    camera.updateWorldMatrix(true, false);
    const world = camera.matrixWorld.elements;
    // A point of the line in the camera's own space, back through the
    // projection (between the near and the far planes), then into the world.
    const [cx, cy, cz, cw] = times(camera.projectionMatrixInverse.elements, 2 * x - 1, 1 - 2 * y, 0.5, 1);
    if (!(Math.abs(cw) > 1e-12))
        return null;
    const [px, py, pz] = times(world, cx / cw, cy / cw, cz / cw, 1);
    const origin = [world[12], world[13], world[14]];
    const way = [px - origin[0], py - origin[1], pz - origin[2]];
    const length = Math.hypot(way[0], way[1], way[2]);
    if (!(length > 1e-12))
        return null;
    return { origin, direction: [way[0] / length, way[1] / length, way[2] / length] };
}
/**
 * Where `camera` sees the point `position` of the world on the stage, each
 * from 0 to 1 across and down (outside that range where it is beside the
 * view); null where it is behind the camera.
 */
function seenAt(camera, position) {
    camera.updateWorldMatrix(true, false);
    const [vx, vy, vz, vw] = times(camera.matrixWorldInverse.elements, position[0], position[1], position[2], 1);
    const [x, y, , w] = times(camera.projectionMatrix.elements, vx, vy, vz, vw);
    if (!(w > 1e-9))
        return null;
    return [(x / w + 1) / 2, (1 - y / w) / 2];
}

/**
 * The camera's pictures as the session hands them over (`cameraPicture()`):
 * the size they are read at, the camera's focal length and middle in their
 * pixels, and turning one over.
 */
/**
 * The size a picture of `width` x `height` is read at: its longer side
 * `longest` at most, the same shape, and never larger than it is.
 */
function pictureSizeFor(width, height, longest) {
    const scale = Math.min(1, longest / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
/**
 * The focal lengths and the middle of a picture `width` x `height` that
 * shows exactly what a view with this projection shows (a WebXR camera
 * picture is "aligned" with its view: the same pose, the same frustum), in
 * the picture's pixels from its top left.
 *
 * A point in the view's own axes (X right, Y up, looking along -Z) at
 * `(x, y, z)` lands on the screen at `ndc = (P[0] x / -z - P[8], P[5] y / -z - P[9])`
 * (column order, `P[8]` and `P[9]` the frustum's lean); the picture's pixels
 * run from the left and from the top.
 */
function intrinsicsFrom(projection, width, height) {
    return {
        fx: (projection[0] * width) / 2,
        fy: (projection[5] * height) / 2,
        cx: ((1 - projection[8]) * width) / 2,
        cy: ((1 + projection[9]) * height) / 2,
    };
}
/**
 * The picture the other way up, top to bottom: for a browser that hands its
 * picture over the other way up from the one it is read in. The focal
 * length, middle and pose stay: they are those of the picture as the camera
 * saw it.
 */
function turnedOver(picture) {
    const { width, height, data } = picture;
    const row = width * 4;
    const out = new Uint8Array(row * height);
    for (let y = 0; y < height; y += 1) {
        out.set(data.subarray((height - 1 - y) * row, (height - y) * row), y * row);
    }
    return { ...picture, data: out };
}

/**
 * Coordinate System Utilities for QUAR SDK
 *
 * Handles conversions between different coordinate systems:
 * - CV (Computer Vision): Y down, Z forward, right-handed
 * - Three.js / WebGL: Y up, Z backward, right-handed
 * - Device sensors: Various orientations based on device
 *
 * Reference frames:
 * - World frame: Gravity-aligned, Y up (Three.js convention)
 * - Camera frame: Camera-relative, used during tracking
 * - Screen frame: 2D pixel coordinates
 */
/**
 * Convert a position from CV coordinates to Three.js coordinates.
 *
 * CV: Y down, Z forward (into scene)
 * Three.js: Y up, Z backward (toward viewer)
 *
 * @param position - Position in CV coordinates
 * @returns Position in Three.js coordinates
 */
function cvToThreePosition(position) {
    return {
        x: position.x,
        y: -position.y,
        z: -position.z,
    };
}
/**
 * Convert a position from Three.js coordinates to CV coordinates.
 *
 * @param position - Position in Three.js coordinates
 * @returns Position in CV coordinates
 */
function threeToCvPosition(position) {
    return {
        x: position.x,
        y: -position.y,
        z: -position.z,
    };
}
/**
 * Convert a quaternion from CV coordinates to Three.js coordinates.
 *
 * The conversion negates Y and Z components to account for
 * the flipped Y and Z axes.
 *
 * @param quaternion - Quaternion in CV coordinates
 * @returns Quaternion in Three.js coordinates
 */
function cvToThreeQuaternion(quaternion) {
    return {
        x: quaternion.x,
        y: -quaternion.y,
        z: -quaternion.z,
        w: quaternion.w,
    };
}
/**
 * Convert a quaternion from Three.js coordinates to CV coordinates.
 *
 * @param quaternion - Quaternion in Three.js coordinates
 * @returns Quaternion in CV coordinates
 */
function threeToCvQuaternion(quaternion) {
    return {
        x: quaternion.x,
        y: -quaternion.y,
        z: -quaternion.z,
        w: quaternion.w,
    };
}
/**
 * Convert a vector from the device's axes to the rear camera's.
 *
 * Device axes (as `devicemotion` uses them): X to the right edge, Y to the
 * top edge, Z out of the screen, whichever way the device is held.
 * Camera axes (computer vision): X right, Y down, Z forward, for the
 * picture as it is shown upright on the screen.
 *
 * The picture is upright for however the device is turned, so the vector is
 * first turned by the screen's angle (`screen.orientation.angle`: 90 when
 * the device's top edge points left) and then Y and Z change sign, the
 * camera being on the back and its Y running down. This is the conversion
 * the engine itself applies to the gyroscope.
 *
 * @param deviceAccel - Vector in device axes
 * @param orientation - The screen's angle in degrees (0, 90, 180, 270 or -90)
 * @returns The vector in camera axes
 */
function deviceToCameraAccel(deviceAccel, orientation = 0) {
    // Screens turn in quarter turns; exact values avoid rounding dust.
    const quarter = (((Math.round(orientation / 90) % 4) + 4) % 4);
    const cos = [1, 0, -1, 0][quarter];
    const sin = [0, 1, 0, -1][quarter];
    const screenX = deviceAccel.x * cos - deviceAccel.y * sin;
    const screenY = deviceAccel.x * sin + deviceAccel.y * cos;
    // (Adding zero turns a negative zero into a plain one.)
    return {
        x: screenX + 0,
        y: -screenY + 0,
        z: -deviceAccel.z + 0,
    };
}
/**
 * Convert device gyroscope data to camera frame.
 *
 * @param deviceGyro - Device gyroscope reading (rad/s)
 * @param orientation - Device orientation angle
 * @returns Angular velocity in camera frame
 */
function deviceToCameraGyro(deviceGyro, orientation = 0) {
    // Same transformation as accelerometer
    return deviceToCameraAccel(deviceGyro, orientation);
}
/**
 * Vertical field of view, in degrees, for a virtual camera whose picture is
 * laid over a camera frame that fills a view the way CSS `object-fit: cover`
 * does (scaled until it covers the view, the overflow cropped).
 *
 * The engine assumes a field of view along the *longer* side of the frame.
 * A virtual camera has to see exactly what the visible part of the frame
 * shows, or virtual objects will not sit on the picture.
 *
 * @param frameWidth - Camera frame width in pixels
 * @param frameHeight - Camera frame height in pixels
 * @param viewWidth - Width of the view (canvas) the frame is shown in
 * @param viewHeight - Height of the view
 * @param fieldOfViewLongSide - The engine's field of view along the
 *   frame's longer side, in degrees (`Tracker6DoF.fieldOfView`, 70 by default)
 */
function coverFieldOfViewY(frameWidth, frameHeight, viewWidth, viewHeight, fieldOfViewLongSide = 70) {
    // Focal length in frame pixels.
    const focal = Math.max(frameWidth, frameHeight) / 2 / Math.tan((fieldOfViewLongSide * Math.PI) / 360);
    // How many frame pixels the view's height shows once the frame covers it.
    const zoom = Math.max(viewWidth / frameWidth, viewHeight / frameHeight);
    const visibleHeight = viewHeight / zoom;
    return (2 * Math.atan(visibleHeight / 2 / focal) * 180) / Math.PI;
}
/**
 * Normalize screen coordinates to NDC (Normalized Device Coordinates).
 *
 * @param screenX - Pixel X coordinate
 * @param screenY - Pixel Y coordinate
 * @param width - Screen width in pixels
 * @param height - Screen height in pixels
 * @returns NDC coordinates (-1 to 1)
 */
function screenToNDC(screenX, screenY, width, height) {
    return {
        x: (screenX / width) * 2 - 1,
        y: -(screenY / height) * 2 + 1, // Flip Y for WebGL
    };
}
/**
 * Convert NDC coordinates to screen coordinates.
 *
 * @param ndcX - NDC X coordinate (-1 to 1)
 * @param ndcY - NDC Y coordinate (-1 to 1)
 * @param width - Screen width in pixels
 * @param height - Screen height in pixels
 * @returns Screen pixel coordinates
 */
function ndcToScreen(ndcX, ndcY, width, height) {
    return {
        x: ((ndcX + 1) / 2) * width,
        y: ((-ndcY + 1) / 2) * height,
    };
}
/**
 * Create a rotation matrix from a quaternion.
 *
 * @param q - Quaternion (x, y, z, w)
 * @returns 4x4 rotation matrix (column-major)
 */
function quaternionToMat4(q) {
    const { x, y, z, w } = q;
    const x2 = x + x;
    const y2 = y + y;
    const z2 = z + z;
    const xx = x * x2;
    const xy = x * y2;
    const xz = x * z2;
    const yy = y * y2;
    const yz = y * z2;
    const zz = z * z2;
    const wx = w * x2;
    const wy = w * y2;
    const wz = w * z2;
    return new Float32Array([
        1 - (yy + zz), xy + wz, xz - wy, 0,
        xy - wz, 1 - (xx + zz), yz + wx, 0,
        xz + wy, yz - wx, 1 - (xx + yy), 0,
        0, 0, 0, 1,
    ]);
}
/**
 * Create a transformation matrix from position and rotation.
 *
 * @param position - Translation vector
 * @param quaternion - Rotation quaternion
 * @returns 4x4 transformation matrix (column-major)
 */
function poseToMat4(position, quaternion) {
    const mat = quaternionToMat4(quaternion);
    // Set translation (column 3)
    mat[12] = position.x;
    mat[13] = position.y;
    mat[14] = position.z;
    return mat;
}
/**
 * Invert a 4x4 transformation matrix.
 *
 * Assumes the matrix is a rigid transformation (rotation + translation).
 * For rigid transforms: M^-1 = [R^T | -R^T * t]
 *
 * @param mat - 4x4 transformation matrix
 * @returns Inverted matrix
 */
function invertMat4(mat) {
    // Extract rotation (transpose of upper-left 3x3)
    const r00 = mat[0], r10 = mat[1], r20 = mat[2];
    const r01 = mat[4], r11 = mat[5], r21 = mat[6];
    const r02 = mat[8], r12 = mat[9], r22 = mat[10];
    // Extract translation
    const tx = mat[12], ty = mat[13], tz = mat[14];
    // Compute -R^T * t
    const itx = -(r00 * tx + r10 * ty + r20 * tz);
    const ity = -(r01 * tx + r11 * ty + r21 * tz);
    const itz = -(r02 * tx + r12 * ty + r22 * tz);
    return new Float32Array([
        r00, r01, r02, 0,
        r10, r11, r12, 0,
        r20, r21, r22, 0,
        itx, ity, itz, 1,
    ]);
}
/**
 * Multiply two 4x4 matrices.
 *
 * @param a - First matrix
 * @param b - Second matrix
 * @returns Product matrix (a * b)
 */
function multiplyMat4(a, b) {
    const result = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
        for (let row = 0; row < 4; row++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) {
                sum += a[k * 4 + row] * b[col * 4 + k];
            }
            result[col * 4 + row] = sum;
        }
    }
    return result;
}
/**
 * Transform a point by a 4x4 matrix.
 *
 * @param mat - Transformation matrix
 * @param point - Point to transform
 * @returns Transformed point
 */
function transformPoint(mat, point) {
    const w = mat[3] * point.x + mat[7] * point.y + mat[11] * point.z + mat[15];
    if (Math.abs(w) < 1e-10) {
        return { x: 0, y: 0, z: 0 };
    }
    return {
        x: (mat[0] * point.x + mat[4] * point.y + mat[8] * point.z + mat[12]) / w,
        y: (mat[1] * point.x + mat[5] * point.y + mat[9] * point.z + mat[13]) / w,
        z: (mat[2] * point.x + mat[6] * point.y + mat[10] * point.z + mat[14]) / w,
    };
}
/**
 * Transform a direction by a 4x4 matrix (ignores translation).
 *
 * @param mat - Transformation matrix
 * @param dir - Direction to transform
 * @returns Transformed direction
 */
function transformDirection(mat, dir) {
    return {
        x: mat[0] * dir.x + mat[4] * dir.y + mat[8] * dir.z,
        y: mat[1] * dir.x + mat[5] * dir.y + mat[9] * dir.z,
        z: mat[2] * dir.x + mat[6] * dir.y + mat[10] * dir.z,
    };
}
/**
 * Normalize a vector.
 *
 * @param v - Vector to normalize
 * @returns Normalized vector
 */
function normalize(v) {
    const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (len === 0) {
        return { x: 0, y: 0, z: 0 };
    }
    return {
        x: v.x / len,
        y: v.y / len,
        z: v.z / len,
    };
}
/**
 * Compute the dot product of two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Dot product
 */
function dot$1(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}
/**
 * Compute the cross product of two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Cross product
 */
function cross$1(a, b) {
    return {
        x: a.y * b.z - a.z * b.y,
        y: a.z * b.x - a.x * b.z,
        z: a.x * b.y - a.y * b.x,
    };
}
/**
 * Compute the length of a vector.
 *
 * @param v - Vector
 * @returns Length
 */
function length$1(v) {
    return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}
/**
 * Subtract two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Difference (a - b)
 */
function subtract$1(a, b) {
    return {
        x: a.x - b.x,
        y: a.y - b.y,
        z: a.z - b.z,
    };
}
/**
 * Add two vectors.
 *
 * @param a - First vector
 * @param b - Second vector
 * @returns Sum (a + b)
 */
function add$2(a, b) {
    return {
        x: a.x + b.x,
        y: a.y + b.y,
        z: a.z + b.z,
    };
}
/**
 * Scale a vector.
 *
 * @param v - Vector
 * @param s - Scale factor
 * @returns Scaled vector
 */
function scale$1(v, s) {
    return {
        x: v.x * s,
        y: v.y * s,
        z: v.z * s,
    };
}
/**
 * Linearly interpolate between two vectors.
 *
 * @param a - Start vector
 * @param b - End vector
 * @param t - Interpolation factor (0-1)
 * @returns Interpolated vector
 */
function lerp(a, b, t) {
    return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
    };
}
/**
 * Spherically interpolate between two quaternions.
 *
 * @param a - Start quaternion
 * @param b - End quaternion
 * @param t - Interpolation factor (0-1)
 * @returns Interpolated quaternion
 */
function slerp(a, b, t) {
    // Compute dot product
    let dotProduct = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    // If negative, negate one quaternion to take shorter path
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    if (dotProduct < 0) {
        dotProduct = -dotProduct;
        bx = -bx;
        by = -by;
        bz = -bz;
        bw = -bw;
    }
    // If quaternions are close, use linear interpolation (with normalization)
    if (dotProduct > 0.9995) {
        const rx = a.x + (bx - a.x) * t;
        const ry = a.y + (by - a.y) * t;
        const rz = a.z + (bz - a.z) * t;
        const rw = a.w + (bw - a.w) * t;
        const len = Math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw);
        return {
            x: rx / len,
            y: ry / len,
            z: rz / len,
            w: rw / len,
        };
    }
    // Standard slerp
    const theta0 = Math.acos(dotProduct);
    const theta = theta0 * t;
    const sinTheta = Math.sin(theta);
    const sinTheta0 = Math.sin(theta0);
    const s0 = Math.cos(theta) - (dotProduct * sinTheta) / sinTheta0;
    const s1 = sinTheta / sinTheta0;
    return {
        x: a.x * s0 + bx * s1,
        y: a.y * s0 + by * s1,
        z: a.z * s0 + bz * s1,
        w: a.w * s0 + bw * s1,
    };
}
/**
 * Multiply two quaternions.
 *
 * @param a - First quaternion
 * @param b - Second quaternion
 * @returns Product quaternion
 */
function multiplyQuaternion(a, b) {
    return {
        x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
        y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
        z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
        w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    };
}
/**
 * Invert a quaternion.
 *
 * @param q - Quaternion to invert
 * @returns Inverted (conjugate) quaternion
 */
function invertQuaternion(q) {
    return {
        x: -q.x,
        y: -q.y,
        z: -q.z,
        w: q.w,
    };
}
/**
 * Create a quaternion from axis-angle representation.
 *
 * @param axis - Rotation axis (normalized)
 * @param angle - Rotation angle in radians
 * @returns Quaternion
 */
function axisAngleToQuaternion(axis, angle) {
    const halfAngle = angle / 2;
    const s = Math.sin(halfAngle);
    return {
        x: axis.x * s,
        y: axis.y * s,
        z: axis.z * s,
        w: Math.cos(halfAngle),
    };
}
/**
 * Create a quaternion from Euler angles (XYZ order).
 *
 * @param x - Rotation around X axis in radians
 * @param y - Rotation around Y axis in radians
 * @param z - Rotation around Z axis in radians
 * @returns Quaternion
 */
function eulerToQuaternion(x, y, z) {
    const cx = Math.cos(x / 2);
    const cy = Math.cos(y / 2);
    const cz = Math.cos(z / 2);
    const sx = Math.sin(x / 2);
    const sy = Math.sin(y / 2);
    const sz = Math.sin(z / 2);
    return {
        x: sx * cy * cz + cx * sy * sz,
        y: cx * sy * cz - sx * cy * sz,
        z: cx * cy * sz + sx * sy * cz,
        w: cx * cy * cz - sx * sy * sz,
    };
}
/**
 * Identity quaternion.
 */
const IDENTITY_QUATERNION = Object.freeze({
    x: 0,
    y: 0,
    z: 0,
    w: 1,
});
/**
 * Zero vector.
 */
const ZERO_VEC3 = Object.freeze({
    x: 0,
    y: 0,
    z: 0,
});
/**
 * Up vector (Y up, Three.js convention).
 */
const UP_VEC3 = Object.freeze({
    x: 0,
    y: 1,
    z: 0,
});
/**
 * Forward vector (negative Z, Three.js convention).
 */
const FORWARD_VEC3 = Object.freeze({
    x: 0,
    y: 0,
    z: -1,
});
/**
 * Right vector (positive X).
 */
const RIGHT_VEC3 = Object.freeze({
    x: 1,
    y: 0,
    z: 0,
});

/**
 * The session's world, and the arithmetic that puts things into it.
 *
 * Both back ends describe one world: Y points up (against gravity), the
 * origin is where the phone was when the session started, and -Z is the way
 * it faced then, levelled. On the browser's own AR (WebXR) that is the
 * "local" reference space as the browser gives it. On the engine it has to
 * be made: the engine's world is the first camera frame in computer-vision
 * axes (X right, Y down, Z forward), aligned with the screen however the
 * phone was held, and the engine learns from the orientation sensor which
 * way is really up in it. `Levelling` turns the one into the other.
 *
 * Vectors are `[x, y, z]`, quaternions `[x, y, z, w]`, as the engine and
 * WebXR both hand them out. Nothing here needs Three.js.
 */
/** The rotation that turns by `b` first and then by `a`. */
function multiply(a, b) {
    return [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
}
/** The opposite turn. */
function conjugate(q) {
    return [-q[0], -q[1], -q[2], q[3]];
}
/** `v` turned by `q`. */
function rotate(q, v) {
    const x = q[0];
    const y = q[1];
    const z = q[2];
    const w = q[3];
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [
        v[0] + w * tx + (y * tz - z * ty),
        v[1] + w * ty + (z * tx - x * tz),
        v[2] + w * tz + (x * ty - y * tx),
    ];
}
/**
 * Light from all round, as nine spherical harmonics coefficients of RGB (27
 * numbers, in Three.js's order: the constant, then y, z, x, then xy, yz,
 * 3z²-1, xz, x²-y²), turned by `q`: light that came from a direction comes
 * from that direction turned. The first band is a vector, turned as one;
 * the second is a quadratic form d·Qd with Q symmetric and traceless, turned
 * as R Q Rᵀ.
 */
function turnHarmonics(q, harmonics) {
    const out = Array.from(harmonics);
    const r = (v) => rotate(q, v);
    // Three.js's basis constants for the second band.
    const a = 1.092548;
    const b = 0.315392;
    const c = 0.546274;
    for (let channel = 0; channel < 3; channel += 1) {
        const at = (i) => harmonics[3 * i + channel];
        // The first band: the vector (x, y, z) is coefficients 3, 1, 2.
        const [x, y, z] = r([at(3), at(1), at(2)]);
        out[3 * 3 + channel] = x;
        out[3 * 1 + channel] = y;
        out[3 * 2 + channel] = z;
        // The second band as a matrix.
        const xy = (a * at(4)) / 2;
        const yz = (a * at(5)) / 2;
        const xz = (a * at(7)) / 2;
        const Q = [
            [-b * at(6) + c * at(8), xy, xz],
            [xy, -b * at(6) - c * at(8), yz],
            [xz, yz, 2 * b * at(6)],
        ];
        // R Q Rᵀ: the columns of R are the turned axes.
        const R = [r([1, 0, 0]), r([0, 1, 0]), r([0, 0, 1])];
        const turned = [0, 1, 2].map((i) => [0, 1, 2].map((j) => {
            let sum = 0;
            for (let k = 0; k < 3; k += 1)
                for (let l = 0; l < 3; l += 1)
                    sum += R[k][i] * Q[k][l] * R[l][j];
            return sum;
        }));
        out[3 * 4 + channel] = (2 * turned[0][1]) / a;
        out[3 * 5 + channel] = (2 * turned[1][2]) / a;
        out[3 * 7 + channel] = (2 * turned[0][2]) / a;
        out[3 * 6 + channel] = turned[2][2] / (2 * b);
        out[3 * 8 + channel] = (turned[0][0] - turned[1][1]) / (2 * c);
    }
    return out;
}
function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function length(v) {
    return Math.hypot(v[0], v[1], v[2]);
}
/** `v` made one long, or null if it is (nearly) nothing. */
function unit(v) {
    const l = length(v);
    return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : null;
}
/** The quaternion made one long; the identity if it is nothing. */
function normalizeQuat(q) {
    const l = Math.hypot(q[0], q[1], q[2], q[3]);
    return l > 1e-12 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
}
/**
 * The rotation that takes the axes X, Y and Z to `x`, `y` and `z` (unit
 * vectors at right angles, `x` = `y` x `z`).
 */
function fromBasis(x, y, z) {
    // The matrix with x, y, z as its columns, to a quaternion (Shepperd).
    const m00 = x[0], m01 = y[0], m02 = z[0];
    const m10 = x[1], m11 = y[1], m12 = z[1];
    const m20 = x[2], m21 = y[2], m22 = z[2];
    const trace = m00 + m11 + m22;
    let q;
    if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1);
        q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
    }
    else if (m00 > m11 && m00 > m22) {
        const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
        q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
    }
    else if (m11 > m22) {
        const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
        q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
    }
    else {
        const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
        q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
    }
    return normalizeQuat(q);
}
/**
 * From the engine's axes (X right, Y down, Z forward) to a scene's (X
 * right, Y up, Z towards the viewer): Y and Z change sign. The same rule
 * takes a scene's axes back to the engine's.
 */
function flipYZ(v) {
    return [v[0], -v[1], -v[2]];
}
/** A turn in the engine's axes as the same turn in a scene's, and back. */
function flipYZQuat(q) {
    return [q[0], -q[1], -q[2], q[3]];
}
/**
 * How the engine's world is turned to make the session's.
 *
 * The engine's world, with Y and Z flipped (`flipYZ`), is a scene aligned
 * with the screen at the first frame. Turned by `turn`, it is levelled:
 * the engine's latest idea of up is +Y, and the way the camera faced at the
 * first frame, taken level, is -Z. Nothing is scaled and the origin stays
 * where the phone started.
 *
 * Up is the engine's to refine (it puts the orientation sensor's readings
 * of about ten seconds together), so the turn is worked out again whenever
 * up changes. Everything the session reports goes through the same turn in
 * the same frame, so what is held in place keeps its place against the
 * picture; only a thing left at fixed world coordinates turns about the
 * origin by the (small) change.
 */
class Levelling {
    constructor() {
        /** Scene axes to the session's world. */
        this.turn = [0, 0, 0, 1];
        /** The session's world to scene axes. */
        this.back = [0, 0, 0, 1];
        /** Up, in scene axes, that the turn was made for. */
        this.up = [0, 1, 0];
        /**
         * The way taken as straight ahead at the start, in scene axes: where the
         * first frame's camera looked, or, if that was straight up or down, the
         * top of its picture. Chosen once, so that the heading cannot jump.
         */
        this.ahead = null;
    }
    /** Start again: a new tracker is a new world. */
    reset() {
        this.turn = [0, 0, 0, 1];
        this.back = [0, 0, 0, 1];
        this.up = [0, 1, 0];
        this.ahead = null;
    }
    /**
     * Level by `upScene` (up in scene axes, as `flipYZ(tracker.get_up())`
     * gives it). Returns whether the turn changed.
     */
    levelBy(upScene) {
        const up = unit([upScene[0], upScene[1], upScene[2]]);
        if (!up)
            return false;
        if (this.ahead && dot(up, this.up) > Math.cos(1e-5))
            return false;
        if (!this.ahead) {
            // Straight ahead is the camera's view at the start, unless that is
            // nearly along up; then it is the top of the first picture.
            const view = [0, 0, -1];
            const flat = length(subtractAlong(view, up));
            this.ahead = flat > 0.2 ? view : [0, 1, 0];
        }
        const ahead = unit(subtractAlong(this.ahead, up));
        if (!ahead)
            return false;
        const back = [-ahead[0], -ahead[1], -ahead[2]];
        const right = cross(up, back);
        // The rotation with right, up and back as its axes takes the session's
        // world to the scene; the levelling is the other way about.
        this.back = fromBasis(right, up, back);
        this.turn = conjugate(this.back);
        this.up = up;
        return true;
    }
    /** A point or direction of the engine's world, in the session's world. */
    fromEngine(v) {
        return rotate(this.turn, flipYZ(v));
    }
    /** A turn of the engine's world (a pose's rotation), in the session's world. */
    fromEngineQuat(q) {
        return normalizeQuat(multiply(this.turn, flipYZQuat(q)));
    }
    /** A point or direction of the session's world, in the engine's. */
    toEngine(v) {
        return flipYZ(rotate(this.back, v));
    }
    /** A turn in the session's world as the same turn in scene axes. */
    toScene(q) {
        return normalizeQuat(multiply(this.back, q));
    }
    /** A turn in scene axes, in the session's world. */
    fromScene(q) {
        return normalizeQuat(multiply(this.turn, q));
    }
}
/** `v` without its part along the unit vector `u`. */
function subtractAlong(v, u) {
    const along = dot(v, u);
    return [v[0] - along * u[0], v[1] - along * u[1], v[2] - along * u[2]];
}
/**
 * How something hangs on a wall: `{ across, plumb, out }`, unit vectors at
 * right angles to one another. `out` is the way the wall faces (`normal`),
 * `plumb` is `up` taken along the wall, and `across` runs level along it, to
 * the right for someone facing the wall. They are the X, Y and Z of whatever
 * is hung. For a surface that faces straight up or down there is no "up"
 * along it; the far side of the scene stands in. Null for a normal that is
 * none.
 */
function wallAxes(normal, up) {
    const out = unit([normal[0], normal[1], normal[2]]);
    if (!out)
        return null;
    const along = (v) => {
        const off = dot(v, out);
        const flat = [v[0] - off * out[0], v[1] - off * out[1], v[2] - off * out[2]];
        return length(flat) > 1e-3 ? unit(flat) : null;
    };
    const plumb = along([up[0], up[1], up[2]]) || along([0, 0, -1]) || along([1, 0, 0]);
    if (!plumb)
        return null;
    return { across: cross(plumb, out), plumb, out };
}
/**
 * How far `point` lies outside an outline, measured in the outline's own
 * plane: `outline` is its corners in order round it (`[x, y, z, x, y, z,
 * ...]`, as an `ARSurface` gives them) and `normal` the way the surface
 * faces. 0 for a point inside it, Infinity for an outline of fewer than
 * three corners.
 */
function outsideOutline(outline, normal, point) {
    const n = unit([normal[0], normal[1], normal[2]]);
    const corners = Math.floor(outline.length / 3);
    if (!n || corners < 3)
        return Infinity;
    // Two directions in the plane, and each corner by them.
    const u = unit(Math.abs(n[0]) < 0.9 ? cross([1, 0, 0], n) : cross([0, 0, 1], n));
    if (!u)
        return Infinity;
    const v = cross(n, u);
    const flat = (x, y, z) => [x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]];
    const [px, py] = flat(point[0], point[1], point[2]);
    let inside = false;
    let nearest = Infinity;
    for (let i = 0, j = corners - 1; i < corners; j = i, i += 1) {
        const [ax, ay] = flat(outline[3 * i], outline[3 * i + 1], outline[3 * i + 2]);
        const [bx, by] = flat(outline[3 * j], outline[3 * j + 1], outline[3 * j + 2]);
        if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax)
            inside = !inside;
        const [ex, ey] = [bx - ax, by - ay];
        const span = ex * ex + ey * ey;
        const along = span > 0 ? Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / span)) : 0;
        nearest = Math.min(nearest, Math.hypot(px - ax - along * ex, py - ay - along * ey));
    }
    return inside ? 0 : nearest;
}

/**
 * Things kept on the engine's anchors, in the session's world.
 *
 * The tracker revises its own past. When it finds its way back to a part of
 * its map that it had drifted away from, what it mapped in between is moved
 * by the drift that is taken out; a thing placed in between has to move with
 * it, or it ends up beside the wall it was hung on. The engine does that for
 * anything placed on an anchor (`place_anchor`) and says where each anchor is
 * now (`anchor_pose`). This keeps Three.js objects on them.
 *
 * When the engine puts its world in metres, it makes the world larger or
 * smaller about its origin, anchors included, and says by how much under
 * each (`scale`). A held object is made as much larger with it, so that it
 * keeps its size against the scene: it was sized for what it stands among.
 */
class EngineAnchors {
    /** `levelling` turns the engine's world into the session's; the same one the session uses. */
    constructor(levelling) {
        this.levelling = levelling;
        this.tracker = null;
        /**
         * What is held: its anchor, how it was turned (in scene axes) when it was
         * put there, and how much larger the world had been made under the anchor
         * when the object's size was last made to follow it.
         */
        this.held = new Map();
    }
    /** Work with this tracker from here on. A new tracker is a new world: nothing held is in it. */
    use(tracker) {
        this.tracker = tracker;
        this.held.clear();
    }
    /**
     * Keep `object` where it is now. Its own position and turn are taken for
     * its place in the session's world. Returns whether the engine took it.
     */
    hold(object) {
        const tracker = this.tracker;
        if (!tracker)
            return false;
        this.release(object);
        const p = object.position;
        const e = this.levelling.toEngine([p.x, p.y, p.z]);
        const id = tracker.place_anchor(e[0], e[1], e[2]);
        if (id === undefined || id === null)
            return false;
        const q = object.quaternion;
        this.held.set(object, { id, turned: this.levelling.toScene([q.x, q.y, q.z, q.w]), scaled: 1 });
        return true;
    }
    /** Stop keeping `object` in place; it stays where it is. */
    release(object) {
        const entry = this.held.get(object);
        if (!entry)
            return;
        this.tracker?.remove_anchor(entry.id);
        this.held.delete(object);
    }
    /** Stop keeping anything in place. */
    releaseAll() {
        for (const entry of this.held.values())
            this.tracker?.remove_anchor(entry.id);
        this.held.clear();
    }
    holds(object) {
        return this.held.has(object);
    }
    /** Everything held. */
    objects() {
        return [...this.held.keys()];
    }
    /**
     * Whether the tracker knows where `object` is against what it sees now. It
     * does not while it stands on a part of its map that it has not yet tied
     * to the part the object was placed on (after a swing of the arm that
     * smeared the picture, say): the object is then drawn at its best guess,
     * and put right when its own surroundings are seen again.
     */
    located(object) {
        const entry = this.held.get(object);
        const pose = entry && this.tracker ? this.tracker.anchor_pose(entry.id) : null;
        return Boolean(pose && pose.located);
    }
    /** Put every held object where its anchor is now. Once a frame, after the tracker has had the frame. */
    update() {
        const tracker = this.tracker;
        if (!tracker)
            return;
        for (const [object, entry] of this.held) {
            const pose = tracker.anchor_pose(entry.id);
            if (!pose)
                continue;
            const p = this.levelling.fromEngine(pose.position);
            object.position.set(p[0], p[1], p[2]);
            // How the world has been turned under the anchor since (none, as a
            // rule), and then the object's own turn.
            const q = this.levelling.fromScene(multiply(flipYZQuat(pose.rotation), entry.turned));
            object.quaternion.set(q[0], q[1], q[2], q[3]);
            // The world made larger under the anchor since: the object with it.
            // Only the change is applied, so that a page may size the object
            // meanwhile.
            const scale = typeof pose.scale === 'number' && pose.scale > 0 ? pose.scale : 1;
            if (scale !== entry.scaled) {
                object.scale.multiplyScalar(scale / entry.scaled);
                entry.scaled = scale;
            }
        }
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
 * The stage's size, followed. A stage may change size without the window
 * doing so (a panel opened beside it), and one that is hidden while the
 * session starts has none until it is shown.
 */
/** Call `changed` whenever `stage` has another size. Returns a function that stops. Nothing where the browser cannot say. */
function watchStage(stage, changed) {
    if (typeof ResizeObserver === 'undefined')
        return () => undefined;
    const observer = new ResizeObserver(changed);
    observer.observe(stage);
    return () => observer.disconnect();
}

/**
 * Reading camera frames for the engine: at the camera's own aspect ratio,
 * scaled down, as RGBA pixels.
 */
/** Rectangle that makes a `sw x sh` source cover a `dw x dh` box, centred. */
function coverRect(sw, sh, dw, dh) {
    const scale = Math.max(dw / sw, dh / sh);
    const w = sw * scale;
    const h = sh * scale;
    return { x: (dw - w) / 2, y: (dh - h) / 2, w, h, scale };
}
/**
 * Size at which frames are handed to the engine: the video's own aspect
 * ratio, longest side at most `maxSide`. Squashing a 16:9 frame into 640x480
 * gives the engine non-square pixels it does not expect.
 */
function processingSize(videoWidth, videoHeight, maxSide = 640) {
    const k = Math.min(1, maxSide / Math.max(videoWidth, videoHeight));
    return {
        width: Math.max(2, Math.round((videoWidth * k) / 2) * 2),
        height: Math.max(2, Math.round((videoHeight * k) / 2) * 2),
    };
}
/**
 * Reads the camera's picture through WebGL: the frame is scaled down on the
 * graphics chip, and only the small picture is fetched from it.
 *
 * On many Android phones the camera's frame lives on the graphics chip.
 * Drawing it into an ordinary canvas that is kept in memory means fetching
 * the whole frame, at full size, before it is scaled, and that fetch is the
 * slow part: 77 ms a frame on a Galaxy A51, twice what the engine took.
 */
class GlFrameReader {
    constructor(video, width, height) {
        this.video = video;
        this.width = width;
        this.height = height;
        this.lost = false;
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
        if (!gl)
            throw new Error('No WebGL');
        this.gl = gl;
        this.canvas.addEventListener('webglcontextlost', () => {
            this.lost = true;
        });
        const shader = (kind, source) => {
            const made = gl.createShader(kind);
            if (!made)
                throw new Error('No shader');
            gl.shaderSource(made, source);
            gl.compileShader(made);
            if (!gl.getShaderParameter(made, gl.COMPILE_STATUS))
                throw new Error(gl.getShaderInfoLog(made) || 'Shader did not compile');
            return made;
        };
        const program = gl.createProgram();
        if (!program)
            throw new Error('No program');
        // The picture's top row goes to the bottom of the drawing, because that
        // is the row `readPixels` hands back first.
        gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 corner; varying vec2 at; void main() { at = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }'));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D picture; varying vec2 at; void main() { gl_FragColor = vec4(texture2D(picture, at).rgb, 1.0); }'));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
            throw new Error(gl.getProgramInfoLog(program) || 'Program did not link');
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const corner = gl.getAttribLocation(program, 'corner');
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.viewport(0, 0, width, height);
        if (gl.getError() !== gl.NO_ERROR)
            throw new Error('WebGL would not be set up');
    }
    /** The current frame as ImageData, or null if it could not be read this way. */
    read() {
        const gl = this.gl;
        if (this.lost)
            return null;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        const pixels = new Uint8ClampedArray(this.width * this.height * 4);
        gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
        if (this.lost || gl.getError() !== gl.NO_ERROR)
            return null;
        return new ImageData(pixels, this.width, this.height);
    }
    free() {
        const lose = this.gl.getExtension('WEBGL_lose_context');
        if (lose)
            lose.loseContext();
        this.lost = true;
    }
}
/**
 * Grabs camera frames as RGBA at the processing size.
 *
 * There are two ways of getting the picture out of the camera, and which is
 * the faster depends on the phone: through a canvas kept in memory (the
 * browser fetches the frame and scales it there), or through WebGL (the
 * frame is scaled on the graphics chip and only the small picture is
 * fetched). The first frames are read by turns one way and the other, and
 * the way that proves faster is kept; `way` says which ('canvas' or
 * 'webgl'). Both give the same picture to within what scaling leaves open.
 */
class FrameGrabber {
    constructor(video, maxSide = 640) {
        this.video = video;
        /** The way frames are read once the trial is over; until then, the way the last frame was read. */
        this.way = 'canvas';
        /** While both ways are on trial: how long each took, frame by frame. */
        this.trial = null;
        this.gl = null;
        /** WebGL has been set up for reading, or given up: with the first frame read, since a grabber whose frames a worker reads needs none. */
        this.setUp = false;
        const { width, height } = processingSize(video.videoWidth, video.videoHeight, maxSide);
        this.width = width;
        this.height = height;
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx)
            throw new Error('No 2D canvas');
        this.ctx = ctx;
    }
    setUpWebgl() {
        this.setUp = true;
        try {
            this.gl = new GlFrameReader(this.video, this.width, this.height);
            this.trial = { frames: 0, canvas: [], webgl: [] };
        }
        catch {
            // No WebGL to be had here: the canvas it is.
        }
    }
    /** The current camera frame as ImageData (`width` x `height`). */
    grab() {
        if (!this.setUp)
            this.setUpWebgl();
        if (!this.trial)
            return this.way === 'webgl' ? this.throughWebgl() || this.throughCanvas() : this.throughCanvas();
        const way = this.trial.frames % 2 === 0 ? 'canvas' : 'webgl';
        const began = performance.now();
        const frame = way === 'webgl' ? this.throughWebgl() : this.throughCanvas();
        if (!frame)
            return this.throughCanvas(); // WebGL gave up, and the trial with it
        const trial = this.trial;
        if (!trial)
            return frame;
        trial[way].push(performance.now() - began);
        trial.frames += 1;
        this.way = way;
        if (trial.frames >= 2 * FrameGrabber.TRIALS) {
            // The first reading each way pays for setting up; the later ones tell.
            const typical = (times) => {
                const later = times.slice(Math.floor(times.length / 3)).sort((a, b) => a - b);
                return later[Math.floor(later.length / 2)];
            };
            this.settle(typical(trial.webgl) < typical(trial.canvas) ? 'webgl' : 'canvas');
        }
        return frame;
    }
    /** Keep to one way from here on. */
    settle(way) {
        if (!this.setUp)
            this.setUpWebgl();
        this.way = way === 'webgl' && this.gl ? 'webgl' : 'canvas';
        this.trial = null;
        if (this.way === 'canvas' && this.gl) {
            this.gl.free();
            this.gl = null;
        }
    }
    /** Let go of the graphics context, if one is held. */
    free() {
        this.setUp = true;
        if (this.gl) {
            this.gl.free();
            this.gl = null;
        }
        this.trial = null;
        this.way = 'canvas';
    }
    throughCanvas() {
        this.ctx.drawImage(this.video, 0, 0, this.width, this.height);
        return this.ctx.getImageData(0, 0, this.width, this.height);
    }
    /** Null, with WebGL given up for good, if the frame could not be read that way. */
    throughWebgl() {
        const frame = this.gl ? this.gl.read() : null;
        if (!frame)
            this.settle('canvas');
        return frame;
    }
}
/** Each way is tried on this many frames before one is chosen. */
FrameGrabber.TRIALS = 6;

/**
 * The engine's tracker in a worker: the page's side (the worker's is
 * `serveTracker`, in `worker.ts`).
 *
 * The page hands each camera frame to the worker with its capture time:
 * where the browser can, as the camera's own frame, unread
 * (`trackVideoFrame`, read in the worker), and otherwise as pixels it has read
 * the way that has worked on a phone (`track`: `FrameGrabber`, through the
 * video it shows). The sensors' readings go the same way, in the order they
 * come, so the tracker hears of them as it would on the page. One frame is
 * with the worker at a time: a frame that comes while it is busy is let go,
 * as a frame that comes while the page is busy is.
 *
 * What the session asks of the tracker between frames is answered from what
 * the worker said after the last one: where each anchor is, which way is up,
 * the surfaces, how the gyroscope is read, whether the world is in metres. A hit test is answered for the
 * pixels asked about lately (the middle of the picture, as a rule), from the
 * pose of each frame; a pixel asked about for the first time is answered
 * from the next frame on. An anchor just placed is answered at once, as the
 * engine on the page answers it until its next frame: where it was placed,
 * the world not turned under it nor made larger, located. That stands until
 * the worker's answer for a frame handed over after it lists it (or, where
 * the engine would not take it, leaves it out).
 */
/** How long the worker may take to load the engine before the page runs the tracker itself. */
const READY_WITHIN_MS = 15000;
/** A pixel asked to be hit-tested is tested with every frame for this long after it was last asked about. */
const HIT_WANTED_MS = 1000;
/** At most this many pixels are hit-tested with each frame. */
const MOST_HITS = 16;
/** What the tracker said about the gyroscope, read as a tracker's own calls (for `noteGyroReading` and a readout). */
class GyroNews {
    constructor() {
        this.state = { status: 'none', waiting: '', order: 'standard', delay: 0 };
    }
    gyro_status() {
        return this.state.status;
    }
    gyro_waiting_for() {
        return this.state.waiting;
    }
    gyro_axis_order() {
        return this.state.order;
    }
    gyro_delay_ms() {
        return this.state.delay;
    }
}
class TrackerWorker {
    /**
     * Start a worker from `url` (a script that calls `serveTracker`), or by
     * the function given (which makes it, as a bundler wants to see it made),
     * and wait until it has loaded the engine. Rejects if it cannot, or takes
     * too long.
     */
    static start(url, readyWithinMs = READY_WITHIN_MS) {
        return new Promise((resolve, reject) => {
            let worker;
            try {
                worker = typeof url === 'function' ? url() : new Worker(url, { type: 'module' });
            }
            catch (err) {
                reject(err);
                return;
            }
            const give = (err) => {
                clearTimeout(timer);
                worker.terminate();
                reject(err);
            };
            const timer = setTimeout(() => give(new Error('The worker did not load the tracking engine in time.')), readyWithinMs);
            worker.onerror = (event) => {
                event.preventDefault();
                give(new Error(event.message || 'The worker did not start.'));
            };
            worker.onmessage = (event) => {
                const message = event.data;
                if (message.type === 'ready') {
                    clearTimeout(timer);
                    resolve(new TrackerWorker(worker, message.version));
                }
                else if (message.type === 'error') {
                    give(new Error(message.message));
                }
            };
        });
    }
    constructor(worker, version) {
        this.worker = worker;
        this.version = version;
        /** A frame is with the worker. */
        this.busy = false;
        /** What the worker said after the last frame of the present tracker, or null before the first. */
        this.latest = null;
        /** The surfaces as last sent (the worker sends them when they change). */
        this.surfaces = [];
        /** How the tracker reads the gyroscope; a new one for every tracker, as every tracker has its own. */
        this.gyro = new GyroNews();
        /** Which way up this tracker's camera frames come has been told in the worker (`trackVideoFrame` needs no picture of the page's any more). */
        this.turnKnown = false;
        /** Called with what went wrong in the worker. */
        this.onError = (err) => console.error(err);
        /** Called when the worker could not give a camera frame to the tracker, and why. */
        this.onUnread = () => undefined;
        this.generation = 0;
        this.seq = 0;
        this.done = null;
        this.nextAnchor = 0;
        this.anchors = new Map();
        /**
         * Anchors the page has placed that no answer of the worker's has listed
         * yet: as the engine gives them until its next frame, and the last frame
         * handed over before each was placed (an answer for a later frame says
         * whether the engine took it).
         */
        this.placed = new Map();
        this.wanted = new Map();
        this.hits = new Map();
        worker.onmessage = (event) => this.heard(event.data);
        worker.onerror = (event) => {
            event.preventDefault();
            this.busy = false;
            this.onError(new Error(event.message || 'The tracker\'s worker stopped.'));
        };
    }
    post(message, transfer = []) {
        this.worker.postMessage(message, transfer);
    }
    heard(message) {
        if (message.type === 'error') {
            this.busy = false;
            this.onError(new Error(message.message));
            return;
        }
        if (message.type === 'unread') {
            if (message.generation !== this.generation)
                return;
            this.busy = false;
            this.done = null;
            // The worker asks again which way up the frames come (they said
            // otherwise of themselves, or the last picture did not tell).
            if (message.reason === 'turn')
                this.turnKnown = false;
            this.onUnread(message);
            return;
        }
        if (message.type !== 'result' || message.generation !== this.generation)
            return;
        this.busy = false;
        // The world made larger with this frame: what was placed since the last
        // one, and is not in this answer, with it.
        const larger = this.latest && this.latest.scale > 0 && message.scale > 0 ? message.scale / this.latest.scale : 1;
        if (larger !== 1) {
            for (const { anchor } of this.placed.values()) {
                const [x, y, z] = anchor.position;
                anchor.position = [x * larger, y * larger, z * larger];
                anchor.scale = (anchor.scale ?? 1) * larger;
            }
        }
        this.latest = message;
        if (message.turned)
            this.turnKnown = true;
        if (message.surfaces)
            this.surfaces = message.surfaces;
        this.gyro.state = message.gyro;
        this.anchors.clear();
        for (const anchor of message.anchors) {
            this.anchors.set(anchor.id, {
                position: [anchor.position[0], anchor.position[1], anchor.position[2]],
                rotation: [anchor.rotation[0], anchor.rotation[1], anchor.rotation[2], anchor.rotation[3]],
                scale: anchor.scale,
                located: anchor.located,
            });
        }
        // An anchor placed while this frame was on its way is not in its answer:
        // it stands as placed. An answer for a frame handed over after it says
        // what the engine did with it.
        for (const [id, entry] of this.placed) {
            if (this.anchors.has(id) || message.seq > entry.after)
                this.placed.delete(id);
        }
        this.hits = new Map(message.hits.map((hit) => [`${hit.x},${hit.y}`, hit.landing]));
        const done = this.done;
        this.done = null;
        if (done)
            done(message);
    }
    /** A new tracker, for frames of this size: a new world. What the old one held is gone. */
    begin(width, height, fieldOfView, gyroReading) {
        this.generation += 1;
        this.busy = false;
        this.done = null;
        this.latest = null;
        this.surfaces = [];
        this.gyro = new GyroNews();
        this.turnKnown = false;
        this.anchors.clear();
        this.placed.clear();
        this.hits = new Map();
        this.wanted.clear();
        this.post({ type: 'begin', generation: this.generation, width, height, fieldOfView, gyroReading });
    }
    /**
     * Hand a frame to the tracker, with its capture time. Its pixels are handed
     * over (the frame's buffer is left empty here). `done` is called with what
     * the worker says about it.
     */
    track(frame, time, done) {
        const view = frame.data;
        // The whole buffer is handed over, so it has to be the frame's alone.
        const data = view.byteOffset === 0 && view.byteLength === view.buffer.byteLength ? view.buffer : view.slice().buffer;
        this.busy = true;
        this.done = done;
        this.seq += 1;
        this.post({ type: 'frame', generation: this.generation, seq: this.seq, data: data, width: frame.width, height: frame.height, time, hits: this.hitsWanted() }, [data]);
    }
    /**
     * Hand the camera's own frame to the tracker, to be read in the worker at
     * `width` x `height`, with its capture time. The frame goes with it (it is
     * closed here). Until `turnKnown`, `thumbnail` (the page's small picture of
     * the same frame) has to come with it. `done` is called with what the
     * worker says about it; if the worker cannot read it, `onUnread` is.
     * Throws, with the frame closed, where the browser cannot hand it over.
     */
    trackVideoFrame(frame, width, height, time, thumbnail, done) {
        this.seq += 1;
        try {
            this.post({ type: 'videoframe', generation: this.generation, seq: this.seq, frame, thumbnail, width, height, time, hits: this.hitsWanted() }, [frame]);
        }
        catch (err) {
            frame.close();
            throw err;
        }
        this.busy = true;
        this.done = done;
    }
    /**
     * Make the tracker's world `factor` times larger about its origin
     * (`set_scale`), before the next frame: the frame posted after this is
     * the first tracked in the new units. Its result does not say so: the
     * page, which asked, knows.
     */
    rescale(factor) {
        if (!(Number.isFinite(factor) && factor > 0))
            return;
        this.post({ type: 'rescale', generation: this.generation, factor });
    }
    /** Let the worker go. */
    terminate() {
        this.post({ type: 'end' });
        this.worker.terminate();
        this.busy = false;
        this.done = null;
    }
    // ------------------------------------------------- what the last frame said
    /** Up, in the engine's axes, as of the last frame. */
    get up() {
        return this.latest ? this.latest.up : [0, -1, 0];
    }
    get upSource() {
        return this.latest ? this.latest.upSource : 'assumed';
    }
    get mapPoints() {
        return this.latest ? this.latest.mapPoints : 0;
    }
    get scale() {
        return this.latest ? this.latest.scale : 1.5;
    }
    /** How the measure of metres stood after the last frame. */
    get metres() {
        return this.latest ? this.latest.metres : { units: 'assumed', waiting: 'readings', progress: 0, applied: 0, again: 0, perUnit: NaN };
    }
    /**
     * What the line of sight through a pixel of the frames lands on, from the
     * pose of the last frame; null for a pixel not asked about before (it is
     * answered from the next frame on).
     */
    landing(x, y) {
        const point = { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2, asked: performance.now() };
        const key = `${point.x},${point.y}`;
        this.wanted.delete(key);
        this.wanted.set(key, point);
        return this.hits.get(key) ?? null;
    }
    hitsWanted(now = performance.now()) {
        for (const [key, point] of this.wanted) {
            if (now - point.asked > HIT_WANTED_MS)
                this.wanted.delete(key);
        }
        // The ones asked about last are kept (a map keeps the order things were put in).
        while (this.wanted.size > MOST_HITS)
            this.wanted.delete(this.wanted.keys().next().value);
        const points = [];
        for (const point of this.wanted.values())
            points.push(point.x, point.y);
        return points;
    }
    // ----------------------------------------------- the anchors (AnchorTracker)
    place_anchor(x, y, z) {
        // The engine refuses a place that is not a number, as it measures it
        // (its length, worked out the same way, must be finite); so does this.
        if (!Number.isFinite(Math.sqrt(x * x + y * y + z * z)))
            return undefined;
        const id = this.nextAnchor;
        this.nextAnchor += 1;
        this.post({ type: 'place', generation: this.generation, id, x, y, z, scale: this.latest?.scale });
        // Until the worker's answer lists it, as the engine on the page gives an
        // anchor until its next frame: where it was placed, the world neither
        // turned under it nor made larger since, on the part of the map the
        // tracker stands on.
        this.placed.set(id, { anchor: { position: [x, y, z], rotation: [0, 0, 0, 1], scale: 1, located: true }, after: this.seq });
        return id;
    }
    /**
     * Where an anchor is: as the worker said after the last frame, or, for
     * one placed since, where it was placed (as the engine on the page says
     * until its next frame); null for a number not in use.
     */
    anchor_pose(id) {
        return this.anchors.get(id) ?? this.placed.get(id)?.anchor ?? null;
    }
    remove_anchor(id) {
        this.anchors.delete(id);
        this.placed.delete(id);
        this.post({ type: 'remove', generation: this.generation, id });
        return true;
    }
    // ------------------------------------------- the sensors, passed on as they come
    push_rotation_rate(timeMs, alpha, beta, gamma, screenAngle) {
        this.post({ type: 'motion', t: timeMs, alpha, beta, gamma, angle: screenAngle });
    }
    push_acceleration(timeMs, x, y, z, gx, gy, gz, screenAngle) {
        this.post({ type: 'acceleration', t: timeMs, x, y, z, gx, gy, gz, angle: screenAngle });
    }
    push_orientation(timeMs, alpha, beta, gamma, screenAngle) {
        this.post({ type: 'orientation', t: timeMs, alpha, beta, gamma, angle: screenAngle });
    }
}

/**
 * The camera's own frames, read in the tracker's worker.
 *
 * Reading a frame on the page kept the page busy even with the tracker in a
 * worker: on a Galaxy A51 a frame took 41 ms to read through WebGL and 77 ms
 * through a canvas, and a page that busy is handed few sensor readings. The
 * page wraps the video's frame instead (`new VideoFrame(video)`, which copies
 * nothing) and hands it over; the worker copies out the camera's own planes
 * (`copyTo`) and makes the grey picture the tracker takes, at its size and the
 * way up the video shows it. Where the frame is YUV its luma is that grey,
 * where it is RGB the engine's own formula makes it.
 *
 * A frame can come in the camera's orientation with a note of how to turn it
 * (`rotation`, `flip`), and browsers have not always noted it. So which way up
 * a frame is read is not taken on trust: it is checked once per tracker
 * against a small picture of the video as the page shows it (`Thumbnails`,
 * `chooseTurn`), and the tracker is given no frame until that check has told.
 */
/** The longer side of the picture a frame's turn is checked against. */
const THUMBNAIL_SIDE = 96;
/**
 * How alike a frame, turned, and the page's picture of it have to be for the
 * turn to be told, and by how much more than any other turn. In tests the
 * right turn of a textured picture comes out at 0.85 to 0.95 (0.62 against a
 * picture made by skipping pixels, of a room of small dots), the wrong turns
 * and pictures of something else at 0.15 or less.
 */
const TOLD_LIKENESS = 0.5;
const TOLD_MARGIN = 0.25;
/** Formats whose first plane is the luma, eight bits a sample. */
const LUMA_FIRST = new Set(['I420', 'I420A', 'I422', 'I422A', 'I444', 'I444A', 'NV12']);
/** Packed formats: where red, green and blue are among a pixel's four bytes. */
const PACKED = {
    RGBA: [0, 1, 2],
    RGBX: [0, 1, 2],
    BGRA: [2, 1, 0],
    BGRX: [2, 1, 0],
};
/** The eight ways a frame can be turned, the plain one first. */
const TURNS = [0, 90, 180, 270].flatMap((rotation) => [false, true].map((flip) => ({ rotation, flip })));
/** The turn a frame says it needs (none, where it says nothing). */
function turnNoted(frame) {
    const quarter = (((Math.round((frame.rotation ?? 0) / 90) % 4) + 4) % 4);
    return { rotation: [0, 90, 180, 270][quarter], flip: Boolean(frame.flip) };
}
function sameTurn(a, b) {
    return a.rotation === b.rotation && a.flip === b.flip;
}
/** Whether a turn sets the picture on its side (its width becomes its height). */
function sideways(turn) {
    return turn.rotation === 90 || turn.rotation === 270;
}
/** Studio-range luma (16 to 235) stretched to the full range the engine sees from colours. */
const FULL_RANGE = (() => {
    const table = new Uint8Array(256);
    for (let v = 0; v < 256; v += 1)
        table[v] = Math.max(0, Math.min(255, Math.round(((v - 16) * 255) / 219)));
    return table;
})();
/** Where each box of a picture `from` samples wide begins, for one `to` wide; each box is at least one sample. */
function boxes(from, to) {
    const edges = new Int32Array(to + 1);
    for (let i = 0; i <= to; i += 1)
        edges[i] = Math.floor((i * from) / to);
    return edges;
}
/**
 * A plane of samples (`stride` bytes a row from `offset`), `width` x
 * `height`, made `toWidth` x `toHeight` by averaging each box of it. With
 * `rgb`, each pixel is four bytes and its grey is the engine's,
 * (77 r + 150 g + 29 b) / 256.
 */
function shrinkGrey(data, offset, stride, width, height, toWidth, toHeight, rgb = null) {
    const out = new Uint8Array(toWidth * toHeight);
    const xs = boxes(width, toWidth);
    const ys = boxes(height, toHeight);
    const [r, g, b] = rgb ?? [0, 0, 0];
    for (let y = 0; y < toHeight; y += 1) {
        const y0 = ys[y];
        const y1 = Math.max(y0 + 1, ys[y + 1]);
        for (let x = 0; x < toWidth; x += 1) {
            const x0 = xs[x];
            const x1 = Math.max(x0 + 1, xs[x + 1]);
            let sum = 0;
            for (let yy = y0; yy < y1; yy += 1) {
                const row = offset + yy * stride;
                if (rgb) {
                    for (let at = row + x0 * 4, end = row + x1 * 4; at < end; at += 4) {
                        sum += (77 * data[at + r] + 150 * data[at + g] + 29 * data[at + b]) >> 8;
                    }
                }
                else {
                    for (let at = row + x0, end = row + x1; at < end; at += 1)
                        sum += data[at];
                }
            }
            out[y * toWidth + x] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
        }
    }
    return out;
}
/** A grey picture turned clockwise by `turn.rotation`, then mirrored left to right if `turn.flip`. */
function turned(picture, turn) {
    const { grey, width, height } = picture;
    if (turn.rotation === 0 && !turn.flip)
        return picture;
    const across = sideways(turn) ? height : width;
    const down = sideways(turn) ? width : height;
    const out = new Uint8Array(grey.length);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            let tx = x;
            let ty = y;
            if (turn.rotation === 90) {
                tx = height - 1 - y;
                ty = x;
            }
            else if (turn.rotation === 180) {
                tx = width - 1 - x;
                ty = height - 1 - y;
            }
            else if (turn.rotation === 270) {
                tx = y;
                ty = width - 1 - x;
            }
            if (turn.flip)
                tx = across - 1 - tx;
            out[ty * across + tx] = grey[y * width + x];
        }
    }
    return { grey: out, width: across, height: down };
}
/** Mean and spread of a grey picture. */
function spread(grey) {
    let sum = 0;
    for (let i = 0; i < grey.length; i += 1)
        sum += grey[i];
    const mean = sum / grey.length;
    let squares = 0;
    for (let i = 0; i < grey.length; i += 1)
        squares += (grey[i] - mean) ** 2;
    return { mean, deviation: Math.sqrt(squares / grey.length) };
}
/** How alike two grey pictures of one size are: their correlation, from -1 to 1 (0 where either is flat). */
function likeness(a, b) {
    const sa = spread(a);
    const sb = spread(b);
    if (sa.deviation === 0 || sb.deviation === 0)
        return 0;
    let ab = 0;
    for (let i = 0; i < a.length; i += 1)
        ab += (a[i] - sa.mean) * (b[i] - sb.mean);
    return ab / (a.length * sa.deviation * sb.deviation);
}
/**
 * Copy a frame's visible picture out of it, into `scratch` where that is
 * large enough. Throws for a format that is not read here. The frame is not
 * closed.
 */
async function planesOf(frame, scratch = null) {
    const format = frame.format;
    const rgb = format ? PACKED[format] ?? null : null;
    if (!format || (!rgb && !LUMA_FIRST.has(format))) {
        throw new Error(`The camera's frames come as ${format ?? 'a format that cannot be read'}, which the worker does not read.`);
    }
    const visible = frame.visibleRect ?? { x: 0, y: 0, width: frame.codedWidth, height: frame.codedHeight };
    const rect = { x: visible.x, y: visible.y, width: visible.width, height: visible.height };
    const size = frame.allocationSize({ rect });
    const data = scratch && scratch.length >= size ? scratch : new Uint8Array(size);
    const fullRange = rgb ? true : frame.colorSpace?.fullRange ?? null;
    const layout = await frame.copyTo(data, { rect });
    return { data, offset: layout[0].offset, stride: layout[0].stride, width: rect.width, height: rect.height, rgb, fullRange };
}
/** The grey of a frame's planes at `width` x `height`, in the planes' own orientation; luma as it is, unstretched. */
function rawGrey(planes, width, height) {
    return { grey: shrinkGrey(planes.data, planes.offset, planes.stride, planes.width, planes.height, width, height, planes.rgb), width, height };
}
/**
 * The picture the tracker is given: `width` x `height` the right way up,
 * from a frame's planes and the turn it needs; studio-range luma is
 * stretched to the full range.
 */
function pictureFor(planes, turn, width, height, studio) {
    const upright = turned(sideways(turn) ? rawGrey(planes, height, width) : rawGrey(planes, width, height), turn);
    if (studio)
        for (let i = 0; i < upright.grey.length; i += 1)
            upright.grey[i] = FULL_RANGE[upright.grey[i]];
    return upright;
}
/** RGBA with every pixel grey, as the engine's `process_frame_at` takes it, into `into` where that is the right size. */
function greyToRgba(picture, into = null) {
    const { grey } = picture;
    const rgba = into && into.length === grey.length * 4 ? into : new Uint8Array(grey.length * 4);
    for (let i = 0, j = 0; i < grey.length; i += 1, j += 4) {
        const v = grey[i];
        rgba[j] = v;
        rgba[j + 1] = v;
        rgba[j + 2] = v;
        rgba[j + 3] = 255;
    }
    return rgba;
}
/**
 * Which way the frame's planes have to be turned to look like `thumbnail`
 * (the video as the page shows it, grey). Of the eight turns, those that
 * give the thumbnail's shape are tried; one is told if it is alike
 * (`TOLD_LIKENESS`) and clearly more alike than any other (`TOLD_MARGIN`).
 */
function chooseTurn(planes, page) {
    // Compared at half the size of the page's picture, both averaged: a
    // browser's plain scaling skips pixels, and what it skipped differs
    // from the average.
    const half = Math.max(page.width, page.height) >= 32;
    const thumbnail = half
        ? (() => {
            const width = Math.floor(page.width / 2);
            const height = Math.floor(page.height / 2);
            return { grey: shrinkGrey(page.grey, 0, page.width, width * 2, height * 2, width, height), width, height };
        })()
        : page;
    const tall = thumbnail.height > thumbnail.width;
    const flat = thumbnail.height < thumbnail.width;
    // The frame made small once each way round; each turn then only moves its pixels.
    let upright = null;
    let onSide = null;
    const tried = [];
    for (const turn of TURNS) {
        const across = sideways(turn) ? planes.height : planes.width;
        const down = sideways(turn) ? planes.width : planes.height;
        if ((tall && across > down) || (flat && across < down))
            continue;
        let small;
        if (sideways(turn))
            small = onSide ?? (onSide = rawGrey(planes, thumbnail.height, thumbnail.width));
        else
            small = upright ?? (upright = rawGrey(planes, thumbnail.width, thumbnail.height));
        const picture = turned(small, turn);
        tried.push({ turn, likeness: likeness(picture.grey, thumbnail.grey), picture });
    }
    tried.sort((a, b) => b.likeness - a.likeness);
    const [best, runnerUp] = tried;
    const next = runnerUp ? runnerUp.likeness : -1;
    const told = Boolean(best) && best.likeness >= TOLD_LIKENESS && best.likeness - next >= TOLD_MARGIN;
    // Studio or full range, where the frame does not say: the page's picture
    // is the browser's own reading of the same frame, so its contrast against
    // the luma's tells (255 / 219 = 1.16 for studio range, 1 for full).
    let studio = false;
    if (!planes.rgb) {
        if (planes.fullRange !== null)
            studio = !planes.fullRange;
        else if (told)
            studio = spread(thumbnail.grey).deviation / Math.max(1e-6, spread(best.picture.grey).deviation) > (1 + 255 / 219) / 2;
        else
            studio = true;
    }
    return { turn: told ? best.turn : null, likeness: best ? best.likeness : 0, next, studio };
}
/**
 * Small grey pictures of the video as the page shows it, the way up the
 * browser draws it, for `chooseTurn`.
 */
class Thumbnails {
    constructor(video, side = THUMBNAIL_SIDE) {
        this.video = video;
        const k = side / Math.max(1, video.videoWidth, video.videoHeight);
        this.width = Math.max(8, Math.round(video.videoWidth * k));
        this.height = Math.max(8, Math.round(video.videoHeight * k));
        const canvas = document.createElement('canvas');
        canvas.width = this.width;
        canvas.height = this.height;
        const ctx = canvas.getContext('2d');
        if (!ctx)
            throw new Error('No 2D canvas');
        // Made small smoothly, as the worker averages: a plain scaling skips
        // most of the picture's pixels.
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        this.ctx = ctx;
    }
    /** The video's present frame, grey by the engine's formula. */
    take() {
        const { width, height, ctx } = this;
        ctx.drawImage(this.video, 0, 0, width, height);
        const rgba = ctx.getImageData(0, 0, width, height).data;
        const grey = new Uint8Array(width * height);
        for (let i = 0, j = 0; i < grey.length; i += 1, j += 4)
            grey[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
        return { grey, width, height };
    }
}

/**
 * The camera's picture drawn by the page, in step with what is drawn over it.
 *
 * A `<video>` element shows each camera frame as soon as the browser has it
 * (Safari on an iPhone draws it on a layer of its own), while the page draws
 * the scene for that frame only once the tracker has been through it. On a
 * recording from an iPhone 13 Pro in Safari (2026-12-16) the page heard of a
 * frame 7 ms after it was taken (2 to 16), and the tracker took 6 ms more:
 * what was drawn reached the screen about a frame after the picture it
 * belonged to, and every tremor of the hand showed as the drawing shaking
 * against the picture, while the poses themselves stayed within 0.05 px of
 * the picture they were found in (`tools/replay.mjs --slide`). The browser's
 * own AR draws the two together, and was steadier on the Android phone.
 *
 * So the frame given to the tracker is kept on the graphics chip as it is
 * read (`take`), shown once its pose has been put in the world (`show`), and
 * drawn (`draw`) on a canvas of its own, behind the page's, in the frame in
 * which the scene is drawn with that pose. The canvas is the frame's own size
 * and covers the stage as the video does, so the picture is as sharp as the
 * video's.
 */
/** `?backdrop=frame|video` in the page's address, or undefined. */
function backdropFromAddress(search = typeof location === 'undefined' ? '' : location.search) {
    const value = new URLSearchParams(search).get('backdrop');
    return value === 'frame' || value === 'video' ? value : undefined;
}
const VERTEX$3 = `
attribute vec2 corner;
varying vec2 at;
void main() {
  // The picture's top row at the top of the canvas.
  at = vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
  gl_Position = vec4(corner, 0.0, 1.0);
}`;
const FRAGMENT$3 = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D picture;
varying vec2 at;
void main() {
  gl_FragColor = vec4(texture2D(picture, at).rgb, 1.0);
}`;
/**
 * The camera's picture on a canvas of its own (`canvas`, to be put in the
 * stage just above the video and below the page's canvas). Where WebGL
 * cannot be had, or a frame cannot be kept, `works` is false and the canvas
 * stays hidden: the video beneath shows as it always did.
 */
class CameraBackdrop {
    constructor() {
        this.gl = null;
        this.textures = [null, null];
        this.sizes = [
            [0, 0],
            [0, 0],
        ];
        /** The slot shown, or -1. */
        this.shown = -1;
        /** The slot taken and not yet shown, or -1. */
        this.pending = -1;
        /** Frames taken so far; the pending one's number. */
        this.taken = 0;
        this.pendingNumber = 0;
        this.lost = false;
        this.failed = false;
        /** A frame was drawn in the frame drawn now (for a photo). */
        this.drawnNow = false;
        /** When a frame was last shown (`performance.now()`), or -Infinity. */
        this.shownTime = -Infinity;
        this.contextLost = (event) => {
            // Asked back: the browser gives it back once it can. The video shows meanwhile.
            event.preventDefault();
            this.lost = true;
            this.shown = -1;
            this.pending = -1;
            this.canvas.style.visibility = 'hidden';
        };
        this.contextRestored = () => {
            this.lost = false;
            this.setUp();
        };
        const canvas = document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 2;
        canvas.className = 'stage-layer backdrop';
        // As the video is styled, so that the picture covers the stage the same
        // way on any page; hidden until it holds a frame.
        Object.assign(canvas.style, {
            position: 'absolute',
            inset: '0',
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            pointerEvents: 'none',
            visibility: 'hidden',
        });
        this.canvas = canvas;
        canvas.addEventListener('webglcontextlost', this.contextLost);
        canvas.addEventListener('webglcontextrestored', this.contextRestored);
        this.setUp();
    }
    /** Whether frames can be kept and drawn here. */
    get works() {
        return this.gl !== null && !this.failed;
    }
    /** When a frame was last shown (`performance.now()`), or -Infinity before the first. */
    get shownAt() {
        return this.shownTime;
    }
    /** Whether the canvas showed a frame in the frame drawn now (`draw` was called and drew). */
    get drawn() {
        return this.drawnNow;
    }
    /**
     * Keep the source's present frame. Call it as the tracker's frame is read,
     * so that both are the same camera frame. Returns the frame's number for
     * `show`, or 0 where it could not be kept.
     */
    take(source) {
        const gl = this.gl;
        if (!gl || this.lost || this.failed)
            return 0;
        const width = source.videoWidth;
        const height = source.videoHeight;
        if (!width || !height)
            return 0;
        const slot = this.shown === 0 ? 1 : 0;
        gl.bindTexture(gl.TEXTURE_2D, this.textures[slot]);
        try {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        }
        catch (err) {
            this.fail('The camera\'s frame could not be kept for drawing', err);
            return 0;
        }
        this.sizes[slot] = [width, height];
        this.pending = slot;
        this.taken += 1;
        this.pendingNumber = this.taken;
        return this.taken;
    }
    /**
     * From the next drawing on, show the frame `take` numbered: once its pose
     * is where the scene is drawn from. A number other than the last taken is
     * passed over.
     */
    show(frame) {
        if (frame === 0 || frame !== this.pendingNumber || this.pending < 0)
            return;
        this.shown = this.pending;
        this.pending = -1;
        this.shownTime = performance.now();
    }
    /** Keep the present frame and show it at once (a frame the tracker is not given). */
    showNow(source) {
        this.show(this.take(source));
    }
    /**
     * Draw the frame shown. Call it in every frame drawn, before the scene is,
     * so that the two reach the screen together, and a photo taken once the
     * scene is drawn finds the picture still on the canvas.
     */
    draw() {
        this.drawnNow = false;
        const gl = this.gl;
        if (!gl || this.lost || this.failed || this.shown < 0)
            return false;
        const [width, height] = this.sizes[this.shown];
        const { canvas } = this;
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        gl.viewport(0, 0, width, height);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[this.shown]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (canvas.style.visibility !== 'visible')
            canvas.style.visibility = 'visible';
        this.drawnNow = true;
        return true;
    }
    /** Let the canvas and its context go. */
    dispose() {
        const { canvas } = this;
        canvas.removeEventListener('webglcontextlost', this.contextLost);
        canvas.removeEventListener('webglcontextrestored', this.contextRestored);
        const lose = this.gl?.getExtension('WEBGL_lose_context');
        if (lose)
            lose.loseContext();
        this.gl = null;
        canvas.remove();
    }
    setUp() {
        const gl = this.canvas.getContext('webgl', {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            premultipliedAlpha: false,
            preserveDrawingBuffer: false,
        });
        if (!gl) {
            this.gl = null;
            return;
        }
        try {
            const shader = (kind, source) => {
                const made = gl.createShader(kind);
                if (!made)
                    throw new Error('No shader');
                gl.shaderSource(made, source);
                gl.compileShader(made);
                if (!gl.getShaderParameter(made, gl.COMPILE_STATUS))
                    throw new Error(gl.getShaderInfoLog(made) || 'The shader did not compile');
                return made;
            };
            const program = gl.createProgram();
            if (!program)
                throw new Error('No program');
            gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX$3));
            gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT$3));
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS))
                throw new Error(gl.getProgramInfoLog(program) || 'The program did not link');
            gl.useProgram(program);
            gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
            const corner = gl.getAttribLocation(program, 'corner');
            gl.enableVertexAttribArray(corner);
            gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
            gl.uniform1i(gl.getUniformLocation(program, 'picture'), 0);
            gl.activeTexture(gl.TEXTURE0);
            for (let slot = 0; slot < 2; slot += 1) {
                const texture = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, texture);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                this.textures[slot] = texture;
            }
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            if (gl.getError() !== gl.NO_ERROR)
                throw new Error('WebGL would not be set up');
            this.gl = gl;
        }
        catch (err) {
            this.gl = gl;
            this.fail('The camera\'s picture cannot be drawn by the page', err);
        }
    }
    fail(why, err) {
        if (!this.failed)
            console.warn(`[QUAR] ${why}; the browser shows the camera's video instead.`, err);
        this.failed = true;
        this.shown = -1;
        this.pending = -1;
        this.canvas.style.visibility = 'hidden';
    }
}

/**
 * The engine's world sized by how high the phone is held (`phoneHeight`).
 *
 * One camera cannot measure distances. Until the engine has measured them
 * from the phone's motion (its accelerometer, over a few seconds of moving
 * side to side), its world is in units of its own: the typical point of the
 * scene is taken to be 1.5 of them away. A page that knows, or guesses, how
 * high the phone was held above the floor when the session started has a
 * better guess than that once the engine has found the floor: the world is
 * made larger or smaller so that the floor lies that far below where the
 * phone started. Sizes are then as right as the height, and no better: the
 * world is still not in metres, and the measure from the phone's motion goes
 * on and replaces the guess.
 *
 * This decides when, and by how much. The engine back end tells the tracker
 * (`set_scale`) just before its next frame, and the page hears of it with
 * that frame (`onRescale`), as it does when the engine puts its world in
 * metres.
 */
/**
 * Once the world is sized, the same floor at the same height sizes it again
 * only where it has come this far from the height, as a share: a floor
 * fitted again to more points moves a little, and each sizing restarts the
 * measure from the phone's motion that is under way (two seconds of it).
 */
const HEIGHT_DRIFT = 0.1;
/** A world within this share of the size the height says needs no sizing. */
const SIZED_WITHIN = 0.01;
/** A floor that would make the world more than this many times larger, or smaller, is not believed. */
const MOST_RESIZE = 4;
/**
 * The floor among the surfaces found, and how far below the world's origin
 * (where the phone started) its middle lies, along `up`; null where no floor
 * has been found, or it does not lie below the origin.
 *
 * Measured as `ARSession.aboveFloor` measures heights, so that once the
 * world is sized, where the phone started reads as high above the floor as
 * the page said. Not along the floor's own normal: in the site tests'
 * made-up room the floor was fitted 1.6 degrees off level, and its middle
 * lay 1.21 below where the phone started along up, 1.29 along its normal.
 */
function floorSeen(surfaces, up) {
    const floor = surfaces.find((surface) => surface.floor && !surface.upright);
    const length = Math.hypot(up[0], up[1], up[2]);
    if (!floor || !(length > 0))
        return null;
    const c = floor.centre;
    const below = -(c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) / length;
    return below > 0 ? { id: floor.id, below } : null;
}
/** A height in metres, or null where it is not one. */
function heightOf(metres) {
    return typeof metres === 'number' && Number.isFinite(metres) && metres > 0 ? metres : null;
}
class HeightSizing {
    constructor(height) {
        /** The floor and the height the world was last sized by; null before it was. */
        this.by = null;
        this.told = heightOf(height);
    }
    /** How high the phone was held above the floor when the session started, in metres; null where the page has not said. */
    get height() {
        return this.told;
    }
    /** A new height (a positive number of metres); anything else leaves sizing aside from now on. */
    set height(metres) {
        this.told = heightOf(metres);
    }
    /** Whether the world has been sized by the height (or found to be as large as it says). */
    get sized() {
        return this.by !== null;
    }
    /** A new world: nothing has sized it. */
    reset() {
        this.by = null;
    }
    /**
     * After a frame, with the floor found (if any): how many times larger the
     * world is to be made for the floor to lie as far below where the phone
     * started as the height says, or 0 for no change. The first floor sizes
     * the world; another floor (the real one, where a table top was taken for
     * it) or another height sizes it again; the same floor at the same height
     * only where it has come `HEIGHT_DRIFT` from it.
     */
    update(floor) {
        const height = this.told;
        if (height === null || !floor || !(floor.below > 0))
            return 0;
        const factor = height / floor.below;
        if (!(factor > 1 / MOST_RESIZE && factor < MOST_RESIZE))
            return 0;
        const by = this.by;
        const same = by !== null && by.floor === floor.id && by.height === height;
        this.by = { floor: floor.id, height };
        return Math.abs(factor - 1) > (same ? HEIGHT_DRIFT : SIZED_WITHIN) ? factor : 0;
    }
}

/**
 * How fast the phone turns, for the advice to slow down.
 *
 * A turn is what moves the picture most. At 70 degrees across the longer
 * side of a frame 640 pixels long, a turn of 90 degrees a second moves the
 * picture 24 pixels from one frame to the next at 30 frames a second, and
 * smears it 12 pixels within an exposure of a sixtieth of a second: the
 * corners the tracker follows are then lost in the smear.
 *
 * The rate comes from the gyroscope where the page has its readings (the
 * engine), and otherwise from the turn between orientations a tenth of a
 * second apart (the browser's AR, whose pose follows the phone's own motion
 * sensors even where the picture fails; the engine without a gyroscope).
 *
 * Too fast is a turn between two frames the tracker is given: the fewer
 * frames a second it keeps up with, the further the picture moves between
 * them (`TOO_FAST_DEG_PER_FRAME`, `tooFastFor`, `FrameRate`).
 */
/**
 * The turn rate, held for `TURN_HELD_MS`, beyond which the phone moves too
 * fast for the picture to be followed, in degrees a second, where the
 * tracker keeps up with 30 frames a second or more, or its frames are not
 * counted (the browser's AR): the most `tooFastFor` gives. It lies between
 * what phones showed of ordinary use and what smears the picture. On ten
 * recordings from an iPhone and a Galaxy A51 (2026-12-11 to 16), held over a
 * fifth of a second, a hand looking about never turned faster than 50
 * degrees a second (one reading alone, 92). The swings of the arm that smear
 * the picture in the simulated rooms (`tests/placed_ground_truth.rs`, 80
 * degrees in 0.45 s) turn at 180 to 270.
 */
const TOO_FAST_DEG_PER_S = 90;
/**
 * How far the phone may turn between two frames the tracker is given, in
 * degrees, before it turns too fast for the picture to be followed. At 70
 * degrees across 640 pixels a turn of 3 degrees moves the middle of the
 * picture about 24 pixels: the optical flow (a window of 15 pixels on three
 * levels) loses half its points from about 18 to 20 pixels a frame, and the
 * gyroscope, where it is in use, leads it from 25. At 30 frames a second it
 * is `TOO_FAST_DEG_PER_S`; at 20, 60 degrees a second; at 15, 45; at 5, 15.
 */
const TOO_FAST_DEG_PER_FRAME = 3;
/**
 * The turn rate, in degrees a second, from which the phone turns too fast
 * for a tracker that keeps up with `framesPerSecond` frames a second:
 * `TOO_FAST_DEG_PER_FRAME` a frame, and at most `TOO_FAST_DEG_PER_S`. Where
 * the frame rate is not known (null, not a number, or none), the most.
 */
function tooFastFor(framesPerSecond) {
    if (typeof framesPerSecond !== 'number' || !(framesPerSecond > 0) || !Number.isFinite(framesPerSecond))
        return TOO_FAST_DEG_PER_S;
    return Math.min(TOO_FAST_DEG_PER_S, TOO_FAST_DEG_PER_FRAME * framesPerSecond);
}
/**
 * Frame rates are counted over about this long (ms): frames and time each
 * fade by e every `FRAME_RATE_SMOOTHING_MS`, so that the rate, and the turn
 * too fast for it, do not jump from one frame to the next.
 */
const FRAME_RATE_SMOOTHING_MS = 1500;
/** No rate is given until the frames counted cover this long (ms). */
const FRAME_RATE_LEAST_MS = 1000;
/**
 * Frames further apart than this are a pause, not a rate (ms): the page
 * hidden, the camera stopped, a tracker started afresh. The gap is not
 * counted.
 */
const FRAME_RATE_LONGEST_GAP_MS = 1000;
/**
 * How many frames a second something keeps up with lately (the tracker,
 * as a rule): the frames counted over the time they took, both fading
 * over `FRAME_RATE_SMOOTHING_MS`. Frames that come unevenly count as they
 * come: a frame 50 ms after the one before and the next 150 ms after it
 * make 10 a second.
 *
 * ```ts
 * const tracked = new FrameRate();
 * // With each frame tracked, its time (ms):
 * tracked.add(time);
 * const tooFast = (turns.held() ?? 0) >= tooFastFor(tracked.perSecond());
 * ```
 */
class FrameRate {
    constructor() {
        this.last = null;
        /** Frames counted, fading. */
        this.frames = 0;
        /** The time they took (ms), fading alike. */
        this.span = 0;
        /** The time counted, not fading (ms). */
        this.covered = 0;
    }
    /** A frame at `time` (milliseconds; later than the one before). */
    add(time) {
        if (!Number.isFinite(time))
            return;
        const last = this.last;
        if (last !== null && !(time > last))
            return;
        this.last = time;
        if (last === null)
            return;
        const gap = time - last;
        if (gap > FRAME_RATE_LONGEST_GAP_MS)
            return;
        const kept = Math.exp(-gap / FRAME_RATE_SMOOTHING_MS);
        this.frames = this.frames * kept + 1;
        this.span = this.span * kept + gap;
        this.covered += gap;
    }
    /** Frames a second lately; null until the frames counted cover a second. */
    perSecond() {
        return this.covered >= FRAME_RATE_LEAST_MS && this.span > 0 ? (this.frames * 1000) / this.span : null;
    }
    /** Forget every frame. */
    reset() {
        this.last = null;
        this.frames = 0;
        this.span = 0;
        this.covered = 0;
    }
}
/** How long a turn rate must be kept to count, in milliseconds: one reading alone is no reason to speak. */
const TURN_HELD_MS = 200;
/** A reading older than this says nothing of the turn now (ms). */
const TURN_FRESH_MS = 300;
/** Readings are kept this long (ms). */
const TURN_KEPT_MS = 1000;
/** Turns between orientations further apart than this are not rates (ms). */
const TURN_LONGEST_GAP_MS = 500;
/**
 * A turn between orientations is measured over at least this long (ms). A
 * browser's AR can hand over the same pose in two frames running (a camera
 * at 30 frames a second under a screen drawn at 60), and the turn between
 * those two frames, none, says nothing of how fast the phone turns.
 */
const TURN_SPAN_MS = 100;
/**
 * Turn rates as they come, and the rate the phone has kept to lately
 * (`held`).
 *
 * ```ts
 * const turns = new TurnMeter();
 * addEventListener('devicemotion', (e) => {
 *   const r = e.rotationRate;
 *   if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) turns.addRates(performance.now(), r.alpha, r.beta, r.gamma);
 * });
 * const tooFast = (turns.held() ?? 0) >= TOO_FAST_DEG_PER_S;
 * ```
 */
class TurnMeter {
    constructor() {
        this.times = [];
        this.rates = [];
        /** Orientations of the last `TURN_LONGEST_GAP_MS`, and when they were taken. */
        this.turnTimes = [];
        this.turns = [];
    }
    /** A turn rate in degrees a second at `time` (milliseconds, on `performance.now()`'s clock). */
    add(time, degreesPerSecond) {
        if (!Number.isFinite(time) || !Number.isFinite(degreesPerSecond))
            return;
        const n = this.times.length;
        if (n > 0 && time < this.times[n - 1])
            return;
        this.times.push(time);
        this.rates.push(Math.abs(degreesPerSecond));
        while (this.times.length > 0 && this.times[0] < time - TURN_KEPT_MS) {
            this.times.shift();
            this.rates.shift();
        }
    }
    /**
     * A gyroscope's rates about three axes, in degrees a second, as a
     * `devicemotion` event gives them: how fast the phone turns is their
     * magnitude, whatever order the browser names the axes in.
     */
    addRates(time, a, b, c) {
        this.add(time, Math.hypot(a, b, c));
    }
    /**
     * The orientation at `time` (a unit quaternion, `[x, y, z, w]`): the
     * rate is the turn since the latest orientation at least
     * `TURN_SPAN_MS` before it, over the time between.
     */
    addOrientation(time, q) {
        const turn = [q[0], q[1], q[2], q[3]];
        if (!Number.isFinite(time) || !turn.every(Number.isFinite))
            return;
        const n = this.turnTimes.length;
        if (n > 0 && !(time > this.turnTimes[n - 1]))
            return;
        let before = -1;
        for (let i = n - 1; i >= 0; i -= 1) {
            if (time - this.turnTimes[i] >= TURN_SPAN_MS) {
                before = i;
                break;
            }
        }
        if (before >= 0 && time - this.turnTimes[before] <= TURN_LONGEST_GAP_MS) {
            const was = this.turns[before];
            const dot = Math.min(1, Math.abs(was[0] * turn[0] + was[1] * turn[1] + was[2] * turn[2] + was[3] * turn[3]));
            const angle = 2 * Math.acos(dot);
            this.add(time, (angle * 180) / Math.PI / ((time - this.turnTimes[before]) / 1000));
        }
        this.turnTimes.push(time);
        this.turns.push(turn);
        while (this.turnTimes.length > 0 && this.turnTimes[0] < time - TURN_LONGEST_GAP_MS) {
            this.turnTimes.shift();
            this.turns.shift();
        }
    }
    /**
     * The rate the phone has kept to over the last `TURN_HELD_MS`, in degrees a
     * second: the least of the readings in that time and of the one before it.
     * Null where no reading has come for a moment, or the readings do not yet
     * reach that far back.
     */
    held(now = performance.now()) {
        const n = this.times.length;
        if (n === 0 || now - this.times[n - 1] > TURN_FRESH_MS)
            return null;
        let least = Infinity;
        for (let i = n - 1; i >= 0; i -= 1) {
            least = Math.min(least, this.rates[i]);
            if (this.times[i] <= now - TURN_HELD_MS)
                return least;
        }
        return null;
    }
    /** Forget every reading. */
    reset() {
        this.times.length = 0;
        this.rates.length = 0;
        this.turnTimes.length = 0;
        this.turns.length = 0;
    }
}

/**
 * The phone's motion sensors, handed to the engine raw.
 *
 * Nothing is converted here, on purpose: browsers disagree about which axis
 * each gyroscope rate belongs to (WebKit names them in another order than
 * the standard) and about the accelerometer's sign (WebKit's is the
 * opposite), and the engine works both out itself against the picture.
 * The orientation sensor tells the engine which way is up; the
 * accelerometer, how far things are (in metres).
 *
 * iOS grants the sensors only from inside a tap, and asks the person: the
 * first call that needs them (`requestSensorAccess`, which `watchMotion`
 * and `watchOrientation` make) has to come first thing in the handler of the
 * tap that starts the session.
 */
let sensorAccess = null;
/**
 * Ask for the motion and orientation sensors. iOS grants them only from
 * inside a tap and asks the person; elsewhere there is nothing to ask.
 * Resolves to whether the sensors may be used. Once granted it is not asked
 * again; a refusal (a start that was not in a tap, say) is asked about anew
 * with the next call.
 */
function requestSensorAccess() {
    if (!sensorAccess) {
        const asks = [];
        const kinds = [
            typeof window !== 'undefined' ? window.DeviceMotionEvent : undefined,
            typeof window !== 'undefined' ? window.DeviceOrientationEvent : undefined,
        ];
        for (const kind of kinds) {
            if (kind && typeof kind.requestPermission === 'function') {
                asks.push(kind.requestPermission().catch((err) => {
                    console.warn('Motion sensors not available', err);
                    return 'denied';
                }));
            }
        }
        sensorAccess = Promise.all(asks).then((answers) => {
            const granted = answers.every((answer) => answer === 'granted');
            if (!granted)
                sensorAccess = null;
            return granted;
        });
    }
    return sensorAccess;
}
/** How far the screen is turned from the device's natural position, in degrees. */
function screenAngle() {
    if (typeof screen !== 'undefined' && screen.orientation)
        return screen.orientation.angle;
    const legacy = typeof window !== 'undefined' ? window.orientation : undefined;
    return typeof legacy === 'number' ? legacy : 0;
}
/**
 * What a `deviceorientation` event says, in the form the engine takes it
 * (`push_orientation`): the time, the three angles exactly as the browser
 * names them (NaN where it gives none) and the screen's angle. Null when
 * the event has no tilt to report.
 */
function orientationReading(event, now = performance.now()) {
    if (typeof event.beta !== 'number' || typeof event.gamma !== 'number')
        return null;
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
function rotationReading(event, now = performance.now()) {
    const rate = event.rotationRate;
    if (!rate || typeof rate.alpha !== 'number' || typeof rate.beta !== 'number' || typeof rate.gamma !== 'number')
        return null;
    // The event's own time, where it is on the page's clock (some browsers
    // have stamped these events with the time of day instead).
    const t = Math.abs(event.timeStamp - now) < 1000 ? event.timeStamp : now;
    return { t, alpha: rate.alpha, beta: rate.beta, gamma: rate.gamma, angle: screenAngle() };
}
function accelerationReading(event, now = performance.now()) {
    const number = (value) => (typeof value === 'number' ? value : Number.NaN);
    const linear = event.acceleration;
    const whole = event.accelerationIncludingGravity;
    const reading = {
        t: Math.abs(event.timeStamp - now) < 1000 ? event.timeStamp : now,
        x: number(linear?.x),
        y: number(linear?.y),
        z: number(linear?.z),
        gx: number(whole?.x),
        gy: number(whole?.y),
        gz: number(whole?.z),
        angle: screenAngle(),
    };
    const some = [reading.x, reading.y, reading.z, reading.gx, reading.gy, reading.gz].some((value) => !Number.isNaN(value));
    return some ? reading : null;
}
let orientationWatcher = null;
let motionWatcher = null;
/** Has the window's events heard by each watcher (asking for the sensors where it must), once `watch...` has made it. */
let hearOrientation = null;
let hearMotion = null;
/** The orientation watcher, if `watchOrientation` has been called on this page. */
function currentOrientationWatcher() {
    return orientationWatcher;
}
/** The motion watcher, if `watchMotion` has been called on this page. */
function currentMotionWatcher() {
    return motionWatcher;
}
/**
 * Hand the phone's orientation sensor to trackers, which learn from it which
 * way is up. Call this first thing in the handler of the tap that starts
 * things (iOS grants the sensor only from inside a tap), before making a
 * tracker. Every tracker made with `newTracker` afterwards gets the
 * readings, as does anything passed to `feed`.
 */
async function watchOrientation() {
    if (orientationWatcher) {
        // Asked for again after a refusal, and heard again after an end.
        await hearOrientation?.();
        return orientationWatcher;
    }
    const sinks = new Set();
    const listeners = [];
    const watcher = {
        readings: 0,
        feed(sink) {
            sinks.add(sink);
            if (granted)
                window.addEventListener('deviceorientation', heard);
        },
        unfeed(sink) {
            sinks.delete(sink);
            // Nobody left to tell: the events (60 a second) are not listened to.
            if (sinks.size === 0 && listeners.length === 0)
                window.removeEventListener('deviceorientation', heard);
        },
        onEvent(callback) {
            listeners.push(callback);
            if (granted)
                window.addEventListener('deviceorientation', heard);
        },
    };
    let granted = false;
    const heard = (event) => {
        const reading = orientationReading(event);
        let fed = false;
        if (reading) {
            for (const sink of sinks) {
                try {
                    sink.push_orientation(reading.t, reading.alpha, reading.beta, reading.gamma, reading.angle);
                    fed = true;
                }
                catch {
                    sinks.delete(sink); // a tracker that has been freed
                }
            }
            if (fed)
                watcher.readings += 1;
        }
        for (const callback of listeners)
            callback(event, reading, fed);
    };
    hearOrientation = async () => {
        if (typeof window === 'undefined' || !window.DeviceOrientationEvent)
            return;
        if (!granted)
            granted = await requestSensorAccess();
        // (A listener given twice is heard once.)
        if (granted)
            window.addEventListener('deviceorientation', heard);
    };
    orientationWatcher = watcher;
    await hearOrientation();
    return watcher;
}
/**
 * Words for the gyroscope's status in a readout. `waiting` is what the
 * engine's check is waiting for (`tracker.gyro_waiting_for()`), if anything.
 */
function gyroLabel(status, waiting = '') {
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
 * Hand the phone's gyroscope and accelerometer to trackers.
 *
 * The camera alone cannot tell a sideways step past a wall from a turn; the
 * gyroscope can, and it keeps the orientation going when the picture gives
 * nothing to hold on to. The engine does not take it on trust: it first
 * checks the readings against the picture, and says how that stands
 * (`tracker.gyro_status()`). The accelerometer's readings go to trackers
 * that take them (`push_acceleration`): the engine holds them against the
 * picture's account of the phone's motion and, once they agree, puts its
 * world in metres (`tracker.units()`).
 *
 * Call this first thing in the handler of the tap that starts things,
 * before making a tracker. Frames must then be given with their capture
 * time (`trackFrame`), so that the engine knows when each was taken.
 */
async function watchMotion() {
    if (motionWatcher) {
        // Asked for again after a refusal, and heard again after an end.
        await hearMotion?.();
        return motionWatcher;
    }
    const sinks = new Set();
    const listeners = [];
    const arrivals = []; // when the last readings were handed on, on the page's clock
    let firstArrival = null;
    const turns = new TurnMeter();
    const watcher = {
        readings: 0,
        feed(sink) {
            sinks.add(sink);
            if (granted)
                window.addEventListener('devicemotion', heard);
        },
        unfeed(sink) {
            sinks.delete(sink);
            // Nobody left to tell: the events (60 a second) are not listened to.
            if (sinks.size === 0 && listeners.length === 0)
                window.removeEventListener('devicemotion', heard);
        },
        onEvent(callback) {
            listeners.push(callback);
            if (granted)
                window.addEventListener('devicemotion', heard);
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
            while (arrivals.length && arrivals[0] < now - 2000)
                arrivals.shift();
            if (arrivals.length === 0 || firstArrival === null)
                return null;
            let longestGap = now - arrivals[arrivals.length - 1];
            for (let i = 1; i < arrivals.length; i += 1)
                longestGap = Math.max(longestGap, arrivals[i] - arrivals[i - 1]);
            // The readings of the last two seconds over two seconds (over the
            // time since the first, until two seconds have passed). Not over the
            // time since the oldest of them: a page that is busy is handed
            // readings in bunches, and where the oldest came late that would
            // make the rate look higher than it is.
            const span = Math.max(250, Math.min(2000, now - firstArrival));
            return { perSecond: (arrivals.length * 1000) / span, longestGap };
        },
        turning(now = performance.now()) {
            return turns.held(now);
        },
    };
    let granted = false;
    const heard = (event) => {
        // One time and one screen angle for everything the event says.
        const now = performance.now();
        const reading = rotationReading(event, now);
        const acceleration = accelerationReading(event, now);
        if (reading && acceleration)
            acceleration.angle = reading.angle;
        const handed = reading ?? acceleration;
        if (reading)
            turns.addRates(now, reading.alpha, reading.beta, reading.gamma);
        let fed = false;
        if (reading || acceleration) {
            for (const sink of sinks) {
                try {
                    if (reading) {
                        sink.push_rotation_rate(reading.t, reading.alpha, reading.beta, reading.gamma, reading.angle);
                        fed = true;
                    }
                    if (acceleration && typeof sink.push_acceleration === 'function') {
                        const a = acceleration;
                        sink.push_acceleration(a.t, a.x, a.y, a.z, a.gx, a.gy, a.gz, a.angle);
                        fed = true;
                    }
                }
                catch {
                    sinks.delete(sink); // a tracker that has been freed
                }
            }
            if (fed) {
                watcher.readings += 1;
                const at = performance.now();
                if (firstArrival === null)
                    firstArrival = at;
                arrivals.push(at);
                if (arrivals.length > 400)
                    arrivals.shift();
            }
        }
        for (const callback of listeners)
            callback(event, reading, fed, handed ? { t: handed.t, angle: handed.angle } : null);
    };
    hearMotion = async () => {
        if (typeof window === 'undefined' || !window.DeviceMotionEvent)
            return;
        if (!granted)
            granted = await requestSensorAccess();
        // (A listener given twice is heard once.)
        if (granted)
            window.addEventListener('devicemotion', heard);
    };
    motionWatcher = watcher;
    await hearMotion();
    return watcher;
}

/**
 * Making the engine's tracker and handing it frames, the way that has
 * worked on a phone: told the camera's field of view, told how this device's
 * gyroscope was read last time, fed the motion sensors, given each frame with
 * its capture time.
 */
/**
 * Field of view of a phone's main camera along the longer side of the
 * frame, in degrees. Measured on an iPhone: its camera and its gyroscope
 * agree at about 70. It is also the engine's own default.
 */
const DEFAULT_FIELD_OF_VIEW = 70;
/** Where the field of view set for this device is kept in `localStorage`. */
const FIELD_OF_VIEW_KEY = 'quar.fieldOfView';
/**
 * The field of view this device's camera is taken to have. One set with
 * `setCameraFieldOfView` is remembered on this device. Assuming a lens ten
 * degrees too narrow makes the pose several times shakier.
 */
function cameraFieldOfView() {
    try {
        const stored = Number(globalThis.localStorage?.getItem(FIELD_OF_VIEW_KEY));
        if (stored >= 30 && stored <= 120)
            return stored;
    }
    catch {
        // No storage (private browsing, or a worker): the default will do.
    }
    return DEFAULT_FIELD_OF_VIEW;
}
/** Remember another field of view for this device's camera. */
function setCameraFieldOfView(degrees) {
    try {
        globalThis.localStorage?.setItem(FIELD_OF_VIEW_KEY, String(degrees));
    }
    catch (err) {
        console.warn('The field of view could not be saved on this device.', err);
    }
}
/** Where the gyroscope's reading is kept in `localStorage` (the same key as `GYRO_READING_KEY`). */
const GYRO_KEY = 'quar-gyro-reading';
/**
 * How the engine read this device's gyroscope the last time it worked that
 * out (`{ order, delay }`: which axis each rate belongs to, and how many
 * milliseconds after the motion it shows a frame is stamped), or null.
 */
function rememberedGyroReading() {
    try {
        const text = globalThis.localStorage?.getItem(GYRO_KEY);
        const stored = text ? JSON.parse(text) : null;
        const known = stored && (stored.order === 'standard' || stored.order === 'webkit');
        if (known && typeof stored.delay === 'number' && Number.isFinite(stored.delay) && stored.delay >= -20 && stored.delay <= 150) {
            return { order: stored.order, delay: stored.delay };
        }
    }
    catch {
        // No storage, or nothing sensible in it: the engine works it out afresh.
    }
    return null;
}
/** What each tracker was told about the gyroscope when it was made, and what it has said since. */
const gyroReadingsGiven = new WeakMap();
const gyroNotes = new WeakMap();
/** The reading a tracker made by `newTracker` was given to begin with, or null. */
function gyroReadingGiven(tracker) {
    return gyroReadingsGiven.get(tracker) || null;
}
/**
 * Keep up with how a tracker reads the gyroscope, so that the next tracker
 * (on this page or on the next visit) can begin where this one got to. Call
 * it after a frame; `trackFrame` does. Working out how to read the gyroscope
 * takes the engine the first second or so of a session, and until it has, a
 * camera carried past a floor takes its own travel for turning. A reading
 * the engine has dropped again is forgotten here too.
 */
function noteGyroReading(tracker) {
    const note = gyroNotes.get(tracker) || { frames: 0, status: 'none', kept: null };
    gyroNotes.set(tracker, note);
    note.frames += 1;
    if (note.frames % 30 !== 0)
        return;
    const status = tracker.gyro_status();
    try {
        const storage = globalThis.localStorage;
        if (status === 'used') {
            const order = tracker.gyro_axis_order() === 'webkit' ? 'webkit' : 'standard';
            const reading = { order, delay: Math.round(tracker.gyro_delay_ms() * 10) / 10 };
            const changed = !note.kept || note.kept.order !== reading.order || Math.abs(note.kept.delay - reading.delay) >= 1;
            if (changed && Number.isFinite(reading.delay) && storage) {
                storage.setItem(GYRO_KEY, JSON.stringify(reading));
                note.kept = reading;
            }
        }
        else if (note.status === 'used' && storage) {
            storage.removeItem(GYRO_KEY);
            note.kept = null;
        }
    }
    catch {
        // No storage: every session then works the reading out for itself.
    }
    note.status = status;
}
/**
 * A 6DoF tracker for frames of this size, told the field of view of this
 * device's camera (`fieldOfView`, or the one remembered here) and, if the
 * engine has worked it out on this device before, how to read its
 * gyroscope. Where the page watches the motion sensors (`watchMotion`,
 * `watchOrientation`), the new tracker is fed their readings.
 */
function newTracker(engine, width, height, fieldOfView) {
    const tracker = new engine.Tracker6DoFHandle(width, height);
    tracker.set_field_of_view(fieldOfView ?? cameraFieldOfView());
    const reading = rememberedGyroReading();
    if (reading && typeof tracker.set_gyro_reading === 'function' && tracker.set_gyro_reading(reading.order, reading.delay)) {
        gyroReadingsGiven.set(tracker, reading);
    }
    const motion = currentMotionWatcher();
    if (motion)
        motion.feed(tracker);
    const orientation = currentOrientationWatcher();
    if (orientation)
        orientation.feed(tracker);
    return tracker;
}
/** Stop feeding a tracker the sensors' readings (before it is freed). */
function unfeedTracker(tracker) {
    currentMotionWatcher()?.unfeed(tracker);
    currentOrientationWatcher()?.unfeed(tracker);
}
/**
 * Give a tracker a frame together with the time it was captured, and return
 * the pose. Use this instead of `tracker.process_frame`: without the time
 * the engine cannot use the gyroscope.
 */
function trackFrame(tracker, frame, at, metadata) {
    const pose = tracker.process_frame_at(frame.data, frame.width, frame.height, frameTime(at, metadata));
    noteGyroReading(tracker);
    return pose;
}
/**
 * Focal length, in pixels of the processed frame, for a field of view (the
 * one this device's camera is taken to have, unless given).
 */
function engineFocal(frameWidth, frameHeight, fieldOfView = cameraFieldOfView()) {
    const halfAngle = (fieldOfView * Math.PI) / 360;
    return Math.max(frameWidth, frameHeight) / 2 / Math.tan(halfAngle);
}

/**
 * The engine back end: the camera through `getUserMedia`, the picture
 * behind a transparent canvas, and the Rust engine working out where the
 * phone is.
 *
 * This is the path the site's demos proved on an iPhone, moved here
 * unchanged in what it does: frames at the camera's own aspect ratio with
 * their capture time, read through a canvas or through WebGL (whichever is
 * faster on the phone), the gyroscope and the orientation sensor handed over
 * raw, the gyroscope's reading remembered between visits, the field of view
 * kept per device, and what is placed kept on the engine's anchors. What is
 * new is that everything comes out in the session's world, levelled by the
 * engine's own idea of up. Where the page reads the camera's picture, it is
 * read from the same camera frame as the tracker's, at a size of its own.
 *
 * The tracker runs in a worker where the page gives a worker script for it
 * (`engineWorker`) and the browser is one of Chromium's (`engineThread`
 * 'auto'). On a slow Android phone the engine took most of every frame on
 * the page's main thread, and the browser then handed the page next to no
 * sensor readings. The page hands the worker the camera's own frames, unread,
 * with their capture time, and the worker reads them (`TrackerWorker`,
 * `videoframe.ts`); where the browser cannot hand a frame over, or the worker
 * cannot read it, the page reads the frames itself as it does without a
 * worker and hands over the pixels.
 */
/** Followed points from which tracking counts as sure, and as going on at all. */
const SURE_POINTS = 40;
const SOME_POINTS = 8;
/** The longer side of the camera's pictures, unless the page says. */
const PICTURE_SIZE$1 = 960;
/** Pictures are read while the page has asked for one within this long (milliseconds). */
const PICTURE_INTEREST_MS = 1500;
/** While which way up the camera's frames come is not told: a small picture of the page's to tell it by at most this often, and this many before the page reads the frames itself. */
const THUMBNAIL_EVERY_MS = 500;
const MOST_THUMBNAILS = 20;
/**
 * How long the picture drawn behind the scene waits for the tracker's answer
 * before the newest camera frame is shown as it is (a worker held up).
 */
const BACKDROP_PATIENCE_MS = 400;
/**
 * A camera that has given no frame for this long, while the page has drawn
 * this many (so that it is not the page that was held up), shows nothing to
 * track: the tracking is lost until it does.
 */
const SILENT_MS = 2000;
const SILENT_DRAWS = 20;
/** The engine's surfaces, in the session's world. */
function surfacesInWorld(surfaces, levelling) {
    return surfaces.map((surface) => {
        const outline = [];
        for (let i = 0; i + 2 < surface.outline.length; i += 3) {
            outline.push(...levelling.fromEngine([surface.outline[i], surface.outline[i + 1], surface.outline[i + 2]]));
        }
        return {
            id: surface.id,
            upright: surface.upright,
            floor: surface.floor,
            centre: levelling.fromEngine(surface.centre),
            normal: levelling.fromEngine(surface.normal),
            outline,
            area: surface.area,
            changed: surface.changed,
            label: null,
        };
    });
}
/** What the engine's line of sight landed on, in the session's world. */
function landingInWorld(landing, levelling) {
    return {
        position: levelling.fromEngine(landing.position),
        normal: levelling.fromEngine(landing.normal),
        upright: landing.upright,
        distance: landing.distance,
        kind: landing.kind,
        surface: landing.surface ?? null,
        points: typeof landing.points === 'number' ? landing.points : null,
    };
}
/** Whether this browser is one of Chromium's (Chrome, Samsung Internet, Edge, ...): the only ones that say so through `userAgentData`. */
function chromium() {
    return typeof navigator !== 'undefined' && 'userAgentData' in navigator;
}
/** A number the engine gives NaN for where it has none, as null. */
function finiteOrNull(value) {
    return Number.isFinite(value) ? value : null;
}
/** What the worker said after a frame, as the page's own tracker would have said it. */
function remoteOutcome(result) {
    return {
        pose: result.pose,
        up: result.upSource !== 'assumed' ? result.up : null,
        points: result.points,
        units: result.metres.units,
        rescaled: result.metres.applied,
    };
}
async function loadEngine(source) {
    if (!source)
        throw new ARSessionError('This page has no tracking engine to run.');
    if (typeof source !== 'function')
        return source;
    try {
        return await source();
    }
    catch (err) {
        // A loader's own message, where it wrote one for people, is kept.
        if (err instanceof ARSessionError)
            throw err;
        throw new ARSessionError('The tracking engine did not load. Check the connection and reload the page.', err);
    }
}
/** Frames, engine time and picture-reading time, averaged over half a second. */
class Meter {
    constructor() {
        this.fps = 0;
        this.ms = 0;
        this.grab = 0;
        this.camera = null;
        this.frames = 0;
        this.total = 0;
        this.grabbing = 0;
        this.presented = null;
        this.since = performance.now();
    }
    tick(processMs, grabMs, metadata) {
        this.frames += 1;
        this.total += processMs;
        this.grabbing += grabMs;
        const count = metadata ? metadata.presentedFrames : undefined;
        if (typeof count === 'number' && this.presented === null)
            this.presented = count;
        const now = performance.now();
        const elapsed = now - this.since;
        if (elapsed < 500)
            return;
        this.fps = (this.frames * 1000) / elapsed;
        this.ms = this.total / this.frames;
        this.grab = this.grabbing / this.frames;
        this.camera = typeof count === 'number' && this.presented !== null ? ((count - this.presented) * 1000) / elapsed : null;
        this.frames = 0;
        this.total = 0;
        this.grabbing = 0;
        this.presented = typeof count === 'number' ? count : null;
        this.since = now;
    }
}
class EngineBackend {
    constructor(options, host) {
        this.options = options;
        this.host = host;
        this.name = 'engine';
        this.tracking = 'starting';
        this.engine = null;
        /** The tracker's worker, where the tracker runs in one; null where it runs on the page. */
        this.remote = null;
        /**
         * How the worker is given camera frames: as the camera's own, read there
         * ('camera'), or as pixels the page reads ('pixels'). The first where the
         * browser can hand frames over, until the worker cannot read them.
         */
        this.frameSource = 'pixels';
        /** Small pictures of the video, to tell which way up the camera's frames come. */
        this.thumbnails = null;
        this.thumbnailAt = -Infinity;
        this.thumbnailsTaken = 0;
        this.lastUnread = '';
        /** A tracker has been made for the present frames (on the page or in the worker). */
        this.made = false;
        /** The field of view the tracker was given. */
        this.fieldOfView = 70;
        this.video = null;
        /** The camera's picture drawn in step with the scene (`backdrop`: 'frame'); null where the video shows. */
        this.backdrop = null;
        /** The turn between one pose and the next, where the gyroscope's readings do not come. */
        this.turns = new TurnMeter();
        /** When the last camera frame came (`performance.now()`). */
        this.frameCameAt = -Infinity;
        this.stream = null;
        this.grabber = null;
        /** For the camera's pictures, where the page reads them. */
        this.pictureGrabber = null;
        /** The picture of the last camera frame tracked, until a frame is drawn with it. */
        this.picture = null;
        /** The picture of the frame being drawn, if a new one came with it. */
        this.pictureNow = null;
        /** When the video's latest frame was taken, until the next frame drawn; then that frame's, for modules (`cameraFrame`). */
        this.videoAt = null;
        /** When the page last asked for the camera's picture: pictures are read while it does. */
        this.pictureAsked = -Infinity;
        this.videoNow = null;
        this.lastVideoAt = -Infinity;
        /** The tracker, where it runs on the page. */
        this.tracker = null;
        this.motion = null;
        this.orientation = null;
        this.levelling = new Levelling();
        this.stopFrames = null;
        this.stopResize = null;
        this.stopWatching = null;
        this.stopSizing = null;
        /** The stage as the scene was last fitted to it. */
        this.stageSize = { width: 0, height: 0 };
        /** The stage may have another size since: looked at before the next frame is drawn. */
        this.stageChanged = false;
        /** Frames drawn since the camera last gave one. */
        this.drawnSinceCamera = 0;
        this.fitToStage = () => this.fit();
        this.anchors = new EngineAnchors(this.levelling);
        this.surfacesCache = [];
        this.surfacesAt = -1;
        /** Frames tracked by this tracker. */
        this.frames = 0;
        this.posed = false;
        /** A camera frame has been tracked since the last frame drawn. */
        this.fresh = false;
        this.points = 0;
        /** The tracker has put its world in metres. */
        this.metric = false;
        /** How many times larger the tracker's world is to be made before its next frame (by the height); 0 for no change. */
        this.toResize = 0;
        /** How many times larger it was made before the frame being tracked, to be told with that frame; 0 for none. */
        this.resized = 0;
        /** The world has been sized by the height: in the frame in which it was made larger or smaller, or found as large as the height says. */
        this.sizedByHeight = false;
        this.meter = new Meter();
        /**
         * The frames the tracker has kept up with lately, each counted at its
         * own time (as the tracker was given it): how far the phone may turn
         * between two of them before it turns too fast (`trackingRate`).
         */
        this.tracked = new FrameRate();
        this.sizing = new HeightSizing(options.phoneHeight);
        this.can = {
            surfaces: true,
            anchors: true,
            light: false,
            cameraPicture: Boolean(options.cameraPicture),
            overlay: true,
            worldSpace: false,
            photo: true,
            video: canRecord(),
            meshes: false,
            roomSetup: false,
            keep: false,
        };
    }
    /** 'metres' once the tracker has measured distances with the accelerometer. */
    get units() {
        return this.metric ? 'metres' : 'assumed';
    }
    /** Metres once measured; before that the floor and the height the page gave, once they have sized the world; else the engine's own units. */
    get scaleFrom() {
        if (this.metric)
            return 'metres';
        return this.sizedByHeight ? 'height' : 'scene';
    }
    /**
     * A new height. Where the world has been sized by the height before, it is
     * sized again with the next frame in which a floor is found (by the change,
     * where it is the same floor).
     */
    setPhoneHeight(metres) {
        this.sizing.height = metres;
    }
    get levelled() {
        if (this.tracker)
            return this.tracker.up_source() !== 'assumed';
        return Boolean(this.made && this.remote && this.remote.upSource !== 'assumed');
    }
    get ready() {
        return this.made;
    }
    /** Whether the tracker is to run in a worker (see `engineThread`). */
    wantsWorker() {
        const thread = this.options.engineThread ?? 'auto';
        if (thread === 'page' || !this.options.engineWorker || typeof Worker === 'undefined')
            return false;
        return thread === 'worker' || chromium();
    }
    async start() {
        // The sensors first, while the tap that started this still counts:
        // iOS grants them only from inside one.
        // (Both at once: they ask for one permission between them.)
        [this.motion, this.orientation] = await Promise.all([watchMotion(), watchOrientation()]);
        const { video, stream } = this.wantsWorker() ? await this.startWithWorker() : await this.startOnPage();
        this.video = video;
        this.stream = stream;
        this.options.stage.prepend(video);
        // The picture drawn by the page, in step with the scene (see
        // backdrop.ts), just above the video, which shows wherever it cannot be.
        if ((this.options.backdrop ?? 'frame') === 'frame') {
            const backdrop = new CameraBackdrop();
            if (backdrop.works) {
                video.after(backdrop.canvas);
                this.backdrop = backdrop;
            }
            else {
                backdrop.dispose();
            }
        }
        this.makeTracker();
        // A phone turned between portrait and landscape gives frames of
        // another shape: a new tracker, and a new world.
        this.stopResize = onVideoResize(video, () => {
            this.makeTracker();
            this.host.reset();
        });
        this.stopWatching = watchCamera(video, stream, (err) => this.host.error(err));
        window.addEventListener('resize', this.fitToStage);
        this.stopSizing = watchStage(this.options.stage, () => {
            this.stageChanged = true;
        });
        this.frameCameAt = performance.now();
        this.stopFrames = onVideoFrame(video, (at, metadata) => this.track(at, metadata), (err) => this.host.error(err));
    }
    /** The engine on the page, then the camera. */
    async startOnPage() {
        this.engine = await loadEngine(this.options.engine);
        return startCamera(this.cameraAsked());
    }
    /** The picture asked of the camera: `cameraSize` along the longer side, at 16:9, where the page gives one. */
    cameraAsked() {
        const size = this.options.cameraSize;
        if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0)
            return {};
        return { width: Math.round(size), height: Math.round((size * 9) / 16) };
    }
    /**
     * The worker, which loads its own engine while the camera starts. If the
     * worker cannot run the tracker, the page does.
     */
    async startWithWorker() {
        const script = this.options.engineWorker;
        const starting = TrackerWorker.start(script).catch((err) => {
            console.warn('[QUAR] The tracker could not run in a worker; it runs on the page.', err);
            return null;
        });
        let camera;
        try {
            camera = await startCamera(this.cameraAsked());
        }
        catch (err) {
            void starting.then((remote) => remote?.terminate());
            throw err;
        }
        const remote = await starting;
        if (remote) {
            remote.onError = (err) => this.host.error(err);
            remote.onUnread = (unread) => this.unread(unread);
            this.remote = remote;
            this.frameSource = typeof VideoFrame === 'function' ? 'camera' : 'pixels';
            return camera;
        }
        try {
            this.engine = await loadEngine(this.options.engine);
        }
        catch (err) {
            stopCamera(camera.stream);
            throw err;
        }
        return camera;
    }
    async end() {
        this.stopFrames?.();
        this.stopFrames = null;
        this.stopResize?.();
        this.stopResize = null;
        this.stopWatching?.();
        this.stopWatching = null;
        window.removeEventListener('resize', this.fitToStage);
        this.stopSizing?.();
        this.stopSizing = null;
        stopCamera(this.stream);
        this.stream = null;
        this.backdrop?.dispose();
        this.backdrop = null;
        this.video?.remove();
        this.video = null;
        this.dropTracker();
        if (this.remote) {
            this.motion?.unfeed(this.remote);
            this.orientation?.unfeed(this.remote);
            this.remote.terminate();
            this.remote = null;
        }
        this.grabber?.free();
        this.grabber = null;
        this.pictureGrabber?.free();
        this.pictureGrabber = null;
        this.thumbnails = null;
        this.turns.reset();
        this.tracking = 'starting';
    }
    update() {
        const { backdrop, video } = this;
        if (this.stageChanged) {
            // Before the frame is drawn, not after: a canvas given a size is blank.
            this.stageChanged = false;
            const { width, height } = this.options.stage.getBoundingClientRect();
            if (width !== this.stageSize.width || height !== this.stageSize.height)
                this.fit();
        }
        this.drawnSinceCamera += 1;
        if (this.posed && this.drawnSinceCamera > SILENT_DRAWS && performance.now() - this.frameCameAt > SILENT_MS)
            this.tracking = 'lost';
        if (backdrop && video) {
            // A tracker that has not answered for a while (a worker held up)
            // leaves the newest camera frame shown as it is, rather than a picture
            // that stands still.
            const waited = performance.now() - backdrop.shownAt;
            if (waited > BACKDROP_PATIENCE_MS && waited < Infinity && this.frameCameAt > backdrop.shownAt)
                backdrop.showNow(video);
            // The frame whose pose the scene is about to be drawn from.
            backdrop.draw();
        }
        const fresh = this.fresh;
        this.fresh = false;
        this.pictureNow = this.picture;
        this.picture = null;
        this.videoNow = this.videoAt;
        this.videoAt = null;
        return fresh;
    }
    afterFrame() {
        this.pictureNow = null;
        this.videoNow = null;
    }
    /**
     * The video as it is now, seen through the lens the tracker assumes, from
     * where the camera is drawn from: what is found in it and put in the world
     * from there lines up with the picture. On the page that is the frame just
     * tracked, drawn behind the scene; with the tracker in a worker the
     * picture drawn may be a frame or two older.
     */
    cameraFrame() {
        const { video, videoNow } = this;
        if (videoNow === null || !video || !this.made)
            return null;
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (!width || !height)
            return null;
        const camera = this.options.poseTarget ?? this.options.camera;
        const focal = engineFocal(width, height, this.fieldOfView);
        return {
            image: video,
            width,
            height,
            fx: focal,
            fy: focal,
            cx: width / 2,
            cy: height / 2,
            position: [camera.position.x, camera.position.y, camera.position.z],
            rotation: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w],
            time: videoNow,
        };
    }
    cameraPicture() {
        this.pictureAsked = performance.now();
        return this.pictureNow;
    }
    /** A new tracker for frames of the video's present size: a new world. */
    makeTracker() {
        const { video, engine, remote } = this;
        if (!video || (!engine && !remote))
            return;
        this.dropTracker();
        this.grabber?.free();
        this.grabber = new FrameGrabber(video, this.options.processingSize ?? 640);
        this.pictureGrabber?.free();
        this.pictureGrabber = this.options.cameraPicture ? new FrameGrabber(video, this.options.pictureSize ?? PICTURE_SIZE$1) : null;
        if (remote) {
            this.fieldOfView = this.options.fieldOfView ?? cameraFieldOfView();
            remote.begin(this.grabber.width, this.grabber.height, this.fieldOfView, rememberedGyroReading());
            // Which way up the camera's frames come is told afresh for frames of a new shape.
            this.thumbnails = null;
            this.thumbnailAt = -Infinity;
            this.thumbnailsTaken = 0;
            if (this.frameSource === 'camera') {
                try {
                    this.thumbnails = new Thumbnails(video);
                }
                catch (err) {
                    this.readOnPage('The page cannot draw the video small.', err);
                }
            }
            // The sensors' readings go to the worker as they come (fed once: the
            // same worker serves every tracker).
            this.motion?.feed(remote);
            this.orientation?.feed(remote);
            this.anchors.use(remote);
        }
        else if (engine) {
            this.tracker = newTracker(engine, this.grabber.width, this.grabber.height, this.options.fieldOfView);
            this.fieldOfView = this.tracker.get_field_of_view();
            this.anchors.use(this.tracker);
        }
        this.made = true;
        this.levelling.reset();
        const camera = this.options.poseTarget ?? this.options.camera;
        camera.position.set(0, 0, 0);
        camera.quaternion.identity();
        this.fit();
    }
    dropTracker() {
        this.made = false;
        this.anchors.use(null);
        this.surfacesCache = [];
        this.surfacesAt = -1;
        this.frames = 0;
        this.posed = false;
        this.fresh = false;
        this.picture = null;
        this.pictureNow = null;
        this.points = 0;
        this.metric = false;
        this.sizing.reset();
        this.toResize = 0;
        this.resized = 0;
        this.sizedByHeight = false;
        this.turns.reset();
        this.tracked.reset();
        this.tracking = 'starting';
        if (this.tracker) {
            unfeedTracker(this.tracker);
            this.tracker.free?.();
            this.tracker = null;
        }
    }
    /** Make the camera see what the stage shows of the picture. */
    fit() {
        const { grabber } = this;
        if (!grabber || !this.made)
            return;
        const { renderer, camera, stage } = this.options;
        const { width, height } = stage.getBoundingClientRect();
        if (width <= 0 || height <= 0)
            return;
        this.stageSize = { width, height };
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.fov = coverFieldOfViewY(grabber.width, grabber.height, width, height, this.fieldOfView);
        camera.updateProjectionMatrix();
    }
    compose(canvas, longest) {
        const { video, backdrop } = this;
        const drawn = this.options.renderer.domElement;
        if (!video || !video.videoWidth || !video.videoHeight || !drawn.width || !drawn.height)
            return false;
        const size = pictureSizeFor(drawn.width, drawn.height, longest);
        if (canvas.width !== size.width || canvas.height !== size.height) {
            canvas.width = size.width;
            canvas.height = size.height;
        }
        const context = canvas.getContext('2d');
        if (!context)
            return false;
        // The camera's picture covers the view, centred, as the stage shows it
        // (the frame drawn behind the scene, where the page draws it); the
        // scene, just drawn, goes over it.
        const frame = backdrop && backdrop.drawn ? backdrop.canvas : null;
        const width = frame ? frame.width : video.videoWidth;
        const height = frame ? frame.height : video.videoHeight;
        const rect = coverRect(width, height, size.width, size.height);
        context.drawImage(frame ?? video, rect.x, rect.y, rect.w, rect.h);
        context.drawImage(drawn, 0, 0, size.width, size.height);
        return true;
    }
    /**
     * The camera's picture of the frame in hand, at its own size, where the
     * page reads pictures, and only while it asks for them: a page that wants
     * them only from the browser's AR (the hands module, which on the engine
     * looks at the video itself) costs nothing here. On a Galaxy A51 a read
     * took about 41 ms.
     */
    readPicture() {
        const pictures = this.pictureGrabber;
        if (!pictures || performance.now() - this.pictureAsked > PICTURE_INTEREST_MS)
            return null;
        const reading = performance.now();
        const image = pictures.grab();
        return { image, readMs: performance.now() - reading };
    }
    /** One camera frame: to the tracker, and the pose and what is held into the world. */
    track(at, metadata) {
        const { grabber, tracker, remote } = this;
        this.frameCameAt = performance.now();
        this.drawnSinceCamera = 0;
        if (!grabber || !this.made)
            return;
        // Every camera frame, tracked or not, for modules that look at the video.
        this.videoAt = Math.max(frameTime(at, metadata), this.lastVideoAt + 1);
        this.lastVideoAt = this.videoAt;
        if (remote) {
            // One frame at a time: one that comes while the worker is busy is let
            // go, as one that comes while the page is busy is.
            if (remote.busy)
                return;
            if (this.frameSource === 'camera' && this.handOver(remote, at, metadata))
                return;
            const grabStart = performance.now();
            const taken = this.keepFrame();
            const frame = grabber.grab();
            const grabMs = performance.now() - grabStart;
            // The picture of the same camera frame, read now and given the frame's
            // pose when that comes back (where the last frame had one: without a
            // pose a picture is no use).
            const picture = this.posed ? this.readPicture() : null;
            this.resize();
            const time = frameTime(at, metadata);
            remote.track(frame, time, (result) => {
                this.meter.tick(result.engineMs, grabMs, metadata);
                this.tracked.add(time);
                noteGyroReading(remote.gyro);
                this.apply(remoteOutcome(result), () => picture);
                this.backdrop?.show(taken);
            });
            return;
        }
        if (!tracker)
            return;
        const grabStart = performance.now();
        // The picture drawn behind the scene is this same frame (see backdrop.ts).
        const taken = this.keepFrame();
        const frame = grabber.grab();
        const began = performance.now();
        this.resize();
        const pose = trackFrame(tracker, frame, at, metadata);
        this.meter.tick(performance.now() - began, began - grabStart, metadata);
        this.tracked.add(frameTime(at, metadata));
        const up = tracker.up_source() !== 'assumed' ? tracker.get_up() : null;
        const outcome = {
            pose: pose ?? null,
            up,
            points: tracker.tracked_points(),
            units: tracker.units(),
            rescaled: tracker.frame_report().metres_applied,
        };
        // The picture is read only once there is a pose to give it.
        this.apply(outcome, () => this.readPicture());
        this.backdrop?.show(taken);
    }
    /**
     * Make the tracker's world as large as the phone's height says, just
     * before the frame about to be tracked (decided after the frame before:
     * see `sizeByHeight`), so that everything the page sees changes with
     * that frame, which says so (`resized`). In the worker the message goes
     * ahead of the frame, and is done before it.
     */
    resize() {
        const factor = this.toResize;
        if (!(factor > 0))
            return;
        this.toResize = 0;
        if (this.tracker)
            this.tracker.set_scale(this.tracker.get_scale() * factor);
        else if (this.remote)
            this.remote.rescale(factor);
        else
            return;
        this.resized = this.resized > 0 ? this.resized * factor : factor;
    }
    /**
     * After a frame: whether the floor found, and the height the page gave,
     * want the world larger or smaller (see `HeightSizing`). Not once the
     * world is in metres, nor before the world is levelled (the engine tells a
     * floor from a wall by up), nor while a change waits for its frame.
     */
    sizeByHeight() {
        if (this.metric || this.toResize > 0 || this.sizing.height === null || !this.levelled)
            return;
        const factor = this.sizing.update(floorSeen(this.surfaces(), this.up()));
        if (factor > 0)
            this.toResize = factor;
        else if (this.sizing.sized)
            this.sizedByHeight = true;
    }
    /** Keep the video's present frame for drawing behind the scene; its number for \`show\`, or 0. */
    keepFrame() {
        const { backdrop, video } = this;
        return backdrop && video ? backdrop.take(video) : 0;
    }
    /**
     * Hand the camera's own frame to the worker, unread. False where the page
     * has to read this frame itself after all.
     */
    handOver(remote, at, metadata) {
        const { video, grabber } = this;
        if (!video || !grabber)
            return false;
        const began = performance.now();
        let thumbnail = null;
        if (!remote.turnKnown) {
            // Which way up the frames come is told by a small picture of the same
            // frame as the page shows it; until it is told, the tracker waits.
            if (began - this.thumbnailAt < THUMBNAIL_EVERY_MS) {
                // Not for the tracker: nothing waits for a pose, so it is shown as it comes.
                this.backdrop?.showNow(video);
                return true;
            }
            if (!this.thumbnails || this.thumbnailsTaken >= MOST_THUMBNAILS) {
                return this.readOnPage(`Which way up the camera's frames come could not be told (${this.lastUnread || 'no answer'}).`);
            }
            thumbnail = this.thumbnails.take();
            this.thumbnailAt = began;
            this.thumbnailsTaken += 1;
        }
        let frame;
        const taken = this.keepFrame();
        try {
            frame = new VideoFrame(video);
        }
        catch (err) {
            return this.readOnPage('The video\'s frame could not be taken.', err);
        }
        const handMs = performance.now() - began;
        // The picture of the same camera frame, read now and given the frame's
        // pose when that comes back (where the last frame had one).
        const picture = this.posed ? this.readPicture() : null;
        try {
            this.resize();
            const time = frameTime(at, metadata);
            remote.trackVideoFrame(frame, grabber.width, grabber.height, time, thumbnail, (result) => {
                this.meter.tick(result.engineMs, handMs + result.readMs, metadata);
                this.tracked.add(time);
                noteGyroReading(remote.gyro);
                this.apply(remoteOutcome(result), () => picture);
                this.backdrop?.show(taken);
            });
        }
        catch (err) {
            return this.readOnPage('The camera\'s frame could not be handed to the worker.', err);
        }
        return true;
    }
    /** The worker could not give a camera frame to the tracker. */
    unread(unread) {
        this.lastUnread = unread.message;
        if (unread.reason === 'format')
            this.readOnPage(unread.message);
    }
    /** From now on the page reads the camera's frames for the worker. */
    readOnPage(why, err) {
        console.warn(`[QUAR] ${why} The page reads the camera's frames for the tracker from now on.`, err ?? '');
        this.frameSource = 'pixels';
        this.thumbnails = null;
        return false;
    }
    /** What the tracker said after a frame, into the world. */
    apply(outcome, picture) {
        this.frames += 1;
        // Level the world by the engine's latest idea of up, once it has one
        // from the orientation sensor (or was told).
        if (outcome.up)
            this.levelling.levelBy(flipYZ(outcome.up));
        const pose = outcome.pose;
        if (pose) {
            // In the engine's own world, which levelling does not turn.
            this.turns.addOrientation(performance.now(), pose.rotation);
            const camera = this.options.poseTarget ?? this.options.camera;
            const p = this.levelling.fromEngine(pose.translation);
            const q = this.levelling.fromEngineQuat(pose.rotation);
            camera.position.set(p[0], p[1], p[2]);
            camera.quaternion.set(q[0], q[1], q[2], q[3]);
            this.posed = true;
            // The picture of the same camera frame, with the pose just found.
            const read = picture();
            if (read) {
                const { image } = read;
                const focal = engineFocal(image.width, image.height, this.fieldOfView);
                this.picture = {
                    // The same bytes, as the engine's detectors take them.
                    data: new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
                    width: image.width,
                    height: image.height,
                    fx: focal,
                    fy: focal,
                    cx: image.width / 2,
                    cy: image.height / 2,
                    position: p,
                    rotation: q,
                    orientationKnown: true,
                    readMs: read.readMs,
                };
            }
        }
        this.fresh = true;
        this.anchors.update();
        this.metric = outcome.units === 'metres';
        // The world was made larger or smaller with this frame: sized by the
        // phone's height just before it, put in metres, or (the part of the map
        // the camera stands on) measured again. What is held on it has been
        // carried along; the page hears of it to carry anything else it keeps
        // in the world's units.
        const resized = this.resized;
        this.resized = 0;
        if (resized > 0)
            this.sizedByHeight = true;
        const factor = resized > 0 && outcome.rescaled > 0 ? resized * outcome.rescaled : resized > 0 ? resized : outcome.rescaled;
        if (factor > 0)
            this.host.rescaled(factor);
        // Whether the next frame is to make it larger or smaller, by the height.
        this.sizeByHeight();
        this.points = outcome.points;
        if (!this.posed)
            this.tracking = 'starting';
        else if (this.points >= SURE_POINTS)
            this.tracking = 'tracking';
        else if (this.points >= SOME_POINTS)
            this.tracking = 'limited';
        else
            this.tracking = 'lost';
    }
    /**
     * By the gyroscope where its readings come; otherwise by the turn
     * between poses, which stop changing once the picture is lost, so a
     * swing is seen only while the tracker still follows it.
     */
    turnRate(now) {
        return this.motion?.turning(now) ?? this.turns.held(now);
    }
    /** The frames tracked a second lately, on the page or in the worker. */
    trackingRate() {
        return this.tracked.perSecond();
    }
    /** On a phone the person aims with the middle of the screen. */
    aim() {
        return this.hitTest(0.5, 0.5);
    }
    pointer() {
        return null;
    }
    pointers() {
        return [];
    }
    hitTest(x, y) {
        const { grabber, tracker, remote } = this;
        if (!grabber || !this.made || !this.posed)
            return null;
        // From a point of the stage to a pixel of the frames the tracker is
        // given: the picture covers the stage, centred.
        const { width, height } = this.stageSize;
        if (width <= 0 || height <= 0)
            return null;
        const rect = coverRect(grabber.width, grabber.height, width, height);
        const px = (x * width - rect.x) / rect.scale;
        const py = (y * height - rect.y) / rect.scale;
        const landing = tracker ? tracker.hit_test(px, py) : remote ? remote.landing(px, py) : null;
        return landing ? landingInWorld(landing, this.levelling) : null;
    }
    surfaces() {
        const { tracker, remote } = this;
        if (!this.made)
            return [];
        // The engine looks for surfaces a few times a second; once per tracked
        // frame is as often as they can change.
        if (this.surfacesAt !== this.frames) {
            const found = tracker ? tracker.surfaces() : remote ? remote.surfaces : [];
            this.surfacesCache = surfacesInWorld(found, this.levelling);
            this.surfacesAt = this.frames;
        }
        return this.surfacesCache;
    }
    up() {
        if (this.tracker)
            return this.levelling.fromEngine(this.tracker.get_up());
        if (this.remote && this.made)
            return this.levelling.fromEngine(this.remote.up);
        return [0, 1, 0];
    }
    hold(object) {
        return this.anchors.hold(object);
    }
    release(object) {
        this.anchors.release(object);
    }
    releaseAll() {
        this.anchors.releaseAll();
    }
    holds(object) {
        return this.anchors.holds(object);
    }
    heldObjects() {
        return this.anchors.objects();
    }
    located(object) {
        return this.anchors.located(object);
    }
    light() {
        return null;
    }
    details() {
        const { tracker, remote } = this;
        if (!this.made || (!tracker && !remote))
            return null;
        return {
            points: this.points,
            engineMs: this.meter.ms,
            grabMs: this.meter.grab,
            frameWay: remote && this.frameSource === 'camera' ? 'worker' : this.grabber ? this.grabber.way : 'canvas',
            fps: this.meter.fps,
            cameraFps: this.meter.camera,
            gyro: this.motion ? this.motion.label(tracker ?? remote?.gyro) : 'None',
            sensorRate: this.motion ? this.motion.rate() : null,
            up: tracker ? tracker.up_source() : remote ? remote.upSource : 'assumed',
            mapPoints: tracker ? tracker.map_point_count() : remote ? remote.mapPoints : 0,
            scale: tracker ? tracker.get_scale() : remote ? remote.scale : 1.5,
            units: this.units,
            metresWaitingFor: tracker ? tracker.metres_waiting_for() : remote ? remote.metres.waiting : '',
            metresProgress: tracker ? tracker.metres_progress() : remote ? remote.metres.progress : 0,
            metresMeasuredAgain: tracker ? tracker.metres_measured_again() : remote ? remote.metres.again : 0,
            metresPerUnit: finiteOrNull(tracker ? tracker.metres_per_unit() : remote ? remote.metres.perUnit : NaN),
            thread: remote ? 'worker' : 'page',
            frameSize: this.grabber ? { width: this.grabber.width, height: this.grabber.height } : null,
            videoSize: this.video && this.video.videoWidth ? { width: this.video.videoWidth, height: this.video.videoHeight } : null,
            backdrop: this.backdrop && this.backdrop.works ? 'frame' : 'video',
            tracker,
        };
    }
}

/**
 * Which kind of layer Three.js draws the scene through on the browser's AR.
 *
 * Three.js takes a WebXR projection layer wherever the browser offers layers
 * (release 160, which the site hosted until 2026-12-14: where the session's
 * render state has `layers`; releases 184, which A-Frame 1.8 bundles, and
 * 187, which the site hosts: where `XRWebGLBinding` can make one), and the
 * older single layer (`XRWebGLLayer`) elsewhere. The
 * session gives it the older layer unless the page asks for projection
 * layers (`projectionLayers`).
 *
 * - The older layer is the one every browser's AR has offered from the
 *   start, the one Chrome's camera access was made for (its own example
 *   takes it), and the one the site's tests draw through (IWER, the emulated
 *   phone, offers no layers).
 * - With a projection layer, camera access crashed the page in Chrome 147
 *   and 148 (three.js issue 33404, put down by Chrome's developers to the
 *   projection layer), and Chrome 149 reworked it.
 * - On 2026-12-14 an Android phone (a Galaxy A51, with Chrome 159 the day
 *   before) showed a black camera picture in every demo on the browser's
 *   AR: first in those that asked for camera access, and once they no longer
 *   did, in all of them, while the demos on the engine showed the camera.
 *   The pages without camera access started their sessions as they had the
 *   day before, when the camera showed. The older layer was made the rule
 *   then, and the view stayed black; so did the immersive-web project's own
 *   AR sample, which draws through that layer with no library, and nothing
 *   was tracked. The phone's AR service got no camera picture, for any page.
 */
/**
 * Runs `act` (the renderer being handed the session) with the browser's
 * offer of projection layers hidden, so that Three.js takes the older single
 * layer, and puts the offer back afterwards, whatever happens. Three.js reads
 * the offer only while it is handed a session.
 */
async function withoutProjectionLayers(act) {
    const hidden = [];
    const hide = (owner, key) => {
        const prototype = owner?.prototype;
        if (!prototype)
            return;
        const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
        if (!descriptor?.configurable)
            return;
        delete prototype[key];
        hidden.push([prototype, key, descriptor]);
    };
    const browser = globalThis;
    hide(browser.XRRenderState, 'layers');
    hide(browser.XRWebGLBinding, 'createProjectionLayer');
    try {
        return await act();
    }
    finally {
        for (const [prototype, key, descriptor] of hidden)
            Object.defineProperty(prototype, key, descriptor);
    }
}

/**
 * What of a press is the page's own: one on its buttons, links and fields,
 * which the view leaves alone (it neither turns, nor places, nor drags).
 */
/** Elements a press on which is the page's, not the view's. */
const THE_PAGES = 'button, a, input, select, textarea, label, details, summary, [role="button"], [contenteditable], [data-xr-ui]';
/** Whether a press on `target` is the page's own (a button, a link, a field, anything inside `[data-xr-ui]`). */
function isThePages(target) {
    return typeof Element !== 'undefined' && target instanceof Element && Boolean(target.closest(THE_PAGES));
}

/**
 * Reads the camera's picture that the browser's AR hands over as a WebGL
 * texture (WebXR's camera access): scaled down on the graphics chip, so that
 * only the small picture is fetched from it. It also draws the picture as
 * the backdrop of a photo (`paint`).
 *
 * It works in the renderer's own WebGL 2 context, during the browser's frame
 * (the texture is only valid then). It changes WebGL's state as it goes: the
 * caller has Three.js take stock again afterwards (`renderer.resetState()`)
 * and puts the frame's render target back.
 */
const VERTEX$2 = `#version 300 es
out vec2 at;
void main() {
  // One triangle that covers the whole drawing: corners (0, 0), (2, 0), (0, 2).
  vec2 p = vec2(float((gl_VertexID & 1) << 1), float(gl_VertexID & 2));
  at = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAGMENT$2 = `#version 300 es
precision highp float;
uniform sampler2D picture;
// A quarter of a pixel of the small picture, in the texture's coordinates.
uniform vec2 spread;
// 1 where the drawing is to be the texture upside down.
uniform float flip;
// 1 where the drawing goes to an sRGB target, which encodes what it is given:
// the picture's colours, already encoded, are decoded first.
uniform float decode;
in vec2 at;
out vec4 colour;
void main() {
  vec2 uv = vec2(at.x, mix(at.y, 1.0 - at.y, flip));
  // Four samples over each pixel of the small picture, each the mean of the
  // four texels about it: fine detail (a QR code's modules) is averaged, not
  // skipped.
  vec3 sum = texture(picture, uv + vec2(-spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(-spread.x, spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, spread.y)).rgb;
  vec3 c = sum * 0.25;
  c = mix(c, mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)), decode);
  colour = vec4(c, 1.0);
}`;
class CameraTextureReader {
    constructor(gl) {
        this.gl = gl;
        /** One for each size read at (a page's picture, the small copy the way up is told from). */
        this.targets = new Map();
        const shader = (kind, source) => {
            const made = gl.createShader(kind);
            if (!made)
                throw new Error('No shader');
            gl.shaderSource(made, source);
            gl.compileShader(made);
            if (!gl.getShaderParameter(made, gl.COMPILE_STATUS))
                throw new Error(gl.getShaderInfoLog(made) || 'Shader did not compile');
            return made;
        };
        const program = gl.createProgram();
        if (!program)
            throw new Error('No program');
        gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX$2));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT$2));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
            throw new Error(gl.getProgramInfoLog(program) || 'Program did not link');
        this.program = program;
        this.at = {
            picture: gl.getUniformLocation(program, 'picture'),
            spread: gl.getUniformLocation(program, 'spread'),
            flip: gl.getUniformLocation(program, 'flip'),
            decode: gl.getUniformLocation(program, 'decode'),
        };
        const vao = gl.createVertexArray();
        const sampler = gl.createSampler();
        if (!vao || !sampler)
            throw new Error('No vertex array or sampler');
        this.vao = vao;
        // The browser's texture is not ours to change: how it is sampled is set
        // on a sampler of our own instead.
        this.sampler = sampler;
        gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    /** The drawing of this size to read back, made the first time it is wanted. */
    prepare(width, height) {
        const key = `${width}x${height}`;
        const kept = this.targets.get(key);
        if (kept)
            return kept;
        const gl = this.gl;
        // A size not read again for a while is let go: at most three are kept.
        if (this.targets.size >= 3)
            this.release();
        const target = gl.createTexture();
        const framebuffer = gl.createFramebuffer();
        if (!target || !framebuffer)
            throw new Error('No texture or framebuffer');
        gl.bindTexture(gl.TEXTURE_2D, target);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
            gl.deleteFramebuffer(framebuffer);
            gl.deleteTexture(target);
            throw new Error(`The picture could not be drawn for reading (framebuffer status ${status})`);
        }
        const made = { texture: target, framebuffer, pixels: new Uint8Array(width * height * 4) };
        this.targets.set(key, made);
        return made;
    }
    /**
     * The texture's picture, `width` x `height`, RGBA rows from the top.
     * `bottomUp`: the texture's first row is the bottom of the picture, as
     * WebGL draws. The pixels are valid until the next read at that size.
     */
    read(texture, width, height, bottomUp) {
        const gl = this.gl;
        const target = this.prepare(width, height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        // readPixels hands back the drawing's bottom row first, and that row has
        // to be the top of the picture.
        this.draw(texture, width, height, bottomUp, false);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, target.pixels);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return target.pixels;
    }
    /**
     * Draw the texture's picture over the whole of the framebuffer that is
     * bound, `width` x `height`, the right way up as WebGL draws (the top of
     * the picture at the top of the drawing). `bottomUp` as for `read`.
     * `srgb`: the framebuffer stores sRGB, encoding what is drawn to it.
     */
    paint(texture, width, height, bottomUp, srgb) {
        this.draw(texture, width, height, !bottomUp, srgb);
    }
    draw(texture, width, height, flip, decode) {
        const gl = this.gl;
        gl.viewport(0, 0, width, height);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.CULL_FACE);
        gl.colorMask(true, true, true, true);
        gl.useProgram(this.program);
        gl.bindVertexArray(this.vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.bindSampler(0, this.sampler);
        gl.uniform1i(this.at.picture, 0);
        gl.uniform2f(this.at.spread, 0.25 / width, 0.25 / height);
        gl.uniform1f(this.at.flip, flip ? 1 : 0);
        gl.uniform1f(this.at.decode, decode ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindSampler(0, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindVertexArray(null);
    }
    release() {
        const gl = this.gl;
        for (const target of this.targets.values()) {
            gl.deleteFramebuffer(target.framebuffer);
            gl.deleteTexture(target.texture);
        }
        this.targets.clear();
    }
    /** Let go of what it made in the context. */
    dispose() {
        this.release();
        this.gl.deleteProgram(this.program);
        this.gl.deleteVertexArray(this.vao);
        this.gl.deleteSampler(this.sampler);
    }
}

/**
 * Which way up the browser's AR hands its camera picture over, told from how
 * the picture moves as the phone turns.
 *
 * The browser does not say which way up its camera texture is. Read as WebGL
 * draws (its first row the bottom of the picture), the picture is either the
 * right way up or upside down. When the phone tilts, what is straight ahead
 * moves down the picture or up it, by as much as the turn between the two
 * views says (the browser knows the views' poses): in a picture the right way
 * up it moves the way the turn says, in one upside down the other way. A
 * small grey copy of the picture is kept, and once the view has turned
 * enough since it, a new copy is compared with it; each pair in which the
 * shift is clear counts for one way or the other. Sideways the two ways
 * agree, which checks the shift was measured right. While the phone is held
 * still nothing is read.
 *
 * What is found is kept on the device, under the key the demos' `PictureWay`
 * uses for what it finds by reading QR codes and pictures: the same fact.
 */
/** Where what was found is kept on the device. */
const WAY_UP_KEY = 'quar-camera-picture';
/** The longer side of the small grey copies, in pixels. */
const WAY_UP_LONGEST = 128;
/** The largest shift looked for, in the small copy's pixels. */
const WAY_UP_REACH = 12;
/** The least shift that the turn has to make up and down for a pair to count, in the small copy's pixels. */
const WAY_UP_LEAST_SHIFT = 2;
/** Pairs for one way it takes to decide, with the other way at most a sixth of them. */
const WAY_UP_VOTES = 6;
/** How clear a shift has to be to count (`shiftBetween`'s `clear`, at most). */
const WAY_UP_CLEAR = 0.7;
/**
 * Looks for which the copy kept waits for the view to turn enough: about
 * half a second at the back end's pace. Then it is taken afresh, so that a
 * phone carried about while turning slowly is not compared over a long walk.
 */
const WAY_UP_HOLD = 15;
/** The small grey copy of an RGBA picture (the mean of red, green and blue). */
function greyOf(rgba, width, height) {
    const data = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < data.length; i += 1, j += 4)
        data[i] = (rgba[j] + rgba[j + 1] + rgba[j + 2]) / 3;
    return { data, width, height };
}
/** Half the size, each pixel the mean of four. */
function halved(picture) {
    const width = picture.width >> 1;
    const height = picture.height >> 1;
    const data = new Uint8Array(width * height);
    const from = picture.data;
    const row = picture.width;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const i = 2 * y * row + 2 * x;
            data[y * width + x] = (from[i] + from[i + 1] + from[i + row] + from[i + row + 1]) / 4;
        }
    }
    return { data, width, height };
}
/**
 * How unlike `before` is to `after` with its content shifted by (dx, dy): the
 * mean difference where the two overlap, or Infinity where they overlap in
 * less than half the picture.
 */
function unlikeness(before, after, dx, dy) {
    const { width, height } = before;
    const x0 = Math.max(0, -dx);
    const x1 = Math.min(width, width - dx);
    const y0 = Math.max(0, -dy);
    const y1 = Math.min(height, height - dy);
    const area = (x1 - x0) * (y1 - y0);
    if (x1 <= x0 || y1 <= y0 || area < (width * height) / 2)
        return Infinity;
    let sum = 0;
    for (let y = y0; y < y1; y += 1) {
        const a = y * width;
        const b = (y + dy) * width + dx;
        for (let x = x0; x < x1; x += 1)
            sum += Math.abs(before.data[a + x] - after.data[b + x]);
    }
    return sum / area;
}
/** The minimum of a parabola through three values at -1, 0 and 1, within half a step either way. */
function between$2(left, middle, right) {
    const curve = left - 2 * middle + right;
    if (!(curve > 0) || !Number.isFinite(left) || !Number.isFinite(right))
        return 0;
    return Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curve)));
}
/**
 * How far the content of `before` has moved in `after` (two grey pictures of
 * one size): the shift within `reach` pixels each way that makes them most
 * alike, found on pictures of half the size first, then to a fraction of a
 * pixel. `clear` says how clearly it is the one: the least difference over
 * the least among shifts at least 4 pixels from it. Near 0 where one shift
 * is clearly right; near 1 where the pictures have nothing to tell shifts
 * apart (a plain wall), or something that repeats (tiles), which matches
 * one repeat along as well as where it is. Null where nothing could be
 * compared.
 */
function shiftBetween(before, after, reach = WAY_UP_REACH) {
    if (before.width !== after.width || before.height !== after.height || before.width < 8 || before.height < 8)
        return null;
    const smallBefore = halved(before);
    const smallAfter = halved(after);
    const half = Math.ceil(reach / 2);
    const tried = [];
    let best = { dx: 0, dy: 0, cost: Infinity };
    for (let dy = -half; dy <= half; dy += 1) {
        for (let dx = -half; dx <= half; dx += 1) {
            const cost = unlikeness(smallBefore, smallAfter, dx, dy);
            if (!Number.isFinite(cost))
                continue;
            tried.push({ dx, dy, cost });
            if (cost < best.cost)
                best = { dx, dy, cost };
        }
    }
    if (!Number.isFinite(best.cost) || tried.length < 9)
        return null;
    // The best elsewhere: two pixels or more from it at half size.
    let elsewhere = Infinity;
    for (const other of tried) {
        if (Math.max(Math.abs(other.dx - best.dx), Math.abs(other.dy - best.dy)) >= 2)
            elsewhere = Math.min(elsewhere, other.cost);
    }
    const clear = elsewhere > 0 && Number.isFinite(elsewhere) ? best.cost / elsewhere : 1;
    // At full size, about twice the shift found at half size.
    let fine = { dx: 2 * best.dx, dy: 2 * best.dy, cost: Infinity };
    for (let dy = 2 * best.dy - 2; dy <= 2 * best.dy + 2; dy += 1) {
        for (let dx = 2 * best.dx - 2; dx <= 2 * best.dx + 2; dx += 1) {
            const cost = unlikeness(before, after, dx, dy);
            if (cost < fine.cost)
                fine = { dx, dy, cost };
        }
    }
    if (!Number.isFinite(fine.cost))
        return null;
    const across = between$2(unlikeness(before, after, fine.dx - 1, fine.dy), fine.cost, unlikeness(before, after, fine.dx + 1, fine.dy));
    const down = between$2(unlikeness(before, after, fine.dx, fine.dy - 1), fine.cost, unlikeness(before, after, fine.dx, fine.dy + 1));
    return { dx: fine.dx + across, dy: fine.dy + down, clear };
}
/**
 * The shift of a picture the right way up between a view turned `before` and
 * one turned `now` (each from the camera's axes, X right, Y up, looking along
 * -Z, to the world's), for focal lengths `fx`, `fy` in its pixels: where what
 * is straight ahead now was in the picture before, seen from where it is now.
 * Null for a turn of more than 60 degrees.
 */
function shiftFromTurn(before, now, fx, fy) {
    // The turn from the view now to the view before: conj(before) * now.
    const [bx, by, bz, bw] = before;
    const [nx, ny, nz, nw] = now;
    const relative = [
        bw * nx - bx * nw - by * nz + bz * ny,
        bw * ny + bx * nz - by * nw - bz * nx,
        bw * nz - bx * ny + by * nx - bz * nw,
        bw * nw + bx * nx + by * ny + bz * nz,
    ];
    // Straight ahead now, in the view before.
    const [x, y, z] = rotate(relative, [0, 0, -1]);
    if (z > -0.5)
        return null;
    // It was (fx x / -z) right of the middle and (fy y / -z) above it; it is
    // in the middle now, so the picture moved the other way (and down is +y).
    return { dx: -(fx * x) / -z, dy: (fy * y) / -z };
}
/** How a pair of pictures counts: for the picture as read, for it turned over, or not at all. */
function vote(measured, turn) {
    if (!measured || !turn || measured.clear > WAY_UP_CLEAR)
        return null;
    if (Math.abs(turn.dy) < WAY_UP_LEAST_SHIFT)
        return null;
    const within = (a, b) => Math.abs(a - b) <= 1 + 0.35 * Math.abs(b);
    // Sideways, either way up moves alike: the shift has to be the turn's.
    if (!within(measured.dx, turn.dx))
        return null;
    if (within(measured.dy, turn.dy))
        return 'as-read';
    if (within(measured.dy, -turn.dy))
        return 'turned-over';
    return null;
}
function remembered() {
    try {
        const kept = typeof localStorage !== 'undefined' ? localStorage.getItem(WAY_UP_KEY) : null;
        return kept === 'as-read' || kept === 'turned-over' ? kept : null;
    }
    catch {
        return null;
    }
}
/** The way up of the browser's camera picture, as far as it is known, and what is being learned of it. */
class WayUp {
    constructor() {
        this.votes = { 'as-read': 0, 'turned-over': 0 };
        this.last = null;
        this.lookedAt = -Infinity;
        this.way = remembered();
        this.source = this.way ? 'remembered' : null;
    }
    /** Whether the way up is known (from the motion, or remembered on this device). */
    get known() {
        return this.way !== null;
    }
    /** Whether the picture, read as WebGL draws, is upside down (false while not known: read as WebGL draws). */
    get turnedOver() {
        return this.way === 'turned-over';
    }
    /** Whether the motion is still to be watched: until it has told the way up in this session. */
    get learning() {
        return this.source !== 'motion';
    }
    /** Where the way up known came from: 'motion', 'remembered', or null. */
    get from() {
        return this.source;
    }
    /**
     * Look on the device again for what something else has found (the demos
     * read QR codes and pictures both ways up while the way is not known), at
     * most once a second.
     */
    recall(now) {
        if (this.way !== null || now - this.lookedAt < 1000)
            return;
        this.lookedAt = now;
        this.way = remembered();
        if (this.way)
            this.source = 'remembered';
    }
    /**
     * Whether this frame's picture is worth a copy, given the view's turn and
     * its focal lengths in the copy's pixels: there is no copy kept, the one
     * kept has waited long enough, or the view has turned since it far enough
     * for the picture to have moved `WAY_UP_LEAST_SHIFT` up or down. A copy is
     * read back from the graphics chip, which holds the page up, so a phone
     * held still costs nothing.
     */
    wants(rotation, fx, fy) {
        if (!this.learning)
            return false;
        const last = this.last;
        if (!last)
            return true;
        last.looks += 1;
        if (last.looks >= WAY_UP_HOLD)
            return true;
        const turn = shiftFromTurn(last.rotation, rotation, fx, fy);
        return !turn || Math.abs(turn.dy) >= WAY_UP_LEAST_SHIFT;
    }
    /**
     * A small grey copy of this frame's picture, read as WebGL draws, with the
     * view's turn and its focal lengths in the copy's pixels: compared with
     * the copy kept, and kept in its place.
     */
    note(picture, rotation, fx, fy) {
        const last = this.last;
        this.last = { picture, rotation, looks: 0 };
        if (!this.learning || !last || last.picture.width !== picture.width || last.picture.height !== picture.height)
            return;
        const turn = shiftFromTurn(last.rotation, rotation, fx, fy);
        // Too little to tell, or too far for the shift to be found within reach.
        if (!turn || Math.abs(turn.dy) < WAY_UP_LEAST_SHIFT || Math.max(Math.abs(turn.dx), Math.abs(turn.dy)) > WAY_UP_REACH - 2)
            return;
        const counted = vote(shiftBetween(last.picture, picture), turn);
        if (!counted)
            return;
        this.votes[counted] += 1;
        const other = counted === 'as-read' ? 'turned-over' : 'as-read';
        if (this.votes[counted] < WAY_UP_VOTES || this.votes[other] > this.votes[counted] / 6)
            return;
        this.way = counted;
        this.source = 'motion';
        this.last = null;
        try {
            if (typeof localStorage !== 'undefined')
                localStorage.setItem(WAY_UP_KEY, counted);
        }
        catch {
            // Not kept between visits, then.
        }
    }
    /** The pairs counted so far, for a readout. */
    get counted() {
        return { asRead: this.votes['as-read'], turnedOver: this.votes['turned-over'] };
    }
}

/**
 * The WebXR back end: the browser's own AR (`immersive-ar`), where it has
 * it (Chrome and Samsung Internet on an Android phone with Google's ARCore;
 * headset browsers).
 *
 * The browser shows the camera picture, knows where the phone is, in
 * metres, and finds surfaces itself; Three.js's own WebXR support draws the
 * scene over the picture. This back end asks for what the session offers
 * (hit tests, required; anchors, plane detection, light estimation and the
 * page shown over the AR view, where the browser has them) and hands each
 * frame's answers on in the session's common shapes. The browser's "local"
 * space already is the session's world: Y up, the origin where the phone
 * was when the session began.
 *
 * On a headset the person aims with a controller or a hand: each one's ray
 * has a hit test source of its own, and the one that last acted (the
 * trigger, a pinch) is the line `aim()` answers for. A phone's taps are not
 * pointers: there the middle of the view is the aim.
 *
 * Where the page reads the camera's picture (to look for QR codes in it),
 * or takes photos and recordings, the browser is asked for camera access as
 * well; it then hands the page each frame's picture as a texture, which is
 * read back scaled down, or drawn behind the scene for a photo. Which way up
 * the texture comes is told from how it moves as the phone turns (`WayUp`).
 */
/** The longer side of the camera's pictures, unless the page says. */
const PICTURE_SIZE = 960;
/** Pictures that could not be read before camera pictures are given up for the session. */
const PICTURE_FAILURES = 3;
/** The view's turn is looked at in one frame of this many while the way up is learned (a copy of the picture is read only once it has turned enough). */
const WAY_UP_EVERY = 2;
/**
 * The options a photo's render target is made with: sRGB, as the screen
 * (Three.js draws into a target in linear light, and a target that stores
 * sRGB encodes it as it is written); smoothed edges and a depth buffer, as
 * the renderer's own; and a stencil buffer where the renderer's canvas has
 * one, so that a page that draws by the stencil (a doorway drawn first, a
 * world only where it was) photographs as it is seen.
 */
function captureTargetOptions(context) {
    return { colorSpace: 'srgb', samples: 4, depthBuffer: true, stencilBuffer: context?.getContextAttributes()?.stencil === true };
}
const placementOf$1 = (transform) => ({
    p: [transform.position.x, transform.position.y, transform.position.z],
    q: normalizeQuat([transform.orientation.x, transform.orientation.y, transform.orientation.z, transform.orientation.w]),
});
/** `a` followed by `b`: the placement of something placed at `b` relative to `a`. */
const chain = (a, b) => ({
    p: add$1(a.p, rotate(a.q, b.p)),
    q: normalizeQuat(multiply(a.q, b.q)),
});
const inverse = (a) => {
    const q = conjugate(a.q);
    const p = rotate(q, a.p);
    return { p: [-p[0], -p[1], -p[2]], q };
};
const add$1 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** Whether a place has moved by more than a millimetre or a thousandth of a radian. */
const moved = (a, b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) > 1e-3 ||
    Math.abs(a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3]) < Math.cos(5e-4);
/**
 * A hit lies on a plane the browser has found if it is this close to the
 * plane, in metres, and no further than `NEAR_OUTLINE` outside its outline
 * (the browser's hit tests reach a little past the outlines it reports).
 */
const ON_PLANE = 0.03;
const NEAR_OUTLINE$1 = 0.05;
/**
 * Lines of sight through points other than the middle of the view, each
 * with a hit test source of its own that the browser answers every frame: a
 * finger dragging a thing asks through a new point in nearly every frame.
 * At most `MOST_SIGHTS` are kept, one more is set up every
 * `NEW_SIGHT_EVERY` frames at most (a point asked for meanwhile is answered
 * null, and asked again), and one not asked for in `SIGHT_FORGOTTEN`
 * frames is let go.
 */
const MOST_SIGHTS = 8;
const NEW_SIGHT_EVERY = 4;
const SIGHT_FORGOTTEN = 30;
/** The middle of the view, whose line of sight is kept from the start to the end. */
const MIDDLE = '0.500 0.500';
/**
 * The box a mesh is, in its own axes, where it is one: every corner lies on
 * the bounds of all of them (within a millimetre), as a piece of furniture
 * of a Meta Quest's room setup does; else null.
 */
function boxOfMesh(vertices) {
    const count = Math.floor(vertices.length / 3);
    if (count < 8 || count > 64)
        return null;
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i += 1) {
        for (let k = 0; k < 3; k += 1) {
            const v = vertices[3 * i + k];
            if (v < low[k])
                low[k] = v;
            if (v > high[k])
                high[k] = v;
        }
    }
    for (let i = 0; i < count; i += 1) {
        for (let k = 0; k < 3; k += 1) {
            const v = vertices[3 * i + k];
            if (Math.abs(v - low[k]) > BOX_WITHIN && Math.abs(v - high[k]) > BOX_WITHIN)
                return null;
        }
    }
    const size = [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
    if (size.some((side) => !(side > BOX_WITHIN)))
        return null;
    return { centre: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2], size };
}
/** How far a box's corner may lie off its bounds (`boxOfMesh`), in metres. */
const BOX_WITHIN = 0.001;
/** How long a held thing's anchor is waited for, to be kept (`keepAnchor`), in milliseconds. */
const KEEP_WAIT_MS = 4000;
/** Whether this browser offers AR sessions. */
async function webxrSupported() {
    const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined;
    if (!xr || typeof xr.isSessionSupported !== 'function')
        return false;
    try {
        return await xr.isSessionSupported('immersive-ar');
    }
    catch {
        return false;
    }
}
class WebXRBackend {
    constructor(options, host) {
        this.options = options;
        this.host = host;
        this.name = 'webxr';
        this.units = 'metres';
        this.scaleFrom = 'metres';
        this.levelled = true;
        this.can = { surfaces: false, anchors: false, light: false, cameraPicture: false, overlay: false, worldSpace: false, photo: false, video: false, meshes: false, roomSetup: false, keep: false };
        this.tracking = 'starting';
        this.session = null;
        this.space = null;
        this.viewerSpace = null;
        /** The frame being drawn: valid only while it is. */
        this.frame = null;
        this.viewer = null;
        /** The turn between one viewer pose and the next. */
        this.turns = new TurnMeter();
        /** The inverse of the first view's projection, for lines of sight through other points of the screen. */
        this.unproject = null;
        this.sights = new Map();
        /** The frame in which the last line of sight through a point other than the middle was set up. */
        this.lastNewSight = -Infinity;
        /** The controllers and hands (a headset's), each with its line of sight. */
        this.controllers = new Map();
        /** The one the person aims with: the one that last acted, or the first found (the right hand's, if any). */
        this.aiming = null;
        /** Looks-and-pinches going on (a 'transient-pointer', as on Apple Vision Pro), with their rays this frame. */
        this.transient = new Map();
        /** Each input source's number (`ARPointer.id`). */
        this.numbers = new WeakMap();
        this.nextNumber = 1;
        /** Presses taken by something drawn in the view, by the source pressing. */
        this.taken = new Map();
        /** Each plane's number, and how it stood when it was last reported. */
        this.planes = new WeakMap();
        this.nextPlaneId = 1;
        this.surfacesCache = [];
        this.surfacesFrame = -1;
        /** Each mesh's number, and how it stood when it was last reported. */
        this.meshesKnown = new WeakMap();
        this.nextMeshId = 1;
        this.meshesCache = [];
        this.meshesFrame = -1;
        /** The room setup has been asked for in this session (once a session, on a Meta Quest). */
        this.roomAsked = false;
        this.frameCount = 0;
        this.held = new Map();
        this.lightProbe = null;
        this.lastLight = null;
        /** The first view of the frame being drawn: valid only while it is. */
        this.view = null;
        this.binding = null;
        this.reader = null;
        this.pictureFailures = 0;
        /** The picture read in the frame being drawn (undefined: not read yet). */
        this.pictureOfFrame = undefined;
        /** The browser's frame time, later for each frame (the camera's picture's time, for modules). */
        this.frameTime = -Infinity;
        /** Which way up the camera's picture comes, where it is handed over at all. */
        this.wayUp = null;
        /** What a photo is drawn into, and the camera it is drawn from. */
        this.captureTarget = null;
        this.captureCamera = null;
        this.capturePixels = new Uint8Array(0);
        this.captureImage = null;
        /** The view's projection as it was when the lines of sight were asked for: across and down. */
        this.seenBy = [0, 0];
        this.onEnd = () => this.ended();
        this.onInputs = (event) => this.inputsChanged(event.added, event.removed);
        /**
         * A controller or a hand that acts becomes the one aimed with, before the
         * page hears of it; and the press is offered first to what is drawn in the
         * view (a panel of the page's controls), which may take it. Not a
         * phone's tap where the page is shown over the view: the page has heard
         * that finger itself, and would do what it asks for twice.
         */
        this.onSelectStart = (event) => {
            const source = event.inputSource;
            const ray = this.rayOf(source, event.frame);
            // A press a panel takes leaves the aim with the hand it was with: one
            // hand can aim at the room while the other presses Place on the panel.
            const heard = source.targetRayMode === 'screen' && this.can.overlay;
            if (ray && !heard && this.host.pressStart(ray)) {
                this.taken.set(source, { id: ray.id, selected: false });
                return;
            }
            if (source.targetRayMode !== 'screen')
                this.aimWith(source);
        };
        this.onSelect = (event) => {
            const source = event.inputSource;
            const taken = this.taken.get(source);
            if (taken) {
                taken.selected = true;
                return;
            }
            this.aimWith(source);
            this.host.select();
        };
        /** A press ends: let go (after its select) or broken off (the source lost). */
        this.onSelectEnd = (event) => {
            const source = event.inputSource;
            const taken = this.taken.get(source);
            this.transient.delete(source);
            if (!taken)
                return;
            this.taken.delete(source);
            this.host.pressEnd(taken.id, this.rayOf(source, event.frame), taken.selected);
        };
        /** Taps on the page's own controls are not taps on the AR view. */
        this.onBeforeSelect = (event) => {
            if (isThePages(event.target))
                event.preventDefault();
        };
    }
    get ready() {
        return this.session !== null && this.frame !== null;
    }
    async start() {
        const xr = navigator.xr;
        if (!xr)
            throw new ARSessionError('This browser has no AR of its own.');
        const { renderer, stage } = this.options;
        const picture = this.options.cameraPicture;
        // Camera access is asked for where the page reads the picture, and for
        // photos (`capture`), which put the scene on it. (On 2026-12-14 photos
        // stopped asking for a few hours, while an Android phone's AR view was
        // black for every page, camera access or not: a restart of the phone
        // cleared it, and with camera access asked for, photos then worked.)
        const wantsCamera = picture === 'wanted' || (picture !== 'needed' && this.options.capture === true);
        let session;
        try {
            // First thing: the browser grants AR only from inside a tap.
            session = await xr.requestSession('immersive-ar', {
                requiredFeatures: picture === 'needed' ? ['hit-test', 'camera-access'] : ['hit-test'],
                optionalFeatures: ['anchors', 'plane-detection', 'mesh-detection', 'light-estimation', 'dom-overlay', ...(wantsCamera ? ['camera-access'] : [])],
                domOverlay: { root: stage },
            });
        }
        catch (err) {
            throw new ARSessionError('The browser did not start its AR view.', err);
        }
        this.session = session;
        // Heard from the first: the person may close the view as it opens.
        session.addEventListener('end', this.onEnd);
        const mustBeOpen = () => {
            if (this.session !== session)
                throw new ARSessionError('The AR view was closed before it had started.');
        };
        /** The view let go of again, by this page: no news to anyone. */
        const giveUp = async () => {
            session.removeEventListener('end', this.onEnd);
            await session.end().catch(() => undefined);
            this.session = null;
            this.space = null;
            this.viewerSpace = null;
            this.lightProbe = null;
            renderer.xr.enabled = false;
        };
        try {
            renderer.xr.enabled = true;
            renderer.xr.setReferenceSpaceType('local');
            // Three.js is given the older single layer unless the page asks for
            // projection layers (`layers.ts`).
            const draw = () => renderer.xr.setSession(session);
            await (this.options.projectionLayers === true ? draw() : withoutProjectionLayers(draw));
            mustBeOpen();
            // From here on after Three.js's own: as the session ends it puts its
            // size and its loop back, and only then does the page hear of it.
            session.removeEventListener('end', this.onEnd);
            session.addEventListener('end', this.onEnd);
            this.space = renderer.xr.getReferenceSpace();
            const viewer = await session.requestReferenceSpace('viewer');
            mustBeOpen();
            this.viewerSpace = viewer;
        }
        catch (err) {
            const closed = this.session !== session;
            await giveUp();
            if (closed)
                throw new ARSessionError('The AR view was closed before it had started.', err);
            throw new ARSessionError('The browser started its AR view but the scene could not be drawn in it.', err);
        }
        const enabled = Array.isArray(session.enabledFeatures) ? session.enabledFeatures : null;
        const has = (feature, fallback) => (enabled ? enabled.includes(feature) : fallback);
        const withLight = session;
        // The picture is read back, and drawn behind a photo, through WebGL 2, by
        // the renderer's context.
        const readable = Boolean(picture || this.options.capture) &&
            has('camera-access', false) &&
            typeof globalThis.XRWebGLBinding === 'function' &&
            typeof WebGL2RenderingContext !== 'undefined' &&
            renderer.getContext() instanceof WebGL2RenderingContext;
        this.can = {
            surfaces: has('plane-detection', false),
            anchors: has('anchors', typeof XRFrame !== 'undefined' && 'createAnchor' in XRFrame.prototype),
            light: has('light-estimation', false) && typeof withLight.requestLightProbe === 'function',
            cameraPicture: Boolean(picture) && readable,
            // The browser says it shows the page over the AR view only once it does.
            overlay: Boolean(session.domOverlayState),
            worldSpace: session.interactionMode === 'world-space',
            photo: readable,
            video: readable && canRecord(),
            meshes: has('mesh-detection', false),
            roomSetup: typeof session.initiateRoomCapture === 'function',
            // A browser that can give a kept anchor back can keep one (each
            // anchor's own `requestPersistentHandle` is asked for when it is
            // kept: the page's `XRAnchor` need not be the session's class).
            keep: has('anchors', false) && typeof session.restorePersistentAnchor === 'function',
        };
        this.roomAsked = false;
        this.wayUp = readable && this.options.learnCameraWayUp !== false ? new WayUp() : null;
        if (picture === 'needed' && !this.can.cameraPicture) {
            // Granted, but not to be read here (no WebGL 2): the page cannot do
            // without it, and on 'auto' the engine runs instead.
            await giveUp();
            throw new ARSessionError('The browser\'s AR does not hand its camera picture to this page.');
        }
        if (this.can.light && withLight.requestLightProbe) {
            const probe = await withLight.requestLightProbe().catch(() => null);
            mustBeOpen();
            this.lightProbe = probe;
            if (!probe)
                this.can = { ...this.can, light: false };
        }
        session.addEventListener('select', this.onSelect);
        session.addEventListener('selectstart', this.onSelectStart);
        session.addEventListener('selectend', this.onSelectEnd);
        session.addEventListener('inputsourceschange', this.onInputs);
        stage.addEventListener('beforexrselect', this.onBeforeSelect);
        // The middle of the view is what a phone aims with: ask for it at once.
        // So are the controllers and hands there are already.
        this.sight(0.5, 0.5);
        this.inputsChanged(session.inputSources ? [...session.inputSources] : [], []);
    }
    async end() {
        const session = this.session;
        if (!session)
            return;
        // The browser ends the session and says so ('end'), which lets go of
        // the rest; ending it twice is an error, which there is no need for.
        await session.end().catch(() => undefined);
        // (Another may have begun as the page heard of the end.)
        if (this.session === session)
            this.ended();
    }
    ended() {
        const session = this.session;
        if (!session)
            return;
        session.removeEventListener('end', this.onEnd);
        session.removeEventListener('select', this.onSelect);
        session.removeEventListener('selectstart', this.onSelectStart);
        session.removeEventListener('selectend', this.onSelectEnd);
        session.removeEventListener('inputsourceschange', this.onInputs);
        this.options.stage.removeEventListener('beforexrselect', this.onBeforeSelect);
        for (const sight of this.sights.values())
            sight.source?.cancel();
        this.sights.clear();
        for (const pointer of this.controllers.values())
            pointer.sight.source?.cancel();
        this.controllers.clear();
        this.aiming = null;
        this.transient.clear();
        // Presses taken and never ended: broken off with the session.
        for (const taken of this.taken.values())
            this.host.pressEnd(taken.id, null, false);
        this.taken.clear();
        for (const entry of this.held.values())
            entry.anchor?.delete();
        this.held.clear();
        this.meshesCache = [];
        this.session = null;
        this.space = null;
        this.viewerSpace = null;
        this.frame = null;
        this.viewer = null;
        this.turns.reset();
        this.view = null;
        this.binding = null;
        this.reader?.dispose();
        this.reader = null;
        this.pictureFailures = 0;
        this.pictureOfFrame = undefined;
        this.wayUp = null;
        this.captureTarget?.dispose();
        this.captureTarget = null;
        this.captureCamera = null;
        this.capturePixels = new Uint8Array(0);
        this.captureImage = null;
        this.lightProbe = null;
        this.lastLight = null;
        this.surfacesCache = [];
        this.tracking = 'starting';
        this.options.renderer.xr.enabled = false;
        this.host.ended();
    }
    update(time, xrFrame) {
        if (!xrFrame || !this.session || !this.space)
            return false;
        this.frame = xrFrame;
        this.frameTime = Math.max(time, this.frameTime + 1);
        this.frameCount += 1;
        const pose = xrFrame.getViewerPose(this.space);
        if (!pose) {
            this.tracking = 'lost';
            return false;
        }
        this.tracking = pose.emulatedPosition ? 'limited' : 'tracking';
        this.viewer = placementOf$1(pose.transform);
        this.turns.addOrientation(time, this.viewer.q);
        const view = pose.views[0];
        this.view = view ?? null;
        if (view) {
            this.unproject = invert4(view.projectionMatrix);
            this.noteView(view.projectionMatrix);
        }
        // The camera as the page sees it in its callbacks. (Three.js puts the
        // views' own poses on it again when it draws; A-Frame's Three.js puts
        // them on the camera entity, which is then the pose target.)
        const camera = this.options.poseTarget ?? this.options.camera;
        camera.position.set(this.viewer.p[0], this.viewer.p[1], this.viewer.p[2]);
        camera.quaternion.set(this.viewer.q[0], this.viewer.q[1], this.viewer.q[2], this.viewer.q[3]);
        for (const [key, sight] of this.sights) {
            if (key !== MIDDLE && this.frameCount - sight.asked > SIGHT_FORGOTTEN) {
                sight.source?.cancel();
                this.sights.delete(key);
                continue;
            }
            sight.hit = sight.source ? this.hitFrom(xrFrame, sight.source) : null;
        }
        for (const [source, pointer] of this.controllers) {
            pointer.sight.hit = pointer.sight.source ? this.hitFrom(xrFrame, pointer.sight.source) : null;
            const ray = xrFrame.getPose(source.targetRaySpace, this.space);
            if (!ray) {
                pointer.ray = null;
                continue;
            }
            pointer.ray = this.rayFrom(source, ray);
        }
        for (const source of this.transient.keys())
            this.transient.set(source, this.rayOf(source, xrFrame));
        this.updateHeld(xrFrame);
        this.updateLight(xrFrame);
        if (view && this.wayUp?.learning && this.frameCount % WAY_UP_EVERY === 0)
            this.learnWayUp(view);
        return true;
    }
    /**
     * This frame's camera picture as a texture, with the camera's size, where
     * the browser hands one over. Throws where it cannot be had.
     */
    cameraTexture(view) {
        const { session } = this;
        const camera = view.camera;
        if (!session || !camera || camera.width <= 0 || camera.height <= 0)
            return null;
        if (!this.binding) {
            const { renderer } = this.options;
            const gl = renderer.getContext();
            // Three.js's own, where it draws through WebXR layers; else one of ours.
            const own = renderer.xr.getBinding() ?? null;
            const Maker = globalThis.XRWebGLBinding;
            this.binding = own && typeof own.getCameraImage === 'function' ? own : new Maker(session, gl);
        }
        const texture = this.binding.getCameraImage(camera);
        return texture ? { texture, camera } : null;
    }
    textureReader() {
        this.reader ?? (this.reader = new CameraTextureReader(this.options.renderer.getContext()));
        return this.reader;
    }
    /**
     * A small grey copy of this frame's picture for `WayUp`, read as WebGL
     * draws, where the view has turned enough since the last.
     */
    learnWayUp(view) {
        const wayUp = this.wayUp;
        const camera = view.camera;
        if (!wayUp || !camera || camera.width <= 0 || camera.height <= 0)
            return;
        const size = pictureSizeFor(camera.width, camera.height, WAY_UP_LONGEST);
        const { fx, fy } = intrinsicsFrom(view.projectionMatrix, size.width, size.height);
        const rotation = placementOf$1(view.transform).q;
        if (!wayUp.wants(rotation, fx, fy))
            return;
        const { renderer } = this.options;
        const target = renderer.getRenderTarget();
        try {
            const found = this.cameraTexture(view);
            if (!found)
                return;
            const data = this.textureReader().read(found.texture, size.width, size.height, true);
            wayUp.note(greyOf(data, size.width, size.height), rotation, fx, fy);
        }
        catch (err) {
            // Learned another time, or not at all: the picture is then read as
            // WebGL draws, as before.
            console.warn('[QUAR] The camera\'s picture could not be read to tell which way up it comes.', err);
            this.wayUp = null;
        }
        finally {
            renderer.resetState();
            renderer.setRenderTarget(target);
        }
    }
    afterFrame() {
        this.frame = null;
        this.view = null;
        this.pictureOfFrame = undefined;
    }
    cameraPicture() {
        // Read once a frame, however often it is asked for.
        if (this.pictureOfFrame === undefined)
            this.pictureOfFrame = this.readPicture();
        return this.pictureOfFrame;
    }
    /**
     * The camera's picture of this frame, once it is known which way up the
     * browser hands it over (`WayUp`, from how it moves as the phone turns,
     * or remembered): a module that finds a hand in a picture turned over
     * would find a mirrored hand, and put it upside down.
     */
    cameraFrame() {
        const picture = this.cameraPicture();
        if (!picture || !picture.orientationKnown || typeof ImageData === 'undefined')
            return null;
        const { data, width, height } = picture;
        return {
            image: new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height),
            width,
            height,
            fx: picture.fx,
            fy: picture.fy,
            cx: picture.cx,
            cy: picture.cy,
            position: picture.position,
            rotation: picture.rotation,
            time: this.frameTime,
        };
    }
    compose(canvas, longest) {
        const { view } = this;
        if (!this.can.photo || !view)
            return false;
        const { renderer, scene } = this.options;
        // The frame's render target, which Three.js has drawn this frame into:
        // the scene is drawn again, into a target of the picture's size.
        const drawingTo = renderer.getRenderTarget();
        const xrEnabled = renderer.xr.enabled;
        const autoClear = renderer.autoClear;
        let size;
        let pixels;
        try {
            const found = this.cameraTexture(view);
            if (!found)
                return false;
            size = pictureSizeFor(found.camera.width, found.camera.height, longest);
            const target = this.captureTargetFor(size.width, size.height, drawingTo);
            const camera = this.captureCameraFor(view);
            // Three.js would draw with the browser's views while it presents.
            renderer.xr.enabled = false;
            renderer.setRenderTarget(target);
            // The camera's picture, the right way up as far as that is known, as
            // the backdrop. The target stores sRGB: the picture is given to it in
            // linear light, as the scene is.
            this.textureReader().paint(found.texture, size.width, size.height, !(this.wayUp?.turnedOver ?? false), true);
            renderer.resetState();
            renderer.setRenderTarget(target);
            renderer.autoClear = false;
            // Depth and stencil cleared, the picture kept: the stencil may hold
            // what the last photo's page drew into it.
            renderer.clear(false, true, true);
            renderer.render(scene, camera);
            if (this.capturePixels.length !== size.width * size.height * 4)
                this.capturePixels = new Uint8Array(size.width * size.height * 4);
            pixels = this.capturePixels;
            renderer.readRenderTargetPixels(target, 0, 0, size.width, size.height, pixels);
        }
        finally {
            renderer.xr.enabled = xrEnabled;
            renderer.autoClear = autoClear;
            renderer.resetState();
            renderer.setRenderTarget(drawingTo);
        }
        if (canvas.width !== size.width || canvas.height !== size.height) {
            canvas.width = size.width;
            canvas.height = size.height;
        }
        const context = canvas.getContext('2d');
        if (!context)
            return false;
        // The drawing's first row is its bottom.
        // (Kept from one frame to the next: a recording asks for one in each, 5 MB at a phone camera's size.)
        let image = this.captureImage;
        if (!image || image.width !== size.width || image.height !== size.height) {
            image = context.createImageData(size.width, size.height);
            this.captureImage = image;
        }
        const row = size.width * 4;
        for (let y = 0; y < size.height; y += 1)
            image.data.set(pixels.subarray((size.height - 1 - y) * row, (size.height - y) * row), y * row);
        context.putImageData(image, 0, 0);
        return true;
    }
    /**
     * The render target a photo is drawn into, `width` x `height`, made again
     * when the size changes. Its class is Three.js's own, taken from the target
     * it draws the browser's frames into: the SDK does not load Three.js.
     */
    captureTargetFor(width, height, drawingTo) {
        const kept = this.captureTarget;
        if (kept && kept.width === width && kept.height === height)
            return kept;
        const Maker = drawingTo?.constructor;
        if (!drawingTo || typeof Maker !== 'function')
            throw new ARSessionError('A photo cannot be drawn here: Three.js draws the browser\'s frames in a way this does not know.');
        kept?.dispose();
        this.captureTarget = new Maker(width, height, captureTargetOptions(this.options.renderer.getContext()));
        return this.captureTarget;
    }
    /** A camera with the view's own pose and projection, which the picture is aligned with. */
    captureCameraFor(view) {
        let camera = this.captureCamera;
        if (!camera) {
            // The page's camera without what hangs on it. Its own class, since the
            // SDK does not load Three.js; `copy` and not `clone`, since a camera's
            // `clone` copies its children whatever it is given (only `copy` takes
            // the choice).
            const Camera = this.options.camera.constructor;
            camera = new Camera().copy(this.options.camera, false);
            camera.matrixAutoUpdate = false;
            camera.matrixWorldAutoUpdate = false;
            this.captureCamera = camera;
        }
        camera.matrixWorld.fromArray(view.transform.matrix);
        camera.matrix.copy(camera.matrixWorld);
        camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        camera.projectionMatrix.fromArray(view.projectionMatrix);
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        return camera;
    }
    readPicture() {
        const { frame, view, session } = this;
        if (!this.can.cameraPicture || !frame || !view || !session)
            return null;
        const { renderer } = this.options;
        const began = performance.now();
        // The frame's render target, which Three.js has set for drawing this frame.
        const target = renderer.getRenderTarget();
        try {
            const found = this.cameraTexture(view);
            if (!found)
                return null;
            const size = pictureSizeFor(found.camera.width, found.camera.height, this.options.pictureSize ?? PICTURE_SIZE);
            // The browser does not say which way up its texture is. Until it is
            // known (`WayUp`), the picture is read as WebGL draws, its first row
            // the bottom of the picture.
            const wayUp = this.wayUp;
            wayUp?.recall(began);
            const known = wayUp?.known ?? false;
            const data = this.textureReader().read(found.texture, size.width, size.height, !(wayUp?.turnedOver ?? false));
            const { fx, fy, cx, cy } = intrinsicsFrom(view.projectionMatrix, size.width, size.height);
            const at = placementOf$1(view.transform);
            this.pictureFailures = 0;
            return {
                data,
                width: size.width,
                height: size.height,
                fx,
                fy,
                cx,
                cy,
                position: at.p,
                rotation: at.q,
                orientationKnown: known,
                readMs: performance.now() - began,
            };
        }
        catch (err) {
            this.pictureFailures += 1;
            if (this.pictureFailures >= PICTURE_FAILURES) {
                console.warn('[QUAR] The camera\'s picture could not be read in the browser\'s AR; no more are asked for.', err);
                this.can = { ...this.can, cameraPicture: false };
            }
            return null;
        }
        finally {
            // Three.js takes stock of WebGL's state again, and draws to the
            // frame's render target as before.
            renderer.resetState();
            renderer.setRenderTarget(target);
        }
    }
    /**
     * The view as it is now. Turned between portrait and landscape, it sees
     * other ways through the same points of the screen: the lines of sight
     * asked for through them are let go, to be asked for afresh. The middle's
     * stays the middle's.
     */
    noteView(projection) {
        const [across, down] = this.seenBy;
        // (A lens that focuses changes its view by a little: that is no other view.)
        const near = (now, then) => Math.abs(now - then) < 0.05 * Math.abs(now);
        if (near(projection[0], across) && near(projection[5], down))
            return;
        this.seenBy = [projection[0], projection[5]];
        for (const [key, sight] of this.sights) {
            if (key === MIDDLE)
                continue;
            sight.source?.cancel();
            this.sights.delete(key);
        }
    }
    /** The line of sight through a point of the screen, asked for the first time it is wanted. */
    sight(x, y) {
        const key = `${x.toFixed(3)} ${y.toFixed(3)}`;
        let sight = this.sights.get(key);
        if (sight) {
            sight.asked = this.frameCount;
            return sight;
        }
        const { session, viewerSpace } = this;
        if (!session || !viewerSpace || typeof session.requestHitTestSource !== 'function')
            return null;
        let offsetRay;
        if (key !== MIDDLE) {
            // One more at a time, and the one asked for least lately makes room.
            if (this.frameCount - this.lastNewSight < NEW_SIGHT_EVERY)
                return null;
            const others = [...this.sights].filter(([k]) => k !== MIDDLE);
            if (others.length >= MOST_SIGHTS) {
                const [oldest, least] = others.reduce((a, b) => (b[1].asked < a[1].asked ? b : a));
                least.source?.cancel();
                this.sights.delete(oldest);
            }
            const direction = this.directionThrough(x, y);
            if (!direction || typeof XRRay === 'undefined')
                return null; // asked again next frame
            offsetRay = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: direction[0], y: direction[1], z: direction[2], w: 0 });
            this.lastNewSight = this.frameCount;
        }
        sight = { source: null, asked: this.frameCount, hit: null };
        this.sights.set(key, sight);
        const made = sight;
        const request = session.requestHitTestSource(offsetRay ? { space: viewerSpace, offsetRay } : { space: viewerSpace });
        if (!request)
            return sight;
        request.then((source) => {
            if (this.sights.get(key) === made)
                made.source = source;
            else
                source.cancel();
        }, (err) => console.warn('A hit test could not be set up', err));
        return sight;
    }
    /** The way through a point of the screen, in the viewer's own axes. */
    directionThrough(x, y) {
        const m = this.unproject;
        if (!m)
            return null;
        const nx = 2 * x - 1;
        const ny = 1 - 2 * y;
        // A point on the near plane, back through the projection.
        const px = m[0] * nx + m[4] * ny - m[8] + m[12];
        const py = m[1] * nx + m[5] * ny - m[9] + m[13];
        const pz = m[2] * nx + m[6] * ny - m[10] + m[14];
        const pw = m[3] * nx + m[7] * ny - m[11] + m[15];
        if (Math.abs(pw) < 1e-12)
            return null;
        return unit([px / pw, py / pw, pz / pw]);
    }
    hitFrom(frame, source) {
        const space = this.space;
        if (!space || !this.viewer)
            return null;
        for (const result of frame.getHitTestResults(source)) {
            const pose = result.getPose(space);
            if (!pose)
                continue;
            const { p, q } = placementOf$1(pose.transform);
            // A hit test result's Y axis is the surface's normal.
            const normal = rotate(q, [0, 1, 0]);
            const distance = Math.hypot(p[0] - this.viewer.p[0], p[1] - this.viewer.p[1], p[2] - this.viewer.p[2]);
            return { position: p, normal, upright: Math.abs(normal[1]) < 0.5, distance, kind: 'surface', surface: this.surfaceUnder(p), points: null };
        }
        return null;
    }
    /**
     * The plane found that a hit lies on (the nearest, where planes overlap),
     * or null: the browser's hit tests do not say, and where it reports no
     * planes there is none to name.
     */
    surfaceUnder(p) {
        let best = null;
        for (const surface of this.surfaces()) {
            const [n, c] = [surface.normal, surface.centre];
            const off = Math.abs((p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1] + (p[2] - c[2]) * n[2]);
            if (off > ON_PLANE || (best && off >= best.off))
                continue;
            if (outsideOutline(surface.outline, n, p) > NEAR_OUTLINE$1)
                continue;
            best = { id: surface.id, off };
        }
        return best ? best.id : null;
    }
    hitTest(x, y) {
        const sight = this.sight(x, y);
        return sight ? sight.hit : null;
    }
    aim() {
        const pointer = this.aiming ? this.controllers.get(this.aiming) : undefined;
        return pointer ? pointer.sight.hit : this.hitTest(0.5, 0.5);
    }
    pointer() {
        const pointer = this.aiming ? this.controllers.get(this.aiming) : undefined;
        return pointer ? pointer.ray : null;
    }
    pointers() {
        const rays = [];
        for (const pointer of this.controllers.values())
            if (pointer.ray)
                rays.push(pointer.ray);
        for (const ray of this.transient.values())
            if (ray)
                rays.push(ray);
        return rays;
    }
    /** Where `source` points in `xrFrame`, in the session's world; null where the browser does not say. */
    rayOf(source, xrFrame) {
        const space = this.space;
        if (!xrFrame || !space)
            return null;
        if (source.targetRayMode === 'transient-pointer' && !this.transient.has(source))
            this.transient.set(source, null);
        let pose;
        try {
            pose = xrFrame.getPose(source.targetRaySpace, space);
        }
        catch {
            // A frame that is no longer active (an event's, read late).
            pose = null;
        }
        return pose ? this.rayFrom(source, pose) : null;
    }
    rayFrom(source, pose) {
        let id = this.numbers.get(source);
        if (id === undefined) {
            id = this.nextNumber++;
            this.numbers.set(source, id);
        }
        const at = placementOf$1(pose.transform);
        // A target ray points along its space's -Z (the turn is of unit length).
        const hand = source.handedness === 'left' || source.handedness === 'right' ? source.handedness : 'none';
        const ray = { origin: at.p, direction: rotate(at.q, [0, 0, -1]), hand, id };
        if (source.targetRayMode === 'transient-pointer')
            ray.transient = true;
        return ray;
    }
    /**
     * Controllers and hands come and go (put down, picked up, hands seen or
     * not). Each one that points ('tracked-pointer': not a phone's taps, nor
     * a look) gets a hit test source along its ray.
     */
    inputsChanged(added, removed) {
        for (const source of removed) {
            this.controllers.get(source)?.sight.source?.cancel();
            this.controllers.delete(source);
            if (this.aiming === source)
                this.aiming = null;
            this.transient.delete(source);
            // Its selectend should come first; where it does not, the press is broken off.
            const taken = this.taken.get(source);
            if (taken) {
                this.taken.delete(source);
                this.host.pressEnd(taken.id, null, false);
            }
        }
        const session = this.session;
        for (const source of added) {
            if (source.targetRayMode !== 'tracked-pointer' || this.controllers.has(source) || !session || typeof session.requestHitTestSource !== 'function')
                continue;
            const pointer = { sight: { source: null, asked: this.frameCount, hit: null }, ray: null };
            this.controllers.set(source, pointer);
            const request = session.requestHitTestSource({ space: source.targetRaySpace });
            request?.then((made) => {
                if (this.controllers.get(source) === pointer)
                    pointer.sight.source = made;
                else
                    made.cancel();
            }, (err) => console.warn('A hit test along a controller\'s ray could not be set up', err));
        }
        if (!this.aiming || !this.controllers.has(this.aiming)) {
            const all = [...this.controllers.keys()];
            this.aiming = all.find((source) => source.handedness === 'right') ?? all[0] ?? null;
        }
    }
    /** Aim with `source` from now on, if it is a controller or a hand. */
    aimWith(source) {
        if (source && this.controllers.has(source))
            this.aiming = source;
    }
    surfaces() {
        const frame = this.frame;
        const space = this.space;
        if (!frame || !space || this.surfacesFrame === this.frameCount)
            return this.surfacesCache;
        this.surfacesFrame = this.frameCount;
        let planes;
        try {
            planes = frame.detectedPlanes;
        }
        catch {
            planes = undefined;
        }
        if (!planes)
            return this.surfacesCache;
        const found = [];
        for (const plane of planes) {
            const pose = frame.getPose(plane.planeSpace, space);
            if (!pose)
                continue;
            const at = placementOf$1(pose.transform);
            // A plane's outline is given against the plane's own place, which the
            // browser may move without counting it a change: either makes it new.
            let known = this.planes.get(plane);
            if (!known) {
                known = { id: this.nextPlaneId, time: plane.lastChangedTime, at, version: 0, report: null };
                this.nextPlaneId += 1;
                this.planes.set(plane, known);
            }
            else if (known.time !== plane.lastChangedTime || moved(known.at, at)) {
                known.time = plane.lastChangedTime;
                known.at = at;
                known.version += 1;
                known.report = null;
            }
            const id = known.id;
            if (known.report) {
                // As it was: nothing of it is worked out again.
                found.push(known.report);
                continue;
            }
            // The polygon lies in the plane's own X-Z plane; a closing corner
            // that repeats the first is left out.
            const corners = plane.polygon.map((point) => [point.x, point.y, point.z]);
            if (corners.length > 1) {
                const [a, b] = [corners[0], corners[corners.length - 1]];
                if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6)
                    corners.pop();
            }
            const outline = [];
            const centre = [0, 0, 0];
            for (const corner of corners) {
                const p = add$1(at.p, rotate(at.q, corner));
                outline.push(p[0], p[1], p[2]);
                centre[0] += p[0] / corners.length;
                centre[1] += p[1] / corners.length;
                centre[2] += p[2] / corners.length;
            }
            let area = 0;
            for (let i = 0; i < corners.length; i += 1) {
                const [a, b] = [corners[i], corners[(i + 1) % corners.length]];
                area += a[0] * b[2] - b[0] * a[2];
            }
            const normal = rotate(at.q, [0, 1, 0]);
            known.report = {
                id,
                upright: plane.orientation ? plane.orientation === 'vertical' : Math.abs(normal[1]) < 0.5,
                floor: false,
                centre: corners.length ? centre : at.p,
                normal,
                outline,
                area: Math.abs(area) / 2,
                changed: known.version,
                label: plane.semanticLabel ? String(plane.semanticLabel).toLowerCase() : null,
            };
            found.push(known.report);
        }
        // The floor: the one the browser calls the floor, or else the lowest
        // level surface facing up, well below where the phone started.
        const named = found.find((surface) => surface.label === 'floor');
        const floor = named || found
            .filter((surface) => !surface.upright && surface.normal[1] > 0.9 && surface.centre[1] < -0.3)
            .sort((a, b) => a.centre[1] - b.centre[1])[0];
        for (const surface of found)
            surface.floor = surface === floor;
        this.surfacesCache = found;
        return found;
    }
    meshes() {
        const frame = this.frame;
        const space = this.space;
        if (!frame || !space || this.meshesFrame === this.frameCount)
            return this.meshesCache;
        this.meshesFrame = this.frameCount;
        let meshes;
        try {
            meshes = frame.detectedMeshes;
        }
        catch {
            meshes = undefined;
        }
        if (!meshes)
            return this.meshesCache;
        const found = [];
        for (const mesh of meshes) {
            const pose = frame.getPose(mesh.meshSpace, space);
            if (!pose)
                continue;
            const at = placementOf$1(pose.transform);
            let known = this.meshesKnown.get(mesh);
            if (!known || known.time !== mesh.lastChangedTime) {
                // New, or changed in shape: what it is is worked out again.
                const label = mesh.semanticLabel ? String(mesh.semanticLabel).toLowerCase() : null;
                const box = label === 'global mesh' ? null : boxOfMesh(mesh.vertices);
                known = { id: known?.id ?? this.nextMeshId++, time: mesh.lastChangedTime, at, version: (known?.version ?? -1) + 1, label, box, report: null };
                this.meshesKnown.set(mesh, known);
            }
            else if (moved(known.at, at)) {
                known.at = at;
                known.version += 1;
                known.report = null;
            }
            if (!known.report) {
                const { box } = known;
                const inWorld = box ? { centre: add$1(at.p, rotate(at.q, box.centre)), rotation: [...at.q], size: [...box.size] } : null;
                known.report = {
                    id: known.id,
                    label: known.label,
                    room: known.label === 'global mesh' || (!box && mesh.vertices.length / 3 > 64),
                    position: [...at.p],
                    rotation: [...at.q],
                    vertices: mesh.vertices,
                    indices: mesh.indices,
                    box: inWorld,
                    changed: known.version,
                };
            }
            found.push(known.report);
        }
        this.meshesCache = found;
        return found;
    }
    /** A Meta Quest's room setup, from inside the AR view: once a session, as its browser allows. */
    async setUpRoom() {
        const session = this.session;
        if (!session || !this.can.roomSetup || this.roomAsked || typeof session.initiateRoomCapture !== 'function')
            return false;
        this.roomAsked = true;
        try {
            await session.initiateRoomCapture();
            return true;
        }
        catch (err) {
            console.warn('[QUAR] The headset did not start its room setup.', err);
            return false;
        }
    }
    /**
     * Make the anchor `object` is held on last beyond the session (a Meta
     * Quest's persistent anchors), once the browser has made it and placed it:
     * its handle, and where the thing sits against it.
     */
    async keepAnchor(object) {
        if (!this.can.keep)
            return null;
        const entry = this.held.get(object);
        if (!entry)
            return null;
        const until = Date.now() + KEEP_WAIT_MS;
        while ((!entry.anchor || !entry.relative) && !entry.unanchored && Date.now() < until && this.held.get(object) === entry) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const anchor = entry.anchor;
        const relative = entry.relative;
        if (this.held.get(object) !== entry || !anchor || !relative || typeof anchor.requestPersistentHandle !== 'function')
            return null;
        try {
            const handle = await anchor.requestPersistentHandle();
            return typeof handle === 'string' && handle ? { handle, relative: { p: [...relative.p], q: [...relative.q] } } : null;
        }
        catch (err) {
            console.warn('[QUAR] The browser did not keep the anchor.', err);
            return null;
        }
    }
    /** Hold `object` on an anchor kept before, where the browser gives it back. */
    async bringBack(object, kept) {
        const session = this.session;
        if (!session || !this.can.keep || typeof session.restorePersistentAnchor !== 'function')
            return false;
        let anchor;
        try {
            anchor = await session.restorePersistentAnchor(kept.handle);
        }
        catch {
            return false;
        }
        if (this.session !== session) {
            anchor.delete();
            return false;
        }
        this.release(object);
        this.held.set(object, {
            at: { p: [object.position.x, object.position.y, object.position.z], q: normalizeQuat([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]) },
            anchor,
            relative: { p: [...kept.relative.p], q: normalizeQuat([...kept.relative.q]) },
            tracked: false,
            unanchored: false,
            waiting: false,
        });
        return true;
    }
    async forgetAnchor(handle) {
        const session = this.session;
        if (!session || typeof session.deletePersistentAnchor !== 'function')
            return;
        try {
            await session.deletePersistentAnchor(handle);
        }
        catch {
            // Already gone.
        }
    }
    keptHandles() {
        const session = this.session;
        if (!session || !this.can.keep)
            return null;
        try {
            const handles = session.persistentAnchors;
            return handles ? [...handles] : null;
        }
        catch {
            return null;
        }
    }
    up() {
        return [0, 1, 0];
    }
    hold(object) {
        if (!this.session)
            return false;
        this.release(object);
        const at = {
            p: [object.position.x, object.position.y, object.position.z],
            q: normalizeQuat([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]),
        };
        const entry = { at, anchor: null, relative: null, tracked: false, unanchored: !this.can.anchors, waiting: this.can.anchors };
        this.held.set(object, entry);
        if (this.frame)
            this.anchor(object, entry, this.frame);
        return true;
    }
    /** Ask the browser for an anchor where `object` was put. */
    anchor(object, entry, frame) {
        entry.waiting = false;
        const space = this.space;
        if (!space || typeof frame.createAnchor !== 'function' || typeof XRRigidTransform === 'undefined') {
            entry.unanchored = true;
            return;
        }
        const { p, q } = entry.at;
        const asked = frame.createAnchor(new XRRigidTransform({ x: p[0], y: p[1], z: p[2] }, { x: q[0], y: q[1], z: q[2], w: q[3] }), space);
        if (!asked) {
            entry.unanchored = true;
            return;
        }
        asked.then((anchor) => {
            if (this.held.get(object) === entry)
                entry.anchor = anchor;
            else
                anchor.delete();
        }, () => {
            entry.unanchored = true;
        });
    }
    updateHeld(frame) {
        const space = this.space;
        if (!space)
            return;
        for (const [object, entry] of this.held) {
            if (entry.waiting)
                this.anchor(object, entry, frame);
            if (!entry.anchor)
                continue;
            entry.tracked = !frame.trackedAnchors || frame.trackedAnchors.has(entry.anchor);
            const pose = entry.tracked ? frame.getPose(entry.anchor.anchorSpace, space) : undefined;
            if (!pose) {
                entry.tracked = false;
                continue;
            }
            const anchorAt = placementOf$1(pose.transform);
            if (!entry.relative)
                entry.relative = chain(inverse(anchorAt), entry.at);
            const now = chain(anchorAt, entry.relative);
            object.position.set(now.p[0], now.p[1], now.p[2]);
            object.quaternion.set(now.q[0], now.q[1], now.q[2], now.q[3]);
        }
    }
    release(object) {
        const entry = this.held.get(object);
        if (!entry)
            return;
        entry.anchor?.delete();
        this.held.delete(object);
    }
    releaseAll() {
        for (const entry of this.held.values())
            entry.anchor?.delete();
        this.held.clear();
    }
    holds(object) {
        return this.held.has(object);
    }
    heldObjects() {
        return [...this.held.keys()];
    }
    located(object) {
        const entry = this.held.get(object);
        if (!entry)
            return false;
        // Without an anchor it stays where it was put, in a world the browser
        // keeps in place itself.
        return entry.unanchored || entry.anchor === null || entry.tracked;
    }
    updateLight(frame) {
        const probe = this.lightProbe;
        const space = this.space;
        const estimate = probe ? frame.getLightEstimate?.(probe) : null;
        if (!probe || !space || !estimate)
            return;
        const pose = frame.getPose(probe.probeSpace, space);
        const turn = pose ? placementOf$1(pose.transform).q : [0, 0, 0, 1];
        const d = estimate.primaryLightDirection;
        const i = estimate.primaryLightIntensity;
        const direction = d ? unit(rotate(turn, [d.x, d.y, d.z])) : null;
        this.lastLight = {
            direction,
            intensity: i ? [i.x, i.y, i.z] : [0, 0, 0],
            // In the probe's space, as the direction is: turned into the world.
            harmonics: estimate.sphericalHarmonicsCoefficients ? turnHarmonics(turn, estimate.sphericalHarmonicsCoefficients) : null,
        };
    }
    light() {
        return this.lastLight;
    }
    /** By the turn between the viewer's poses, which the browser keeps following by its motion sensors. */
    turnRate(now) {
        return this.turns.held(now);
    }
    /** The browser's AR keeps up with its own frames: too fast is 90 degrees a second there. */
    trackingRate() {
        return null;
    }
    details() {
        return null;
    }
    /** The browser's world is in metres: a phone's height has nothing to size. */
    setPhoneHeight() { }
}
/** The inverse of a 4x4 matrix in column order, or null if it has none. */
function invert4(m) {
    const inv = new Float32Array(16);
    inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
    inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
    inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
    inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
    inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
    inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
    inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
    inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
    inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
    inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
    inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
    inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
    inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
    inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
    inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
    inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
    const det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
    if (Math.abs(det) < 1e-12)
        return null;
    for (let i = 0; i < 16; i += 1)
        inv[i] /= det;
    return inv;
}

/**
 * The made-up room of the desktop preview, in the session's world: metres,
 * Y up, the origin where the view begins (1.5 m above the floor), facing
 * -Z. Its floor, walls and a table are surfaces, found as they come into
 * view, as a phone finds them; what a line of sight meets is worked out
 * here, the table's legs and edges included.
 */
/** The floor, 1.5 m below where the view begins, and the ceiling, 2.6 m above the floor. */
const FLOOR_Y = -1.5;
const CEILING_Y = 1.1;
/** The walls: a room 6 m wide and 6 m deep, most of it ahead. */
const ROOM = { minX: -3, maxX: 3, minZ: -4.5, maxZ: 1.5 };
/** The table: 1.2 by 0.8 m, 75 cm high, its near edge 1.2 m ahead. */
const TABLE = { minX: -0.6, maxX: 0.6, minZ: -2, maxZ: -1.2, top: FLOOR_Y + 0.75, thickness: 0.04, leg: 0.05, inset: 0.04 };
/** The table top's number: the top face of its slab. */
const TABLE_TOP = 2;
const PANELS = [
    { id: 1, label: 'floor', axis: 1, at: FLOOR_Y, facing: 1, from: [ROOM.minX, ROOM.minZ], to: [ROOM.maxX, ROOM.maxZ], surface: true },
    { id: TABLE_TOP, label: 'table', axis: 1, at: TABLE.top, facing: 1, from: [TABLE.minX, TABLE.minZ], to: [TABLE.maxX, TABLE.maxZ], surface: true },
    // Ahead, to the right, behind, to the left.
    { id: 3, label: 'wall', axis: 2, at: ROOM.minZ, facing: 1, from: [ROOM.minX, FLOOR_Y], to: [ROOM.maxX, CEILING_Y], surface: true },
    { id: 4, label: 'wall', axis: 0, at: ROOM.maxX, facing: -1, from: [FLOOR_Y, ROOM.minZ], to: [CEILING_Y, ROOM.maxZ], surface: true },
    { id: 5, label: 'wall', axis: 2, at: ROOM.maxZ, facing: -1, from: [ROOM.minX, FLOOR_Y], to: [ROOM.maxX, CEILING_Y], surface: true },
    { id: 6, label: 'wall', axis: 0, at: ROOM.minX, facing: 1, from: [FLOOR_Y, ROOM.minZ], to: [CEILING_Y, ROOM.maxZ], surface: true },
    { id: 7, label: 'ceiling', axis: 1, at: CEILING_Y, facing: -1, from: [ROOM.minX, ROOM.minZ], to: [ROOM.maxX, ROOM.maxZ], surface: false },
];
function tableBlocks() {
    const t = TABLE;
    const under = t.top - t.thickness;
    const blocks = [{ min: [t.minX, under, t.minZ], max: [t.maxX, t.top, t.maxZ], top: TABLE_TOP }];
    for (const x of [t.minX + t.inset, t.maxX - t.inset - t.leg]) {
        for (const z of [t.minZ + t.inset, t.maxZ - t.inset - t.leg]) {
            blocks.push({ min: [x, FLOOR_Y, z], max: [x + t.leg, under, z + t.leg], top: null });
        }
    }
    return blocks;
}
const BLOCKS = tableBlocks();
/** The other two axes of a panel, the lower-numbered first. */
function across(axis) {
    return axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
}
/** A point of a panel's plane, `a` and `b` along its other two axes. */
function pointOn(panel, a, b) {
    const point = [0, 0, 0];
    const [first, second] = across(panel.axis);
    point[panel.axis] = panel.at;
    point[first] = a;
    point[second] = b;
    return point;
}
function normalOf(panel) {
    const normal = [0, 0, 0];
    normal[panel.axis] = panel.facing;
    return normal;
}
/** A panel as the session reports a surface. `changed` is the frame it was found in. */
function surfaceOf(panel, changed) {
    const [a0, b0] = panel.from;
    const [a1, b1] = panel.to;
    const outline = [pointOn(panel, a0, b0), pointOn(panel, a1, b0), pointOn(panel, a1, b1), pointOn(panel, a0, b1)].flat();
    return {
        id: panel.id,
        upright: panel.axis !== 1,
        floor: panel.label === 'floor',
        centre: pointOn(panel, (a0 + a1) / 2, (b0 + b1) / 2),
        normal: normalOf(panel),
        outline,
        area: (a1 - a0) * (b1 - b0),
        changed,
        label: panel.label,
    };
}
/** Where the line from `origin` along `direction` (a unit vector) first meets something of the room, or null. */
function meet$1(origin, direction) {
    let best = null;
    for (const panel of PANELS) {
        // The table top is its slab's top face, below.
        if (panel.id === TABLE_TOP)
            continue;
        const along = direction[panel.axis];
        // Only from the side it faces.
        if (along * panel.facing >= 0)
            continue;
        const distance = (panel.at - origin[panel.axis]) / along;
        if (distance <= 1e-6 || (best && distance >= best.distance))
            continue;
        const position = [origin[0] + direction[0] * distance, origin[1] + direction[1] * distance, origin[2] + direction[2] * distance];
        const [first, second] = across(panel.axis);
        if (position[first] < panel.from[0] || position[first] > panel.to[0] || position[second] < panel.from[1] || position[second] > panel.to[1])
            continue;
        best = { distance, position, normal: normalOf(panel), panel };
    }
    for (const block of BLOCKS) {
        const met = enter(origin, direction, block);
        if (met && (!best || met.distance < best.distance))
            best = met;
    }
    return best;
}
/** Where a line enters a block from outside (the slab method), or null. */
function enter(origin, direction, block) {
    let near = -Infinity;
    let far = Infinity;
    let axis = -1;
    let side = 0;
    for (let i = 0; i < 3; i += 1) {
        const d = direction[i];
        if (Math.abs(d) < 1e-12) {
            if (origin[i] < block.min[i] || origin[i] > block.max[i])
                return null;
            continue;
        }
        const t1 = (block.min[i] - origin[i]) / d;
        const t2 = (block.max[i] - origin[i]) / d;
        const t0 = Math.min(t1, t2);
        if (t0 > near) {
            near = t0;
            axis = i;
            // The face entered faces back along the line.
            side = d > 0 ? -1 : 1;
        }
        far = Math.min(far, Math.max(t1, t2));
    }
    if (axis < 0 || near > far || near <= 1e-6)
        return null;
    const normal = [0, 0, 0];
    normal[axis] = side;
    const position = [origin[0] + direction[0] * near, origin[1] + direction[1] * near, origin[2] + direction[2] * near];
    const panel = block.top !== null && axis === 1 && side === 1 ? PANELS.find((p) => p.id === block.top) ?? null : null;
    return { distance: near, position, normal, panel };
}
/**
 * What a line of sight lands on, as the session reports it: a surface found
 * so far (`found`), or a leg or an edge of the table (no surface). Null
 * where it meets the ceiling, or a surface not yet found.
 */
function landing(origin, direction, found) {
    const met = meet$1(origin, direction);
    if (!met)
        return null;
    const { panel } = met;
    if (panel && (!panel.surface || !found(panel.id)))
        return null;
    return {
        position: met.position,
        normal: met.normal,
        upright: Math.abs(met.normal[1]) < 0.5,
        distance: met.distance,
        kind: 'surface',
        surface: panel ? panel.id : null,
        points: null,
    };
}
/** How many points of a panel are looked at to tell how much of it is in view. */
const GRID = 5;
/**
 * How much of a panel is in view: the share of a grid of its points that
 * fall inside the picture, in front of the camera at `eye`, within `reach`
 * metres, seen from the side it faces. `viewProjection` takes the world to
 * clip space (column by column, as WebGL and Three.js keep matrices).
 */
function shareInView(panel, eye, viewProjection, reach = 7) {
    if ((eye[panel.axis] - panel.at) * panel.facing <= 0)
        return 0;
    const m = viewProjection;
    let seen = 0;
    for (let i = 0; i < GRID; i += 1) {
        for (let j = 0; j < GRID; j += 1) {
            const a = panel.from[0] + ((i + 0.5) / GRID) * (panel.to[0] - panel.from[0]);
            const b = panel.from[1] + ((j + 0.5) / GRID) * (panel.to[1] - panel.from[1]);
            const [x, y, z] = pointOn(panel, a, b);
            if (Math.hypot(x - eye[0], y - eye[1], z - eye[2]) > reach)
                continue;
            const w = m[3] * x + m[7] * y + m[11] * z + m[15];
            if (w <= 1e-6)
                continue;
            const cx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
            const cy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
            if (Math.abs(cx) <= 1 && Math.abs(cy) <= 1)
                seen += 1;
        }
    }
    return seen / (GRID * GRID);
}
/** How long a surface has to be in view before it is found, in seconds, and how much of it. */
const FIND_AFTER = 0.4;
const FIND_SHARE = 0.1;
/** The surfaces of the room as they are found: each once enough of it has been in view for long enough. */
class Finding {
    constructor() {
        this.seen = new Map();
        this.found = new Map();
        this.list = [];
    }
    /** Look about for a frame: `seconds` since the last, from `eye`, with the camera's `viewProjection`. `frame` is this frame's number. */
    look(seconds, eye, viewProjection, frame) {
        let more = false;
        for (const panel of PANELS) {
            if (!panel.surface || this.found.has(panel.id))
                continue;
            if (shareInView(panel, eye, viewProjection) < FIND_SHARE)
                continue;
            const time = (this.seen.get(panel.id) ?? 0) + seconds;
            this.seen.set(panel.id, time);
            if (time >= FIND_AFTER) {
                this.found.set(panel.id, surfaceOf(panel, frame));
                more = true;
            }
        }
        if (more)
            this.list = PANELS.filter((panel) => this.found.has(panel.id)).map((panel) => this.found.get(panel.id));
    }
    has(id) {
        return this.found.has(id);
    }
    get surfaces() {
        return this.list;
    }
    /** Every surface found at once (`everything`), or none. */
    reset(everything = false) {
        this.seen.clear();
        this.found.clear();
        if (everything)
            for (const panel of PANELS)
                if (panel.surface)
                    this.found.set(panel.id, surfaceOf(panel, 0));
        this.list = PANELS.filter((panel) => this.found.has(panel.id)).map((panel) => this.found.get(panel.id));
    }
}

/**
 * Draws the desktop preview's made-up room with WebGL, on a canvas of its
 * own that stands behind the page's canvas as the camera's picture does on
 * a phone; or, in a headset's VR view, on the renderer's own context, into
 * each eye's view before Three.js draws the scene (`drawView`).
 * Everything in it is painted here: no picture is downloaded, and no copy
 * of Three.js is needed.
 */
const VERTEX$1 = `
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 projection;
uniform mat4 view;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  vNormal = normal;
  vUv = uv;
  gl_Position = projection * view * vec4(position, 1.0);
}
`;
const FRAGMENT$1 = `
precision mediump float;
uniform sampler2D map;
uniform float lit;
uniform vec3 sun;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  vec4 colour = texture2D(map, vUv);
  vec3 n = normalize(vNormal);
  // Light from the window on the left, from the room about, and thrown
  // back up from the floor onto the ceiling.
  float light = 0.62 + 0.18 * (0.5 + 0.5 * n.y) + 0.3 * max(dot(n, sun), 0.0) + 0.2 * max(-n.y, 0.0);
  gl_FragColor = vec4(colour.rgb * mix(1.0, light, lit), colour.a);
}
`;
/** Towards the window's light. */
const SUN = (() => {
    const v = [-0.55, 0.65, 0.15];
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
})();
/** The depth the room is drawn with, whatever the page's camera has: the room is 6 m across. */
const NEAR = 0.05;
const FAR = 30;
/** A pseudo-random sequence, the same every time: the room looks the same in every photo. */
function sequence(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const rgb = (r, g, b, a = 1) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;
/** A fine grain over what is painted: every pixel a little lighter or darker. */
function grain(c, size, random, amount) {
    const image = c.getImageData(0, 0, size, size);
    const data = image.data;
    for (let i = 0; i < data.length; i += 4) {
        const d = (random() - 0.5) * amount;
        data[i] += d;
        data[i + 1] += d;
        data[i + 2] += d;
    }
    c.putImageData(image, 0, 0);
}
function plain(r, g, b, amount = 0) {
    return (c, size, random) => {
        c.fillStyle = rgb(r, g, b);
        c.fillRect(0, 0, size, size);
        if (amount)
            grain(c, size, random, amount);
    };
}
/** Oak boards 20 cm wide, the texture two metres square; the joints of each row of boards fall where they fall, and repeat. */
const paintFloor = (c, size, random) => {
    const boards = 10;
    const width = size / boards;
    for (let i = 0; i < boards; i += 1) {
        const x = i * width;
        // Where this row's joints fall, round the tile.
        const joints = [];
        let at = random() * size * 0.5;
        while (at < size) {
            joints.push(at);
            at += size * (0.35 + random() * 0.45);
        }
        if (!joints.length)
            joints.push(0);
        for (let j = 0; j < joints.length; j += 1) {
            const start = joints[j];
            const end = j + 1 < joints.length ? joints[j + 1] : joints[0] + size;
            const tone = 0.86 + random() * 0.24;
            const warm = random() * 10;
            for (const offset of [0, -size]) {
                const top = start + offset;
                c.fillStyle = rgb(176 * tone + warm, 128 * tone, 82 * tone - warm / 2);
                c.fillRect(x, top, width, end - start);
                // Grain along the board.
                for (let k = 0; k < 7; k += 1) {
                    const gx = x + 3 + random() * (width - 6);
                    c.strokeStyle = rgb(92, 58, 32, 0.1 + random() * 0.12);
                    c.lineWidth = 0.6 + random() * 1.2;
                    c.beginPath();
                    c.moveTo(gx, top);
                    const wave = (random() - 0.5) * 4;
                    c.bezierCurveTo(gx + wave, top + (end - start) / 3, gx - wave, top + (2 * (end - start)) / 3, gx + wave / 2, top + end - start);
                    c.stroke();
                }
                c.fillStyle = rgb(66, 42, 24, 0.55);
                c.fillRect(x, top, width, 1.6);
            }
        }
        c.fillStyle = rgb(70, 46, 28, 0.5);
        c.fillRect(x, 0, 1.4, size);
    }
};
/** A woollen rug: a madder field, a navy border with a cream line, a medallion, and small diamonds. */
const paintRug = (c, size, random) => {
    const field = rgb(122, 46, 44);
    c.fillStyle = rgb(34, 44, 70);
    c.fillRect(0, 0, size, size);
    const border = size * 0.09;
    c.fillStyle = rgb(226, 214, 186);
    c.fillRect(border - 6, border - 6, size - 2 * border + 12, size - 2 * border + 12);
    c.fillStyle = field;
    c.fillRect(border, border, size - 2 * border, size - 2 * border);
    // Small diamonds round the border.
    c.fillStyle = rgb(192, 138, 62);
    const step = size / 16;
    for (let i = 0.5; i < 16; i += 1) {
        for (const [x, y] of [[i * step, border / 2], [i * step, size - border / 2], [border / 2, i * step], [size - border / 2, i * step]]) {
            c.beginPath();
            c.moveTo(x, y - border * 0.28);
            c.lineTo(x + border * 0.2, y);
            c.lineTo(x, y + border * 0.28);
            c.lineTo(x - border * 0.2, y);
            c.closePath();
            c.fill();
        }
    }
    // The medallion: diamonds inside one another.
    const middle = size / 2;
    for (const [reach, colour] of [[0.3, rgb(34, 44, 70)], [0.24, rgb(226, 214, 186)], [0.2, rgb(192, 138, 62)], [0.12, rgb(122, 46, 44)], [0.06, rgb(34, 44, 70)]]) {
        c.fillStyle = colour;
        c.beginPath();
        c.moveTo(middle, middle - size * reach);
        c.lineTo(middle + size * reach * 0.8, middle);
        c.lineTo(middle, middle + size * reach);
        c.lineTo(middle - size * reach * 0.8, middle);
        c.closePath();
        c.fill();
    }
    grain(c, size, random, 22);
};
/** Painted plaster. */
const paintWall = plain(218, 212, 200, 7);
/** Walnut, the grain along the texture's height. */
const paintWalnut = (c, size, random) => {
    c.fillStyle = rgb(98, 66, 44);
    c.fillRect(0, 0, size, size);
    for (let k = 0; k < 90; k += 1) {
        const x = random() * size;
        c.strokeStyle = random() < 0.5 ? rgb(62, 40, 26, 0.25) : rgb(140, 100, 70, 0.18);
        c.lineWidth = 0.6 + random() * 2;
        c.beginPath();
        c.moveTo(x, 0);
        const wave = (random() - 0.5) * 14;
        c.bezierCurveTo(x + wave, size / 3, x - wave, (2 * size) / 3, x, size);
        c.stroke();
    }
    grain(c, size, random, 8);
};
/** The view through the window: sky, a few clouds, hills and trees, in a white frame with a cross of glazing bars. */
const paintWindow = (c, size, random) => {
    const sky = c.createLinearGradient(0, 0, 0, size);
    sky.addColorStop(0, rgb(150, 194, 232));
    sky.addColorStop(1, rgb(220, 235, 246));
    c.fillStyle = sky;
    c.fillRect(0, 0, size, size);
    for (let k = 0; k < 5; k += 1) {
        const x = random() * size;
        const y = size * (0.1 + random() * 0.3);
        c.fillStyle = rgb(255, 255, 255, 0.55);
        for (let p = 0; p < 4; p += 1) {
            c.beginPath();
            c.ellipse(x + (p - 1.5) * size * 0.05, y + (random() - 0.5) * 8, size * 0.06, size * 0.025, 0, 0, Math.PI * 2);
            c.fill();
        }
    }
    c.fillStyle = rgb(128, 156, 146);
    c.beginPath();
    c.moveTo(0, size * 0.72);
    for (let x = 0; x <= size; x += size / 8)
        c.lineTo(x, size * (0.62 + random() * 0.1));
    c.lineTo(size, size);
    c.lineTo(0, size);
    c.fill();
    c.fillStyle = rgb(64, 104, 70);
    for (let k = 0; k < 26; k += 1) {
        c.beginPath();
        c.ellipse(random() * size, size * (0.8 + random() * 0.08), size * (0.04 + random() * 0.05), size * (0.07 + random() * 0.07), 0, 0, Math.PI * 2);
        c.fill();
    }
    c.fillStyle = rgb(86, 124, 80);
    c.fillRect(0, size * 0.88, size, size * 0.12);
    // The frame, and the glazing bars.
    const frame = size * 0.05;
    c.fillStyle = rgb(244, 243, 238);
    c.fillRect(0, 0, size, frame);
    c.fillRect(0, size - frame, size, frame);
    c.fillRect(0, 0, frame, size);
    c.fillRect(size - frame, 0, frame, size);
    c.fillRect(size / 2 - frame / 2, 0, frame, size);
    c.fillRect(0, size * 0.42 - frame / 3, size, (frame * 2) / 3);
};
/** A print of hills at sunset, in a white mount and a black frame. */
const paintHills = (c, size) => {
    c.fillStyle = rgb(30, 28, 26);
    c.fillRect(0, 0, size, size);
    const frame = size * 0.035;
    c.fillStyle = rgb(244, 242, 236);
    c.fillRect(frame, frame, size - 2 * frame, size - 2 * frame);
    const m = size * 0.12;
    const w = size - 2 * m;
    const sky = c.createLinearGradient(0, m, 0, size - m);
    sky.addColorStop(0, rgb(240, 200, 140));
    sky.addColorStop(1, rgb(232, 150, 106));
    c.fillStyle = sky;
    c.fillRect(m, m, w, w);
    c.fillStyle = rgb(248, 228, 176);
    c.beginPath();
    c.arc(m + w * 0.66, m + w * 0.42, w * 0.11, 0, Math.PI * 2);
    c.fill();
    for (const [height, colour, bend] of [[0.52, rgb(110, 143, 122), 0.3], [0.64, rgb(80, 111, 98), 0.55], [0.78, rgb(53, 81, 75), 0.2]]) {
        c.fillStyle = colour;
        c.beginPath();
        c.moveTo(m, m + w * (height + 0.06));
        c.bezierCurveTo(m + w * bend, m + w * (height - 0.12), m + w * (bend + 0.3), m + w * (height + 0.1), m + w, m + w * (height - 0.02));
        c.lineTo(m + w, m + w);
        c.lineTo(m, m + w);
        c.closePath();
        c.fill();
    }
};
/** A print of a few shapes, in a thin oak frame. */
const paintShapes = (c, size) => {
    c.fillStyle = rgb(150, 110, 70);
    c.fillRect(0, 0, size, size);
    const frame = size * 0.04;
    c.fillStyle = rgb(238, 232, 220);
    c.fillRect(frame, frame, size - 2 * frame, size - 2 * frame);
    c.fillStyle = rgb(47, 75, 124);
    c.fillRect(size * 0.2, size * 0.18, size * 0.34, size * 0.5);
    c.fillStyle = rgb(217, 164, 65);
    c.beginPath();
    c.arc(size * 0.62, size * 0.36, size * 0.16, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = rgb(180, 70, 47);
    c.beginPath();
    c.moveTo(size * 0.36, size * 0.82);
    c.lineTo(size * 0.6, size * 0.5);
    c.lineTo(size * 0.82, size * 0.82);
    c.closePath();
    c.fill();
};
/** A painted door with four panels and a handle. */
const paintDoor = (c, size) => {
    c.fillStyle = rgb(205, 198, 186);
    c.fillRect(0, 0, size, size);
    c.strokeStyle = rgb(150, 142, 130, 0.8);
    c.lineWidth = size * 0.012;
    for (const [x, y, w, h] of [[0.14, 0.06, 0.32, 0.4], [0.54, 0.06, 0.32, 0.4], [0.14, 0.54, 0.32, 0.4], [0.54, 0.54, 0.32, 0.4]]) {
        c.strokeRect(size * x, size * y, size * w, size * h);
    }
    c.fillStyle = rgb(120, 120, 124);
    c.beginPath();
    c.arc(size * 0.08, size * 0.5, size * 0.025, 0, Math.PI * 2);
    c.fill();
};
/** The shadow under the table: soft, darkest in the middle. */
const paintShadow = (c, size) => {
    const shade = c.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size / 2);
    shade.addColorStop(0, rgb(0, 0, 0, 0.42));
    shade.addColorStop(0.6, rgb(0, 0, 0, 0.22));
    shade.addColorStop(1, rgb(0, 0, 0, 0));
    c.fillStyle = shade;
    c.fillRect(0, 0, size, size);
};
const look = (size, paint, more = {}) => ({ size, paint, lit: true, over: false, blend: false, repeat: false, ...more });
const LOOKS = {
    floor: look(512, paintFloor, { repeat: true }),
    rug: look(512, paintRug, { over: true }),
    wall: look(256, paintWall, { repeat: true }),
    ceiling: look(32, plain(236, 234, 228)),
    skirting: look(16, plain(240, 238, 232)),
    walnut: look(256, paintWalnut, { repeat: true }),
    window: look(512, paintWindow, { lit: false, over: true }),
    sill: look(16, plain(244, 243, 238)),
    hills: look(512, paintHills),
    shapes: look(256, paintShapes),
    frame: look(16, plain(36, 32, 28)),
    oak: look(16, plain(150, 110, 70)),
    door: look(256, paintDoor),
    shadow: look(128, paintShadow, { over: true, blend: true }),
};
/** The faces of the room, by look, as they are put together. */
class Faces {
    constructor() {
        this.byLook = new Map();
    }
    /** A rectangle from its corners in order, facing `normal`, with the texture's place at each corner. */
    quad(name, corners, normal, uvs) {
        const out = this.byLook.get(name) ?? [];
        this.byLook.set(name, out);
        for (const i of [0, 1, 2, 0, 2, 3])
            out.push(...corners[i], ...normal, ...uvs[i]);
    }
    /**
     * A rectangle across `axis` at `at`, facing `facing`, from `(a0, b0)` to
     * `(a1, b1)` along the other two axes; `uv` gives the texture's place at
     * a point of it.
     */
    rect(name, axis, at, facing, a0, a1, b0, b1, uv) {
        const [first, second] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
        const point = (a, b) => {
            const p = [0, 0, 0];
            p[axis] = at;
            p[first] = a;
            p[second] = b;
            return p;
        };
        const corners = [point(a0, b0), point(a1, b0), point(a1, b1), point(a0, b1)];
        const normal = [0, 0, 0];
        normal[axis] = facing;
        this.quad(name, corners, normal, corners.map(uv));
    }
    /** A block's six faces; `front` names the look of the face that faces `frontFacing` along `frontAxis`, if any, with its own texture place. */
    block(name, min, max, metres = 1, front) {
        for (const axis of [0, 1, 2]) {
            const [first, second] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
            for (const facing of [-1, 1]) {
                const at = facing > 0 ? max[axis] : min[axis];
                const own = front && front.axis === axis && front.facing === facing;
                const uv = own ? front.uv : (p) => [p[first] / metres, p[second] / metres];
                this.rect(own ? front.name : name, axis, at, facing, min[first], max[first], min[second], max[second], uv);
            }
        }
    }
}
/** Everything the room is made of. */
function buildRoom() {
    const faces = new Faces();
    const { minX, maxX, minZ, maxZ } = ROOM;
    // The floor, its boards two metres a tile; the ceiling.
    faces.rect('floor', 1, FLOOR_Y, 1, minX, maxX, minZ, maxZ, (p) => [p[0] / 2, p[2] / 2]);
    faces.rect('ceiling', 1, CEILING_Y, -1, minX, maxX, minZ, maxZ, () => [0.5, 0.5]);
    // The walls, and a skirting board along each.
    const wallUv = (along) => (p) => [p[along] / 1.6, -p[1] / 1.6];
    faces.rect('wall', 2, minZ, 1, minX, maxX, FLOOR_Y, CEILING_Y, wallUv(0));
    faces.rect('wall', 2, maxZ, -1, minX, maxX, FLOOR_Y, CEILING_Y, wallUv(0));
    faces.rect('wall', 0, minX, 1, FLOOR_Y, CEILING_Y, minZ, maxZ, wallUv(2));
    faces.rect('wall', 0, maxX, -1, FLOOR_Y, CEILING_Y, minZ, maxZ, wallUv(2));
    const board = 0.08;
    const proud = 0.012;
    faces.block('skirting', [minX, FLOOR_Y, minZ], [maxX, FLOOR_Y + board, minZ + proud]);
    faces.block('skirting', [minX, FLOOR_Y, maxZ - proud], [maxX, FLOOR_Y + board, maxZ]);
    faces.block('skirting', [minX, FLOOR_Y, minZ], [minX + proud, FLOOR_Y + board, maxZ]);
    faces.block('skirting', [maxX - proud, FLOOR_Y, minZ], [maxX, FLOOR_Y + board, maxZ]);
    // The window on the left wall, seen from inside: its left towards +Z.
    const win = { y0: -0.55, y1: 0.75, z0: -3.3, z1: -1.5 };
    faces.rect('window', 0, minX + 0.004, 1, win.y0, win.y1, win.z0, win.z1, (p) => [(win.z1 - p[2]) / (win.z1 - win.z0), (win.y1 - p[1]) / (win.y1 - win.y0)]);
    faces.block('sill', [minX, win.y0 - 0.035, win.z0 - 0.08], [minX + 0.07, win.y0, win.z1 + 0.08]);
    // Two prints on the wall ahead, a few centimetres deep.
    const print = (name, edge, x0, x1, y0, y1) => faces.block(edge, [x0, y0, minZ], [x1, y1, minZ + 0.025], 1, {
        name,
        axis: 2,
        facing: 1,
        uv: (p) => [(p[0] - x0) / (x1 - x0), (y1 - p[1]) / (y1 - y0)],
    });
    print('hills', 'frame', -1.7, -0.5, -0.25, 0.55);
    print('shapes', 'oak', 0.55, 1.15, -0.05, 0.55);
    // A door on the right wall, seen from inside: its left towards -Z.
    const door = { z0: -1.3, z1: -0.4, y1: FLOOR_Y + 2.05 };
    faces.block('wall', [maxX - 0.02, FLOOR_Y, door.z0], [maxX, door.y1, door.z1], 1.6, {
        name: 'door',
        axis: 0,
        facing: -1,
        uv: (p) => [(p[2] - door.z0) / (door.z1 - door.z0), (door.y1 - p[1]) / (door.y1 - FLOOR_Y)],
    });
    // The rug, and the table on it with its shadow.
    const rug = { x0: -1.2, x1: 1.2, z0: -2.6, z1: -0.8 };
    faces.rect('rug', 1, FLOOR_Y + 0.003, 1, rug.x0, rug.x1, rug.z0, rug.z1, (p) => [(p[0] - rug.x0) / (rug.x1 - rug.x0), (p[2] - rug.z0) / (rug.z1 - rug.z0)]);
    const shade = { x0: TABLE.minX - 0.3, x1: TABLE.maxX + 0.3, z0: TABLE.minZ - 0.3, z1: TABLE.maxZ + 0.3 };
    faces.rect('shadow', 1, FLOOR_Y + 0.006, 1, shade.x0, shade.x1, shade.z0, shade.z1, (p) => [(p[0] - shade.x0) / (shade.x1 - shade.x0), (p[2] - shade.z0) / (shade.z1 - shade.z0)]);
    for (const block of BLOCKS)
        faces.block('walnut', block.min, block.max, 1);
    return faces;
}
/** The view matrix (world to camera, column by column) of a camera at `p` turned by `q`. */
function viewMatrix(p, q, out = new Float32Array(16)) {
    const [x, y, z, w] = q;
    const r00 = 1 - 2 * (y * y + z * z);
    const r01 = 2 * (x * y - z * w);
    const r02 = 2 * (x * z + y * w);
    const r10 = 2 * (x * y + z * w);
    const r11 = 1 - 2 * (x * x + z * z);
    const r12 = 2 * (y * z - x * w);
    const r20 = 2 * (x * z - y * w);
    const r21 = 2 * (y * z + x * w);
    const r22 = 1 - 2 * (x * x + y * y);
    out.set([
        r00, r01, r02, 0,
        r10, r11, r12, 0,
        r20, r21, r22, 0,
        -(r00 * p[0] + r10 * p[1] + r20 * p[2]),
        -(r01 * p[0] + r11 * p[1] + r21 * p[2]),
        -(r02 * p[0] + r12 * p[1] + r22 * p[2]),
        1,
    ]);
    return out;
}
/** `a * b`, both column by column. */
function multiply4(a, b, out = new Float32Array(16)) {
    for (let col = 0; col < 4; col += 1) {
        for (let row = 0; row < 4; row += 1) {
            let sum = 0;
            for (let k = 0; k < 4; k += 1)
                sum += a[k * 4 + row] * b[col * 4 + k];
            out[col * 4 + row] = sum;
        }
    }
    return out;
}
/** A camera's projection with the room's own depth range (a perspective one; anything else as it is). */
function roomProjection(projection, out = new Float32Array(16)) {
    for (let i = 0; i < 16; i += 1)
        out[i] = projection[i];
    if (out[11] === -1) {
        out[10] = -30.05 / (FAR - NEAR);
        out[14] = (-2 * FAR * NEAR) / (FAR - NEAR);
    }
    return out;
}
class RoomPainter {
    /**
     * On a canvas of its own; or, given a context (the renderer's), on that
     * one: the room is then drawn into whatever is bound (`drawView`), and the
     * owner of the context takes stock of its state afterwards (Three.js's
     * `renderer.resetState()`).
     */
    constructor(context) {
        this.batches = [];
        this.program = null;
        this.place = null;
        this.lost = false;
        this.projection = new Float32Array(16);
        this.contextLost = (event) => {
            // Ask for it back (on another's canvas, its owner does); until then nothing is drawn.
            if (!this.shared)
                event.preventDefault();
            this.lost = true;
        };
        this.contextRestored = () => {
            this.lost = false;
            for (const batch of this.batches) {
                batch.buffer = null;
                batch.texture = null;
            }
            this.build();
        };
        let gl = context ?? null;
        let canvas;
        if (gl) {
            canvas = gl.canvas;
        }
        else {
            canvas = document.createElement('canvas');
            gl = canvas.getContext('webgl', { alpha: false, antialias: true, depth: true, premultipliedAlpha: false, preserveDrawingBuffer: false });
        }
        if (!gl)
            throw new ARSessionError('This browser cannot draw the made-up room: it has no WebGL.');
        this.canvas = canvas;
        this.gl = gl;
        this.shared = Boolean(context);
        const faces = buildRoom();
        // In order: what lies on other surfaces after them, what shows through last.
        const names = [...faces.byLook.keys()].sort((a, b) => Number(LOOKS[a].over) - Number(LOOKS[b].over) || Number(LOOKS[a].blend) - Number(LOOKS[b].blend));
        let seed = 7;
        for (const name of names) {
            const look = LOOKS[name];
            const painted = document.createElement('canvas');
            painted.width = look.size;
            painted.height = look.size;
            const context2d = painted.getContext('2d');
            if (context2d)
                look.paint(context2d, look.size, sequence((seed += 101)));
            this.batches.push({ look, vertices: new Float32Array(faces.byLook.get(name) ?? []), canvas: painted, texture: null, buffer: null });
        }
        canvas.addEventListener('webglcontextlost', this.contextLost);
        canvas.addEventListener('webglcontextrestored', this.contextRestored);
        this.build();
    }
    /** The drawing buffer's size in pixels. */
    resize(width, height) {
        if (this.shared)
            return;
        if (this.canvas.width !== width)
            this.canvas.width = width;
        if (this.canvas.height !== height)
            this.canvas.height = height;
    }
    /** Draw the room as the camera with this projection (as Three.js keeps it) and view sees it. */
    draw(projection, view) {
        const { gl } = this;
        if (this.lost || !this.place || !this.program)
            return;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.clearColor(0.86, 0.85, 0.83, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        this.drawRoom(projection, view);
    }
    /**
     * On a shared context: everything in the framebuffer bound cleared (its
     * colour to the room's, its depth and stencil as new), with what the
     * owner may have left set that a clear or the room's drawing heeds set
     * as the room wants it. Call once a frame, before `drawView`. Whether the
     * room can be drawn.
     */
    clearShared() {
        const { gl } = this;
        if (this.lost || !this.place || !this.program || gl.isContextLost())
            return false;
        const two = isWebGL2(gl) ? gl : null;
        two?.bindVertexArray(null);
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        if (two)
            two.disable(two.RASTERIZER_DISCARD);
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.stencilMask(0xff);
        gl.depthRange(0, 1);
        gl.blendEquation(gl.FUNC_ADD);
        gl.clearColor(0.86, 0.85, 0.83, 1);
        gl.clearDepth(1);
        gl.clearStencil(0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
        return true;
    }
    /**
     * One view of the room into the framebuffer bound, within `viewport`
     * (x, y, width, height in its pixels), without clearing: a headset's eye.
     * `projection` is the view's own (the room's depth range is put in it),
     * `view` the world to the eye.
     */
    drawView(projection, view, viewport) {
        if (this.lost || !this.place || !this.program)
            return;
        const { gl } = this;
        gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
        this.drawRoom(projection, view);
    }
    drawRoom(projection, view) {
        const { gl, place, program } = this;
        if (!place || !program)
            return;
        gl.useProgram(program);
        gl.uniformMatrix4fv(place.projection, false, roomProjection(projection, this.projection));
        gl.uniformMatrix4fv(place.view, false, view);
        gl.uniform3fv(place.sun, SUN);
        gl.uniform1i(place.map, 0);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.disable(gl.CULL_FACE);
        gl.activeTexture(gl.TEXTURE0);
        gl.enableVertexAttribArray(place.position);
        gl.enableVertexAttribArray(place.normal);
        gl.enableVertexAttribArray(place.uv);
        for (const batch of this.batches) {
            if (!batch.buffer || !batch.texture || !batch.vertices.length)
                continue;
            const { look } = batch;
            if (look.over) {
                // Drawn forward of the surface it lies on.
                gl.enable(gl.POLYGON_OFFSET_FILL);
                gl.polygonOffset(-1, -4);
            }
            else {
                gl.disable(gl.POLYGON_OFFSET_FILL);
            }
            if (look.blend) {
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                gl.depthMask(false);
            }
            else {
                gl.disable(gl.BLEND);
                gl.depthMask(true);
            }
            gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
            gl.vertexAttribPointer(place.position, 3, gl.FLOAT, false, 32, 0);
            gl.vertexAttribPointer(place.normal, 3, gl.FLOAT, false, 32, 12);
            gl.vertexAttribPointer(place.uv, 2, gl.FLOAT, false, 32, 24);
            gl.bindTexture(gl.TEXTURE_2D, batch.texture);
            gl.uniform1f(place.lit, look.lit ? 1 : 0);
            gl.drawArrays(gl.TRIANGLES, 0, batch.vertices.length / 8);
        }
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        if (this.shared) {
            // The default vertex array as it was found.
            gl.disableVertexAttribArray(place.position);
            gl.disableVertexAttribArray(place.normal);
            gl.disableVertexAttribArray(place.uv);
            gl.bindBuffer(gl.ARRAY_BUFFER, null);
        }
    }
    dispose() {
        const { gl } = this;
        this.canvas.removeEventListener('webglcontextlost', this.contextLost);
        this.canvas.removeEventListener('webglcontextrestored', this.contextRestored);
        for (const batch of this.batches) {
            if (batch.buffer)
                gl.deleteBuffer(batch.buffer);
            if (batch.texture)
                gl.deleteTexture(batch.texture);
            batch.buffer = null;
            batch.texture = null;
        }
        if (this.program)
            gl.deleteProgram(this.program);
        this.program = null;
        this.place = null;
        // Another's context and canvas are the owner's to keep.
        if (this.shared)
            return;
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        this.canvas.remove();
    }
    /** The program, the buffers and the textures: at first, and again after the context was lost. */
    build() {
        const { gl } = this;
        const shader = (type, source) => {
            const made = gl.createShader(type);
            if (!made)
                throw new ARSessionError('The made-up room could not be drawn (no shader).');
            gl.shaderSource(made, source);
            gl.compileShader(made);
            if (!gl.getShaderParameter(made, gl.COMPILE_STATUS) && !gl.isContextLost()) {
                throw new ARSessionError(`The made-up room could not be drawn: ${gl.getShaderInfoLog(made) ?? 'its shader did not compile'}.`);
            }
            return made;
        };
        const program = gl.createProgram();
        if (!program)
            return;
        gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX$1));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT$1));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
            throw new ARSessionError(`The made-up room could not be drawn: ${gl.getProgramInfoLog(program) ?? 'its program did not link'}.`);
        }
        this.program = program;
        this.place = {
            position: gl.getAttribLocation(program, 'position'),
            normal: gl.getAttribLocation(program, 'normal'),
            uv: gl.getAttribLocation(program, 'uv'),
            projection: gl.getUniformLocation(program, 'projection'),
            view: gl.getUniformLocation(program, 'view'),
            map: gl.getUniformLocation(program, 'map'),
            lit: gl.getUniformLocation(program, 'lit'),
            sun: gl.getUniformLocation(program, 'sun'),
        };
        const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
        if (this.shared) {
            // Pictures read as they are, whatever the owner left set for its own.
            const two = isWebGL2(gl) ? gl : null;
            if (two) {
                two.bindBuffer(two.PIXEL_UNPACK_BUFFER, null);
                two.pixelStorei(two.UNPACK_ROW_LENGTH, 0);
                two.pixelStorei(two.UNPACK_SKIP_ROWS, 0);
                two.pixelStorei(two.UNPACK_SKIP_PIXELS, 0);
                two.pixelStorei(two.UNPACK_IMAGE_HEIGHT, 0);
            }
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
            gl.activeTexture(gl.TEXTURE0);
        }
        for (const batch of this.batches) {
            batch.buffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, batch.vertices, gl.STATIC_DRAW);
            batch.texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, batch.texture);
            if (batch.canvas)
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, batch.canvas);
            const wrap = batch.look.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            if (anisotropy) {
                const most = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
                gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, most));
            }
        }
    }
}
/** Whether a context is WebGL 2's (where `WebGL2RenderingContext` is known at all). */
function isWebGL2(gl) {
    return typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
}

/**
 * The made-up room all round in a headset's VR view: for a headset whose
 * browser has VR (`immersive-vr`) and no AR, as Apple Vision Pro's Safari
 * has. The desktop preview's room (`preview/room.ts`) is drawn into each eye
 * before Three.js draws the page's scene over it, at its real size, its
 * floor on the real floor where the browser knows where that is
 * (`local-floor`); the person walks and looks round in it with their own
 * body. The floor, the walls and the table top are found as they come into
 * view, as at a desk, and hit tests land on them; what is held stays put.
 *
 * Aimed as a headset's AR is: with the controller or hand that last acted
 * where there is one (a Meta Quest's, with `?tracking=vr`), else with the
 * middle of the view; and while a look-and-pinch lasts (Apple Vision Pro's
 * 'transient-pointer'), along where the eyes looked as the fingers met. A
 * press goes first to what is drawn in the view and takes it (the panel of
 * the page's controls, `Gestures`), as on the browser's AR.
 *
 * The room's depth is not the scene's: what the scene draws stands in front
 * of the room's surfaces, as it does in front of the camera's picture on a
 * phone (a door to the sea, a lake under the ice and a hive in a wall show
 * through them). The room's surfaces hide what is behind them only through
 * `RoomOccluder`, as a Quest's room does.
 *
 * No camera picture, no photos or video, no light estimate, nothing kept
 * between visits. Not tried on a headset of any kind: written against the
 * WebXR specification and tried on IWER.
 */
const placementOf = (transform) => ({
    p: [transform.position.x, transform.position.y, transform.position.z],
    q: normalizeQuat([transform.orientation.x, transform.orientation.y, transform.orientation.z, transform.orientation.w]),
});
/** Whether this browser offers a VR view (`immersive-vr`). */
async function vrSupported() {
    const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined;
    if (!xr || typeof xr.isSessionSupported !== 'function')
        return false;
    try {
        return await xr.isSessionSupported('immersive-vr');
    }
    catch {
        return false;
    }
}
/**
 * Whether a browser's user agent is WebKit's own (Safari, on a Mac, an
 * iPhone or Apple Vision Pro), not Chromium's, Firefox's or a Quest's.
 */
function webKitAgent(agent = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
    return /AppleWebKit\//.test(agent) && !/Chrome|Chromium|CriOS|Edg\/|EdgiOS|Firefox|FxiOS|OculusBrowser|SamsungBrowser|Quest/.test(agent);
}
/**
 * Whether 'auto' takes the made-up room in VR: a WebKit browser with VR and
 * no AR, which Apple Vision Pro's Safari is (called once AR has been found
 * wanting). A Quest's browser has AR, and keeps it.
 */
async function vrInsteadOfAR() {
    return webKitAgent() && (await vrSupported());
}
class VRBackend {
    constructor(options, host) {
        this.options = options;
        this.host = host;
        this.name = 'vr';
        this.units = 'metres';
        this.scaleFrom = 'metres';
        this.levelled = true;
        this.can = {
            surfaces: true,
            anchors: true,
            light: false,
            cameraPicture: false,
            overlay: false,
            worldSpace: true,
            photo: false,
            video: false,
            meshes: false,
            roomSetup: false,
            keep: false,
        };
        this.tracking = 'starting';
        this.session = null;
        this.space = null;
        this.viewer = null;
        this.painter = null;
        this.finding = new Finding();
        this.held = new Set();
        /** Whether the room's floor is on the real floor (`local-floor` granted). */
        this.floorKnown = false;
        /** The renderer's colour clear as the page had it: off while the room is drawn under the scene. */
        this.autoClearColor = null;
        this.lastTime = null;
        this.frames = 0;
        /** The inverse of the first view's projection, for lines of sight through points of the view. */
        this.unproject = null;
        this.view = new Float32Array(16);
        this.projection = new Float32Array(16);
        this.viewProjection = new Float32Array(16);
        /** The controllers and hands, each with its ray in the frame last drawn. */
        this.controllers = new Map();
        /** The one the person aims with: the one that last acted, or the first found (the right hand's, if any). */
        this.aiming = null;
        /** Looks-and-pinches going on, with their rays. */
        this.transient = new Map();
        /** The look-and-pinch begun last, while it lasts: what is aimed with where no controller is. */
        this.pinching = null;
        this.numbers = new WeakMap();
        this.nextNumber = 1;
        /** Presses taken by something drawn in the view, by the source pressing. */
        this.taken = new Map();
        this.onEnd = () => this.ended();
        this.onInputs = (event) => this.inputsChanged(event.added, event.removed);
        this.onSelectStart = (event) => {
            const source = event.inputSource;
            const ray = this.rayOf(source, event.frame);
            if (source.targetRayMode === 'transient-pointer') {
                this.pinching = source;
                this.transient.set(source, ray);
            }
            if (ray && this.host.pressStart(ray)) {
                this.taken.set(source, { id: ray.id, selected: false });
                return;
            }
            this.aimWith(source);
        };
        this.onSelect = (event) => {
            const source = event.inputSource;
            // Where the eyes and the hand are as the fingers part: what the page's select aims along.
            if (this.transient.has(source))
                this.transient.set(source, this.rayOf(source, event.frame) ?? this.transient.get(source) ?? null);
            const taken = this.taken.get(source);
            if (taken) {
                taken.selected = true;
                return;
            }
            this.aimWith(source);
            this.host.select();
        };
        this.onSelectEnd = (event) => {
            const source = event.inputSource;
            const taken = this.taken.get(source);
            this.transient.delete(source);
            if (this.pinching === source)
                this.pinching = null;
            if (!taken)
                return;
            this.taken.delete(source);
            this.host.pressEnd(taken.id, this.rayOf(source, event.frame), taken.selected);
        };
    }
    get ready() {
        return this.session !== null && this.viewer !== null;
    }
    async start() {
        if (this.options.cameraPicture === 'needed') {
            throw new ARSessionError('This page reads the camera\'s picture, and a VR view has none: try it on a phone.');
        }
        const xr = navigator.xr;
        if (!xr)
            throw new ARSessionError('This browser has no VR view.');
        const { renderer } = this.options;
        let session;
        try {
            // First thing: the browser grants VR only from inside a tap.
            session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
        }
        catch (err) {
            throw new ARSessionError('The browser did not start its VR view.', err);
        }
        this.session = session;
        // Heard from the first: the person may close the view as it opens.
        session.addEventListener('end', this.onEnd);
        const mustBeOpen = () => {
            if (this.session !== session)
                throw new ARSessionError('The VR view was closed before it had started.');
        };
        try {
            renderer.xr.enabled = true;
            renderer.xr.setReferenceSpaceType('local');
            // The older single layer: the room is drawn into its framebuffer.
            await withoutProjectionLayers(() => renderer.xr.setSession(session));
            mustBeOpen();
            // From here on after Three.js's own: as the session ends it puts its
            // size and its loop back, and only then does the page hear of it.
            session.removeEventListener('end', this.onEnd);
            session.addEventListener('end', this.onEnd);
            let space = renderer.xr.getReferenceSpace();
            // The room's floor on the real one where the browser knows where that
            // is: the session's origin then stands 1.5 m above the floor, under
            // where the head was, facing the way it faced.
            const floor = await session.requestReferenceSpace('local-floor').catch(() => null);
            mustBeOpen();
            this.floorKnown = false;
            if (floor && typeof XRRigidTransform === 'function') {
                space = floor.getOffsetReferenceSpace(new XRRigidTransform({ x: 0, y: -FLOOR_Y, z: 0 }));
                renderer.xr.setReferenceSpace(space);
                this.floorKnown = true;
            }
            this.space = space;
            this.painter = new RoomPainter(renderer.getContext());
            renderer.resetState();
        }
        catch (err) {
            const closed = this.session !== session;
            session.removeEventListener('end', this.onEnd);
            await session.end().catch(() => undefined);
            this.painter?.dispose();
            this.painter = null;
            this.session = null;
            this.space = null;
            renderer.xr.enabled = false;
            if (closed)
                throw new ARSessionError('The VR view was closed before it had started.', err);
            throw new ARSessionError('The browser started its VR view but the room could not be drawn in it.', err);
        }
        // The room is drawn first in each frame; the scene's colour clear would wipe it.
        this.autoClearColor = renderer.autoClearColor;
        renderer.autoClearColor = false;
        this.finding.reset();
        this.frames = 0;
        this.lastTime = null;
        session.addEventListener('select', this.onSelect);
        session.addEventListener('selectstart', this.onSelectStart);
        session.addEventListener('selectend', this.onSelectEnd);
        session.addEventListener('inputsourceschange', this.onInputs);
        this.inputsChanged(session.inputSources ? [...session.inputSources] : [], []);
    }
    async end() {
        const session = this.session;
        if (!session)
            return;
        await session.end().catch(() => undefined);
        // (Another may have begun as the page heard of the end.)
        if (this.session === session)
            this.ended();
    }
    ended() {
        const session = this.session;
        if (!session)
            return;
        session.removeEventListener('end', this.onEnd);
        session.removeEventListener('select', this.onSelect);
        session.removeEventListener('selectstart', this.onSelectStart);
        session.removeEventListener('selectend', this.onSelectEnd);
        session.removeEventListener('inputsourceschange', this.onInputs);
        this.controllers.clear();
        this.aiming = null;
        this.transient.clear();
        this.pinching = null;
        for (const taken of this.taken.values())
            this.host.pressEnd(taken.id, null, false);
        this.taken.clear();
        this.held.clear();
        this.finding.reset();
        const { renderer } = this.options;
        this.painter?.dispose();
        this.painter = null;
        if (this.autoClearColor !== null)
            renderer.autoClearColor = this.autoClearColor;
        this.autoClearColor = null;
        this.session = null;
        this.space = null;
        this.viewer = null;
        this.unproject = null;
        this.tracking = 'starting';
        renderer.xr.enabled = false;
        this.host.ended();
    }
    update(time, xrFrame) {
        if (!xrFrame || !this.session || !this.space)
            return false;
        const pose = xrFrame.getViewerPose(this.space);
        if (!pose) {
            this.tracking = 'lost';
            return false;
        }
        this.tracking = pose.emulatedPosition ? 'limited' : 'tracking';
        const seconds = this.lastTime === null ? 0 : Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
        this.lastTime = time;
        this.frames += 1;
        this.viewer = placementOf(pose.transform);
        // The camera as the page sees it in its callbacks (Three.js puts each
        // eye's own pose on its cameras as it draws).
        const camera = this.options.poseTarget ?? this.options.camera;
        camera.position.set(this.viewer.p[0], this.viewer.p[1], this.viewer.p[2]);
        camera.quaternion.set(this.viewer.q[0], this.viewer.q[1], this.viewer.q[2], this.viewer.q[3]);
        const first = pose.views[0];
        if (first) {
            this.unproject = invert4(first.projectionMatrix);
            // What of the room comes into view is found, as at a desk.
            roomProjection(first.projectionMatrix, this.projection);
            this.view.set(first.transform.inverse.matrix);
            multiply4(this.projection, this.view, this.viewProjection);
            const at = first.transform.position;
            this.finding.look(seconds, [at.x, at.y, at.z], this.viewProjection, this.frames);
        }
        for (const source of this.controllers.keys())
            this.controllers.set(source, this.rayOf(source, xrFrame));
        for (const source of this.transient.keys())
            this.transient.set(source, this.rayOf(source, xrFrame) ?? this.transient.get(source) ?? null);
        this.drawRoom(pose);
        return true;
    }
    /**
     * The room into each eye's part of the browser's framebuffer, before the
     * scene: cleared to the room's colour, then drawn. Three.js's state is
     * put back as it was (`resetState`, its render target bound again), and it
     * clears only the depth and stencil before it draws the scene
     * (`autoClearColor` is off meanwhile).
     */
    drawRoom(pose) {
        const { painter, session } = this;
        const layer = session?.renderState.baseLayer;
        if (!painter || !layer)
            return;
        const { renderer } = this.options;
        const gl = renderer.getContext();
        const target = renderer.getRenderTarget();
        try {
            gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
            if (!painter.clearShared())
                return;
            for (const view of pose.views) {
                const viewport = layer.getViewport(view);
                if (!viewport || viewport.width <= 0 || viewport.height <= 0)
                    continue;
                painter.drawView(view.projectionMatrix, view.transform.inverse.matrix, [viewport.x, viewport.y, viewport.width, viewport.height]);
            }
        }
        finally {
            renderer.resetState();
            renderer.setRenderTarget(target);
        }
    }
    afterFrame() {
        // Nothing kept for one frame only.
    }
    /** The way through a point of the first eye's view, in the viewer's own axes. */
    directionThrough(x, y) {
        const m = this.unproject;
        if (!m)
            return null;
        const nx = 2 * x - 1;
        const ny = 1 - 2 * y;
        const px = m[0] * nx + m[4] * ny - m[8] + m[12];
        const py = m[1] * nx + m[5] * ny - m[9] + m[13];
        const pz = m[2] * nx + m[6] * ny - m[10] + m[14];
        const pw = m[3] * nx + m[7] * ny - m[11] + m[15];
        if (Math.abs(pw) < 1e-12)
            return null;
        return unit([px / pw, py / pw, pz / pw]);
    }
    /** What a line lands on in the room: a surface found, a leg or an edge of the table; null elsewhere. */
    landingAlong(origin, direction) {
        return landing(origin, direction, (id) => this.finding.has(id));
    }
    hitTest(x, y) {
        const { viewer } = this;
        if (!viewer)
            return null;
        const local = this.directionThrough(x, y);
        return local ? this.landingAlong(viewer.p, rotate(viewer.q, local)) : null;
    }
    aim() {
        const ray = this.pointer();
        return ray ? this.landingAlong(ray.origin, ray.direction) : this.hitTest(0.5, 0.5);
    }
    /** The controller or hand aimed with; else a look-and-pinch while it lasts. */
    pointer() {
        const controller = this.aiming ? this.controllers.get(this.aiming) : undefined;
        if (controller)
            return controller;
        return this.pinching ? this.transient.get(this.pinching) ?? null : null;
    }
    pointers() {
        const rays = [];
        for (const ray of this.controllers.values())
            if (ray)
                rays.push(ray);
        for (const ray of this.transient.values())
            if (ray)
                rays.push(ray);
        return rays;
    }
    /** Where `source` points in `xrFrame`, in the session's world; null where the browser does not say. */
    rayOf(source, xrFrame) {
        const space = this.space;
        if (!xrFrame || !space)
            return null;
        let pose;
        try {
            pose = xrFrame.getPose(source.targetRaySpace, space);
        }
        catch {
            // A frame that is no longer active (an event's, read late).
            pose = null;
        }
        if (!pose)
            return null;
        let id = this.numbers.get(source);
        if (id === undefined) {
            id = this.nextNumber++;
            this.numbers.set(source, id);
        }
        const at = placementOf(pose.transform);
        const hand = source.handedness === 'left' || source.handedness === 'right' ? source.handedness : 'none';
        const ray = { origin: at.p, direction: rotate(at.q, [0, 0, -1]), hand, id };
        if (source.targetRayMode === 'transient-pointer')
            ray.transient = true;
        return ray;
    }
    /** Controllers and hands come and go; each that points ('tracked-pointer') is followed. */
    inputsChanged(added, removed) {
        for (const source of removed) {
            this.controllers.delete(source);
            if (this.aiming === source)
                this.aiming = null;
            this.transient.delete(source);
            if (this.pinching === source)
                this.pinching = null;
            const taken = this.taken.get(source);
            if (taken) {
                this.taken.delete(source);
                this.host.pressEnd(taken.id, null, false);
            }
        }
        for (const source of added) {
            if (source.targetRayMode === 'tracked-pointer' && !this.controllers.has(source))
                this.controllers.set(source, null);
        }
        if (!this.aiming || !this.controllers.has(this.aiming)) {
            const all = [...this.controllers.keys()];
            this.aiming = all.find((source) => source.handedness === 'right') ?? all[0] ?? null;
        }
    }
    /** Aim with `source` from now on, if it is a controller or a hand. */
    aimWith(source) {
        if (this.controllers.has(source))
            this.aiming = source;
    }
    surfaces() {
        return this.session ? this.finding.surfaces : [];
    }
    up() {
        return [0, 1, 0];
    }
    /** What is held stays put: nothing here ever puts its world right. */
    hold(object) {
        this.held.add(object);
        return true;
    }
    release(object) {
        this.held.delete(object);
    }
    releaseAll() {
        this.held.clear();
    }
    holds(object) {
        return this.held.has(object);
    }
    heldObjects() {
        return [...this.held];
    }
    located(object) {
        return this.held.has(object);
    }
    light() {
        return null;
    }
    /** A headset follows a turn of the head by itself. */
    turnRate() {
        return null;
    }
    trackingRate() {
        return null;
    }
    details() {
        return null;
    }
    /** The room is in metres: a phone's height has nothing to size. */
    setPhoneHeight() { }
    /** Whether the room's floor stands on the real floor (the browser said where that is). */
    get onTheRealFloor() {
        return this.floorKnown;
    }
    cameraPicture() {
        return null;
    }
    cameraFrame() {
        return null;
    }
    /** No photos in VR. */
    compose() {
        return false;
    }
}

/**
 * How a person looks round and walks in the desktop preview's made-up room:
 * drag on the view to look round (the room keeps up with the pointer), W A S D
 * or the arrow keys to walk, Q and E to crouch and rise, Shift to hurry, the
 * wheel to step forward or back. A click on the view that does not drag is a
 * select, as a tap on a phone's AR view is. A press or a wheel turn that the
 * gestures helper took (on the thing it moves) does not turn the view or
 * walk; a click on the thing is still a select.
 */
/** Walking pace, and how fast the eye rises or sinks, in metres a second. */
const WALK = 1.2;
const RISE = 0.6;
/** How near a wall or the table the eye may come, in metres. */
const KEEP_OFF = 0.3;
/** How low and how high the eye may be above the floor. */
const LOWEST = 0.3;
const HIGHEST = 1.9;
/** How far up or down the view may look: just short of straight. */
const STEEPEST = (85 * Math.PI) / 180;
/** A click: moved less than this many pixels, in less than this long. */
const CLICK_PX = 6;
const CLICK_MS = 500;
const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const DOWN = ['KeyQ'];
const UP = ['KeyE'];
const HURRY = ['ShiftLeft', 'ShiftRight'];
const WALKING_KEYS = new Set([...FORWARD, ...BACK, ...LEFT, ...RIGHT, ...DOWN, ...UP, ...HURRY]);
function editing(target) {
    if (!(target instanceof Element))
        return false;
    return Boolean(target.closest('input, select, textarea, [contenteditable]'));
}
class PreviewControls {
    constructor(stage, clicked) {
        this.stage = stage;
        this.clicked = clicked;
        /** Where the eye is. */
        this.position = [0, 0, 0];
        /** How far the view has turned left from -Z, and looks up, in radians. */
        this.yaw = 0;
        this.pitch = 0;
        /** Radians of turn for each pixel dragged: set so that the room keeps up with the pointer. */
        this.turnPerPixel = 0.002;
        this.keys = new Set();
        /** The press under way; `taken` where the gestures helper has it, and the view does not turn. */
        this.drag = null;
        this.press = (event) => {
            if (event.button !== 0 || this.drag)
                return;
            if (isThePages(event.target))
                return;
            this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, travelled: 0, at: performance.now(), taken: eventTaken(event) };
            try {
                this.stage.setPointerCapture(event.pointerId);
            }
            catch {
                // A pointer that has already gone: the drag ends with it.
            }
        };
        this.slide = (event) => {
            const drag = this.drag;
            if (!drag || event.pointerId !== drag.id)
                return;
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            drag.x = event.clientX;
            drag.y = event.clientY;
            drag.travelled += Math.hypot(dx, dy);
            // A thing dragged by the gestures helper, not the room.
            if (drag.taken)
                return;
            // The room is dragged: to the right, and the view turns left.
            this.yaw += dx * this.turnPerPixel;
            this.pitch = Math.max(-STEEPEST, Math.min(STEEPEST, this.pitch + dy * this.turnPerPixel));
        };
        this.lift = (event) => {
            const drag = this.drag;
            if (!drag || event.pointerId !== drag.id)
                return;
            this.drag = null;
            if (event.type === 'pointerup' && drag.travelled < CLICK_PX && performance.now() - drag.at < CLICK_MS)
                this.clicked();
        };
        this.roll = (event) => {
            if (eventTaken(event) || isThePages(event.target))
                return;
            event.preventDefault();
            // Lines, pages or pixels; up (away from the person) is forward.
            const per = event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.002;
            this.stepForward(Math.max(-0.5, Math.min(0.5, -event.deltaY * per)));
        };
        this.keyDown = (event) => {
            if (!WALKING_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey || editing(event.target))
                return;
            this.keys.add(event.code);
            // The arrows would scroll the page as well.
            if (event.code.startsWith('Arrow'))
                event.preventDefault();
        };
        this.keyUp = (event) => {
            this.keys.delete(event.code);
        };
        this.letGo = () => {
            this.keys.clear();
            this.drag = null;
        };
    }
    attach() {
        this.stage.addEventListener('pointerdown', this.press);
        this.stage.addEventListener('pointermove', this.slide);
        this.stage.addEventListener('pointerup', this.lift);
        this.stage.addEventListener('pointercancel', this.lift);
        this.stage.addEventListener('wheel', this.roll, { passive: false });
        window.addEventListener('keydown', this.keyDown);
        window.addEventListener('keyup', this.keyUp);
        window.addEventListener('blur', this.letGo);
    }
    detach() {
        this.stage.removeEventListener('pointerdown', this.press);
        this.stage.removeEventListener('pointermove', this.slide);
        this.stage.removeEventListener('pointerup', this.lift);
        this.stage.removeEventListener('pointercancel', this.lift);
        this.stage.removeEventListener('wheel', this.roll);
        window.removeEventListener('keydown', this.keyDown);
        window.removeEventListener('keyup', this.keyUp);
        window.removeEventListener('blur', this.letGo);
        this.letGo();
    }
    /** Walk for `seconds` with the keys held. */
    step(seconds) {
        const held = (codes) => (codes.some((code) => this.keys.has(code)) ? 1 : 0);
        const forward = held(FORWARD) - held(BACK);
        const side = held(RIGHT) - held(LEFT);
        const rise = held(UP) - held(DOWN);
        if (!forward && !side && !rise)
            return;
        const pace = WALK * (held(HURRY) ? 2 : 1) * seconds;
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        const before = [...this.position];
        this.position[0] += (-sin * forward + cos * side) * pace;
        this.position[2] += (-cos * forward - sin * side) * pace;
        this.position[1] += rise * RISE * seconds;
        this.keepInside(before);
    }
    /** The way the view faces: turned left by `yaw`, then up by `pitch`. */
    quaternion() {
        const sy = Math.sin(this.yaw / 2);
        const cy = Math.cos(this.yaw / 2);
        const sp = Math.sin(this.pitch / 2);
        const cp = Math.cos(this.pitch / 2);
        // About +Y, then about the turned +X.
        return [cy * sp, sy * cp, -sy * sp, cy * cp];
    }
    /** Step forward (or back, if negative) along the way the view faces, level. */
    stepForward(metres) {
        const before = [...this.position];
        this.position[0] -= Math.sin(this.yaw) * metres;
        this.position[2] -= Math.cos(this.yaw) * metres;
        this.keepInside(before);
    }
    /** Keep the eye in the room, above the floor, and out of the table, which it came at from `before`. */
    keepInside(before) {
        const p = this.position;
        p[0] = Math.min(ROOM.maxX - KEEP_OFF, Math.max(ROOM.minX + KEEP_OFF, p[0]));
        p[2] = Math.min(ROOM.maxZ - KEEP_OFF, Math.max(ROOM.minZ + KEEP_OFF, p[2]));
        p[1] = Math.min(FLOOR_Y + HIGHEST, Math.max(FLOOR_Y + LOWEST, p[1]));
        const x0 = TABLE.minX - KEEP_OFF;
        const x1 = TABLE.maxX + KEEP_OFF;
        const z0 = TABLE.minZ - KEEP_OFF;
        const z1 = TABLE.maxZ + KEEP_OFF;
        if (p[0] <= x0 || p[0] >= x1 || p[2] <= z0 || p[2] >= z1)
            return;
        // Back out on the side it came from (a long step must not carry it
        // through), else the way it went in least.
        if (before[2] >= z1)
            p[2] = z1;
        else if (before[2] <= z0)
            p[2] = z0;
        else if (before[0] <= x0)
            p[0] = x0;
        else if (before[0] >= x1)
            p[0] = x1;
        else {
            const least = Math.min(p[0] - x0, x1 - p[0], z1 - p[2], p[2] - z0);
            if (least === p[0] - x0)
                p[0] = x0;
            else if (least === x1 - p[0])
                p[0] = x1;
            else if (least === z1 - p[2])
                p[2] = z1;
            else
                p[2] = z0;
        }
    }
}

/**
 * The desktop preview: a made-up room instead of a camera, for working on a
 * page's scene at a desk. The room is drawn behind the page's canvas as the
 * camera's picture is on a phone; the person looks round by dragging and
 * walks with the keys (`PreviewControls`). Everything comes out in the
 * session's world as on the browser's AR: metres, levelled, the floor 1.5 m
 * below where the view began. The floor, the walls and the table top are
 * found as they come into view, and hit tests land on them; what is held
 * stays put, since nothing here ever puts its world right.
 *
 * It runs only where a page asks for it (`prefer: 'preview'`, or
 * `?tracking=preview` through `preferenceFromAddress`): 'auto' never picks
 * it. There is no camera picture here, no light estimate and no engine.
 */
/** The camera's field of view along the longer side of the view, in degrees: a phone's camera's. */
const FIELD_OF_VIEW = 70;
/** The drawing buffer's pixels for a pixel of the page, at most. */
const MOST_PIXEL_RATIO = 2;
class PreviewBackend {
    constructor(options, host) {
        this.options = options;
        this.host = host;
        this.name = 'preview';
        this.units = 'metres';
        this.scaleFrom = 'metres';
        this.levelled = true;
        this.tracking = 'starting';
        this.painter = null;
        this.controls = null;
        this.finding = new Finding();
        this.held = new Set();
        this.started = false;
        this.lastTime = null;
        this.frames = 0;
        this.view = new Float32Array(16);
        this.projection = new Float32Array(16);
        this.viewProjection = new Float32Array(16);
        this.fitToStage = () => this.fit();
        this.stopSizing = null;
        /** The stage as the drawing was last fitted to it, and whether it may have another size since. */
        this.stageSize = { width: 0, height: 0 };
        this.stageChanged = false;
        this.can = {
            surfaces: true,
            anchors: true,
            light: false,
            cameraPicture: false,
            overlay: true,
            worldSpace: false,
            photo: true,
            video: canRecord(),
            meshes: false,
            roomSetup: false,
            keep: false,
        };
    }
    get ready() {
        return this.started;
    }
    async start() {
        if (this.options.cameraPicture === 'needed') {
            throw new ARSessionError('The made-up room has no camera picture to hand over, and this page needs one. Try it on a phone.');
        }
        const painter = new RoomPainter();
        const { canvas } = painter;
        canvas.className = 'stage-layer backdrop';
        Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', pointerEvents: 'none' });
        this.options.stage.prepend(canvas);
        this.painter = painter;
        const controls = new PreviewControls(this.options.stage, () => this.host.select());
        controls.attach();
        this.controls = controls;
        this.finding.reset();
        this.frames = 0;
        this.lastTime = null;
        window.addEventListener('resize', this.fitToStage);
        this.stopSizing = watchStage(this.options.stage, () => {
            this.stageChanged = true;
        });
        this.fit();
        this.place(controls);
        this.started = true;
        this.tracking = 'tracking';
    }
    async end() {
        window.removeEventListener('resize', this.fitToStage);
        this.stopSizing?.();
        this.stopSizing = null;
        this.controls?.detach();
        this.controls = null;
        this.painter?.dispose();
        this.painter = null;
        this.held.clear();
        this.finding.reset();
        this.started = false;
        this.tracking = 'starting';
    }
    update(time) {
        const { controls, painter } = this;
        if (!this.started || !controls || !painter)
            return false;
        const seconds = this.lastTime === null ? 0 : Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
        this.lastTime = time;
        if (this.stageChanged) {
            // Before the frame is drawn, not after: a canvas given a size is blank.
            this.stageChanged = false;
            const { width, height } = this.options.stage.getBoundingClientRect();
            if (width !== this.stageSize.width || height !== this.stageSize.height)
                this.fit();
        }
        controls.step(seconds);
        this.place(controls);
        // The room as the page's camera sees it: its projection, and the pose just put on it.
        const camera = this.options.camera;
        roomProjection(camera.projectionMatrix.elements, this.projection);
        viewMatrix(controls.position, controls.quaternion(), this.view);
        multiply4(this.projection, this.view, this.viewProjection);
        this.frames += 1;
        this.finding.look(seconds, controls.position, this.viewProjection, this.frames);
        painter.draw(camera.projectionMatrix.elements, this.view);
        return true;
    }
    afterFrame() {
        // Nothing kept for one frame only.
    }
    /** The pose on the camera (or what holds it), from where the person stands and looks. */
    place(controls) {
        const target = this.options.poseTarget ?? this.options.camera;
        const [x, y, z] = controls.position;
        const [qx, qy, qz, qw] = controls.quaternion();
        target.position.set(x, y, z);
        target.quaternion.set(qx, qy, qz, qw);
    }
    /** The stage's size for the drawing, and a phone camera's view of it. */
    fit() {
        const { renderer, camera, stage } = this.options;
        const { width, height } = stage.getBoundingClientRect();
        if (width <= 0 || height <= 0)
            return;
        this.stageSize = { width, height };
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        // 70 degrees along the longer side, as a phone's camera sees.
        const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
        camera.fov = (360 / Math.PI) * Math.atan(height >= width ? half : (half * height) / width);
        camera.updateProjectionMatrix();
        const ratio = Math.min(MOST_PIXEL_RATIO, window.devicePixelRatio || 1);
        this.painter?.resize(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
        // The room keeps up with the pointer: a drag across the view's height turns the view by its field of view.
        if (this.controls)
            this.controls.turnPerPixel = (camera.fov * Math.PI) / 180 / height;
    }
    /** Through a point of the stage: the line of sight from the camera. */
    lineOfSight(x, y) {
        const { controls } = this;
        if (!controls)
            return null;
        const p = this.options.camera.projectionMatrix.elements;
        const ndcX = 2 * x - 1;
        const ndcY = 1 - 2 * y;
        const along = [(ndcX + p[8]) / p[0], (ndcY + p[9]) / p[5], -1];
        const length = Math.hypot(along[0], along[1], along[2]);
        const direction = rotate(controls.quaternion(), [along[0] / length, along[1] / length, along[2] / length]);
        return { origin: [...controls.position], direction };
    }
    hitTest(x, y) {
        if (!this.started)
            return null;
        const line = this.lineOfSight(x, y);
        return line ? landing(line.origin, line.direction, (id) => this.finding.has(id)) : null;
    }
    /** As on a phone, the person aims with the middle of the view. */
    aim() {
        return this.hitTest(0.5, 0.5);
    }
    pointer() {
        return null;
    }
    pointers() {
        return [];
    }
    surfaces() {
        return this.started ? this.finding.surfaces : [];
    }
    up() {
        return [0, 1, 0];
    }
    hold(object) {
        this.held.add(object);
        return true;
    }
    release(object) {
        this.held.delete(object);
    }
    releaseAll() {
        this.held.clear();
    }
    holds(object) {
        return this.held.has(object);
    }
    heldObjects() {
        return [...this.held];
    }
    located(object) {
        return this.held.has(object);
    }
    light() {
        return null;
    }
    /** A view turned by dragging is never too fast: the room is drawn, not followed. */
    turnRate() {
        return null;
    }
    /** Nothing is tracked. */
    trackingRate() {
        return null;
    }
    details() {
        return null;
    }
    /** The made-up room is in metres: a phone's height has nothing to size. */
    setPhoneHeight() { }
    cameraPicture() {
        return null;
    }
    /** A made-up room has no camera to look at. */
    cameraFrame() {
        return null;
    }
    compose(canvas, longest) {
        const { painter } = this;
        const drawn = this.options.renderer.domElement;
        if (!painter || !drawn.width || !drawn.height)
            return false;
        const size = pictureSizeFor(drawn.width, drawn.height, longest);
        if (canvas.width !== size.width || canvas.height !== size.height) {
            canvas.width = size.width;
            canvas.height = size.height;
        }
        const context = canvas.getContext('2d');
        if (!context)
            return false;
        // The room fills the stage as the page's canvas does; the scene, just drawn, goes over it.
        context.drawImage(painter.canvas, 0, 0, size.width, size.height);
        context.drawImage(drawn, 0, 0, size.width, size.height);
        return true;
    }
}

/**
 * One AR session, written once, run by whichever back end the phone has.
 *
 * - **The engine** (this project's Rust core): the camera through
 *   `getUserMedia`, the picture behind the page's canvas, the phone's pose
 *   worked out from the picture and the motion sensors. Runs on an iPhone,
 *   and anywhere else with a camera.
 * - **WebXR** (the browser's own AR, `immersive-ar`): Chrome and Samsung
 *   Internet on an Android phone with Google's ARCore, and headset browsers.
 *   The browser shows the picture and knows where the phone is, in metres.
 *
 * Both describe one world (Y up, the origin where the phone was when the
 * session started, -Z the way it faced then), and the session owns the
 * frame loop and the drawing, because the browser's AR insists on that.
 *
 * @example
 * ```typescript
 * const session = await ARSession.create({ renderer, scene, camera, stage, engine: loadEngine });
 * session.onFrame(() => {
 *   const hit = session.hitTest(); // the middle of the screen
 *   reticle.visible = Boolean(hit);
 *   if (hit) reticle.position.fromArray(hit.position);
 * });
 * button.onclick = () => session.start(); // from a tap
 * ```
 */
/** How long a headset is given to report its room before it is taken to have none set up (`roomEmpty`). */
const ROOM_EMPTY_AFTER_MS = 4000;
/** A set of callbacks; `add` returns the function that removes one again. */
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
    get size() {
        return this.list.size;
    }
}
/** The back end to prefer, from a page's address: `?tracking=engine`, `?tracking=webxr`, `?tracking=preview` or `?tracking=vr`. */
function preferenceFromAddress(search = typeof location !== 'undefined' ? location.search : '') {
    const asked = new URLSearchParams(search).get('tracking');
    return asked === 'engine' || asked === 'webxr' || asked === 'preview' || asked === 'vr' ? asked : 'auto';
}
/** Where the engine's tracker is to run, from a page's address: `?thread=page` or `?thread=worker`. */
function threadFromAddress(search = typeof location !== 'undefined' ? location.search : '') {
    const asked = new URLSearchParams(search).get('thread');
    return asked === 'page' || asked === 'worker' ? asked : 'auto';
}
class ARSession {
    /**
     * Whether this browser has AR of its own (`immersive-ar`). Ask before the
     * tap, to say on the start button what will run.
     */
    static supportsWebXR() {
        return webxrSupported();
    }
    /**
     * Whether this browser has a VR view (`immersive-vr`), where the made-up
     * room can be shown all round (`prefer: 'vr'`).
     */
    static supportsVR() {
        return vrSupported();
    }
    /**
     * A session on the back end the phone offers (`prefer`, 'auto' unless
     * given: WebXR where the browser has AR of its own; the made-up room in
     * VR where a WebKit browser has VR and no AR, as Apple Vision Pro's
     * Safari has; the engine elsewhere). Nothing starts until `start()`.
     */
    static async create(options) {
        const prefer = options.prefer ?? 'auto';
        if (prefer === 'preview')
            return new ARSession(options, 'preview');
        if (prefer === 'vr') {
            if (await vrSupported())
                return new ARSession(options, 'vr');
            console.warn('[QUAR] VR was asked for, but this browser has no VR view: the made-up room runs on the page instead.');
            return new ARSession(options, 'preview');
        }
        let backend = 'engine';
        if (prefer !== 'engine' && (await webxrSupported()))
            backend = 'webxr';
        // (Not for a page that cannot do without the camera's picture: a VR view has none.)
        else if (prefer === 'auto' && options.cameraPicture !== 'needed' && (await vrInsteadOfAR()))
            backend = 'vr';
        if (prefer === 'webxr' && backend !== 'webxr') {
            console.warn('[QUAR] WebXR was asked for, but this browser has no AR of its own: the engine runs instead.');
        }
        return new ARSession(options, backend);
    }
    constructor(options, backend) {
        this.options = options;
        this.frames = new Callbacks();
        this.ends = new Callbacks();
        this.resets = new Callbacks();
        this.rescales = new Callbacks();
        this.selects = new Callbacks();
        this.errors = new Callbacks();
        /** What is drawn in the view and takes presses (`takePresses`), the latest first. */
        this.takers = [];
        /** Presses taken, by the pointer's number, and what took each. */
        this.pressing = new Map();
        /** Where the pointer last aimed in the room, kept while it is on a panel. */
        this.aimBeforePanel = null;
        this.isRunning = false;
        this.starting = false;
        /** The start under way, for whoever asks to end it, or asks for another. */
        this.startUnderWay = null;
        /** Why the start under way is not to go on: ended by the page or the person, or failed, before it was done. */
        this.stopped = null;
        /** Counts the starts: what one end still has to do is not done to the start after it. */
        this.run = 0;
        this.lastTime = null;
        /** Whether the frame being drawn is one the session took part in (`beforeDraw` said so). */
        this.drawing = false;
        this.capture = new SessionCapture();
        /** When the session last started (`performance.now()`). */
        this.startedAt = -Infinity;
        this.keeper = new Keeper(() => this.backendInUse, () => KEPT_KEY_PREFIX + (this.options.keepAs ?? (typeof location !== 'undefined' ? location.pathname : '')));
        this.height = heightOf(options.phoneHeight);
        this.host = {
            reset: () => {
                this.aimBeforePanel = null;
                this.resets.call();
            },
            rescaled: (factor) => this.rescales.call(factor),
            ended: () => {
                if (this.starting)
                    this.stopStarting(new ARSessionError('The AR view was closed before it had started.'));
                else
                    this.stopLoop(true);
            },
            // Not the end of a drag or a pinch (`Gestures`), which the browser's
            // AR also makes a select of.
            select: () => selectGate(this).offer(performance.now(), () => this.selects.call()),
            pressStart: (ray) => this.pressStart(ray),
            pressEnd: (id, ray, completed) => {
                const taker = this.pressing.get(id);
                this.pressing.delete(id);
                taker?.pressEnd(id, ray, completed);
            },
            error: (err) => this.fail(err),
        };
        this.backendInUse = this.makeBackend(backend);
    }
    makeBackend(name) {
        let made;
        if (name === 'preview')
            made = new PreviewBackend(this.options, this.host);
        else if (name === 'vr')
            made = new VRBackend(this.options, this.host);
        else
            made = name === 'webxr' ? new WebXRBackend(this.options, this.host) : new EngineBackend(this.options, this.host);
        // The height as it stands now, where the page has changed it since.
        made.setPhoneHeight(this.height);
        return made;
    }
    /** Which back end runs the session: 'engine', 'webxr', 'preview' or 'vr'. */
    get backend() {
        return this.backendInUse.name;
    }
    /** The element the AR view fills (`stage` in the options). */
    get stage() {
        return this.options.stage;
    }
    /**
     * 'metres' (WebXR; the engine once it has measured distances with the
     * accelerometer, see `onRescale`), or 'assumed' (the engine until then:
     * the tracker's own units, roughly metres).
     */
    get units() {
        return this.backendInUse.units;
    }
    /**
     * What the world's size goes by. 'metres': it is in metres (the browser's
     * AR, the desktop preview, the engine once it has measured distances).
     * 'height': on the engine, until then, the floor it found and how high the
     * page says the phone was held (`phoneHeight`): roughly metres, as right
     * as that height. 'scene': the engine's own units, in which the typical
     * point of the scene is 1.5 away.
     */
    get scaleFrom() {
        return this.backendInUse.scaleFrom;
    }
    /**
     * How high the phone was held above the floor when the session started,
     * in metres, as the page has said (see `ARSessionOptions.phoneHeight`);
     * null where it has not. Set it while the session runs (when the person
     * says how tall they are, say): on the engine, until distances are
     * measured, the world is then made larger or smaller to match, with the
     * next frame in which a floor is found (`onRescale`). Anything but a
     * positive number leaves the height aside from then on, and the world as
     * it is.
     */
    get phoneHeight() {
        return this.height;
    }
    set phoneHeight(metres) {
        this.height = heightOf(metres);
        this.backendInUse.setPhoneHeight(this.height);
    }
    /** What the back end can do. Known for certain once the session has started. */
    get can() {
        return this.backendInUse.can;
    }
    get running() {
        return this.isRunning;
    }
    /** How tracking stands. */
    get tracking() {
        return this.isRunning ? this.backendInUse.tracking : 'starting';
    }
    /**
     * Whether the world's up is gravity's: always on WebXR; on the engine once
     * the orientation sensor has been heard from. Until then the world is
     * aligned with the screen as it was at the start.
     */
    get levelled() {
        return this.backendInUse.levelled;
    }
    /**
     * Start, from a tap: the browser grants AR, the camera and (on an iPhone)
     * the motion sensors only from inside one. On 'auto', if the browser's
     * AR does not start (refused, or not there after all), the engine runs
     * instead: read `backend` afterwards.
     *
     * Resolves once the session runs. Rejects where it does not: refused,
     * failed, or ended meanwhile (`end()`, or the person closing the AR view
     * as it opened); the camera is then let go.
     */
    start() {
        if (this.isRunning)
            return Promise.resolve();
        if (this.startUnderWay)
            return this.startUnderWay;
        // Asked for at once: nothing is awaited before the browser is.
        const under = this.startNow().finally(() => {
            this.startUnderWay = null;
        });
        this.startUnderWay = under;
        return under;
    }
    async startNow() {
        this.starting = true;
        this.stopped = null;
        this.run += 1;
        this.lastTime = null;
        const { renderer } = this.options;
        // The loop is set before the browser's AR begins: Three.js then runs it
        // from the browser's own frames. (A page that runs the loop itself has
        // set its own already, and Three.js runs that from them.)
        if (!this.pageLoop)
            renderer.setAnimationLoop((time, frame) => this.loop(time, frame ?? null));
        try {
            try {
                await this.backendInUse.start();
            }
            catch (err) {
                const fallback = this.stopped ? null : this.fallbackFrom(this.backendInUse.name);
                if (!fallback)
                    throw err;
                console.warn(fallback === 'engine'
                    ? '[QUAR] The browser\'s AR did not start; the engine runs instead.'
                    : '[QUAR] The browser\'s VR view did not start; the made-up room runs on the page instead.', err);
                this.backendInUse = this.makeBackend(fallback);
                await this.backendInUse.start();
            }
            const stopped = this.stopped;
            if (stopped)
                throw stopped.err;
            this.isRunning = true;
            this.startedAt = performance.now();
        }
        catch (err) {
            const stopped = this.stopped;
            // What had started is let go, the camera above all.
            await this.backendInUse.end().catch(() => undefined);
            this.capture.ended();
            if (!this.pageLoop)
                renderer.setAnimationLoop(null);
            throw stopped ? stopped.err : err;
        }
        finally {
            this.starting = false;
        }
    }
    /**
     * What runs where `name` did not start: on 'auto', the engine after the
     * browser's AR, the made-up room on the page after its VR view (a page
     * that asked for VR gets the room too); null where nothing does.
     */
    fallbackFrom(name) {
        const prefer = this.options.prefer ?? 'auto';
        if (name === 'webxr' && prefer === 'auto')
            return 'engine';
        // (Not for a page that needs the camera's picture: the room on the page has none either.)
        if (name === 'vr' && (prefer === 'auto' || prefer === 'vr') && this.options.cameraPicture !== 'needed')
            return 'preview';
        return null;
    }
    /** Whether the page runs the frame loop (`loop: 'page'`). */
    get pageLoop() {
        return this.options.loop === 'page';
    }
    /** The start under way is not to go on: it is undone as soon as its back end has answered, and `start()` rejects with `err`. */
    stopStarting(err) {
        this.stopped ?? (this.stopped = { err });
        this.drawing = false;
    }
    /**
     * Stop: the camera and the browser's AR are let go. `onEnd` callbacks are
     * called. While the session is still starting (the browser may be asking
     * for the camera), it is ended as soon as that has been answered, and
     * `start()` rejects.
     */
    async end() {
        if (this.starting) {
            this.stopStarting(new ARSessionError('The session was ended before it had started.'));
            await this.startUnderWay?.catch(() => undefined);
            return;
        }
        if (!this.isRunning)
            return;
        const { run } = this;
        await this.backendInUse.end();
        // (A page may have started it again as it heard of the end.)
        if (this.run === run)
            this.stopLoop(true);
    }
    stopLoop(tell) {
        const wasRunning = this.isRunning;
        this.isRunning = false;
        this.drawing = false;
        this.aimBeforePanel = null;
        if (!this.pageLoop)
            this.options.renderer.setAnimationLoop(null);
        this.capture.ended();
        this.keeper.ended();
        if (tell && wasRunning)
            this.ends.call();
    }
    fail(err) {
        if (this.starting) {
            this.stopStarting(err);
            return;
        }
        this.backendInUse.end().catch(() => undefined);
        this.stopLoop(false);
        if (this.errors.size)
            this.errors.call(err);
        else
            console.error(err);
    }
    loop(time, xrFrame) {
        if (this.frameBegins(time, xrFrame)) {
            try {
                this.options.renderer.render(this.options.scene, this.options.camera);
            }
            catch (err) {
                this.drawing = false;
                this.fail(err);
            }
        }
        this.frameEnds(time);
    }
    /**
     * For a page that runs the frame loop itself (`loop: 'page'`, as A-Frame
     * does): call this every frame before the scene is drawn, with the
     * browser's frame where the browser's AR runs (Three.js hands it to the
     * animation loop; A-Frame keeps it as the scene's `frame`). The camera and
     * what is held are put where they are, and the `onFrame` callbacks are
     * called. Returns whether the session took part in this frame: false
     * before it has started, and until there is a pose to draw from.
     */
    beforeDraw(time, xrFrame = null) {
        this.mustRunOnPage('beforeDraw');
        return this.frameBegins(time, xrFrame);
    }
    /**
     * For a page that runs the frame loop itself: call this every frame once
     * the scene has been drawn, while the drawing can still be read (A-Frame's
     * `tock`). Photos and recordings are taken from it.
     */
    afterDraw(time) {
        this.mustRunOnPage('afterDraw');
        this.frameEnds(time);
    }
    mustRunOnPage(what) {
        if (!this.pageLoop) {
            throw new ARSessionError(`${what}() is for a page that runs the frame loop itself (loop: 'page'); this session runs its own.`);
        }
    }
    frameBegins(time, xrFrame) {
        this.drawing = false;
        if (this.stopped || (!this.isRunning && !this.starting))
            return false;
        const backend = this.backendInUse;
        try {
            const tracked = backend.update(time, xrFrame);
            if (!backend.ready)
                return false;
            const delta = this.lastTime === null ? 0 : Math.max(0, (time - this.lastTime) / 1000);
            this.lastTime = time;
            this.frames.call({ time, delta, tracked });
            // A callback may have ended the session.
            this.drawing = this.isRunning || this.starting;
            return this.drawing;
        }
        catch (err) {
            this.fail(err);
            return false;
        }
    }
    frameEnds(time) {
        const backend = this.backendInUse;
        try {
            // Photos and recordings, while the drawing (and on WebXR the camera's
            // picture) of this frame can still be read.
            if (this.drawing && this.capture.wanted)
                this.capture.drawn((canvas, longest) => backend.compose(canvas, longest), time);
        }
        catch (err) {
            this.fail(err);
        }
        finally {
            this.drawing = false;
            backend.afterFrame();
        }
    }
    /** Call `callback` once per frame drawn, before it is drawn. Returns a function that stops the calls. */
    onFrame(callback) {
        return this.frames.add(callback);
    }
    /** Call `callback` when the session ends (by `end()`, or the person leaving the browser's AR view). */
    onEnd(callback) {
        return this.ends.add(callback);
    }
    /**
     * Call `callback` when the world starts afresh (engine: the phone was
     * turned between portrait and landscape). What was placed means nothing
     * in the new world, and nothing is held any more.
     */
    onReset(callback) {
        return this.resets.add(callback);
    }
    /**
     * Call `callback(factor)` when the world is made larger or smaller about
     * its origin: on the engine, when it has measured distances with the
     * accelerometer and puts its world in metres (`units` then reads
     * 'metres'), and again whenever it measures the part of its map the
     * camera is on and finds it has come away from metres (only that part is
     * made larger or smaller then, with the camera: a part of the map seen
     * apart from it, after the picture was lost, keeps its own; and where the
     * camera came onto that part from another without a break, it is made
     * larger about the place where it did, not about the origin, so that the
     * two stay joined). Before that, where the page said how high the phone
     * is held (`phoneHeight`), when the engine has found the floor (the world
     * sized so that it lies that far below where the phone started), when it
     * finds another, and when the page changes the height. The camera,
     * the surfaces and the hit tests are in the new units from that frame on,
     * and what is held is carried along and made `factor` times larger with
     * it, so it keeps its place and size against the scene. Anything else
     * the page keeps in the world's units (a distance, a path, an object not
     * held) should be multiplied by `factor` too. A length is then right; a
     * place on a part made larger about where it joins another (the callback
     * is not told where) is off by `factor - 1` times the distance from the
     * origin to where they join, so hold what has a place. Called before
     * that frame's `onFrame` callbacks.
     */
    onRescale(callback) {
        return this.rescales.add(callback);
    }
    /**
     * Call `callback` for a tap on the AR view where the page has no control
     * (WebXR; a click in the desktop preview). Where the browser does not show
     * the page over its AR view (`can.overlay` false), this is the only way a
     * person can act. A press that `Gestures` made a drag or a pinch of is no
     * tap, though the browser's AR makes a select of it too.
     */
    onSelect(callback) {
        return this.selects.add(callback);
    }
    /** Call `callback` with what went wrong when an error stops the session. */
    onError(callback) {
        return this.errors.add(callback);
    }
    /**
     * What a line of sight lands on, or null.
     *
     * With no arguments, the line the person aims with: the middle of the
     * screen on a phone; on a headset, in the browser's AR, the ray of the
     * controller or hand that last acted (the trigger pulled, the fingers
     * pinched), or the middle of the view where there is none (`pointer`).
     *
     * With `x` and `y`, the line through that point of the stage, each from 0
     * to 1 across and down (the other 0.5 where one is left out). On WebXR a
     * point other than the middle is answered from the next frame on, and
     * the browser is asked about eight such points at most at a time (one
     * more every fourth frame; one not asked about for half a second is let
     * go): a point that moves with a finger is answered only where it rests.
     */
    hitTest(x, y) {
        if (!this.isRunning)
            return null;
        if (x === undefined && y === undefined) {
            const hit = this.backendInUse.aim();
            // While the pointer is on a panel in the view, the aim stays where it
            // last was in the room: the ring stays put, and the panel's Place
            // places there.
            const ray = this.takers.length > 0 ? this.backendInUse.pointer() : null;
            const met = ray ? this.metAlong(ray) : null;
            if (ray && met !== null && (!hit || met < hit.distance))
                return this.aimBeforePanel;
            this.aimBeforePanel = hit;
            return hit;
        }
        return this.backendInUse.hitTest(x ?? 0.5, y ?? 0.5);
    }
    /**
     * Every controller and hand that points (a headset's, in the browser's
     * AR), and every look-and-pinch going on: each with its number
     * (`ARPointer.id`). Empty on a phone, on the engine and in the preview.
     */
    pointers() {
        return this.isRunning ? this.backendInUse.pointers() : [];
    }
    /**
     * Let something drawn in the view (a panel of the page's controls,
     * `XRPanel`; a thing that `Gestures` drags) take presses: a trigger pulled
     * or a hand pinched along a ray is offered first to what the ray meets
     * nearest, then to the rest (the latest given first), and a press one
     * takes never reaches `onSelect`. Gives a function that stops it.
     */
    takePresses(taker) {
        this.takers = [taker, ...this.takers.filter((one) => one !== taker)];
        return () => {
            this.takers = this.takers.filter((one) => one !== taker);
            for (const [id, one] of this.pressing) {
                if (one !== taker)
                    continue;
                this.pressing.delete(id);
                taker.pressEnd(id, null, false);
            }
        };
    }
    /** How far along `ray` the nearest thing that takes presses is met, or null (`ARPressTaker.meets`). */
    metAlong(ray) {
        let nearest = null;
        for (const taker of this.takers) {
            const along = taker.meets?.(ray) ?? null;
            if (along !== null && (nearest === null || along < nearest))
                nearest = along;
        }
        return nearest;
    }
    /**
     * A press is offered first to what its ray meets nearest (a panel in front
     * of a thing placed, and not the thing behind it), then to the rest, the
     * latest given first.
     */
    pressStart(ray) {
        const offered = this.takers
            .map((taker, order) => ({ taker, order, at: taker.meets?.(ray) ?? null }))
            .sort((a, b) => {
            if (a.at !== null && b.at !== null)
                return a.at - b.at || a.order - b.order;
            if (a.at !== null)
                return -1;
            if (b.at !== null)
                return 1;
            return a.order - b.order;
        });
        for (const { taker } of offered) {
            if (!taker.pressStart(ray))
                continue;
            this.pressing.set(ray.id, taker);
            return true;
        }
        return false;
    }
    /**
     * The line of sight through a point of the stage, each from 0 to 1 across
     * and down, in the session's world: from the camera, the way one long.
     * Null before the session runs. Unlike `hitTest`, answered at once on
     * every back end, from where the camera is drawn from in this frame.
     */
    lineOfSight(x, y) {
        return this.isRunning ? lineOfSight(this.options.camera, x, y) : null;
    }
    /**
     * Where a point of the session's world is seen on the stage, each from 0
     * to 1 across and down (beyond that where it is outside the view); null
     * where it is behind the camera, or before the session runs.
     */
    seenAt(position) {
        return this.isRunning ? seenAt(this.options.camera, position) : null;
    }
    /**
     * Where the controller or hand the person aims with points, in the
     * session's world: on a headset, in the browser's AR. Null on a phone, and
     * on a headset with neither. Draw it as a ray to where `hitTest()` lands:
     * a headset's browser draws nothing of the kind for the page.
     */
    pointer() {
        return this.isRunning ? this.backendInUse.pointer() : null;
    }
    /** The floors, table tops and walls found so far. */
    get surfaces() {
        return this.isRunning ? this.backendInUse.surfaces() : [];
    }
    /**
     * Solid things in the room, as the browser's AR knows them
     * (`can.meshes`): on a Meta Quest, each piece of furniture of its room
     * setup as a box with a label, and the room's own mesh. Empty elsewhere.
     * Draw them into the depth only (`RoomOccluder`) and real things hide what
     * stands behind them.
     */
    meshes() {
        return this.isRunning ? (this.backendInUse.meshes?.() ?? []) : [];
    }
    /**
     * Whether a headset's room seems not to be set up: the session has run
     * for `ROOM_EMPTY_AFTER_MS` on a headset that reports surfaces or meshes,
     * and it has reported none.
     */
    get roomEmpty() {
        if (!this.isRunning || !this.can.worldSpace || !(this.can.surfaces || this.can.meshes))
            return false;
        if (performance.now() - this.startedAt < ROOM_EMPTY_AFTER_MS)
            return false;
        return this.surfaces.length === 0 && this.meshes().length === 0;
    }
    /**
     * Ask the browser to set the room up (`can.roomSetup`): a Meta Quest's
     * own room setup, from inside the AR view. Its browser allows this once a
     * session; call it from a press. Whether it was asked.
     */
    setUpRoom() {
        return this.isRunning && this.backendInUse.setUpRoom ? this.backendInUse.setUpRoom() : Promise.resolve(false);
    }
    /**
     * Keep `object`, which must be held, for the person's next visit under
     * `name` (`can.keep`: on a Meta Quest, on its persistent anchors), with
     * `data` (anything JSON can write: its words, its colour, its size). Held
     * again later (moved by the fingers or a controller, placed again), it is
     * kept where it then stands. A Quest keeps eight for a site at most.
     * Resolves to whether it was kept.
     */
    keep(object, name, data = null) {
        return this.isRunning && this.can.keep ? this.keeper.keep(object, name, data) : Promise.resolve(false);
    }
    /** What is kept for this page, from earlier visits or this one: each thing's name and data. */
    keptThings() {
        return this.keeper.things();
    }
    /**
     * Stand `object` where the thing kept as `name` stood, held on its
     * anchor: it is put there once the browser finds the anchor in the room
     * (`located`). Resolves to false where the browser no longer keeps it (in
     * another room, or its data cleared).
     */
    bringBack(object, name) {
        return this.isRunning && this.can.keep ? this.keeper.bringBack(object, name) : Promise.resolve(false);
    }
    /** Change what is kept with the thing kept as `name`, without moving it. */
    setKeptData(name, data) {
        return this.keeper.setData(name, data);
    }
    /** Forget the thing kept as `name`, its anchor with it. */
    forget(name) {
        return this.keeper.forget(name);
    }
    /** The surface taken for the floor, if one has been found. */
    get floor() {
        return this.surfaces.find((surface) => surface.floor) ?? null;
    }
    /** Up, in the session's world: [0, 1, 0] once levelled, as near as the sensor says. */
    get up() {
        return this.backendInUse.up();
    }
    /**
     * How far `position` lies above the floor, along up, in the session's
     * units (metres where `units` is 'metres'): about 0 on the floor, 0.7 or
     * so on a table top. Null until a floor has been found. Until the real
     * floor is in view, the engine may take a table top for it.
     */
    aboveFloor(position) {
        const floor = this.floor;
        if (!floor)
            return null;
        const up = this.up;
        const c = floor.centre;
        return (position[0] - c[0]) * up[0] + (position[1] - c[1]) * up[1] + (position[2] - c[2]) * up[2];
    }
    /**
     * Keep `object` where it is now, against the world as the back end puts
     * it right (on the engine's anchors, or the browser's). Its position and
     * turn are taken for its place in the world, so it has to be in the scene
     * itself (or in a group that is at the origin, unturned). Returns whether
     * it is held.
     */
    hold(object) {
        const held = this.isRunning ? this.backendInUse.hold(object) : false;
        // Something kept for next time, held again where it now stands.
        if (held)
            this.keeper.heldAgain(object);
        return held;
    }
    /** Stop keeping `object` in place; it stays where it is. */
    release(object) {
        this.backendInUse.release(object);
    }
    /** Stop keeping anything in place. */
    releaseAll() {
        this.backendInUse.releaseAll();
    }
    holds(object) {
        return this.backendInUse.holds(object);
    }
    /** Everything held in place. */
    get held() {
        return this.isRunning ? this.backendInUse.heldObjects() : [];
    }
    /**
     * Whether the back end knows where `object` is against what the camera
     * sees now. On the engine it does not while it stands on a part of its map
     * that it has not tied to the part the object was placed on (after a fast
     * swing that smeared the picture): the object is drawn at a best guess and
     * put right when its surroundings are seen again.
     */
    located(object) {
        return this.backendInUse.located(object);
    }
    /** The light in the room, where the back end estimates it (WebXR, where the browser does); else null. */
    get light() {
        return this.isRunning ? this.backendInUse.light() : null;
    }
    /**
     * How fast the phone has turned over the last fifth of a second, in
     * degrees a second; null where that is not known. On the engine by the
     * gyroscope's readings (else the turn between poses); on WebXR by the
     * turn between the browser's poses; never in the desktop preview. From
     * 3 degrees for each frame the engine's tracker keeps up with a second
     * (`trackingRate`, `tooFastFor`), and on the browser's AR from 90 degrees
     * a second (`TOO_FAST_DEG_PER_S`), the picture moves further than it can
     * be followed, or is smeared too much, and `Coaching` asks the person to
     * slow down.
     */
    get turnRate() {
        return this.isRunning ? this.backendInUse.turnRate(performance.now()) : null;
    }
    /**
     * On the engine, how many frames a second its tracker keeps up with
     * lately: the frames it has tracked, counted over about a second and a
     * half (`FrameRate`), so that it does not jump from one frame to the next.
     * The fewer, the further the picture moves between two of them, and the
     * slower the phone must turn (`tooFastFor`). Null on the browser's AR and
     * in the desktop preview, and until frames covering a second have been
     * tracked. `details.fps` is the same count over the last half second.
     */
    get trackingRate() {
        return this.isRunning ? this.backendInUse.trackingRate() : null;
    }
    /** What the engine reports about itself, for a readout; null on WebXR. */
    get details() {
        return this.isRunning ? this.backendInUse.details() : null;
    }
    /**
     * The camera's picture of the frame being drawn, with where the camera was
     * and its focal length and middle in the picture's pixels: what QR codes
     * and pictures are looked for in. Call it from `onFrame`. Null where the
     * page did not ask for pictures (`cameraPicture` in the options), the
     * browser's AR does not hand them over (`can.cameraPicture`), or no new
     * one came with this frame (the engine: one with each camera frame it
     * tracks). On WebXR every frame has one, and reading it costs a few
     * milliseconds: ask for one only as often as it is needed.
     */
    cameraPicture() {
        return this.isRunning ? this.backendInUse.cameraPicture() : null;
    }
    /**
     * The camera's new frame, for a module that looks at it (the hands
     * module), with its lens and where the camera was: call it from `onFrame`.
     * On the engine it is the video as it is now, which is what is drawn
     * behind the scene in this frame, once a camera frame has come since the
     * last frame drawn. On the browser's AR it is the camera's picture, read
     * out (where the page asked for pictures and the browser hands them over)
     * once it is known which way up it comes. In the desktop preview, and in
     * the other frames, null.
     */
    cameraFrame() {
        return this.isRunning ? this.backendInUse.cameraFrame() : null;
    }
    /**
     * A photo of the AR view: the camera's picture with the scene drawn over
     * it, as the person sees them (the page's own elements left out), taken
     * from the next frame drawn. JPEG unless asked otherwise. Refused where
     * there is none to take (`can.photo`): on WebXR the browser keeps its
     * camera picture to itself unless the page asked for camera access
     * (`capture: true`) and was given it.
     */
    photo(options = {}) {
        if (!this.isRunning)
            return Promise.reject(new ARSessionError('The AR view has not started: there is nothing to take a photo of.'));
        if (!this.can.photo)
            return Promise.reject(new ARSessionError(this.noCapture()));
        return this.capture.photo(options);
    }
    /**
     * Start recording the AR view as a video (as `photo`, frame by frame),
     * until `stop()` on what is returned, or the end of the session. One
     * recording at a time. Throws where none can be made (`can.video`).
     */
    record(options = {}) {
        if (!this.isRunning)
            throw new ARSessionError('The AR view has not started: there is nothing to record.');
        if (!this.can.video)
            throw new ARSessionError(this.can.photo ? 'This browser cannot record video.' : this.noCapture());
        return this.capture.record(options);
    }
    /** The recording being made, or null. */
    get recording() {
        return this.capture.recording;
    }
    noCapture() {
        if (this.backend === 'vr')
            return 'In VR the view is a made-up room: there is no picture of the real one to take.';
        return this.backend === 'webxr'
            ? this.options.cameraPicture || this.options.capture
                ? 'The browser\'s AR does not hand its camera picture to this page, so a photo would show the scene alone.'
                : 'A photo here needs the browser\'s camera picture, which this page does not ask for (capture).'
            : 'No photo can be taken here.';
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
 * The ray of the controller or hand the person aims with, drawn from it to
 * where it lands: on a headset, in the browser's AR, whose browser draws
 * nothing of the kind for the page. Hidden wherever there is no pointer (a
 * phone, the engine).
 */
/**
 * Add `object` to the scene (at its origin, unturned) and call
 * `update(session)` in every frame, from `onFrame`.
 *
 * Three.js is passed in (`new PointerRay(THREE)`), so that the ray is made by
 * the same copy of it as the rest of the page's scene.
 */
class PointerRay {
    constructor(THREE, { colour = 0xffffff, opacity = 0.65, reach = 3, thickness = 0.003 } = {}) {
        // A thin tube a unit long from its foot up +Y, turned and stretched to
        // the ray in every frame.
        const geometry = new THREE.CylinderGeometry(thickness / 2, thickness / 2, 1, 8, 1, true);
        geometry.translate(0, 0.5, 0);
        const material = new THREE.MeshBasicMaterial({ color: colour, transparent: opacity < 1, opacity, depthWrite: false });
        this.beam = new THREE.Mesh(geometry, material);
        this.beam.frustumCulled = false;
        this.object = new THREE.Group();
        this.object.add(this.beam);
        this.object.visible = false;
        this.reach = reach;
        this.along = new THREE.Vector3();
        this.up = new THREE.Vector3(0, 1, 0);
    }
    /** Follow the pointer the session aims with, to where `hitTest()` lands; hidden where there is none. */
    update(session) {
        const ray = session.pointer();
        // A look-and-pinch's ray starts between the eyes: nothing to draw.
        if (!ray || ray.transient) {
            this.object.visible = false;
            return;
        }
        const hit = session.hitTest();
        const [ox, oy, oz] = ray.origin;
        let length = hit ? Math.hypot(hit.position[0] - ox, hit.position[1] - oy, hit.position[2] - oz) : this.reach;
        const met = session.metAlong?.(ray) ?? null;
        if (met !== null && met < length)
            length = met;
        this.beam.position.set(ox, oy, oz);
        this.beam.quaternion.setFromUnitVectors(this.up, this.along.set(ray.direction[0], ray.direction[1], ray.direction[2]).normalize());
        this.beam.scale.set(1, Math.max(length, 1e-3), 1);
        this.object.visible = true;
    }
    dispose() {
        this.object.removeFromParent();
        this.beam.geometry.dispose();
        this.beam.material.dispose();
    }
}

/**
 * The room's real things drawn into the depth alone, so that a real wall,
 * a real couch or a real table hides what the page has placed behind it: on
 * a headset whose browser reports the room's meshes (`ARSession.meshes()`,
 * a Meta Quest with its room set up). The room's own mesh where there is
 * one, else the boxes of its furniture and the surfaces found.
 *
 * Only on a headset, or where the browser reports the room's meshes: a
 * phone's AR finds planes that reach past the real table or wall, and
 * would hide things that are in plain view.
 *
 * Every corner is drawn a little further from the eye than it is (`push`,
 * 4 cm unless given), so that what stands on a real surface, or hangs on a
 * real wall, is not cut by the surface itself where the room's mesh is a
 * little out.
 */
/** Drawn before everything else. */
const ROOM_OCCLUDER_ORDER = -1e5;
const VERTEX = /* glsl */ `
uniform float push;
void main() {
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  float d = length(seen.xyz);
  seen.xyz *= (d + push) / max(d, 1e-4);
  gl_Position = projectionMatrix * seen;
}
`;
const FRAGMENT = /* glsl */ `
void main() {
  gl_FragColor = vec4(0.0);
}
`;
/**
 * Add `object` to the scene (at its origin, unturned) and call
 * `update(session)` in every frame, from `onFrame`. Three.js is passed in
 * (`new RoomOccluder(THREE)`), so that it is made by the page's copy.
 */
class RoomOccluder {
    constructor(THREE, { push = 0.04, from = 'room' } = {}) {
        /** Whether it hides anything: off, it draws nothing. */
        this.enabled = true;
        this.drawn = new Map();
        this.THREE = THREE;
        this.from = from;
        this.material = new THREE.ShaderMaterial({
            uniforms: { push: { value: push } },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            colorWrite: false,
            depthWrite: true,
            depthTest: true,
            side: THREE.DoubleSide,
        });
        this.object = new THREE.Group();
        this.object.name = 'quar-room-occluder';
        this.object.renderOrder = ROOM_OCCLUDER_ORDER;
    }
    /** How much further from the eye each corner is drawn. */
    get push() {
        return this.material.uniforms.push.value;
    }
    set push(metres) {
        this.material.uniforms.push.value = metres;
    }
    /** How many pieces of the room it draws now. */
    get pieces() {
        let shown = 0;
        for (const { mesh } of this.drawn.values())
            if (mesh.visible)
                shown += 1;
        return shown;
    }
    /** Follow the room as the session reports it. */
    update(session) {
        const on = this.enabled && this.from !== 'none' && session.running && (session.can.worldSpace || session.can.meshes);
        this.object.visible = on;
        if (!on)
            return;
        const meshes = session.meshes();
        const rooms = meshes.filter((mesh) => mesh.room);
        const useRoom = this.from === 'room' && rooms.length > 0;
        const seen = new Set();
        for (const mesh of useRoom ? rooms : meshes.filter((m) => !m.room)) {
            const key = `mesh:${mesh.id}`;
            seen.add(key);
            this.meshPiece(key, mesh);
        }
        if (!useRoom) {
            for (const surface of session.surfaces) {
                const key = `surface:${surface.id}`;
                seen.add(key);
                this.surfacePiece(key, surface);
            }
        }
        for (const [key, { mesh }] of this.drawn) {
            if (seen.has(key))
                continue;
            mesh.removeFromParent();
            mesh.geometry.dispose();
            this.drawn.delete(key);
        }
    }
    piece(key, changed, make) {
        const THREE = this.THREE;
        let drawn = this.drawn.get(key);
        if (drawn && drawn.changed === changed)
            return drawn.mesh;
        const geometry = make();
        if (drawn) {
            drawn.mesh.geometry.dispose();
            drawn.mesh.geometry = geometry;
            drawn.changed = changed;
            return drawn.mesh;
        }
        const mesh = new THREE.Mesh(geometry, this.material);
        mesh.name = 'quar-room-occluder-piece';
        mesh.renderOrder = ROOM_OCCLUDER_ORDER;
        mesh.frustumCulled = false;
        // Not something a page's ray should meet.
        mesh.raycast = () => undefined;
        this.object.add(mesh);
        drawn = { mesh, changed };
        this.drawn.set(key, drawn);
        return mesh;
    }
    meshPiece(key, source) {
        const THREE = this.THREE;
        const mesh = this.piece(key, source.changed, () => {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(source.vertices), 3));
            geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(source.indices), 1));
            return geometry;
        });
        mesh.position.set(source.position[0], source.position[1], source.position[2]);
        mesh.quaternion.set(source.rotation[0], source.rotation[1], source.rotation[2], source.rotation[3]);
    }
    surfacePiece(key, surface) {
        const THREE = this.THREE;
        this.piece(key, surface.changed, () => {
            // A fan from the middle: an outline found is convex enough for it.
            const corners = Math.floor(surface.outline.length / 3);
            const positions = new Float32Array(3 * (corners + 1));
            positions.set(surface.centre, 0);
            positions.set(surface.outline.slice(0, 3 * corners), 3);
            const indices = [];
            for (let i = 0; i < corners; i += 1)
                indices.push(0, 1 + i, 1 + ((i + 1) % corners));
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geometry.setIndex(indices);
            return geometry;
        });
    }
    dispose() {
        this.object.removeFromParent();
        for (const { mesh } of this.drawn.values())
            mesh.geometry.dispose();
        this.drawn.clear();
        this.material.dispose();
    }
}

/**
 * What a panel in the view shows: the page's own controls and words, read
 * from the page as it stands (`readPanel`). Nothing is copied: each item
 * keeps the element it was read from, and a press on the panel is handed
 * back to that element (`activate`, `slideTo`, `slideEnd`), so the panel
 * never disagrees with the page.
 *
 * What is read, from the elements a page marks (in document order):
 * - buttons (`button`, `[role="button"]`): a row of buttons, side by side
 *   while they share a parent; `.btn-primary` drawn as the main action, a
 *   button with `aria-pressed` as one that stays down;
 * - checkboxes and switches (`input[type="checkbox"]`, `[role="switch"]`):
 *   a switch with its label;
 * - radios of one name, and `select`: a row of choices, with the caption of
 *   their `fieldset`'s `legend` or their group's `aria-label`;
 * - sliders (`input[type="range"]`): its label and the words of its
 *   `output` (else its value), over a track to slide along;
 * - a description list (`dl`): its terms and values, as readings;
 * - anything else with no control in it: its words. The page's hint (an
 *   element with `aria-live`, `role="status"`, `data-coaching` or the class
 *   `hint`) is drawn as a note, larger.
 *
 * Left out: whatever is not shown on the page (hidden, `display: none`),
 * anything inside `[data-xr-panel="skip"]`, links (which would take the
 * page away from its AR view), text fields (a headset has no keyboard for
 * a page in its AR view), labels and outputs (read with their controls).
 */
/** The selector of controls a panel reads. */
const CONTROLS = 'button, [role="button"], [role="switch"], input, select';
/** Words as they read: runs of white space made one space, trimmed. */
function wordsOf(text) {
    return (text ?? '').replace(/\s+/g, ' ').trim();
}
/**
 * The words of `el` as the page lays them out: a space between children
 * set apart (blocks, and the items of a flex or a grid), which
 * `textContent` runs together ("Smoking, 40 yearsStopped, 20 years"), and
 * nothing of children not shown (`display: none`).
 */
function textOf(el) {
    const view = el.ownerDocument.defaultView;
    const displayOf = (of) => (view ? view.getComputedStyle(of).display : 'inline');
    const laysApart = (display) => /flex|grid/.test(display);
    const parts = [];
    const walk = (node, apart) => {
        for (const child of node.childNodes) {
            if (child.nodeType === 3)
                parts.push(child.textContent ?? '');
            if (child.nodeType !== 1)
                continue;
            const display = displayOf(child);
            if (display === 'none')
                continue;
            const own = display !== 'contents' && (apart || !display.startsWith('inline'));
            if (own)
                parts.push(' ');
            walk(child, display === 'contents' ? apart : laysApart(display));
            if (own)
                parts.push(' ');
        }
    };
    walk(el, laysApart(displayOf(el)));
    return wordsOf(parts.join(''));
}
/**
 * Whether `el` is shown on the page: not hidden, nor inside anything hidden
 * (by the attribute, by `display: none` or by `visibility: hidden`).
 */
function shown(el) {
    const view = el.ownerDocument?.defaultView;
    const check = el.checkVisibility;
    if (typeof check === 'function') {
        if (check.call(el, { checkVisibilityCSS: true }))
            return true;
        // Laid out as its children (`display: contents`), it has no box of its
        // own, and the browser calls it not visible: it is as shown as its parent.
        if (view && !el.hidden && view.getComputedStyle(el).display === 'contents')
            return el.parentElement ? shown(el.parentElement) : true;
        return false;
    }
    for (let at = el; at; at = at.parentElement) {
        if (at.hidden)
            return false;
        if (!view)
            continue;
        const style = view.getComputedStyle(at);
        if (style.display === 'none' || style.visibility === 'hidden')
            return false;
    }
    return true;
}
/** What a control is called: its `aria-label`, its labels' words, or its own. */
function nameOf(el) {
    const aria = el.getAttribute('aria-label');
    if (aria)
        return wordsOf(aria);
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
        const words = labelledBy
            .split(/\s+/)
            .map((id) => wordsOf(el.ownerDocument.getElementById(id)?.textContent))
            .filter(Boolean)
            .join(' ');
        if (words)
            return words;
    }
    const labels = el.labels;
    if (labels && labels.length > 0) {
        const words = [...labels].map((label) => wordsOf(label.textContent)).filter(Boolean).join(' ');
        if (words)
            return words;
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement)
        return wordsOf(el.title || el.name);
    return wordsOf(el.textContent);
}
/** The caption of a group of choices: its `fieldset`'s `legend`, or its group's name. */
function captionOf(el) {
    const fieldset = el.closest('fieldset');
    const legend = fieldset?.querySelector(':scope > legend');
    if (legend)
        return wordsOf(legend.textContent) || null;
    const group = el.closest('[role="radiogroup"], [role="group"]');
    if (group)
        return nameOfGroup(group);
    return null;
}
function nameOfGroup(group) {
    const aria = group.getAttribute('aria-label');
    if (aria)
        return wordsOf(aria);
    const labelledBy = group.getAttribute('aria-labelledby');
    if (labelledBy)
        return wordsOf(group.ownerDocument.getElementById(labelledBy)?.textContent) || null;
    return null;
}
function isNote(el) {
    return el.hasAttribute('aria-live') || el.getAttribute('role') === 'status' || el.hasAttribute('data-coaching') || el.classList.contains('hint');
}
function skipped(el) {
    return Boolean(el.closest('[data-xr-panel="skip"]')) || !shown(el);
}
function isButton(el) {
    if (el instanceof HTMLButtonElement)
        return true;
    return el.getAttribute('role') === 'button' && el.tagName !== 'A';
}
/** Whether a control is disabled, by itself or by a disabled `fieldset`. */
function disabledOf(el) {
    if (el.disabled)
        return true;
    if (el.getAttribute('aria-disabled') === 'true')
        return true;
    return Boolean(el.closest('fieldset[disabled]'));
}
/** Whether a button is on: a toggle's `aria-pressed`, a switch's `aria-checked`; null for one that is neither. */
function pressedOf(el) {
    const pressed = el.getAttribute(el.getAttribute('role') === 'switch' ? 'aria-checked' : 'aria-pressed');
    return pressed === null ? null : pressed === 'true';
}
/** The words a slider shows: its `output`'s, its `aria-valuetext`, or its value. */
function sliderText(el) {
    const doc = el.ownerDocument;
    if (el.id) {
        for (const output of doc.querySelectorAll('output')) {
            const names = (output.getAttribute('for') ?? '').split(/\s+/);
            if (names.includes(el.id))
                return wordsOf(output.textContent) || el.value;
        }
    }
    return el.getAttribute('aria-valuetext') || el.value;
}
function sliderShare(el) {
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const value = Number(el.value);
    if (!(max > min) || !Number.isFinite(value))
        return 0;
    return Math.min(1, Math.max(0, (value - min) / (max - min)));
}
/** The pairs of a description list that are shown: each term with its value. */
function readingsOf(list) {
    const pairs = [];
    let term = null;
    for (const el of list.querySelectorAll('dt, dd')) {
        if (el.closest('dl') !== list || skipped(el))
            continue;
        if (el.tagName === 'DT')
            term = wordsOf(el.textContent);
        else if (term !== null) {
            pairs.push([term, wordsOf(el.textContent)]);
            term = null;
        }
    }
    return pairs;
}
/**
 * Read what a panel shows from `roots`, the page's elements it is made
 * from, in the order they stand in the page. A root inside another is read
 * once, with the outer one.
 */
function readPanel(roots) {
    const all = [...new Set(roots)];
    const outer = all.filter((root) => !all.some((other) => other !== root && other.contains(root)));
    outer.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
    const items = [];
    const radios = new Set();
    const read = (el) => {
        if (skipped(el))
            return;
        const tag = el.tagName;
        // A label is read with its control: its own words are the control's name.
        if (tag === 'LABEL') {
            for (const control of el.querySelectorAll('input, select'))
                read(control);
            return;
        }
        if (tag === 'A' || tag === 'OUTPUT' || tag === 'TEXTAREA' || tag === 'LEGEND')
            return;
        if (isButton(el)) {
            const button = { el, label: nameOf(el), disabled: disabledOf(el), primary: el.classList.contains('btn-primary'), pressed: pressedOf(el) };
            if (!button.label)
                return;
            const last = items[items.length - 1];
            const parent = el.parentElement;
            if (last && last.kind === 'buttons' && last.buttons[last.buttons.length - 1].el.parentElement === parent)
                last.buttons.push(button);
            else
                items.push({ kind: 'buttons', caption: parent && parent.getAttribute('role') === 'group' ? nameOfGroup(parent) : null, buttons: [button] });
            return;
        }
        if (el.getAttribute('role') === 'switch' && !(el instanceof HTMLInputElement)) {
            items.push({ kind: 'toggle', el: el, label: nameOf(el), on: el.getAttribute('aria-checked') === 'true', disabled: disabledOf(el) });
            return;
        }
        if (el instanceof HTMLInputElement) {
            const type = el.type;
            if (type === 'checkbox')
                items.push({ kind: 'toggle', el, label: nameOf(el), on: el.checked, disabled: disabledOf(el) });
            else if (type === 'range')
                items.push({ kind: 'slider', el, label: nameOf(el), text: sliderText(el), share: sliderShare(el), disabled: disabledOf(el) });
            else if (type === 'radio') {
                const group = el.name ? el.form ?? el.ownerDocument : null;
                const key = el.name || `#${items.length}`;
                if (radios.has(key))
                    return;
                radios.add(key);
                const mates = group && el.name ? [...group.querySelectorAll('input[type="radio"]')].filter((one) => one.name === el.name && !skipped(one)) : [el];
                items.push({
                    kind: 'choice',
                    caption: captionOf(el),
                    options: mates.map((one) => ({ el: one, value: null, label: nameOf(one), on: one.checked, disabled: disabledOf(one) })),
                });
            }
            return;
        }
        if (el instanceof HTMLSelectElement) {
            items.push({
                kind: 'choice',
                caption: nameOf(el) || null,
                options: [...el.options].filter((option) => !option.hidden).map((option) => ({ el, value: option.value, label: wordsOf(option.textContent), on: option.selected, disabled: option.disabled || el.disabled })),
            });
            return;
        }
        if (tag === 'DL') {
            const pairs = readingsOf(el);
            if (pairs.length > 0)
                items.push({ kind: 'readings', el, pairs });
            return;
        }
        if (!el.querySelector(`${CONTROLS}, dl`)) {
            const text = textOf(el);
            if (text)
                items.push({ kind: 'text', el, text, note: isNote(el), warning: el.getAttribute('data-coaching') === 'tooFast' });
            return;
        }
        for (const child of el.children)
            read(child);
    };
    for (const root of outer)
        read(root);
    return items;
}
/** A short account of `items`, which changes whenever what they show does. */
function signatureOf(items) {
    return JSON.stringify(items.map((item) => {
        switch (item.kind) {
            case 'text':
                return [item.text, item.note, item.warning];
            case 'readings':
                return item.pairs;
            case 'buttons':
                return [item.caption, item.buttons.map((b) => [b.label, b.disabled, b.primary, b.pressed])];
            case 'toggle':
                return [item.label, item.on, item.disabled];
            case 'choice':
                return [item.caption, item.options.map((o) => [o.label, o.on, o.disabled])];
            case 'slider':
                return [item.label, item.text, Math.round(item.share * 1000), item.disabled];
        }
    }));
}
/** Press a button, a switch, a checkbox or a radio, as a click on the page would. */
function activate(el) {
    if (disabledOf(el))
        return;
    el.click();
}
/** Choose `value` of a `select`, as the person choosing it on the page would. */
function choose(el, value) {
    if (el.disabled || el.value === value)
        return;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
}
/** Move a slider to `share` of its way (0 to 1), to its step, telling the page as a drag would (`input`). */
function slideTo(el, share) {
    if (disabledOf(el))
        return false;
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const step = el.step === 'any' ? 0 : Number(el.step || 1);
    let value = min + Math.min(1, Math.max(0, share)) * (max - min);
    if (step > 0)
        value = min + Math.round((value - min) / step) * step;
    value = Math.min(max, Math.max(min, value));
    // As the browser gives a value: no more decimals than the step has.
    const places = step > 0 ? (String(step).split('.')[1] ?? '').length : 6;
    const text = String(Number(value.toFixed(places)));
    if (el.value === text)
        return false;
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}
/** A slide has ended: the page hears `change`, as when a finger lets go of the slider. */
function slideEnd(el) {
    el.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Where everything on a panel goes (`layOut`): its items (`readPanel`) set
 * out down a page of a fixed width, in the panel's own pixels, with what
 * each pressable part does. Measuring text is handed in, so that this
 * holds no canvas and can be tested anywhere.
 */
/** The panel's pixels to a metre: 960 across makes it 40 cm wide. */
const PANEL_PX_PER_M = 2400;
/** Its width, in its pixels. */
const PANEL_WIDTH = 960;
/** The font: the site's, where the page has it. */
const PANEL_FONT = '"Atkinson Hyperlegible Next", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
/** Its colours: the site's (`quar.css`). */
const PANEL_COLOURS = {
    ink: '#130c22',
    raised: '#251a40',
    line: '#35285a',
    violet: '#9a4fd8',
    violetHi: '#a855e0',
    lilac: '#cdb2f5',
    frame: '#eef0ff',
    text: '#d9d3e8',
    muted: '#a99fbe',
    coral: '#ff7a7a',
};
const PAD = 28;
const GAP = 18;
const HEADER = 72;
const BUTTON_H = 68;
const OPTION_H = 60;
const BUTTON_PAD = 28;
const BUTTON_LEAST = 120;
const ROW_GAP = 12;
/** Whether two targets are the same control. */
function sameTarget(a, b) {
    if (!a || !b || a.kind !== b.kind)
        return false;
    if (a.kind === 'pin' || a.kind === 'fold')
        return true;
    if (a.kind === 'option' && b.kind === 'option')
        return a.el === b.el && a.value === b.value;
    return a.el === b.el;
}
function font(size, weight = 400) {
    return `${weight} ${size}px ${PANEL_FONT}`;
}
/** `text` in lines no wider than `width` (at most `most` of them, the last cut short with an ellipsis). */
function wrap(text, fontName, width, measure, most = Infinity) {
    const lines = [];
    let line = '';
    for (const word of text.split(' ')) {
        const tried = line ? `${line} ${word}` : word;
        if (!line || measure(tried, fontName) <= width)
            line = tried;
        else {
            lines.push(line);
            line = word;
        }
    }
    if (line)
        lines.push(line);
    if (lines.length > most) {
        lines.length = most;
        lines[most - 1] = cut(`${lines[most - 1]}…`, fontName, width, measure);
    }
    return lines.map((one) => (measure(one, fontName) > width ? cut(one, fontName, width, measure) : one));
}
/** `text` cut short, with an ellipsis, to no wider than `width`. */
function cut(text, fontName, width, measure) {
    if (measure(text, fontName) <= width)
        return text;
    let kept = text.replace(/…$/, '');
    while (kept.length > 1 && measure(`${kept}…`, fontName) > width)
        kept = kept.slice(0, -1);
    return `${kept.trimEnd()}…`;
}
/** Lay out `items` on a panel. */
function layOut(items, measure, { title, pinned, folded, width = PANEL_WIDTH }) {
    const draws = [];
    const hits = [];
    const inner = width - 2 * PAD;
    let y = PAD;
    // The header: the title, then "Fold" and "Pin here" at the right.
    const small = font(22, 600);
    const head = y;
    let right = width - PAD;
    for (const [label, target] of [
        [folded ? 'Open' : 'Fold', { kind: 'fold' }],
        [pinned ? 'Follow me' : 'Pin here', { kind: 'pin' }],
    ]) {
        const w = Math.max(96, measure(label, small) + 2 * 22);
        const box = { x: right - w, y: head + 8, w, h: HEADER - 16 };
        draws.push({ kind: 'button', box, target, label, font: small, primary: false, on: target.kind === 'pin' && pinned, disabled: false });
        hits.push({ box, target });
        right -= w + ROW_GAP;
    }
    const titleFont = font(28, 800);
    draws.push({ kind: 'text', x: PAD, y: head + HEADER / 2, text: cut(title, titleFont, right - PAD - ROW_GAP, measure), font: titleFont, colour: PANEL_COLOURS.frame, align: 'left' });
    y += HEADER;
    draws.push({ kind: 'rule', box: { x: PAD, y: y + 6, w: inner, h: 2 } });
    y += 6 + 2 + GAP;
    // A row of buttons or choices, flowing onto as many lines as it needs.
    const flow = (entries, height, size) => {
        const fontName = font(size, 600);
        let x = PAD;
        let lineTop = y;
        for (const entry of entries) {
            const w = Math.min(inner, Math.max(BUTTON_LEAST, measure(entry.label, fontName) + 2 * BUTTON_PAD));
            if (x > PAD && x + w > PAD + inner) {
                x = PAD;
                lineTop += height + ROW_GAP;
            }
            const box = { x, y: lineTop, w, h: height };
            draws.push({ kind: 'button', box, target: entry.target, label: cut(entry.label, fontName, w - 2 * 16, measure), font: fontName, primary: entry.primary, on: entry.on, disabled: entry.disabled });
            if (!entry.disabled)
                hits.push({ box, target: entry.target });
            x += w + ROW_GAP;
        }
        y = lineTop + height;
    };
    const caption = (text) => {
        if (!text)
            return;
        const fontName = font(20, 600);
        for (const line of wrap(text, fontName, inner, measure, 2)) {
            draws.push({ kind: 'text', x: PAD, y: y + 13, text: line, font: fontName, colour: PANEL_COLOURS.muted, align: 'left' });
            y += 28;
        }
        y += 6;
    };
    const shownItems = folded ? items.filter((item) => item.kind === 'text' && item.note) : items;
    for (const item of shownItems) {
        switch (item.kind) {
            case 'text': {
                const size = item.note ? 27 : 21;
                const fontName = font(size, item.note ? 600 : 400);
                const indent = item.note ? 22 : 0;
                const lines = wrap(item.text, fontName, inner - indent, measure, item.note ? 5 : 6);
                const lineHeight = Math.round(size * 1.35);
                if (item.note)
                    draws.push({ kind: 'bar', box: { x: PAD, y, w: 6, h: lines.length * lineHeight }, colour: item.warning ? PANEL_COLOURS.coral : PANEL_COLOURS.lilac });
                for (const line of lines) {
                    draws.push({ kind: 'text', x: PAD + indent, y: y + lineHeight / 2, text: line, font: fontName, colour: item.note ? PANEL_COLOURS.frame : PANEL_COLOURS.text, align: 'left' });
                    y += lineHeight;
                }
                break;
            }
            case 'readings': {
                const columns = 3;
                const cellW = (inner - (columns - 1) * GAP) / columns;
                const labelFont = font(18, 400);
                const valueFont = font(24, 700);
                for (let i = 0; i < item.pairs.length; i += columns) {
                    let rowHeight = 0;
                    item.pairs.slice(i, i + columns).forEach(([label, value], j) => {
                        const x = PAD + j * (cellW + GAP);
                        draws.push({ kind: 'text', x, y: y + 12, text: cut(label, labelFont, cellW, measure), font: labelFont, colour: PANEL_COLOURS.muted, align: 'left' });
                        const lines = wrap(value, valueFont, cellW, measure, 2);
                        lines.forEach((line, k) => draws.push({ kind: 'text', x, y: y + 42 + k * 31, text: line, font: valueFont, colour: PANEL_COLOURS.frame, align: 'left' }));
                        rowHeight = Math.max(rowHeight, 28 + lines.length * 31);
                    });
                    y += rowHeight + 10;
                }
                y -= 10;
                break;
            }
            case 'buttons':
                caption(item.caption);
                flow(item.buttons.map((b) => ({ label: b.label, target: { kind: 'button', el: b.el }, primary: b.primary, on: b.pressed === true, disabled: b.disabled })), BUTTON_H, 24);
                break;
            case 'choice':
                caption(item.caption);
                flow(item.options.map((o) => ({ label: o.label, target: { kind: 'option', el: o.el, value: o.value }, primary: false, on: o.on, disabled: o.disabled })), OPTION_H, 22);
                break;
            case 'toggle': {
                const fontName = font(23, 600);
                const box = { x: PAD, y, w: inner, h: BUTTON_H };
                const target = { kind: 'button', el: item.el };
                const switchBox = { x: PAD + inner - 84, y: y + (BUTTON_H - 44) / 2, w: 84, h: 44 };
                const lines = wrap(item.label, fontName, inner - 84 - 24, measure, 2);
                lines.forEach((line, k) => draws.push({ kind: 'text', x: PAD, y: y + BUTTON_H / 2 + (k - (lines.length - 1) / 2) * 30, text: line, font: fontName, colour: item.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.frame, align: 'left' }));
                draws.push({ kind: 'switch', box: switchBox, target, on: item.on, disabled: item.disabled });
                if (!item.disabled)
                    hits.push({ box, target });
                y += BUTTON_H;
                break;
            }
            case 'slider': {
                const labelFont = font(22, 600);
                const valueFont = font(22, 700);
                const valueW = Math.min(inner / 2, measure(item.text, valueFont));
                draws.push({ kind: 'text', x: PAD, y: y + 15, text: cut(item.label, labelFont, inner - valueW - GAP, measure), font: labelFont, colour: PANEL_COLOURS.frame, align: 'left' });
                draws.push({ kind: 'text', x: PAD + inner, y: y + 15, text: cut(item.text, valueFont, inner / 2, measure), font: valueFont, colour: PANEL_COLOURS.lilac, align: 'right' });
                y += 34;
                const box = { x: PAD, y, w: inner, h: OPTION_H };
                const track = { x: PAD + 24, y: y + OPTION_H / 2 - 4, w: inner - 48, h: 8 };
                const target = { kind: 'slider', el: item.el, track };
                draws.push({ kind: 'track', box: track, target, share: item.share, disabled: item.disabled });
                if (!item.disabled)
                    hits.push({ box, target });
                y += OPTION_H;
                break;
            }
        }
        y += GAP;
    }
    const height = Math.round(Math.max(y - GAP, HEADER + PAD) + PAD);
    draws.unshift({ kind: 'back', box: { x: 0, y: 0, w: width, h: height } });
    return { width, height, draws, hits };
}
/** The pressable part at `x`, `y` of the panel's pixels, the topmost first; null where there is none. */
function targetAt(layout, x, y) {
    for (let i = layout.hits.length - 1; i >= 0; i--) {
        const { box, target } = layout.hits[i];
        if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h)
            return target;
    }
    return null;
}
/** Where along a slider's track `x` lies, 0 to 1. */
function shareAlong(track, x) {
    return Math.min(1, Math.max(0, (x - track.x) / track.w));
}

/**
 * The page's own controls on a panel inside a headset's view (`XRPanel`).
 *
 * A headset's browser shows nothing of the page over its AR view: the
 * buttons, the readout and the hint stay on the flat page, out of sight.
 * The panel reads them from the page (`readPanel`) several times a second,
 * draws them on a canvas laid on a plane in the room, and hands every press
 * back to the control it came from: a click, a choice, a slider moved. The
 * page needs no second set of controls, and the two never disagree.
 *
 * Where it stands: at arm's length ahead and a little below the eyes, facing
 * them. It follows lazily: it stays where it is while the person looks
 * about, and comes round once they have turned away from it (by
 * `FOLLOW_AFTER_DEG`) or walked off. "Pin here" leaves it where it is in the
 * room; "Follow me" lets it follow again. "Fold" leaves only its header and
 * the page's hint.
 *
 * How it is pressed: a controller's trigger or a hand's pinch along a ray
 * that meets it, the press offered to it before the page hears a select
 * (`ARSession.takePresses`), so that a press on the panel never places
 * anything behind it. A button acts when let go over it, as a click does;
 * a slider follows the ray while held. A dot shows where each ray meets it.
 *
 * Shown only where the person points at things in the room
 * (`can.worldSpace`: a headset in the browser's AR), and only while the
 * session runs. On a phone, the page's own controls are over the view.
 */
/** Turned this far from it, the person has the panel come round. */
const FOLLOW_AFTER_DEG = 40;
/** Coming round, it stops once within this of where it goes. */
const SETTLED_DEG = 3;
/** How quickly it comes round: most of the way in this many seconds. */
const FOLLOW_S = 0.3;
const DISTANCE = 0.55;
const BELOW = 0.22;
/** Nearer or further than this, in metres from the eyes across the floor, it comes round. */
const NEAREST = 0.3;
const FURTHEST = 0.9;
/** More than this above or below where it goes, it comes round. */
const HEIGHT_OFF = 0.3;
/** How many rays at once may show where they meet it. */
const DOTS = 3;
/** How wide text is, roughly, where there is no canvas to measure it with. */
function estimate(text, fontName) {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(fontName)?.[1] ?? 20);
    return text.length * size * 0.55;
}
class XRPanel {
    constructor(THREE, session, options = {}) {
        this.dots = [];
        this.texture = null;
        this.items = [];
        this.layout = null;
        this.signature = '';
        this.lastRead = -Infinity;
        this.drawn = '';
        this.placed = false;
        this.following = false;
        this.pinnedHere = false;
        this.foldedUp = false;
        this.hovered = [];
        this.presses = [];
        this.stops = [];
        this.THREE = THREE;
        this.session = session;
        this.options = { distance: DISTANCE, below: BELOW, readEvery: 150, ...options };
        const doc = session.stage.ownerDocument;
        this.canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(16, 16) : doc.createElement('canvas');
        this.context = this.canvas.getContext('2d');
        const material = new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
        this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
        this.mesh.name = 'quar-xr-panel';
        // For a look from the browser's console, and for tests: the panel from what it draws.
        this.mesh.userData.panel = this;
        this.mesh.renderOrder = 1e5;
        this.mesh.frustumCulled = false;
        this.object = new THREE.Group();
        this.object.add(this.mesh);
        for (let i = 0; i < DOTS; i++) {
            const dot = new THREE.Mesh(new THREE.CircleGeometry(0.004, 20), new THREE.MeshBasicMaterial({ color: PANEL_COLOURS.lilac, toneMapped: false, depthTest: false, transparent: true }));
            dot.renderOrder = 1e5 + 1;
            dot.visible = false;
            this.dots.push(dot);
            this.object.add(dot);
        }
        this.object.visible = false;
        this.inverse = new THREE.Matrix4();
        this.local = new THREE.Vector3();
        this.temp = new THREE.Vector3();
        this.stops.push(session.onFrame((frame) => this.update(frame.time, frame.delta)));
        this.stops.push(session.takePresses(this));
        if (session.onEnd)
            this.stops.push(session.onEnd(() => this.hide()));
        // Drawn again once the page's font has come.
        doc.fonts?.ready.then(() => (this.drawn = '')).catch(() => undefined);
    }
    /** Whether it is shown now. */
    get shown() {
        return this.object.visible;
    }
    /** Hidden, and placed afresh the next time it is shown; presses go with it. */
    hide() {
        if (!this.object.visible)
            return;
        this.object.visible = false;
        this.placed = false;
        for (const press of this.presses)
            if (press.target.kind === 'slider')
                slideEnd(press.target.el);
        this.presses = [];
    }
    /** Whether it is left where it is in the room. */
    get pinned() {
        return this.pinnedHere;
    }
    set pinned(pinned) {
        this.pinnedHere = pinned;
        if (!pinned)
            this.following = true;
        this.drawn = '';
    }
    /** Whether it is folded down to its header and the page's hint. */
    get folded() {
        return this.foldedUp;
    }
    set folded(folded) {
        this.foldedUp = folded;
        this.drawn = '';
    }
    /** What it shows now, as read from the page. */
    get shows() {
        return this.items;
    }
    /** Its size in metres, as drawn now: [width, height]. */
    get size() {
        return [this.mesh.scale.x, this.mesh.scale.y];
    }
    /** Bring it to where it goes ahead of the eyes now, at once (and let it follow again if pinned). */
    bringHere() {
        this.pinnedHere = false;
        this.placed = false;
        this.drawn = '';
    }
    /** Read the page again at the next frame, without waiting. */
    refresh() {
        this.lastRead = -Infinity;
    }
    /**
     * Where the middle of one of its controls is in the session's world, by
     * what it shows ("Pin here", a button's or an option's words), or by the
     * page's element (a slider at `share` along it, 0.5 unless given); null
     * where it shows none such. For a look from the console, and for tests.
     */
    placeOf(control, share = 0.5) {
        if (!this.layout)
            return null;
        for (const draw of this.layout.draws) {
            if (draw.kind !== 'button' && draw.kind !== 'switch' && draw.kind !== 'track')
                continue;
            const target = draw.target;
            const matches = typeof control === 'string'
                ? draw.kind === 'button' && draw.label === control
                : 'el' in target && target.el === control;
            if (!matches)
                continue;
            const x = draw.kind === 'track' ? draw.box.x + draw.box.w * Math.min(1, Math.max(0, share)) : draw.box.x + draw.box.w / 2;
            const y = draw.box.y + draw.box.h / 2;
            this.mesh.updateWorldMatrix(true, false);
            const at = this.temp.set(x / this.layout.width - 0.5, 0.5 - y / this.layout.height, 0).applyMatrix4(this.mesh.matrixWorld);
            return [at.x, at.y, at.z];
        }
        return null;
    }
    /**
     * Where a ray crosses its plane: the distance along the ray in the
     * session's units, and the point in its pixels (outside it too); null
     * where the ray runs along the plane or away from it.
     */
    crossing(ray) {
        if (!this.layout)
            return null;
        this.mesh.updateWorldMatrix(true, false);
        this.inverse.copy(this.mesh.matrixWorld).invert();
        const origin = this.local.set(ray.origin[0], ray.origin[1], ray.origin[2]).applyMatrix4(this.inverse);
        const ahead = this.temp.set(ray.origin[0] + ray.direction[0], ray.origin[1] + ray.direction[1], ray.origin[2] + ray.direction[2]).applyMatrix4(this.inverse).sub(origin);
        // The plane is z = 0 in its own (scaled) axes, from -0.5 to 0.5 each way.
        if (Math.abs(ahead.z) < 1e-9)
            return null;
        // `t` counts in lengths of the ray's direction, which is of unit length.
        const t = -origin.z / ahead.z;
        if (!(t > 0))
            return null;
        return { along: t, x: (origin.x + ahead.x * t + 0.5) * this.layout.width, y: (0.5 - (origin.y + ahead.y * t)) * this.layout.height };
    }
    /** Where a ray meets it, as `crossing` says; null where it passes it by. */
    meeting(ray) {
        if (!this.object.visible || !this.layout)
            return null;
        const met = this.crossing(ray);
        if (!met || met.x < 0 || met.x > this.layout.width || met.y < 0 || met.y > this.layout.height)
            return null;
        return met;
    }
    meets(ray) {
        return this.meeting(ray)?.along ?? null;
    }
    pressStart(ray) {
        const met = this.meeting(ray);
        if (!met || !this.layout)
            return false;
        const target = targetAt(this.layout, met.x, met.y);
        if (target) {
            this.presses.push({ id: ray.id, target });
            if (target.kind === 'slider')
                slideTo(target.el, shareAlong(target.track, met.x));
            this.drawn = '';
            this.lastRead = -Infinity;
        }
        // A press on the panel's back is the panel's too: nothing behind it is placed.
        return true;
    }
    pressEnd(id, ray, completed) {
        const index = this.presses.findIndex((press) => press.id === id);
        if (index < 0)
            return;
        const [press] = this.presses.splice(index, 1);
        this.drawn = '';
        this.lastRead = -Infinity;
        const { target } = press;
        if (target.kind === 'slider') {
            slideEnd(target.el);
            return;
        }
        if (!completed || !ray || !this.layout)
            return;
        const met = this.meeting(ray);
        // Let go over what it was pressed on, as a click is.
        if (!met || !sameTarget(targetAt(this.layout, met.x, met.y), target))
            return;
        this.act(target);
    }
    act(target) {
        switch (target.kind) {
            case 'pin':
                this.pinned = !this.pinnedHere;
                break;
            case 'fold':
                this.folded = !this.foldedUp;
                break;
            case 'button':
                activate(target.el);
                break;
            case 'option':
                if (target.value !== null && target.el instanceof HTMLSelectElement)
                    choose(target.el, target.value);
                else
                    activate(target.el);
                break;
        }
    }
    /** Each frame: shown or not, the page read again, the pointers followed, drawn, and brought round. */
    update(time, delta) {
        const show = this.session.running && this.session.can.worldSpace;
        if (!show) {
            this.hide();
            return;
        }
        this.object.visible = true;
        if (time - this.lastRead >= this.options.readEvery) {
            this.lastRead = time;
            this.items = readPanel(this.roots());
            this.signature = signatureOf(this.items);
        }
        // Sliders held follow their rays.
        const rays = this.session.pointers();
        for (const press of this.presses) {
            if (press.target.kind !== 'slider')
                continue;
            const ray = rays.find((one) => one.id === press.id);
            const met = ray ? this.crossing(ray) : null;
            if (met && slideTo(press.target.el, shareAlong(press.target.track, met.x)))
                this.lastRead = -Infinity;
        }
        this.draw();
        this.place(delta);
        this.follow(rays);
    }
    roots() {
        const from = this.options.from ?? '[data-xr-panel]';
        if (typeof from === 'string')
            return [...this.session.stage.ownerDocument.querySelectorAll(from)];
        return [...from];
    }
    title() {
        if (this.options.title !== undefined)
            return this.options.title;
        const doc = this.session.stage.ownerDocument;
        const heading = doc.querySelector('h1');
        const words = wordsOf(heading?.textContent);
        return words || wordsOf(doc.title.split('|')[0]);
    }
    /** The dots where rays meet it, and which parts they are over. */
    follow(rays) {
        const hovered = [];
        let used = 0;
        for (const ray of rays) {
            const met = this.meeting(ray);
            if (!met || !this.layout)
                continue;
            const target = targetAt(this.layout, met.x, met.y);
            if (target)
                hovered.push(target);
            if (used < DOTS) {
                const dot = this.dots[used++];
                dot.position.set(ray.origin[0] + ray.direction[0] * met.along, ray.origin[1] + ray.direction[1] * met.along, ray.origin[2] + ray.direction[2] * met.along);
                dot.quaternion.copy(this.mesh.quaternion);
                dot.visible = true;
            }
        }
        for (let i = used; i < DOTS; i++)
            this.dots[i].visible = false;
        const same = hovered.length === this.hovered.length && hovered.every((one, i) => sameTarget(one, this.hovered[i]));
        if (!same) {
            this.hovered = hovered;
            this.drawn = '';
        }
    }
    /** Stood ahead of the eyes, at once the first time, then lazily (or not at all, pinned). */
    place(delta) {
        const sight = this.session.lineOfSight(0.5, 0.5);
        if (!sight)
            return;
        const [ex, ey, ez] = sight.origin;
        let [hx, , hz] = sight.direction;
        const level = Math.hypot(hx, hz);
        // Looking straight up or down says nothing of a heading: keep the one it stands at.
        if (level < 0.2) {
            if (this.placed)
                return;
            hx = 0;
            hz = -1;
        }
        else {
            hx /= level;
            hz /= level;
        }
        const goal = this.temp.set(ex + hx * this.options.distance, ey - this.options.below, ez + hz * this.options.distance);
        const position = this.mesh.position;
        if (!this.placed) {
            position.copy(goal);
            this.placed = true;
            this.following = false;
        }
        else if (!this.pinnedHere) {
            // Where it stands as seen from the eyes, across the floor.
            const ox = position.x - ex;
            const oz = position.z - ez;
            const across = Math.hypot(ox, oz);
            const angle = across > 1e-6 ? (Math.acos(Math.max(-1, Math.min(1, (ox * hx + oz * hz) / across))) * 180) / Math.PI : 180;
            if (!this.following && (angle > FOLLOW_AFTER_DEG || across < NEAREST || across > FURTHEST || Math.abs(position.y - goal.y) > HEIGHT_OFF))
                this.following = true;
            if (this.following) {
                const share = 1 - Math.exp(-Math.max(0, delta) / FOLLOW_S);
                position.lerp(goal, share);
                if (angle < SETTLED_DEG && position.distanceTo(goal) < 0.01)
                    this.following = false;
            }
        }
        if (!this.pinnedHere || !this.placed) {
            // Facing the eyes, leaning back as they look down at it.
            this.mesh.lookAt(ex, ey, ez);
        }
    }
    /** Draw the panel again where anything it shows has changed. */
    draw() {
        const key = `${this.signature}|${this.pinnedHere}|${this.foldedUp}|${this.title()}|${this.stateKey()}`;
        if (key === this.drawn)
            return;
        this.drawn = key;
        const context = this.context;
        const measure = context
            ? (text, fontName) => {
                context.font = fontName;
                return context.measureText(text).width;
            }
            : estimate;
        const layout = layOut(this.items, measure, { title: this.title(), pinned: this.pinnedHere, folded: this.foldedUp });
        const resized = !this.layout || this.layout.width !== layout.width || this.layout.height !== layout.height;
        this.layout = layout;
        this.mesh.scale.set(layout.width / PANEL_PX_PER_M, layout.height / PANEL_PX_PER_M, 1);
        // Without a canvas to draw on, it is laid out (and can be pressed) but not drawn.
        if (!context)
            return;
        if (resized) {
            this.canvas.width = layout.width;
            this.canvas.height = layout.height;
        }
        context.clearRect(0, 0, layout.width, layout.height);
        context.textBaseline = 'middle';
        for (const draw of layout.draws)
            this.paint(context, draw);
        if (resized || !this.texture) {
            // A texture keeps the size it was first given (Three.js r187): a new one for a new size.
            this.texture?.dispose();
            const texture = new this.THREE.CanvasTexture(this.canvas);
            texture.colorSpace = this.THREE.SRGBColorSpace;
            texture.anisotropy = 4;
            this.texture = texture;
            this.mesh.material.map = texture;
            this.mesh.material.needsUpdate = true;
        }
        else
            this.texture.needsUpdate = true;
    }
    /** What the pointers do to its look: what is pressed and what is pointed at. */
    stateKey() {
        const describe = (target) => (target.kind === 'pin' || target.kind === 'fold' ? target.kind : `${target.kind}:${this.indexOf(target)}`);
        return `${this.hovered.map(describe).join(',')}/${this.presses.map((press) => describe(press.target)).join(',')}`;
    }
    indexOf(target) {
        return this.layout ? this.layout.hits.findIndex((hit) => sameTarget(hit.target, target)) : -1;
    }
    paint(context, draw) {
        const round = (box, radius) => {
            context.beginPath();
            if (typeof context.roundRect === 'function')
                context.roundRect(box.x, box.y, box.w, box.h, radius);
            else
                context.rect(box.x, box.y, box.w, box.h);
        };
        const pressed = (target) => this.presses.some((press) => sameTarget(press.target, target));
        const hovered = (target) => this.hovered.some((one) => sameTarget(one, target));
        switch (draw.kind) {
            case 'back':
                round(draw.box, 28);
                context.fillStyle = 'rgba(19, 12, 34, 0.94)';
                context.fill();
                context.lineWidth = 3;
                context.strokeStyle = PANEL_COLOURS.line;
                context.stroke();
                break;
            case 'rule':
                context.fillStyle = PANEL_COLOURS.line;
                context.fillRect(draw.box.x, draw.box.y, draw.box.w, draw.box.h);
                break;
            case 'bar':
                round(draw.box, 3);
                context.fillStyle = draw.colour;
                context.fill();
                break;
            case 'text':
                context.font = draw.font;
                context.fillStyle = draw.colour;
                context.textAlign = draw.align;
                context.fillText(draw.text, draw.x, draw.y);
                break;
            case 'button': {
                const down = pressed(draw.target);
                const over = hovered(draw.target);
                round(draw.box, draw.box.h / 2);
                if (draw.disabled)
                    context.fillStyle = 'rgba(37, 26, 64, 0.5)';
                else if (draw.primary || draw.on)
                    context.fillStyle = down ? PANEL_COLOURS.lilac : over ? PANEL_COLOURS.violetHi : PANEL_COLOURS.violet;
                else
                    context.fillStyle = down ? PANEL_COLOURS.violet : over ? '#33255a' : PANEL_COLOURS.raised;
                context.fill();
                if (over && !draw.disabled) {
                    context.lineWidth = 3;
                    context.strokeStyle = PANEL_COLOURS.lilac;
                    context.stroke();
                }
                context.font = draw.font;
                context.textAlign = 'center';
                context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : down && (draw.primary || draw.on) ? PANEL_COLOURS.ink : PANEL_COLOURS.frame;
                context.fillText(draw.label, draw.box.x + draw.box.w / 2, draw.box.y + draw.box.h / 2);
                break;
            }
            case 'switch': {
                const over = hovered(draw.target) || pressed(draw.target);
                round(draw.box, draw.box.h / 2);
                context.fillStyle = draw.disabled ? 'rgba(37, 26, 64, 0.5)' : draw.on ? PANEL_COLOURS.violet : PANEL_COLOURS.raised;
                context.fill();
                context.lineWidth = 3;
                context.strokeStyle = over ? PANEL_COLOURS.lilac : PANEL_COLOURS.line;
                context.stroke();
                const r = draw.box.h / 2 - 6;
                const cx = draw.on ? draw.box.x + draw.box.w - r - 6 : draw.box.x + r + 6;
                context.beginPath();
                context.arc(cx, draw.box.y + draw.box.h / 2, r, 0, Math.PI * 2);
                context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.frame;
                context.fill();
                break;
            }
            case 'track': {
                const over = hovered(draw.target) || pressed(draw.target);
                round(draw.box, draw.box.h / 2);
                context.fillStyle = PANEL_COLOURS.raised;
                context.fill();
                round({ ...draw.box, w: draw.box.w * draw.share }, draw.box.h / 2);
                context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.violet;
                context.fill();
                context.beginPath();
                context.arc(draw.box.x + draw.box.w * draw.share, draw.box.y + draw.box.h / 2, over ? 22 : 18, 0, Math.PI * 2);
                context.fillStyle = draw.disabled ? PANEL_COLOURS.muted : PANEL_COLOURS.frame;
                context.fill();
                break;
            }
        }
    }
    /** Stop taking presses and following frames, and let go of what it drew with. */
    dispose() {
        for (const stop of this.stops)
            stop();
        this.stops.length = 0;
        this.object.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.texture?.dispose();
        for (const dot of this.dots) {
            dot.geometry.dispose();
            dot.material.dispose();
        }
    }
}

/**
 * Draws the surfaces a session has found: each as its outline with a faint
 * fill, floors and table tops in one colour, walls in another.
 */
/**
 * Add `group` to the scene and call `update(session.surfaces)` every few
 * frames; a surface is drawn again only when it has changed.
 *
 * Three.js is passed in (`new SurfaceOutlines(THREE)`), so that the outlines
 * are made by the same copy of it as the rest of the page's scene.
 */
class SurfaceOutlines {
    constructor(THREE, { level = 0x7ee0a8, floor = 0x4dd68c, upright = 0xffb84d, fill = 0.14 } = {}) {
        this.THREE = THREE;
        /** What is drawn, by surface id. */
        this.shapes = new Map();
        /** How many surfaces were drawn at the last update. */
        this.count = { level: 0, upright: 0 };
        /** The surface taken for the floor at the last update, if any: its id, middle and normal (which points up). */
        this.floor = null;
        this.group = new THREE.Group();
        this.colours = { level, floor, upright };
        this.fill = fill;
    }
    update(surfaces) {
        const { THREE } = this;
        const seen = new Set();
        this.count = { level: 0, upright: 0 };
        this.floor = null;
        for (const surface of surfaces) {
            seen.add(surface.id);
            this.count[surface.upright ? 'upright' : 'level'] += 1;
            if (surface.floor)
                this.floor = { id: surface.id, centre: [...surface.centre], normal: [...surface.normal] };
            const kind = surface.upright ? 'upright' : surface.floor ? 'floor' : 'level';
            let shape = this.shapes.get(surface.id);
            if (shape && shape.changed === surface.changed && shape.kind === kind)
                continue;
            if (!shape) {
                const line = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: this.colours[kind] }));
                const face = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: this.colours[kind], transparent: true, opacity: this.fill, side: THREE.DoubleSide, depthWrite: false }));
                // Their bounds change as the surface grows.
                line.frustumCulled = false;
                face.frustumCulled = false;
                shape = { line, face, changed: -1, kind };
                this.shapes.set(surface.id, shape);
                this.group.add(face, line);
            }
            const corners = new Float32Array(surface.outline);
            // An outline runs round its surface without turning back on itself,
            // so a fan of triangles from its first corner fills it.
            const position = new THREE.BufferAttribute(corners, 3);
            const fan = [];
            for (let corner = 1; corner + 1 < corners.length / 3; corner += 1)
                fan.push(0, corner, corner + 1);
            shape.line.geometry.setAttribute('position', position);
            shape.face.geometry.setAttribute('position', position);
            shape.face.geometry.setIndex(fan);
            shape.line.material.color.setHex(this.colours[kind]);
            shape.face.material.color.setHex(this.colours[kind]);
            shape.changed = surface.changed;
            shape.kind = kind;
        }
        for (const [id, shape] of this.shapes) {
            if (!seen.has(id))
                this.remove(id, shape);
        }
    }
    /** Forget what was drawn: the world has started afresh. */
    clear() {
        for (const [id, shape] of this.shapes)
            this.remove(id, shape);
        this.count = { level: 0, upright: 0 };
        this.floor = null;
    }
    remove(id, shape) {
        for (const part of [shape.line, shape.face]) {
            this.group.remove(part);
            part.geometry.dispose();
            part.material.dispose();
        }
        this.shapes.delete(id);
    }
}

/**
 * The AR session in an A-Frame scene (tried with A-Frame 1.8).
 *
 * A-Frame draws with Three.js and runs the frame loop itself, so the session
 * is made with `loop: 'page'` and driven from A-Frame's tick (before the
 * scene is drawn) and tock (after). Seven components:
 *
 * - `quar-ar`, on `<a-scene>`: makes the session from the scene's renderer,
 *   scene and camera, and drives it. The camera stands at the origin,
 *   without look-controls or wasd-controls: the session moves it.
 * - `quar-hold`, on an entity that is a child of the scene: keeps it where
 *   it is in the world while the session runs (`session.hold`).
 * - `quar-reticle`: puts its entity where the person aims (`session.hitTest`:
 *   the middle of the view on a phone, a controller's or hand's ray on a
 *   headset), lying on the surface, and hides it where nothing is hit.
 * - `quar-surfaces`: draws the floors, table tops and walls found.
 * - `quar-pointer`, on the scene: draws the ray of the controller or hand
 *   the person aims with, on a headset (`session.pointer`); nothing on a
 *   phone.
 * - `quar-room-occluder`, on the scene: on a headset whose browser reports
 *   the room's meshes (a Meta Quest with its room set up), the room's real
 *   things drawn into the depth alone, so that a real wall or couch hides
 *   what is behind it (`RoomOccluder`; `push`, in metres, 0.04 unless
 *   given). Nothing on a phone.
 * - `quar-panel`, on the scene: on a headset, the page's own controls on a
 *   panel in the view (`XRPanel`): `from`, a selector of the page's
 *   elements it is made from (`[data-xr-panel]` unless given), and `title`.
 *   Nothing on a phone, where the page is over the view.
 *
 * Register them once, before A-Frame starts the scene: from a module script,
 * before anything is awaited (A-Frame starts its scenes once the document
 * has loaded). Then wait for the session (`aframeSession`), and start it
 * from a tap.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-reticle><a-ring radius-inner="0.08" radius-outer="0.1" rotation="-90 0 0"></a-ring></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   const session = await aframeSession(document.querySelector('a-scene'));
 *   button.onclick = () => session.start(); // from a tap
 * </script>
 * ```
 */
/** The components' names. */
const AFRAME_COMPONENTS = ['quar-ar', 'quar-hold', 'quar-reticle', 'quar-surfaces', 'quar-pointer', 'quar-panel', 'quar-room-occluder'];
/** The session of each scene, once made. */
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
 * The session of a scene with `quar-ar`, once it is made (A-Frame has
 * started the scene, and the session has found which back end runs). Wait
 * for it before the tap, so that the tap can start it at once.
 */
function aframeSession(scene) {
    const session = made.get(scene);
    return session ? Promise.resolve(session) : waitingFor(scene).promise;
}
/** The session of the scene an entity is in, if made. */
function sessionOf(el) {
    const scene = el.sceneEl;
    return scene ? made.get(scene) ?? null : null;
}
/** What `quar-reticle` may land on (its `on`). */
const RETICLE_LANDS_ON = ['any', 'level', 'upright'];
/** How often `quar-surfaces` draws the surfaces again, in frames. */
const SURFACES_EVERY = 6;
const PREFERENCES = ['auto', 'engine', 'webxr', 'preview', 'vr'];
/**
 * Register the components with A-Frame (`AFRAME`), with the session's
 * options for every scene that has `quar-ar` (its own attributes `prefer`,
 * `capture`, `cameraPicture` and `stage` come first). Call it once, before
 * A-Frame starts the scene; a second call changes nothing.
 */
function registerAFrame(aframe, options = {}) {
    if (aframe.components['quar-ar'])
        return;
    const ar = {
        schema: {
            prefer: { type: 'string', default: '' },
            capture: { type: 'boolean', default: false },
            cameraPicture: { type: 'string', default: '' },
            stage: { type: 'selector', default: null },
        },
        sceneOnly: true,
        init() {
            this.session = null;
            this.time = 0;
            const scene = this.el;
            const entry = waitingFor(scene);
            quietAFrame(scene);
            const make = async () => {
                await sceneReady(scene);
                const camera = scene.camera;
                if (!camera)
                    throw new ARSessionError('The A-Frame scene has no camera.');
                freeCamera(scene);
                const { prefer, capture, cameraPicture, stage } = this.data;
                const where = stage ?? options.stage ?? scene.parentElement;
                if (!where)
                    throw new ARSessionError('The A-Frame scene is not in the page, so there is no stage for the AR view.');
                if (prefer && !PREFERENCES.includes(prefer))
                    throw new ARSessionError(`quar-ar: prefer is 'auto', 'engine', 'webxr', 'preview' or 'vr', not '${prefer}'.`);
                if (cameraPicture && cameraPicture !== 'wanted' && cameraPicture !== 'needed') {
                    throw new ARSessionError(`quar-ar: cameraPicture is 'wanted' or 'needed', not '${cameraPicture}'.`);
                }
                return ARSession.create({
                    ...options,
                    renderer: scene.renderer,
                    scene: scene.object3D,
                    camera,
                    ...(camera.el ? { poseTarget: camera.el.object3D } : {}),
                    stage: where,
                    loop: 'page',
                    ...(prefer ? { prefer: prefer } : {}),
                    ...(capture ? { capture: true } : {}),
                    ...(cameraPicture ? { cameraPicture: cameraPicture } : {}),
                });
            };
            make().then((session) => {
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
            this.session.beforeDraw(this.time, this.el.frame ?? null);
        },
        tock() {
            this.session?.afterDraw(this.time);
        },
        remove() {
            const session = this.session;
            this.session = null;
            made.delete(this.el);
            waiting.delete(this.el);
            keepSceneSession(this.el, null);
            if (session)
                session.end().catch(() => undefined);
        },
    };
    const hold = {
        after: ['quar-ar'],
        init() {
            this.located = false;
        },
        tick() {
            const session = sessionOf(this.el);
            if (!session || !session.running) {
                this.located = false;
                return;
            }
            // Held from the first frame the session runs, and again after the
            // world starts afresh (which lets go of everything held).
            if (!session.holds(this.el.object3D))
                session.hold(this.el.object3D);
            this.located = session.located(this.el.object3D);
        },
        remove() {
            sessionOf(this.el)?.release(this.el.object3D);
        },
    };
    const reticle = {
        schema: {
            // Where on the view the line of sight goes through, 0 to 1 across and
            // down. Unless given, where the person aims: the middle of the view on
            // a phone, the ray of a controller or hand on a headset.
            x: { type: 'number', default: NaN },
            y: { type: 'number', default: NaN },
            // What it may land on: any surface, level ones only, or upright ones only.
            on: { type: 'string', default: 'any' },
        },
        after: ['quar-ar'],
        init() {
            this.hit = null;
            this.el.object3D.visible = false;
        },
        update() {
            if (!RETICLE_LANDS_ON.includes(this.data.on)) {
                console.warn(`quar-reticle: on is 'any', 'level' or 'upright', not '${this.data.on}'; it lands on any surface.`);
            }
        },
        tick() {
            const session = sessionOf(this.el);
            const { x, y } = this.data;
            const given = Number.isFinite(x) || Number.isFinite(y);
            const found = session && session.running
                ? given ? session.hitTest(Number.isFinite(x) ? x : 0.5, Number.isFinite(y) ? y : 0.5) : session.hitTest()
                : null;
            const on = this.data.on;
            const hit = found && (on === 'level' ? !found.upright : on === 'upright' ? found.upright : true) ? found : null;
            this.hit = hit;
            const object = this.el.object3D;
            object.visible = Boolean(hit);
            if (!hit)
                return;
            object.position.set(hit.position[0], hit.position[1], hit.position[2]);
            // Its up along the surface's normal: the turn from +Y to the normal.
            const [nx, ny, nz] = hit.normal;
            if (ny < -0.999999)
                object.quaternion.set(1, 0, 0, 0);
            else
                object.quaternion.set(nz, 0, -nx, 1 + ny).normalize();
        },
    };
    const surfaces = {
        schema: {
            level: { type: 'color', default: '#7ee0a8' },
            floor: { type: 'color', default: '#4dd68c' },
            upright: { type: 'color', default: '#ffb84d' },
            fill: { type: 'number', default: 0.14 },
        },
        after: ['quar-ar'],
        init() {
            const { THREE } = aframe;
            const colour = (css) => new THREE.Color(css).getHex();
            this.outlines = new SurfaceOutlines(THREE, {
                level: colour(this.data.level),
                floor: colour(this.data.floor),
                upright: colour(this.data.upright),
                fill: this.data.fill,
            });
            this.frames = 0;
            this.el.setObject3D('quar-surfaces', this.outlines.group);
        },
        tick() {
            const outlines = this.outlines;
            if (!outlines)
                return;
            const session = sessionOf(this.el);
            if (!session || !session.running) {
                if (outlines.shapes.size)
                    outlines.clear();
                return;
            }
            this.frames += 1;
            if (this.frames % SURFACES_EVERY === 1)
                outlines.update(session.surfaces);
        },
        remove() {
            this.outlines?.clear();
            this.el.removeObject3D('quar-surfaces');
            this.outlines = null;
        },
    };
    const pointer = {
        schema: {
            colour: { type: 'color', default: '#ffffff' },
            opacity: { type: 'number', default: 0.65 },
        },
        after: ['quar-ar'],
        init() {
            const { THREE } = aframe;
            this.ray = new PointerRay(THREE, { colour: new THREE.Color(this.data.colour).getHex(), opacity: this.data.opacity });
            this.el.setObject3D('quar-pointer', this.ray.object);
        },
        tick() {
            const ray = this.ray;
            if (!ray)
                return;
            const session = sessionOf(this.el);
            if (session && session.running)
                ray.update(session);
            else
                ray.object.visible = false;
        },
        remove() {
            this.el.removeObject3D('quar-pointer');
            this.ray?.dispose();
            this.ray = null;
        },
    };
    aframe.registerComponent('quar-ar', ar);
    aframe.registerComponent('quar-hold', hold);
    aframe.registerComponent('quar-reticle', reticle);
    aframe.registerComponent('quar-surfaces', surfaces);
    const panel = {
        schema: {
            from: { type: 'string', default: '[data-xr-panel]' },
            title: { type: 'string', default: '' },
        },
        after: ['quar-ar'],
        init() {
            this.panel = null;
        },
        // Made once the scene's session is: it follows the session's frames itself.
        tick() {
            if (this.panel)
                return;
            const session = sessionOf(this.el);
            if (!session)
                return;
            this.panel = new XRPanel(aframe.THREE, session, { from: this.data.from, title: this.data.title || undefined });
            this.el.setObject3D('quar-panel', this.panel.object);
        },
        remove() {
            this.el.removeObject3D('quar-panel');
            this.panel?.dispose();
            this.panel = null;
        },
    };
    const roomOccluder = {
        schema: {
            push: { type: 'number', default: 0.04 },
        },
        after: ['quar-ar'],
        init() {
            this.occluder = new RoomOccluder(aframe.THREE, { push: this.data.push });
            this.el.setObject3D('quar-room-occluder', this.occluder.object);
        },
        update() {
            if (this.occluder)
                this.occluder.push = this.data.push;
        },
        tick() {
            const occluder = this.occluder;
            const session = sessionOf(this.el);
            if (!occluder)
                return;
            if (session)
                occluder.update(session);
            else
                occluder.object.visible = false;
        },
        remove() {
            this.el.removeObject3D('quar-room-occluder');
            this.occluder?.dispose();
            this.occluder = null;
        },
    };
    aframe.registerComponent('quar-pointer', pointer);
    aframe.registerComponent('quar-panel', panel);
    aframe.registerComponent('quar-room-occluder', roomOccluder);
}

/**
 * Moving, turning and sizing what was placed, with the fingers.
 *
 * - **One finger on the thing** drags it along what it stands on: the
 *   session's hit test where the finger is, on the same kind of surface
 *   (level for something standing, upright for something hung); where that
 *   says nothing, a surface found there; failing both, the plane it stood
 *   on, continued. Something standing slides on along its own plane over
 *   places found a little higher or lower (`SAME_LEVEL`), and steps up or
 *   down only where the difference is clear.
 * - **Two fingers anywhere on the view** turn it (about up, or about the
 *   wall's normal for something hung: clockwise on the screen is clockwise
 *   as seen) and, pinched, make it smaller or larger about its origin, which
 *   should be its base.
 * - **With a mouse** (the desktop preview): a drag that starts on the thing
 *   moves it, and one that starts elsewhere still turns the view; Shift and
 *   a drag on it turns it (a drag across the whole view is a whole turn);
 *   the wheel over it, or a trackpad's pinch anywhere on the view, sizes it.
 *
 * Sizes are shares of the thing's real size. Where the session knows sizes
 * (`scaleFrom` 'metres', or on the engine 'height': by how high the phone is
 * held) 1 is its real size; before that, on the engine, it is a guess, and
 * `sizeFrom` says so. A pinch that passes real size stops at it for a while
 * (`SIZE_CATCH`); a pinch goes no smaller than `SIZE_LEAST` and no larger
 * than `SIZE_MOST`. The share chosen outlives a change of the world's units
 * (`onRescale`): a thing pinched to half its guessed size before the engine
 * knew sizes is half its real size afterwards, and grows or shrinks into it
 * over `GROW_MS` rather than jumping (option `grow`).
 *
 * - **A headset's controller** (or a hand, in the browser's AR on a headset,
 *   where no page lies over the view): its trigger held on the thing drags
 *   it along what its ray lands on, as one finger does, the thing keeping
 *   where it was grabbed under the ray (`ARSession.takePresses`: such a
 *   press never reaches `onSelect`). Turning and sizing there are the
 *   buttons' (below), on the panel in the view (`XRPanel`).
 * - **Buttons of the page's own** can do what two fingers do, for those who
 *   cannot pinch or twist: `sizeBy` a step (stopping at real size on the
 *   way, as a pinch does) and `turnBy` some degrees. To move it without a
 *   drag, a page takes it up (`drop`) and places it again where the person
 *   points.
 *
 * A tap stays a tap (`onSelect`). A press that became a drag or a pinch
 * never reaches `onSelect`, on any back end (`gate.ts`). The page's own
 * controls (buttons, links, fields, `[data-xr-ui]`) are left alone.
 *
 * What is moved stays held (`hold`): let go while fingers turn or move it,
 * and held again where it is left (a new anchor on the engine, the
 * browser's own on WebXR).
 *
 * Nothing here imports Three.js: the thing's position, turn and scale are
 * set through its own methods, and the camera is the session's.
 */
/** A tap: a press that moves less than this many pixels, and lifts within this long. As the preview's click. */
const TAP_PX = 6;
const TAP_MS = 500;
/**
 * How small and how large a pinch makes a thing, as shares of its real
 * size: a tenth and ten times. Smaller, most things are smaller than a
 * fingertip on the screen at arm's length, and can be neither seen nor
 * taken again; larger, they are larger than a room, and the camera ends up
 * inside them.
 */
const SIZE_LEAST = 0.1;
const SIZE_MOST = 10;
/**
 * How far a pinch passing real size goes on before the size leaves it: 7%
 * of the fingers' distance either way (as a natural logarithm). Enough to
 * feel, and to stop at on purpose; little enough not to hold up a pinch.
 */
const SIZE_CATCH = Math.log(1.07);
/**
 * Two fingers turn the thing only once they have turned this much (in
 * degrees), and size it only once their distance has changed this much (as
 * a natural logarithm: 4%): a pinch does not turn it, nor a twist size it.
 */
const TWIST_DEAD_DEG = 5;
const PINCH_DEAD = Math.log(1.04);
/** How far round the thing, on the screen, a press still takes it, in pixels. */
const GRAB_MARGIN_PX = 24;
/** A controller's ray takes the thing within this angle of its box (degrees): a pointer held out at arm's length shakes. */
const GRAB_MARGIN_DEG = 1.5;
/** The wheel's turns within this long of each other are one gesture, in milliseconds. */
const WHEEL_GESTURE_MS = 250;
/**
 * How long a thing takes to grow or shrink into its new size when the
 * world's units change under it (`onRescale`), in milliseconds: sizes
 * known at last, or measured again. Made at once, it jumped.
 */
const GROW_MS = 800;
/** A change of size smaller than this (a natural log) is made at once. */
const GROW_FROM = 0.01;
/** How much the wheel sizes for each pixel it turns: a mouse's notch (100) about a fifth; a trackpad's pinch (Ctrl) more. */
const WHEEL_PER_PIXEL = 0.002;
const PINCH_WHEEL_PER_PIXEL = 0.01;
/** A plane met at less than this (the sine of 3 degrees) is met too far away to say where. */
const GRAZING = 0.05;
/** How far a drag may take the thing: this many times as far as it was. */
const FARTHEST = 10;
/** How far outside a found surface's outline a line of sight may meet it, in the world's units. */
const NEAR_OUTLINE = 0.05;
/** A level surface faces up within this (the cosine of 45 degrees). */
const LEVEL_ENOUGH = 0.7;
/**
 * A level place under the finger that lies no further above or below the
 * plane the thing stands on than this share of its distance is that plane:
 * the thing slides on along it. What the engine finds level under a finger
 * lies a little above or below the floor it belongs to (in the site tests'
 * made-up room, once a tenth of a unit below it, 0.7 along), and a thing
 * dragged across such places stepped up and down with them. A table top (75 cm up, a metre
 * or two away) is clearly another level; a step lower than a tenth of its
 * distance is not.
 */
const SAME_LEVEL = 0.1;
/** Whether a press that moved `moved` pixels and lifted after `ms` milliseconds is a tap. */
function isTap(moved, ms) {
    return moved < TAP_PX && ms < TAP_MS;
}
/** The turn from the angle `from` to the angle `to`, the short way round (radians, -pi to pi). */
function turnBetween(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
/** From one finger to the other on the screen: the angle (radians, clockwise, since the screen's y goes down) and the distance. */
function between$1(a, b) {
    return { angle: Math.atan2(b.y - a.y, b.x - a.x), distance: Math.hypot(b.x - a.x, b.y - a.y) };
}
/**
 * The share of real size that `start` becomes when sized by `ratio` (how
 * many times further apart the fingers are than when the pinch began). The
 * pinch is followed on a scale with a stretch `hold` long either side of
 * real size, all of which is real size: a pinch passing it stops there until
 * it has gone `hold` further, then goes on from it without a jump. The share
 * is kept between `least` and `most`.
 */
function sizedShare(start, ratio, { least = SIZE_LEAST, most = SIZE_MOST, hold = SIZE_CATCH } = {}) {
    const s = Math.log(start);
    const at = Math.abs(s) < 1e-9 ? 0 : s > 0 ? s + hold : s - hold;
    const pinched = at + Math.log(ratio);
    let out = Math.abs(pinched) <= hold ? 0 : pinched - Math.sign(pinched) * hold;
    out = Math.min(Math.log(most), Math.max(Math.log(least), out));
    return out === 0 ? { share: 1, caught: true } : { share: Math.exp(out), caught: false };
}
/** The turn by `angle` radians about the unit vector `axis`. */
function about(axis, angle) {
    const s = Math.sin(angle / 2);
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}
/** The shortest turn from the unit vector `a` to the unit vector `b` (half a turn about `fallback` where they are opposite). */
function turnFromTo(a, b, fallback) {
    const d = dot(a, b);
    if (d < -0.999999)
        return about(fallback, Math.PI);
    const c = cross(a, b);
    return normalizeQuat([c[0], c[1], c[2], 1 + d]);
}
/** Where a line of sight meets a plane, how far along it; null behind it, or met at too shallow an angle to say. */
function meet(sight, point, normal) {
    const across = dot(sight.direction, normal);
    if (Math.abs(across) < GRAZING)
        return null;
    const t = ((point[0] - sight.origin[0]) * normal[0] + (point[1] - sight.origin[1]) * normal[1] + (point[2] - sight.origin[2]) * normal[2]) / across;
    return t > 0 ? t : null;
}
function along(sight, t) {
    return [sight.origin[0] + sight.direction[0] * t, sight.origin[1] + sight.direction[1] * t, sight.origin[2] + sight.direction[2] * t];
}
/** Whether a line from `o` along `d` meets the box from `min` to `max` ahead of `o`. */
function meetsBox(o, d, min, max) {
    return entersBox(o, d, min, max) !== null;
}
/** How far along `d` (in its own lengths) a line from `o` comes into the box from `min` to `max`: 0 from inside it, null where it misses it or the box lies behind. */
function entersBox(o, d, min, max) {
    let near = -Infinity;
    let far = Infinity;
    for (let i = 0; i < 3; i += 1) {
        if (Math.abs(d[i]) < 1e-12) {
            if (o[i] < min[i] || o[i] > max[i])
                return null;
            continue;
        }
        let t0 = (min[i] - o[i]) / d[i];
        let t1 = (max[i] - o[i]) / d[i];
        if (t0 > t1)
            [t0, t1] = [t1, t0];
        near = Math.max(near, t0);
        far = Math.min(far, t1);
        if (near > far)
            return null;
    }
    return far >= 0 ? Math.max(0, near) : null;
}
/**
 * One finger moves it, two turn and size it; in the desktop preview a mouse
 * does the same. Make one for the session (before or after it starts), and
 * `take` what was placed.
 *
 * @example
 * ```typescript
 * const gestures = new Gestures(session);
 * session.hold(chair);
 * gestures.take(chair);
 * gestures.onGesture((change) => {
 *   hint.textContent = change.caught ? 'Real size' : `${Math.round(change.share * 100)}% of its real size`;
 * });
 * realSize.onclick = () => gestures.setShare(1);
 * // The same without a pinch or a twist: a step for each press.
 * larger.onclick = () => gestures.sizeBy(1.25);
 * turnLeft.onclick = () => gestures.turnBy(15);
 * ```
 */
class Gestures {
    constructor(session, options = {}) {
        this.session = session;
        this.thing = null;
        this.chosen = 1;
        this.guess = 1;
        /** The thing's box, in its own axes before its scale: what a press must meet to take it. */
        this.box = null;
        this.fingers = new Map();
        /** The first finger's press, where it went down on the thing. */
        this.press = null;
        this.gesture = null;
        /** Its size changing to the one chosen in new units: scales from and to, when it began, and the scale last set. */
        this.growing = null;
        /** Whether the session's selects are held back until the fingers lift, and whether what they did was a tap. */
        this.holdingSelects = false;
        this.tapped = false;
        this.listeners = new Set();
        this.stops = [];
        this.noZoom = (event) => {
            if (this.thing)
                event.preventDefault();
        };
        this.down = (event) => {
            const object = this.thing;
            if (!object || !this.session.running)
                return;
            if (event.button !== 0 || isThePages(event.target))
                return;
            // A new press with no other: whatever was left of the last is gone.
            if (event.isPrimary && this.fingers.size)
                this.cancel();
            if (this.fingers.size >= 2)
                return;
            const now = performance.now();
            this.fingers.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, at: now });
            if (this.fingers.size === 1) {
                const [x, y] = this.fraction(event.clientX, event.clientY);
                if (!this.onTheThing(x, y))
                    return;
                this.press = { id: event.pointerId, shift: event.shiftKey };
                this.tapped = true;
            }
            else {
                this.beginPinch();
                this.tapped = false;
            }
            takeEvent(event);
            this.holdSelects();
            try {
                this.session.stage.setPointerCapture(event.pointerId);
            }
            catch {
                // A pointer that has already gone: the gesture ends with it.
            }
        };
        this.moved = (event) => {
            const finger = this.fingers.get(event.pointerId);
            if (!finger)
                return;
            finger.x = event.clientX;
            finger.y = event.clientY;
            const gesture = this.gesture;
            if (gesture?.kind === 'pinch') {
                if (gesture.ids.includes(event.pointerId))
                    this.pinched(gesture);
                takeEvent(event);
                return;
            }
            const press = this.press;
            if (!press || press.id !== event.pointerId)
                return;
            takeEvent(event);
            if (!gesture) {
                if (Math.hypot(finger.x - finger.x0, finger.y - finger.y0) < TAP_PX)
                    return;
                this.tapped = false;
                if (press.shift)
                    this.beginTurn(finger);
                else
                    this.beginMove(finger);
                return;
            }
            if (gesture.kind === 'turn')
                this.turned(gesture, finger);
            // A move follows the finger with each frame drawn, from where the camera is then.
        };
        this.up = (event) => {
            const finger = this.fingers.get(event.pointerId);
            if (!finger)
                return;
            const gesture = this.gesture;
            // A move ends where the finger lifts, though no frame came since it last moved.
            // (Not where the browser took the pointer away: it may say nothing of where.)
            if (gesture?.kind === 'move' && gesture.id === event.pointerId && event.type === 'pointerup') {
                finger.x = event.clientX;
                finger.y = event.clientY;
                this.follow();
            }
            this.fingers.delete(event.pointerId);
            const now = performance.now();
            if (gesture?.kind === 'pinch' && gesture.ids.includes(event.pointerId))
                this.end();
            else if (this.press?.id === event.pointerId) {
                if (gesture)
                    this.end();
                // A tap on the thing is a select like any other; a press held long is neither.
                else if (event.type !== 'pointerup' || !isTap(Math.hypot(finger.x - finger.x0, finger.y - finger.y0), now - finger.at))
                    this.tapped = false;
                this.press = null;
            }
            if (this.fingers.size === 0)
                this.freeSelects(now);
        };
        this.wheel = (event) => {
            const object = this.thing;
            if (!object || !this.session.running || isThePages(event.target))
                return;
            const [x, y] = this.fraction(event.clientX, event.clientY);
            // Over the thing, or a trackpad's pinch (the browser gives it as the wheel with Ctrl) anywhere.
            if (!event.ctrlKey && !this.onTheThing(x, y))
                return;
            event.preventDefault();
            takeEvent(event);
            const now = performance.now();
            let gesture = this.gesture;
            if (gesture && gesture.kind !== 'size')
                return;
            if (!gesture) {
                gesture = { kind: 'size', share0: this.chosen, log: 0, last: now };
                this.gesture = gesture;
                this.tell('start', 'size');
            }
            const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
            gesture.log -= pixels * (event.ctrlKey ? PINCH_WHEEL_PER_PIXEL : WHEEL_PER_PIXEL);
            gesture.last = now;
            const { share } = sizedShare(gesture.share0, Math.exp(gesture.log), this.options);
            this.applyShare(share);
            this.tell('change', 'size');
        };
        /** What the session offers a headset's presses to: the thing, under a controller's ray. */
        this.presses = {
            meets: (ray) => this.metBy(ray),
            pressStart: (ray) => this.rayPressStart(ray),
            pressEnd: (id) => {
                if (this.gesture?.kind === 'move' && this.gesture.ray?.id === id)
                    this.end();
            },
        };
        this.options = {
            on: options.on ?? 'level',
            realScale: options.realScale ?? 1,
            guessScale: options.guessScale,
            least: options.least ?? SIZE_LEAST,
            most: options.most ?? SIZE_MOST,
            gap: options.gap ?? 0,
            grow: options.grow ?? GROW_MS,
        };
        const stage = session.stage;
        // Listened to as events come down, before the preview's own controls
        // (on the stage, as they go back up) see them.
        stage.addEventListener('pointerdown', this.down, true);
        stage.addEventListener('pointermove', this.moved, true);
        stage.addEventListener('pointerup', this.up, true);
        stage.addEventListener('pointercancel', this.up, true);
        stage.addEventListener('wheel', this.wheel, { capture: true, passive: false });
        // Safari's own pinch, which would zoom the page.
        stage.addEventListener('gesturestart', this.noZoom);
        stage.addEventListener('gesturechange', this.noZoom);
        // The browser neither scrolls nor zooms for fingers on the view: they
        // are the page's (scrolling inside the page's own panels still works).
        this.touchAction = stage.style.touchAction;
        stage.style.touchAction = 'none';
        // The world starting afresh, or the session ending: nothing is held any
        // more, and the thing means nothing where it stood.
        const forget = () => {
            this.cancel(false);
            this.growing = null;
            this.thing = null;
            this.box = null;
        };
        this.stops.push(session.onFrame(() => this.frame()), session.onRescale((factor) => this.rescaled(factor)), session.onReset(forget), session.onEnd(forget));
        // A headset's trigger held on the thing drags it.
        if (typeof session.takePresses === 'function')
            this.stops.push(session.takePresses(this.presses));
    }
    /** What the fingers move, turn and size: one thing at a time. */
    get object() {
        return this.thing;
    }
    /** The gesture in progress, or null. */
    get active() {
        return this.gesture ? this.gesture.kind : null;
    }
    /** Its size as a share of its real size (1: its real size; while `sizeFrom` is 'guess', of what is taken for it). */
    get share() {
        return this.chosen;
    }
    /** Whether it is at its real size. */
    get caught() {
        return this.chosen === 1;
    }
    /** What sizes go by now: 'metres', 'height' (the engine, by how high the phone is held) or 'guess'. */
    get sizeFrom() {
        const from = this.session.scaleFrom;
        return from === 'metres' ? 'metres' : from === 'height' ? 'height' : 'guess';
    }
    /**
     * Take `object` to be moved, turned and sized (the one taken before is
     * let go, and stays where it is). It must stand in the scene itself, its
     * origin at its base (its back, for something hung), as for `hold`; it is
     * held if it is not yet. Its share is worked out from its scale as it is.
     * `box`, if given, is how large it is, as `measure` takes it.
     */
    take(object, box) {
        if (this.thing !== object) {
            this.drop();
            this.thing = object;
            const given = this.options.guessScale;
            this.guess = typeof given === 'function' ? given() : given ?? (this.sizeFrom === 'guess' ? object.scale.x : this.options.realScale);
            if (!(this.guess > 0))
                this.guess = this.options.realScale;
            this.chosen = object.scale.x / this.base();
        }
        // Taken again (its model changed, say): measured again, its size as chosen.
        this.measure(box);
        if (this.session.running && !this.session.holds(object))
            this.session.hold(object);
    }
    /** Let go of the thing taken: it stays where it is, held as it is (at its new size, if it was growing into it). */
    drop() {
        this.cancel();
        this.grown();
        this.thing = null;
        this.box = null;
    }
    /** Make it `share` times its real size (1: its real size), about its origin, within the limits. */
    setShare(share) {
        if (!this.thing || !(share > 0))
            return;
        this.cancel();
        this.applyShare(Math.min(this.options.most, Math.max(this.options.least, share)));
        this.tell('change', 'size');
    }
    /**
     * Make it `ratio` times larger (below 1, smaller) about its origin, within
     * the limits: a step, for a button that does what a pinch does. A step
     * that would pass its real size stops at it, as a pinch does, and the next
     * goes on from it. The page is told as for `setShare` (`kind` 'size').
     */
    sizeBy(ratio) {
        if (!this.thing || !(ratio > 0) || !Number.isFinite(ratio))
            return;
        const from = Math.log(this.chosen);
        const at = Math.abs(from) < 1e-6 ? 0 : from;
        let to = at + Math.log(ratio);
        if (at !== 0 && (Math.sign(to) !== Math.sign(at) || Math.abs(to) < 1e-6))
            to = 0;
        this.setShare(to === 0 ? 1 : Math.exp(to));
    }
    /**
     * Turn it by `degrees` about up (about the wall's normal, for something
     * hung), as seen from where the camera is: anticlockwise for a positive
     * angle, clockwise for a negative one. For a button that does what two
     * fingers' twist does. It is held again as it now is, and the page is told
     * (`kind` 'turn').
     */
    turnBy(degrees) {
        const object = this.thing;
        if (!object || !Number.isFinite(degrees) || degrees === 0)
            return;
        this.cancel();
        const sight = this.session.lineOfSight(0.5, 0.5);
        const axis = this.axisTowards(object, sight ? sight.origin : [0, 0, 0]);
        const q = normalizeQuat(multiply(about(axis, (degrees * Math.PI) / 180), [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]));
        object.quaternion.set(q[0], q[1], q[2], q[3]);
        // The session keeps what it holds turned as it was when it was held.
        if (this.session.running)
            this.session.hold(object);
        this.tell('change', 'turn');
    }
    /**
     * Measure the thing again, for what a press must meet (after its model
     * was changed, say). Done when it is taken.
     *
     * Given `box` (in the thing's own axes and units, before its scale), that
     * is how large it is: for a page that knows better, such as one that has
     * left a splat's stray splats out. Otherwise its meshes are measured, and
     * anything in it that says how large it is (`getBoundingBox()`, as
     * Spark's `SplatMesh` does, by the middles of its splats).
     */
    measure(box) {
        const object = this.thing;
        this.box = null;
        if (!object)
            return;
        if (box) {
            if ([...box.min, ...box.max].every(Number.isFinite))
                this.box = { min: [...box.min], max: [...box.max] };
            return;
        }
        object.updateWorldMatrix(true, true);
        const at = [object.position.x, object.position.y, object.position.z];
        const back = conjugate([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]);
        const scale = [object.scale.x || 1, object.scale.y || 1, object.scale.z || 1];
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        /** A part's own box, its corners taken into the thing's own axes. */
        const include = (part, own) => {
            const m = part.matrixWorld.elements;
            for (const x of [own.min.x, own.max.x]) {
                for (const y of [own.min.y, own.max.y]) {
                    for (const z of [own.min.z, own.max.z]) {
                        const world = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
                        const inThing = rotate(back, [world[0] - at[0], world[1] - at[1], world[2] - at[2]]);
                        for (let i = 0; i < 3; i += 1) {
                            const v = inThing[i] / scale[i];
                            min[i] = Math.min(min[i], v);
                            max[i] = Math.max(max[i], v);
                        }
                    }
                }
            }
        };
        object.traverseVisible((part) => {
            const mesh = part;
            if (!mesh.isMesh && typeof mesh.getBoundingBox === 'function') {
                // A splat (Spark's SplatMesh), measured by its splats' middles: it
                // throws before it has loaded, and is then not measured.
                let own = null;
                try {
                    own = mesh.getBoundingBox(true);
                }
                catch {
                    own = null;
                }
                if (own && [own.min.x, own.min.y, own.min.z, own.max.x, own.max.y, own.max.z].every(Number.isFinite))
                    include(part, own);
                return;
            }
            if (!mesh.isMesh || !mesh.geometry)
                return;
            const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
            // The floor its shadow falls on, and what only hides what is behind it, are not the thing.
            if (materials.every((material) => !material || material.isShadowMaterial || material.colorWrite === false))
                return;
            if (!mesh.geometry.boundingBox)
                mesh.geometry.computeBoundingBox();
            const own = mesh.geometry.boundingBox;
            if (own)
                include(part, own);
        });
        if (min.every(Number.isFinite) && max.every(Number.isFinite))
            this.box = { min, max };
    }
    /** Call `callback` when a gesture starts, changes the thing, and ends. Returns a function that stops the calls. */
    onGesture(callback) {
        this.listeners.add(callback);
        return () => {
            this.listeners.delete(callback);
        };
    }
    /** Stop: the stage is the page's again, and the session's callbacks are let go. */
    detach() {
        this.drop();
        const stage = this.session.stage;
        stage.removeEventListener('pointerdown', this.down, true);
        stage.removeEventListener('pointermove', this.moved, true);
        stage.removeEventListener('pointerup', this.up, true);
        stage.removeEventListener('pointercancel', this.up, true);
        stage.removeEventListener('wheel', this.wheel, true);
        stage.removeEventListener('gesturestart', this.noZoom);
        stage.removeEventListener('gesturechange', this.noZoom);
        stage.style.touchAction = this.touchAction;
        for (const stop of this.stops.splice(0))
            stop();
        this.listeners.clear();
    }
    /** The scale at which the thing is the size it is taken to be at a share of 1. */
    base() {
        return this.sizeFrom === 'guess' ? this.guess : this.options.realScale;
    }
    applyShare(share) {
        this.growing = null;
        this.chosen = share;
        this.thing?.scale.setScalar(share * this.base());
    }
    tell(phase, kind, at = null) {
        const object = this.thing;
        if (!object)
            return;
        const change = { phase, kind, object, share: this.chosen, caught: this.chosen === 1, sizeFrom: this.sizeFrom, along: at };
        for (const listener of [...this.listeners])
            listener(change);
    }
    /** A point of the stage, 0 to 1 across and down, from the page's coordinates. */
    fraction(x, y) {
        const rect = this.session.stage.getBoundingClientRect();
        return [(x - rect.left) / Math.max(1, rect.width), (y - rect.top) / Math.max(1, rect.height)];
    }
    /** Whether a press at the point (`x`, `y`) of the stage is on the thing (or within `GRAB_MARGIN_PX` of it). */
    onTheThing(x, y) {
        const object = this.thing;
        const box = this.box;
        if (!object || !box || !object.parent)
            return false;
        const sight = this.session.lineOfSight(x, y);
        if (!sight)
            return false;
        const height = Math.max(1, this.session.stage.getBoundingClientRect().height);
        const beside = this.session.lineOfSight(x, y + 1 / height);
        const perPixel = beside ? Math.acos(Math.min(1, dot(sight.direction, beside.direction))) : 0.002;
        const q = [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w];
        const scale = [object.scale.x || 1, object.scale.y || 1, object.scale.z || 1];
        const at = [object.position.x, object.position.y, object.position.z];
        const middle = rotate(q, [0, 1, 2].map((i) => ((box.min[i] + box.max[i]) / 2) * scale[i]));
        const distance = Math.hypot(at[0] + middle[0] - sight.origin[0], at[1] + middle[1] - sight.origin[1], at[2] + middle[2] - sight.origin[2]);
        const margin = distance * Math.tan(Math.min(0.5, GRAB_MARGIN_PX * perPixel));
        // The line of sight in the thing's own axes, before its scale.
        const back = conjugate(q);
        const o = rotate(back, [sight.origin[0] - at[0], sight.origin[1] - at[1], sight.origin[2] - at[2]]);
        const d = rotate(back, sight.direction);
        const own = (v) => [v[0] / scale[0], v[1] / scale[1], v[2] / scale[2]];
        const grown = (v, sign) => [0, 1, 2].map((i) => v[i] + (sign * margin) / Math.abs(scale[i]));
        return meetsBox(own(o), own(d), grown(box.min, -1), grown(box.max, 1));
    }
    /** The way out of what the thing stands on: up for something standing, its +Z for something hung. */
    normalOfThing(object) {
        if (this.options.on === 'level')
            return this.session.up;
        return rotate([object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w], [0, 0, 1]);
    }
    /** The axis to turn about, pointing at the camera. */
    axisTowards(object, eye) {
        const axis = this.normalOfThing(object);
        const toEye = [eye[0] - object.position.x, eye[1] - object.position.y, eye[2] - object.position.z];
        return dot(axis, toEye) >= 0 ? axis : [-axis[0], -axis[1], -axis[2]];
    }
    /** Whether a surface of this kind and facing is one the thing may stand on. */
    fits(upright, normal) {
        if (this.options.on === 'upright')
            return upright;
        return !upright && dot(normal, this.session.up) > LEVEL_ENOUGH;
    }
    holdSelects() {
        if (this.holdingSelects)
            return;
        this.holdingSelects = true;
        selectGate(this.session).hold();
    }
    freeSelects(now) {
        if (!this.holdingSelects)
            return;
        this.holdingSelects = false;
        selectGate(this.session).free(now, this.tapped ? 0 : GESTURE_QUIET_MS);
        this.tapped = false;
    }
    /** Let go of the thing while fingers have it: the session would put it back where its anchor is with every frame. */
    loosen(object) {
        if (this.session.holds(object))
            this.session.release(object);
    }
    beginMove(finger) {
        const object = this.thing;
        if (!object)
            return;
        const at = [object.position.x, object.position.y, object.position.z];
        const [x0, y0] = this.fraction(finger.x0, finger.y0);
        const seen = this.session.seenAt(at);
        const sight = this.session.lineOfSight(x0, y0);
        const normal = this.normalOfThing(object);
        const gap = this.options.gap;
        const distance = sight ? Math.hypot(at[0] - sight.origin[0], at[1] - sight.origin[1], at[2] - sight.origin[2]) : 1;
        this.gesture = {
            kind: 'move',
            id: finger.id,
            // Where the thing's base is seen from where the finger went down: kept as the finger moves.
            offset: seen ? [seen[0] - x0, seen[1] - y0] : [0, 0],
            plane: { point: [at[0] - normal[0] * gap, at[1] - normal[1] * gap, at[2] - normal[2] * gap], normal },
            reach: Math.max(1, FARTHEST * distance),
        };
        this.loosen(object);
        this.tell('start', 'move');
        this.follow();
    }
    beginTurn(finger) {
        const object = this.thing;
        if (!object)
            return;
        const sight = this.session.lineOfSight(0.5, 0.5);
        const eye = sight ? sight.origin : [0, 0, 0];
        this.gesture = {
            kind: 'turn',
            id: finger.id,
            x0: finger.x,
            q0: [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w],
            axis: this.axisTowards(object, eye),
            // Standing, its near side follows the mouse; hung, its top does.
            sign: this.options.on === 'level' ? 1 : -1,
        };
        this.loosen(object);
        this.tell('start', 'turn');
    }
    turned(gesture, finger) {
        const object = this.thing;
        if (!object)
            return;
        const width = Math.max(1, this.session.stage.getBoundingClientRect().width);
        const angle = (gesture.sign * 2 * Math.PI * (finger.x - gesture.x0)) / width;
        const q = normalizeQuat(multiply(about(gesture.axis, angle), gesture.q0));
        object.quaternion.set(q[0], q[1], q[2], q[3]);
        this.tell('change', 'turn');
    }
    beginPinch() {
        const object = this.thing;
        const [a, b] = [...this.fingers.values()];
        if (!object || !a || !b)
            return;
        // A move or a turn by the first finger ends where the second comes.
        if (this.gesture && this.gesture.kind !== 'pinch')
            this.tell('end', this.gesture.kind);
        this.press = null;
        const sight = this.session.lineOfSight(0.5, 0.5);
        const { angle, distance } = between$1(a, b);
        this.gesture = {
            kind: 'pinch',
            ids: [a.id, b.id],
            last: angle,
            twist: 0,
            turning: null,
            distance0: Math.max(1, distance),
            sizing: null,
            share0: this.chosen,
            q0: [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w],
            axis: this.axisTowards(object, sight ? sight.origin : [0, 0, 0]),
        };
        this.loosen(object);
        this.tell('start', 'pinch');
    }
    pinched(gesture) {
        const object = this.thing;
        const a = this.fingers.get(gesture.ids[0]);
        const b = this.fingers.get(gesture.ids[1]);
        if (!object || !a || !b)
            return;
        const { angle, distance } = between$1(a, b);
        gesture.twist += turnBetween(gesture.last, angle);
        gesture.last = angle;
        const dead = (TWIST_DEAD_DEG * Math.PI) / 180;
        if (gesture.turning === null && Math.abs(gesture.twist) > dead)
            gesture.turning = Math.sign(gesture.twist) * dead;
        const twisted = gesture.turning === null ? 0 : gesture.twist - gesture.turning;
        const spread = Math.log(Math.max(1, distance) / gesture.distance0);
        if (gesture.sizing === null && Math.abs(spread) > PINCH_DEAD)
            gesture.sizing = Math.sign(spread) * PINCH_DEAD;
        const sized = gesture.sizing === null ? 0 : spread - gesture.sizing;
        // Clockwise on the screen is clockwise as seen: the other way about an axis that points at the eye.
        const q = normalizeQuat(multiply(about(gesture.axis, -twisted), gesture.q0));
        object.quaternion.set(q[0], q[1], q[2], q[3]);
        this.applyShare(sizedShare(gesture.share0, Math.exp(sized), this.options).share);
        this.tell('change', 'pinch');
    }
    /**
     * Where the finger (and the base, as it was seen from it) now points the
     * thing should stand; or, held by a controller's trigger, where its ray
     * lands (the base kept where it was from the place the ray grabbed).
     */
    follow() {
        const gesture = this.gesture;
        const object = this.thing;
        if (gesture?.kind !== 'move' || !object)
            return;
        let landing;
        if (gesture.ray) {
            const ray = gesture.ray;
            const pointer = this.session.pointers?.().find((one) => one.id === ray.id);
            if (!pointer)
                return;
            landing = this.landingAlong(pointer, this.aimedAlong(pointer), gesture);
        }
        else {
            const finger = this.fingers.get(gesture.id);
            if (!finger)
                return;
            const [fx, fy] = this.fraction(finger.x, finger.y);
            const x = Math.min(1, Math.max(0, fx + gesture.offset[0]));
            const y = Math.min(1, Math.max(0, fy + gesture.offset[1]));
            const sight = this.session.lineOfSight(x, y);
            landing = sight ? this.landingAlong(sight, this.session.hitTest(x, y), gesture) : null;
        }
        if (!landing)
            return;
        const gap = this.options.gap;
        if (this.options.on === 'upright') {
            // Onto another wall: turned to face out of it, plumb as before.
            const out = this.normalOfThing(object);
            if (dot(out, landing.normal) < 0.9998) {
                const q = normalizeQuat(multiply(turnFromTo(out, landing.normal, this.session.up), [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w]));
                object.quaternion.set(q[0], q[1], q[2], q[3]);
                // Grabbed off its middle, it would stand off the new wall: grabbed by its base from here on.
                if (gesture.ray)
                    gesture.ray.offset = [0, 0, 0];
            }
        }
        const normal = this.options.on === 'level' ? this.session.up : landing.normal;
        const shift = gesture.ray ? gesture.ray.offset : [0, 0, 0];
        object.position.set(landing.point[0] + shift[0] + normal[0] * gap, landing.point[1] + shift[1] + normal[1] * gap, landing.point[2] + shift[2] + normal[2] * gap);
        gesture.plane = { point: landing.point, normal };
        this.tell('change', 'move', landing.along);
    }
    /**
     * The session's hit test along a controller's ray, where that pointer is
     * the one aimed with and the hit lies on its ray (while the ray meets a
     * panel in the view, the session gives where it last aimed in the room).
     */
    aimedAlong(pointer) {
        if (this.session.pointer?.()?.id !== pointer.id)
            return null;
        const hit = this.session.hitTest();
        if (!hit)
            return null;
        const v = [hit.position[0] - pointer.origin[0], hit.position[1] - pointer.origin[1], hit.position[2] - pointer.origin[2]];
        const t = dot(v, pointer.direction);
        const off = Math.hypot(v[0] - pointer.direction[0] * t, v[1] - pointer.direction[1] * t, v[2] - pointer.direction[2] * t);
        return t > 0 && off <= 0.01 * Math.max(1, t) ? hit : null;
    }
    /** What a line of sight (or a controller's ray) lands on that the thing could stand on, within reach; `hit` is the session's hit test along it, where there is one. */
    landingAlong(sight, hit, gesture) {
        const towardsEye = (n) => (dot(n, sight.direction) > 0 ? [-n[0], -n[1], -n[2]] : n);
        const inReach = (p) => Math.hypot(p[0] - sight.origin[0], p[1] - sight.origin[1], p[2] - sight.origin[2]) <= gesture.reach;
        // What the session's hit test says there.
        if (hit && this.fits(hit.upright, towardsEye(hit.normal)) && inReach(hit.position)) {
            return this.sameLevel({ point: [...hit.position], normal: towardsEye(hit.normal), along: 'surface' }, sight, gesture);
        }
        // A surface found that the line of sight meets, within its outline.
        let best = null;
        for (const surface of this.session.surfaces) {
            const normal = towardsEye(surface.normal);
            if (!this.fits(surface.upright, normal))
                continue;
            const t = meet(sight, surface.centre, surface.normal);
            if (t === null || t > gesture.reach || (best && t >= best.t))
                continue;
            const point = along(sight, t);
            if (outsideOutline(surface.outline, surface.normal, point) > NEAR_OUTLINE)
                continue;
            best = { t, landing: { point, normal, along: 'surface' } };
        }
        if (best)
            return this.sameLevel(best.landing, sight, gesture);
        // The plane it stood on, continued.
        const t = meet(sight, gesture.plane.point, gesture.plane.normal);
        if (t === null || t > gesture.reach)
            return null;
        return { point: along(sight, t), normal: towardsEye(gesture.plane.normal), along: 'plane' };
    }
    /**
     * For something standing: a landing within `SAME_LEVEL` of its distance
     * above or below the plane it stands on is taken on that plane, where the
     * line of sight meets it, so that it slides on rather than stepping up and
     * down with every place found a little higher or lower.
     */
    sameLevel(landing, sight, gesture) {
        if (this.options.on !== 'level')
            return landing;
        const { point, normal } = gesture.plane;
        const rise = dot([landing.point[0] - point[0], landing.point[1] - point[1], landing.point[2] - point[2]], normal);
        const distance = Math.hypot(landing.point[0] - sight.origin[0], landing.point[1] - sight.origin[1], landing.point[2] - sight.origin[2]);
        if (Math.abs(rise) > SAME_LEVEL * distance)
            return landing;
        const t = meet(sight, point, normal);
        if (t === null || t > gesture.reach)
            return landing;
        return { point: along(sight, t), normal: landing.normal, along: landing.along };
    }
    /**
     * How far along a controller's ray the thing is met (within
     * `GRAB_MARGIN_DEG`), or null; null too while something moves it, and
     * where the ray starts inside it: a controller held within a thing (a
     * person standing in a virtual armchair beside them) points past it, at
     * whatever else is there, such as the panel in the view.
     */
    metBy(ray) {
        const object = this.thing;
        const box = this.box;
        if (!object || !box || !object.parent || !this.session.running || this.gesture || this.fingers.size)
            return null;
        const q = [object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w];
        const scale = [object.scale.x || 1, object.scale.y || 1, object.scale.z || 1];
        const at = [object.position.x, object.position.y, object.position.z];
        const middle = rotate(q, [0, 1, 2].map((i) => ((box.min[i] + box.max[i]) / 2) * scale[i]));
        const distance = Math.hypot(at[0] + middle[0] - ray.origin[0], at[1] + middle[1] - ray.origin[1], at[2] + middle[2] - ray.origin[2]);
        const margin = distance * Math.tan((GRAB_MARGIN_DEG * Math.PI) / 180);
        // The ray in the thing's own axes, before its scale; its direction keeps its length, so that what is met is a distance in the world.
        const back = conjugate(q);
        const o = rotate(back, [ray.origin[0] - at[0], ray.origin[1] - at[1], ray.origin[2] - at[2]]);
        const d = rotate(back, ray.direction);
        const scaled = (v, sign) => [0, 1, 2].map((i) => v[i] * Math.abs(scale[i]) + sign * margin);
        const met = entersBox(o, d, scaled(box.min, -1), scaled(box.max, 1));
        return met === 0 ? null : met;
    }
    /** A trigger pulled with the ray on the thing: it is dragged where the ray lands until the trigger is let go. */
    rayPressStart(ray) {
        const object = this.thing;
        const t = this.metBy(ray);
        if (!object || t === null)
            return false;
        const at = [object.position.x, object.position.y, object.position.z];
        const normal = this.normalOfThing(object);
        const gap = this.options.gap;
        const base = [at[0] - normal[0] * gap, at[1] - normal[1] * gap, at[2] - normal[2] * gap];
        // Where the ray meets the plane the thing stands on, or failing that,
        // where it met the thing brought down onto that plane: the base is kept
        // where it is from there.
        const across = meet(ray, base, normal);
        const met = across !== null ? along(ray, across) : along(ray, t);
        const rise = dot([met[0] - base[0], met[1] - base[1], met[2] - base[2]], normal);
        const grabbed = [met[0] - normal[0] * rise, met[1] - normal[1] * rise, met[2] - normal[2] * rise];
        const distance = Math.hypot(base[0] - ray.origin[0], base[1] - ray.origin[1], base[2] - ray.origin[2]);
        this.gesture = {
            kind: 'move',
            id: -1,
            offset: [0, 0],
            plane: { point: base, normal },
            reach: Math.max(1, FARTHEST * distance),
            ray: { id: ray.id, offset: [base[0] - grabbed[0], base[1] - grabbed[1], base[2] - grabbed[2]] },
        };
        this.loosen(object);
        this.tell('start', 'move');
        return true;
    }
    frame() {
        this.grow();
        const gesture = this.gesture;
        if (!gesture)
            return;
        if (gesture.kind === 'move')
            this.follow();
        else if (gesture.kind === 'size' && performance.now() - gesture.last > WHEEL_GESTURE_MS)
            this.end();
    }
    /** The gesture in progress ends: the thing is held where it is (unless `hold` is false: the world has gone). */
    end(hold = true) {
        const gesture = this.gesture;
        const object = this.thing;
        this.gesture = null;
        if (!gesture || !object)
            return;
        if (hold && this.session.running && !this.session.holds(object))
            this.session.hold(object);
        this.tell('end', gesture.kind);
    }
    /** Whatever fingers were doing stops, and the session's selects are free again. */
    cancel(hold = true) {
        this.end(hold);
        this.press = null;
        this.fingers.clear();
        this.freeSelects(performance.now());
    }
    rescaled(factor) {
        const object = this.thing;
        if (!object)
            return;
        const gesture = this.gesture;
        // Let go while fingers have it, it was not carried along with the world: carry it.
        if (gesture && !this.session.holds(object))
            object.position.multiplyScalar(factor);
        if (gesture?.kind === 'move') {
            const p = gesture.plane.point;
            gesture.plane.point = [p[0] * factor, p[1] * factor, p[2] * factor];
            gesture.reach *= factor;
        }
        // The size chosen, in the new units: the session made it `factor` times
        // larger with the world, and it grows or shrinks into the size chosen
        // over `grow` (from where it stands now, if it was growing already).
        const carried = object.scale.x;
        this.applyShare(this.chosen);
        const to = object.scale.x;
        if (gesture || !(carried > 0) || !(to > 0) || this.options.grow <= 0 || lessMotion())
            return;
        if (Math.abs(Math.log(to / carried)) < GROW_FROM)
            return;
        object.scale.setScalar(carried);
        this.growing = { from: carried, to, start: performance.now(), last: carried };
    }
    /** A step of growing into its new size, each frame drawn: eased, and even on a log scale. */
    grow() {
        const growing = this.growing;
        const object = this.thing;
        if (!growing || !object) {
            this.growing = null;
            return;
        }
        // Made larger with the world meanwhile without a word (a part of the map
        // carried over at another scale moves its anchor): carried along.
        const now = object.scale.x;
        if (now > 0 && Math.abs(now / growing.last - 1) > 1e-9) {
            growing.from *= now / growing.last;
            growing.to *= now / growing.last;
        }
        const t = Math.min(1, Math.max(0, (performance.now() - growing.start) / this.options.grow));
        const eased = t * t * (3 - 2 * t);
        const scale = t >= 1 ? growing.to : growing.from * Math.pow(growing.to / growing.from, eased);
        object.scale.setScalar(scale);
        growing.last = scale;
        if (t >= 1)
            this.growing = null;
    }
    /** Growing into its new size ends there at once. */
    grown() {
        const growing = this.growing;
        this.growing = null;
        if (!growing || !this.thing)
            return;
        const now = this.thing.scale.x;
        this.thing.scale.setScalar(now > 0 ? growing.to * (now / growing.last) : growing.to);
    }
}
/** Whether the person has asked for less motion. */
function lessMotion() {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Coaching: what the person holding the phone should do next, from how the
 * session stands.
 *
 * One piece of advice at a time, the most pressing first: a picture smeared
 * by a phone turning too fast shows nothing at all, the tracker needs
 * something to hold on to before anything placed can be found again, a map
 * before surfaces, and surfaces before distances are worth measuring. Advice
 * is shown only once it has been wanted for a moment, and stays a moment
 * once shown, so that it neither flickers nor lingers.
 */
/** The usual words for each topic. */
const COACHING_WORDS = {
    tooFast: 'Slow down: the phone is moving too fast to follow.',
    detail: 'Point the camera at something with more detail, in good light.',
    slowly: 'Move the phone slowly to look around the room.',
    lookBack: 'Point the camera back at where you placed things.',
    depth: 'Move the phone a little to one side, keeping the same things in view.',
    surfaces: 'Point at a floor, a table or a wall, and move the phone a little to one side.',
    room: 'This headset has no room set up: set it up, and its floor, tables and walls are known.',
    metres: 'Move the phone side to side for a few seconds to measure distances.',
};
/**
 * The usual words on a headset (`CoachingState.worldSpace`), where nothing
 * is held in the hand but a controller: for the topics that can come up
 * there (never `tooFast`; `depth` and `metres` are the engine's).
 */
const HEADSET_COACHING_WORDS = {
    detail: 'Look at something with more detail, in good light.',
    slowly: 'Look slowly round the room.',
    lookBack: 'Look back at where you placed things.',
    room: COACHING_WORDS.room,
};
/** The usual words on a headset for the surfaces wanted, by kind. */
const HEADSET_SURFACE_WORDS = {
    level: 'Point a controller at the floor or a table.',
    upright: 'Point a controller at a wall.',
    any: 'Point a controller at a floor, a table or a wall.',
};
/** The usual words for the surfaces wanted, by kind, on a headset aimed by looking (`CoachingState.gaze`). */
const GAZE_SURFACE_WORDS = {
    level: 'Look at the floor or a table.',
    upright: 'Look at a wall.',
    any: 'Look at a floor, a table or a wall.',
};
/** The usual words for the surfaces wanted, by kind. */
const SURFACE_WORDS = {
    level: 'Point at the floor or a table, and move the phone a little to one side.',
    upright: 'Point at a wall with something on it, and take a step sideways.',
    any: COACHING_WORDS.surfaces,
};
/** On WebXR the browser's AR finds its footing by being moved slowly over something with detail. */
const LIMITED_IN_XR = 'Point the camera at something with more detail, and move the phone slowly.';
/**
 * How long each topic must have been wanted, without a break, before it is
 * shown (ms). A moment of few points is no reason to speak; a map takes the
 * tracker a moment of looking even when the phone moves; the browser's AR
 * takes a moment to start.
 */
const COACHING_SETTLE_MS = {
    // At once: the turn has already been held a fifth of a second
    // (`TURN_HELD_MS`), and a swing is over in half a second.
    tooFast: 0,
    detail: 1000,
    slowly: 1500,
    lookBack: 800,
    depth: 2000,
    surfaces: 2500,
    // The session has waited four seconds already (`ROOM_EMPTY_AFTER_MS`).
    room: 0,
    metres: 1000,
};
/** Advice once shown stays at least this long (ms)... */
const COACHING_SHOWN_AT_LEAST_MS = 2000;
/**
 * ...and until it has not been wanted for this long (ms), unless other
 * advice has settled: from the first update that no longer wanted it, so
 * that a page held up between two updates is not taken for time unwanted.
 */
const COACHING_GONE_AFTER_MS = 700;
/** A session as coaching sees it. */
function coachingState(session) {
    const { details, held } = session;
    let level = 0;
    let upright = 0;
    for (const surface of session.surfaces) {
        if (surface.upright)
            upright += 1;
        else
            level += 1;
    }
    let unlocated = 0;
    for (const object of held)
        if (!session.located(object))
            unlocated += 1;
    const ray = session.backend === 'vr' ? session.pointer?.() ?? null : null;
    return {
        backend: session.backend,
        tracking: session.tracking,
        mapPoints: details ? details.mapPoints : null,
        held: held.length,
        unlocated,
        surfacesReported: session.can.surfaces,
        level,
        upright,
        units: session.units,
        metresWaitingFor: details ? details.metresWaitingFor : '',
        metresProgress: details ? details.metresProgress : 0,
        turnRate: session.turnRate ?? null,
        trackingRate: session.trackingRate ?? null,
        worldSpace: session.can.worldSpace ?? false,
        gaze: session.backend === 'vr' && (!ray || ray.transient === true),
        roomEmpty: session.roomEmpty ?? false,
    };
}
/**
 * The advice to slow down where the phone turns too fast for the picture
 * to be followed (`turnRate` in degrees a second, as `ARSession.turnRate`
 * or `MotionWatcher.turning` give it), else null: from 90 degrees a second,
 * or, given the frames a second the tracker keeps up with, from 3 degrees a
 * frame. For pages that drive the engine themselves; `adviceFor` asks it
 * first. The second argument may be the words alone, as before.
 */
function slowDownAdvice(turnRate, options = {}) {
    const { framesPerSecond = null, words = COACHING_WORDS.tooFast } = typeof options === 'string' ? { words: options } : options;
    return typeof turnRate === 'number' && turnRate >= tooFastFor(framesPerSecond) ? { topic: 'tooFast', words, progress: null } : null;
}
/**
 * The most pressing advice for a session as it stands, or null where there
 * is nothing to ask for; with no settling in time (`Coaching` does that).
 */
function adviceFor(state, options = {}) {
    const advice = (topic, usual, progress = null) => ({
        topic,
        words: options.words?.[topic] ?? usual,
        progress,
    });
    const engine = state.backend === 'engine';
    const headset = !engine && state.worldSpace === true;
    // A picture smeared by the motion first: nothing else can be seen in it.
    // On the engine, too fast goes by the frames its tracker keeps up with.
    // A headset follows a turn of the head by itself: never there.
    const slowDown = headset
        ? null
        : slowDownAdvice(state.turnRate, {
            framesPerSecond: engine ? state.trackingRate : null,
            words: options.words?.tooFast,
        });
    if (slowDown)
        return slowDown;
    // The tracker next: without something to hold on to, nothing else holds.
    if (engine) {
        if (state.tracking === 'lost' || state.tracking === 'limited')
            return advice('detail', COACHING_WORDS.detail);
    }
    else if (state.tracking === 'starting' || state.tracking === 'lost') {
        return advice('slowly', headset ? HEADSET_COACHING_WORDS.slowly : COACHING_WORDS.slowly);
    }
    else if (state.tracking === 'limited' && state.backend !== 'vr') {
        // (In VR, limited is a headset that follows turns and not steps: the
        // room is made up, and more detail would change nothing.)
        return advice('detail', headset ? HEADSET_COACHING_WORDS.detail : LIMITED_IN_XR);
    }
    // Something placed is drawn at a best guess until its surroundings are seen again.
    if (state.unlocated > 0)
        return advice('lookBack', headset ? HEADSET_COACHING_WORDS.lookBack : COACHING_WORDS.lookBack);
    // The engine's map: what surfaces and distances are found in.
    if (engine && options.depth !== false && state.mapPoints === 0)
        return advice('depth', COACHING_WORDS.depth);
    const kind = options.surfaces;
    // A headset without its room set up reports none, however it is aimed.
    if (kind && headset && state.roomEmpty)
        return advice('room', HEADSET_COACHING_WORDS.room);
    if (kind && state.surfacesReported) {
        const found = kind === 'level' ? state.level : kind === 'upright' ? state.upright : state.level + state.upright;
        if (found === 0)
            return advice('surfaces', (headset ? (state.gaze ? GAZE_SURFACE_WORDS : HEADSET_SURFACE_WORDS) : SURFACE_WORDS)[kind]);
    }
    // Distances: only while the engine waits for the motion or measures. Where
    // its readings do not come at all, nothing the person does will help.
    if (engine &&
        options.metres &&
        state.units !== 'metres' &&
        (state.metresWaitingFor === 'motion' || state.metresWaitingFor === '')) {
        return advice('metres', COACHING_WORDS.metres, Math.max(0, Math.min(1, state.metresProgress)));
    }
    return null;
}
/**
 * Advice settled in time, so that it neither flickers nor lingers: advice
 * is shown once it has been wanted for its topic's settling time
 * (`COACHING_SETTLE_MS`), and stays at least `COACHING_SHOWN_AT_LEAST_MS`
 * and until it has not been wanted for `COACHING_GONE_AFTER_MS`, counted
 * from the first update that no longer wanted it. (Counted from the last
 * that did, a page held up for 0.7 s let the advice to slow down go at the
 * first frame after, while the phone still turned: the turn meter had no
 * fresh reading yet.) `Coaching` settles a session's advice this way; a
 * page that drives the engine itself can settle its own (`slowDownAdvice`):
 *
 * ```ts
 * const settled = new SettledAdvice();
 * const advice = settled.settle(slowDownAdvice(motion.turning()), performance.now());
 * ```
 */
class SettledAdvice {
    constructor() {
        this.wantedTopic = null;
        this.wantedSince = 0;
        this.shownTopic = null;
        this.shownSince = 0;
        /** The first update since it was last wanted that did not want what is shown. */
        this.shownUnwantedSince = null;
        this.shown = null;
    }
    /** The advice the last `settle` (or `update`) gave. */
    get advice() {
        return this.shown;
    }
    /** Begin afresh, as though nothing had been wanted or shown. */
    reset() {
        this.wantedTopic = null;
        this.shownTopic = null;
        this.shown = null;
        this.shownUnwantedSince = null;
    }
    /** From the advice wanted at `now` to the advice shown. */
    settle(wanted, now) {
        const topic = wanted ? wanted.topic : null;
        if (topic !== this.wantedTopic) {
            this.wantedTopic = topic;
            this.wantedSince = now;
        }
        // What is shown and still wanted stays, as it now stands (its progress).
        if (wanted && topic === this.shownTopic) {
            this.shownUnwantedSince = null;
            this.shown = wanted;
            return wanted;
        }
        // Other advice that has been wanted long enough takes its place.
        if (wanted && now - this.wantedSince >= COACHING_SETTLE_MS[wanted.topic]) {
            this.shownTopic = wanted.topic;
            this.shownSince = now;
            this.shownUnwantedSince = null;
            this.shown = wanted;
            return wanted;
        }
        // Otherwise what is shown stays a moment, then goes.
        if (this.shown) {
            if (this.shownUnwantedSince === null)
                this.shownUnwantedSince = now;
            if (now - this.shownSince < COACHING_SHOWN_AT_LEAST_MS || now - this.shownUnwantedSince < COACHING_GONE_AFTER_MS) {
                return this.shown;
            }
        }
        this.shownTopic = null;
        this.shown = null;
        this.shownUnwantedSince = null;
        return null;
    }
}
/**
 * Advice for the person holding the phone, settled in time: call `update`
 * once a frame (from the session's `onFrame`) and show what it gives, or
 * nothing where it gives null.
 *
 * ```ts
 * const coaching = new Coaching(session, { surfaces: 'level', metres: true });
 * session.onFrame(() => {
 *   const advice = coaching.update();
 *   hint.hidden = !advice;
 *   if (advice) hint.textContent = advice.words;
 * });
 * ```
 */
class Coaching extends SettledAdvice {
    /**
     * `options` says what the page wants besides what the tracker needs. It
     * may be changed at any time (a page that no longer needs surfaces once
     * its thing is placed, say).
     */
    constructor(session, options = {}) {
        super();
        this.session = session;
        this.options = options;
    }
    /** The advice to show now, or null. `now` in milliseconds, as `performance.now()`. */
    update(now = performance.now()) {
        if (!this.session.running) {
            this.reset();
            return null;
        }
        return this.settle(adviceFor(coachingState(this.session), this.options), now);
    }
}

/**
 * Things of known size seen in the camera's picture: a QR code, a registered
 * picture. `TargetAnchor` keeps one in the world the session tracks in;
 * `PictureWay` says which way up to look at the browser's camera picture.
 *
 * These came from the site's demos (the QR anchor and the image target),
 * which use them as they are here.
 */
function distance(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
/**
 * Keeps a target of known size (a QR code, a registered picture) in the
 * world the session tracks in, and works out how many of the world's units
 * make a metre.
 *
 * A detector says where the target is from the camera, in metres (its
 * printed size is known). The session says where the camera is in the
 * world, in units of its own on the engine (one camera cannot measure
 * distance; `units` is 'assumed'), in metres on the browser's own AR. One
 * sighting ties the two together in direction but not in size. Two
 * sightings from different places do both: the camera moved so many metres
 * by the target's account and so many units by the session's. With that
 * known, the target has a place in the world, and what stands on it can
 * stay there after the target has left the view.
 *
 * Everything here is in the scene's axes (X right, Y up, Z towards the
 * viewer), as the session's camera and a target's pose read once its Y and
 * Z are negated. Quaternions are [x, y, z, w].
 */
class TargetAnchor {
    constructor() {
        /** The units per metre given by `knowScale`, or null. */
        this.known = null;
        /** The sightings kept, a couple of centimetres apart, forty at most. */
        this.sightings = [];
        /**
         * How many of the world's units make a metre; null until two sightings
         * far enough apart agree, unless it is known (`knowScale`).
         */
        this.unitsPerMetre = null;
        /**
         * The page's guess at the units per metre, used to place the target until
         * they are measured (null: one unit to the metre). A target placed by a
         * guess looks right from where it was seen, and slides against the
         * picture as the camera travels, by as much as the guess is wrong.
         */
        this.guess = null;
        /** Where the target is in the world (null until first seen). */
        this.position = null;
        /** How the target is turned in the world (null until first seen). */
        this.rotation = null;
        this.forget();
    }
    /** Start over: the session has begun a new world. A scale given by `knowScale` stays. */
    forget() {
        this.sightings = [];
        this.unitsPerMetre = this.known ?? null;
        this.guess = null;
        this.position = null;
        this.rotation = null;
    }
    /**
     * The world's units are known (1: the browser's AR, in metres, or the
     * engine once it has put its world in metres), or, with null, are to be
     * measured again from sightings.
     */
    knowScale(unitsPerMetre) {
        this.known = unitsPerMetre ?? null;
        this.unitsPerMetre = this.known;
    }
    /**
     * The target's size was changed. Its distance in metres was worked out
     * from the old size, and so was what was measured from it.
     */
    measureAgain() {
        this.sightings = [];
        this.unitsPerMetre = this.known;
    }
    /**
     * The world was made `factor` times larger about its origin (the engine
     * put it in metres: the session's `onRescale`). What was measured and
     * placed in its units goes with it. The target's own measure is kept: it
     * agrees with the target's size as set, and a size set wrong is then
     * still drawn right.
     */
    rescaled(factor) {
        for (const sighting of this.sightings)
            sighting.camera = sighting.camera.map((v) => v * factor);
        if (this.unitsPerMetre !== null && this.known === null)
            this.unitsPerMetre *= factor;
        if (this.guess !== null)
            this.guess *= factor;
        if (this.position)
            this.position = this.position.map((v) => v * factor);
    }
    /** The units per metre the target is placed with: measured or known, else the guess, else 1. */
    units() {
        return this.unitsPerMetre ?? this.guess ?? 1;
    }
    /**
     * A frame in which the target was seen. `cameraPosition` and
     * `cameraRotation` are where the session had the camera; `targetPosition`
     * (metres) and `targetRotation` are the target as seen from the camera,
     * in a Three.js camera's axes. Returns whether the scale is known.
     */
    see(cameraPosition, cameraRotation, targetPosition, targetRotation) {
        // Where the camera is as the target has it: in the target's own axes,
        // in metres.
        const back = [-targetPosition[0], -targetPosition[1], -targetPosition[2]];
        const fromTarget = rotate(conjugate(targetRotation), back);
        const away = Math.hypot(targetPosition[0], targetPosition[1], targetPosition[2]);
        const last = this.sightings[this.sightings.length - 1];
        // Sightings are kept a couple of centimetres apart, forty at most.
        if (!last || distance(last.fromTarget, fromTarget) >= 0.02) {
            this.sightings.push({ camera: [cameraPosition[0], cameraPosition[1], cameraPosition[2]], fromTarget, away });
            if (this.sightings.length > 40)
                this.sightings.shift();
            this.measure();
        }
        // The target's place in the world, by this sighting. Before the scale
        // is known any scale puts it in the right place on screen for this very
        // frame; a good guess keeps it near its place as the camera travels.
        const scale = this.units();
        const offset = rotate(cameraRotation, [targetPosition[0] * scale, targetPosition[1] * scale, targetPosition[2] * scale]);
        this.position = [cameraPosition[0] + offset[0], cameraPosition[1] + offset[1], cameraPosition[2] + offset[2]];
        this.rotation = multiply(cameraRotation, targetRotation);
        return this.unitsPerMetre !== null;
    }
    /**
     * How many of the world's units the camera travelled for each metre the
     * target saw it travel, over every pair of sightings far enough apart for
     * the difference to stand clear of the noise in either. The middle value
     * is taken, once there are a few and they agree.
     */
    measure() {
        if (this.known)
            return;
        const ratios = [];
        for (let i = 0; i < this.sightings.length; i += 1) {
            for (let j = i + 1; j < this.sightings.length; j += 1) {
                const a = this.sightings[i];
                const b = this.sightings[j];
                const metres = distance(a.fromTarget, b.fromTarget);
                if (metres < Math.max(0.04, 0.08 * Math.min(a.away, b.away)))
                    continue;
                const units = distance(a.camera, b.camera);
                if (units > 0)
                    ratios.push(units / metres);
            }
        }
        if (ratios.length < 3)
            return;
        ratios.sort((a, b) => a - b);
        const at = (share) => ratios[Math.min(ratios.length - 1, Math.floor(share * ratios.length))];
        const middle = at(0.5);
        // The middle half of them within a third of the middle value: they agree.
        if (at(0.75) - at(0.25) <= 0.33 * middle)
            this.unitsPerMetre = middle;
    }
}
/** With the way kept and nothing found, every so many looks the other way is tried, in case the browser changed. */
const PICTURE_WAY_PROBE_EVERY = 8;
function storage() {
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    }
    catch {
        // Storage refused (some private windows).
        return null;
    }
}
/**
 * Which way up to look at the camera's picture. The browser's own AR does
 * not say which way up it hands its picture over (`orientationKnown`
 * false). Until something found in it has told (a code that reads, a
 * picture matched on many points), the picture is looked at one way and the
 * other by turns, and the way that told is kept on the device. With the way
 * kept and nothing found, every eighth look tries the other way. On the
 * engine the picture's way up is known, and it is looked at as it is; on
 * the browser's AR the session learns it from how the picture moves as the
 * phone turns, and from then on hands the picture over the right way up.
 */
class PictureWay {
    constructor() {
        /** Looks so far in this world. */
        this.looks = 0;
        /** Looks in a row that found nothing. */
        this.unfound = 0;
        /** Whether the pictures come the right way up already (the session knows the way). */
        this.given = false;
        this.way = PictureWay.remembered();
    }
    /** The way kept on this device by an earlier visit, if any (under `WAY_UP_KEY`, shared with the session). */
    static remembered() {
        try {
            const kept = storage()?.getItem(WAY_UP_KEY);
            if (kept === 'as-read' || kept === 'turned-over')
                return { known: true, turned: kept === 'turned-over', remembered: true };
        }
        catch {
            // No storage here: found again each visit.
        }
        return { known: false, turned: false, remembered: false };
    }
    /** A new world: the looks are counted afresh (what was learned of the browser stays). */
    restart() {
        this.looks = 0;
        this.unfound = 0;
    }
    /** The picture to look in this time. */
    look(picture) {
        let turned = false;
        this.given = picture.orientationKnown;
        if (!picture.orientationKnown) {
            if (!this.way.known)
                turned = this.looks % 2 === 1;
            else
                turned = this.unfound > 0 && this.unfound % PICTURE_WAY_PROBE_EVERY === 0 ? !this.way.turned : this.way.turned;
        }
        this.looks += 1;
        return {
            seen: turned ? turnedOver(picture) : picture,
            turned,
            trusted: picture.orientationKnown || (this.way.known && turned === this.way.turned),
        };
    }
    /**
     * What the look found: `told`, whether something found said the picture
     * was the right way up (a code that reads, a picture matched on many
     * points).
     */
    found(picture, turned, told) {
        if (!told) {
            this.unfound += 1;
            return;
        }
        this.unfound = 0;
        if (picture.orientationKnown || (this.way.known && this.way.turned === turned))
            return;
        this.way = { known: true, turned, remembered: false };
        try {
            storage()?.setItem(WAY_UP_KEY, turned ? 'turned-over' : 'as-read');
        }
        catch {
            // Not kept between visits, then.
        }
    }
    /** The way up in words, for a readout. */
    label() {
        if (!this.way.known)
            return this.given ? "Known from the phone's motion" : 'Not known yet';
        return `${this.way.turned ? 'Turned over' : 'As read'}${this.way.remembered ? ' (remembered)' : ''}`;
    }
}

/**
 * A QR code of known width, read in the camera's pictures, set against the
 * session's own distances: the live form of what `tools/replay.mjs
 * --code-size` does with a recording.
 *
 * Each picture in which the code is read is a sighting: lines of sight from
 * where the camera was, through where the code's four corners and its
 * middle were seen. Where the lines to a corner meet (in the least squares,
 * those further off than three times the typical angle left out once) the
 * corner has a place in the session's world. Two measures of the world's
 * metre against a true one follow, as the replay gives them:
 *
 * - the code's width there, the mean of its four sides (what a tape between
 *   its corners would read), against its printed width (`byWidth`);
 * - the camera's distance to its middle there against the distance its size
 *   in the picture gives, sighting by sighting (`byDistance`, the median of
 *   their ratios, with the tenth and the ninetieth percentile, `low` and
 *   `high`).
 *
 * Both are the world's metres for a true metre: 0.94 where its distances
 * read 6% short, 1.06 where they read 6% long. A lens taken a little too
 * wide or too narrow changes both distances of the second alike (they scale
 * with the focal length) and leaves the first as it is, so neither leans on
 * the lens being right.
 *
 * The code is placed from sightings in one world of one size: a page starts
 * the check afresh when the world is new (`forget`) and when it is made
 * larger or smaller (`rescaled`: the engine has put it in metres, measured
 * the part of its map the camera is on again, or sized it by how high the
 * phone is held).
 */
/** At least this many sightings before the code is placed. */
const CHECK_LEAST_SIGHTINGS = 10;
/** Their lines of sight to it opening at least this far (radians): three degrees. */
const CHECK_LEAST_OPENING = (3 * Math.PI) / 180;
/** The sightings kept: the latest this many (forty seconds of a phone's thirty frames a second). */
const CHECK_MOST_SIGHTINGS = 1200;
/** A line of sight further off the point than this many times the typical one is left out... */
const LEFT_OUT_TIMES = 3;
/** ...and further than this (radians, a tenth of a degree). */
const LEFT_OUT_LEAST = (0.1 * Math.PI) / 180;
/** The value below which a share `p` of `values` lie (as the replay takes it). */
function percentile(values, p) {
    if (!values.length)
        return NaN;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}
/** Where the diagonals of a quadrilateral meet: the middle of a square seen in perspective. Null where they do not. */
function diagonalsMeet(corners) {
    const [a, b, c, d] = corners;
    const r = [c[0] - a[0], c[1] - a[1]];
    const q = [d[0] - b[0], d[1] - b[1]];
    const cross = r[0] * q[1] - r[1] * q[0];
    if (Math.abs(cross) < 1e-9)
        return null;
    const s = ((b[0] - a[0]) * q[1] - (b[1] - a[1]) * q[0]) / cross;
    return [a[0] + s * r[0], a[1] + s * r[1]];
}
/**
 * A code as the engine's QR reader gives it, for `DistanceCheck.see`; null
 * unless it was read with its tilt measured and a pose (as the replay takes
 * them). `readerWidth` is the size the reader was given (`set_qr_size`),
 * in whatever unit: the distance comes out in widths of the code.
 */
function seenCode(reading, readerWidth = 1) {
    if (!reading.decoded || !reading.tilt_measured || !reading.has_pose)
        return null;
    const corners = [
        [reading.corner_tl_x, reading.corner_tl_y],
        [reading.corner_tr_x, reading.corner_tr_y],
        [reading.corner_br_x, reading.corner_br_y],
        [reading.corner_bl_x, reading.corner_bl_y],
    ];
    const middle = diagonalsMeet(corners);
    const widthsAway = Math.hypot(reading.pose_tx, reading.pose_ty, reading.pose_tz) / readerWidth;
    if (!middle || !(widthsAway > 0) || !Number.isFinite(widthsAway))
        return null;
    return { corners, middle, widthsAway, px: reading.size_pixels, text: reading.text };
}
function between(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
/** The way from the camera through pixel `at` of its picture, in the world, one long. */
function sightThrough(picture, at) {
    // In the camera's own axes: X right, Y up, looking along -Z; the picture's
    // pixels run from its left and from its top.
    const along = rotate(picture.rotation, [(at[0] - picture.cx) / picture.fx, -(at[1] - picture.cy) / picture.fy, -1]);
    const length = Math.hypot(along[0], along[1], along[2]);
    if (!(length > 0) || !Number.isFinite(length))
        return null;
    return [along[0] / length, along[1] / length, along[2] / length];
}
function invert3(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if (!(Math.abs(det) >= 1e-18))
        return null;
    return [
        (e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det,
        (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
        (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det,
    ];
}
/** The point the lines pass nearest, in the least squares; null where they are too nearly parallel to meet. */
function nearestTo(lines) {
    const a = new Array(9).fill(0);
    const b = [0, 0, 0];
    for (const { from, along } of lines) {
        for (let i = 0; i < 3; i += 1) {
            for (let j = 0; j < 3; j += 1) {
                const p = (i === j ? 1 : 0) - along[i] * along[j];
                a[i * 3 + j] += p;
                b[i] += p * from[j];
            }
        }
    }
    const inverse = invert3(a);
    if (!inverse)
        return null;
    return [0, 1, 2].map((r) => inverse[r * 3] * b[0] + inverse[r * 3 + 1] * b[1] + inverse[r * 3 + 2] * b[2]);
}
/** The angle between a line and the way from its start to `point` (radians). */
function angleOff(point, { from, along }) {
    const to = [point[0] - from[0], point[1] - from[1], point[2] - from[2]];
    const cos = (to[0] * along[0] + to[1] * along[1] + to[2] * along[2]) / Math.max(Math.hypot(to[0], to[1], to[2]), 1e-12);
    return Math.acos(Math.max(-1, Math.min(1, cos)));
}
/**
 * The point that lines of sight pass nearest, in the least squares, with
 * those that pass it further than three times the typical angle (and over
 * a tenth of a degree) left out once: `{ point, kept, opening }`, `opening`
 * the widest angle between two of the lines kept (radians, from the
 * directions furthest from their middle); null where the lines are too
 * nearly parallel to meet anywhere.
 */
function whereLinesMeet(lines) {
    const all = lines.map(({ from, along }) => ({ from: [from[0], from[1], from[2]], along: [along[0], along[1], along[2]] }));
    const first = nearestTo(all);
    if (!first)
        return null;
    const typical = percentile(all.map((line) => angleOff(first, line)), 0.5);
    const kept = all.filter((line) => angleOff(first, line) <= Math.max(LEFT_OUT_TIMES * typical, LEFT_OUT_LEAST));
    const point = kept.length >= 2 ? nearestTo(kept) : null;
    if (!point)
        return null;
    const middle = [0, 1, 2].map((i) => kept.reduce((s, line) => s + line.along[i], 0));
    const m = Math.hypot(middle[0], middle[1], middle[2]);
    let least = 1;
    for (const { along } of kept)
        least = Math.min(least, (along[0] * middle[0] + along[1] * middle[1] + along[2] * middle[2]) / m);
    return { point, kept: kept.length, opening: 2 * Math.acos(Math.max(-1, Math.min(1, least))) };
}
/**
 * A QR code of known width checked against the session's distances, from
 * the pictures it is read in (see the top of this file).
 *
 *     const check = new DistanceCheck();
 *     // detector.set_qr_size(1): distances in widths of the code
 *     const seen = seenCode(reading);
 *     if (seen) check.see(picture, seen);
 *     const measure = check.measure(0.14); // the code is 14 cm wide
 *     if (measure.byDistance !== null) console.log(`Distances read ${measure.byDistance} m to a metre`);
 *     session.onRescale(() => check.rescaled());
 *     session.onReset(() => check.forget());
 */
class DistanceCheck {
    constructor({ least = CHECK_LEAST_SIGHTINGS, leastOpening = CHECK_LEAST_OPENING, most = CHECK_MOST_SIGHTINGS } = {}) {
        /** What the code seen says; another code begins the check afresh. */
        this.text = null;
        this.kept = [];
        this.least = least;
        this.leastOpening = leastOpening;
        this.most = most;
    }
    /** Sightings in the check. */
    get sightings() {
        return this.kept.length;
    }
    /** The code seen in a picture taken from where `picture` says (its lens and the camera's pose in the session's world). */
    see(picture, code) {
        if (this.text !== null && code.text !== this.text)
            this.kept = [];
        this.text = code.text;
        const corners = [0, 1, 2, 3].map((k) => {
            const at = code.corners[k];
            return at ? sightThrough(picture, at) : null;
        });
        let middle = code.middle ?? null;
        if (!middle && code.corners.length === 4 && code.corners.every(Boolean))
            middle = diagonalsMeet(code.corners);
        const position = picture.position;
        this.kept.push({
            from: [position[0], position[1], position[2]],
            corners,
            middle: middle ? sightThrough(picture, middle) : null,
            widthsAway: code.widthsAway,
            px: code.px,
        });
        if (this.kept.length > this.most)
            this.kept.splice(0, this.kept.length - this.most);
    }
    /**
     * The world was made larger or smaller (`onRescale`): the sightings so far
     * are in its units as they were, and are set aside. The check goes on from
     * the next.
     */
    rescaled() {
        this.kept = [];
    }
    /** A new world, or another place: everything seen is forgotten. */
    forget() {
        this.kept = [];
        this.text = null;
    }
    /** What the sightings say of the session's distances, for a code `width` metres wide. */
    measure(width) {
        const measure = {
            sightings: this.kept.length,
            opening: 0,
            waitingFor: 'sightings',
            middle: null,
            corners: null,
            sides: null,
            width: null,
            byWidth: null,
            byDistance: null,
            low: null,
            high: null,
            away: null,
            px: null,
        };
        const seen = this.kept.filter((s) => s.middle !== null);
        if (seen.length) {
            measure.away = percentile(seen.map((s) => s.widthsAway * width), 0.5);
            measure.px = percentile(seen.map((s) => s.px), 0.5);
        }
        if (seen.length < 2)
            return measure;
        const centre = whereLinesMeet(seen.map((s) => ({ from: s.from, along: s.middle })));
        measure.opening = centre ? centre.opening : 0;
        if (seen.length < this.least)
            return measure;
        if (!centre || centre.opening < this.leastOpening) {
            measure.waitingFor = 'opening';
            return measure;
        }
        measure.waitingFor = null;
        measure.middle = centre.point;
        const ratios = seen.map((s) => between(centre.point, s.from) / (s.widthsAway * width));
        measure.byDistance = percentile(ratios, 0.5);
        measure.low = percentile(ratios, 0.1);
        measure.high = percentile(ratios, 0.9);
        // Each corner from the sightings that saw it, on the same terms.
        const corners = [];
        for (let k = 0; k < 4; k += 1) {
            const lines = [];
            for (const s of this.kept) {
                const along = s.corners[k];
                if (along)
                    lines.push({ from: s.from, along });
            }
            const met = lines.length >= this.least ? whereLinesMeet(lines) : null;
            if (!met || met.opening < this.leastOpening)
                return measure;
            corners.push(met.point);
        }
        measure.corners = corners;
        measure.sides = corners.map((corner, k) => between(corner, corners[(k + 1) % 4]));
        measure.width = measure.sides.reduce((s, v) => s + v, 0) / 4;
        measure.byWidth = measure.width / width;
        return measure;
    }
}

/**
 * The engine's tracker in a worker: the part that runs there.
 *
 * On a slow phone the engine takes most of every camera frame (55 to 58 ms a
 * frame on a Galaxy A51), and a browser hands a page whose main thread is
 * that busy no sensor readings meanwhile: on the A51 the gyroscope's came 5
 * or 6 times a second, with gaps of up to 380 ms, and the engine could never
 * check it against the picture. In a worker, the tracker leaves the page free
 * to be handed the readings, which it passes on, and to draw.
 *
 * A worker script loads the engine and hands it over:
 *
 * ```js
 * import init, * as engine from './pkg/quar_engine.js';
 * import { serveTracker } from './quar-sdk.js';
 * serveTracker(init().then(() => engine));
 * ```
 *
 * The page's side is `TrackerWorker` (`remote.ts`); the session's engine back
 * end uses it when it is given such a script (`engineWorker`).
 *
 * A frame comes either as RGBA pixels the page has read, or as the camera's
 * own frame (a `VideoFrame`), which is read here (`videoframe.ts`), so that
 * the page does no reading at all.
 *
 * Everything the page asks comes in one queue, in the order it was asked:
 * the sensors' readings given before a frame reach the tracker before the
 * frame, as they do when the tracker runs on the page. While a camera frame
 * is being copied out, what comes after it waits.
 */
function messageOf(err) {
    return err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
}
/** A list of surfaces in a word: it changes when any of them does. */
function surfacesSignature(surfaces) {
    return surfaces.map((surface) => `${surface.id}:${surface.changed}:${surface.floor ? 1 : 0}`).join(',');
}
/**
 * Run the tracker for a page, in a worker. `engine` is the engine's module,
 * initialised, or a promise of it; what is asked before it has loaded waits.
 */
function serveTracker(engine, scope = self) {
    let loaded = null;
    /** The engine did not load: nothing asked will be done. */
    let broken = false;
    let tracker = null;
    let generation = -1;
    /** The page's number for each anchor, and the engine's. */
    /** The engine's number for each of the page's anchors, and how much larger the world had been made than the page knew when it placed it. */
    const anchors = new Map();
    let surfacesSent = '';
    /** How this tracker's camera frames are turned, once that is told, and what they noted of it then. */
    let turn = null;
    /** Kept from frame to frame: the camera's planes, and the grey picture as RGBA. */
    let planesScratch = null;
    let rgbaScratch = null;
    /** What has come and not been done yet: all of it before the engine has loaded, and what comes while a camera frame is read. */
    const waiting = [];
    let reading = false;
    const post = (message) => scope.postMessage(message);
    const drop = () => {
        if (tracker)
            tracker.free?.();
        tracker = null;
        generation = -1;
        anchors.clear();
        surfacesSent = '';
        turn = null;
    };
    const track = (message, rgba, live, readMs, turnedBy) => {
        const began = performance.now();
        const pose = live.process_frame_at(rgba, message.width, message.height, message.time);
        const engineMs = performance.now() - began;
        const hits = [];
        for (let i = 0; i + 1 < message.hits.length; i += 2) {
            const [x, y] = [message.hits[i], message.hits[i + 1]];
            hits.push({ x, y, landing: live.hit_test(x, y) ?? null });
        }
        const placed = [];
        for (const [id, { engineId, larger }] of anchors) {
            const where = live.anchor_pose(engineId);
            if (where) {
                placed.push({
                    id,
                    position: Array.from(where.position),
                    rotation: Array.from(where.rotation),
                    scale: (typeof where.scale === 'number' ? where.scale : 1) * larger,
                    located: where.located,
                });
            }
        }
        const surfaces = live.surfaces();
        const signature = surfacesSignature(surfaces);
        const changed = signature !== surfacesSent;
        surfacesSent = signature;
        const result = {
            type: 'result',
            generation: message.generation,
            seq: message.seq,
            pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
            up: Array.from(live.get_up()),
            upSource: live.up_source(),
            points: live.tracked_points(),
            mapPoints: live.map_point_count(),
            scale: live.get_scale(),
            metres: {
                units: live.units(),
                waiting: live.metres_waiting_for(),
                progress: live.metres_progress(),
                applied: live.frame_report().metres_applied,
                again: live.metres_measured_again(),
                perUnit: live.metres_per_unit(),
            },
            engineMs,
            readMs,
            turned: turnedBy,
            gyro: {
                status: live.gyro_status(),
                waiting: typeof live.gyro_waiting_for === 'function' ? live.gyro_waiting_for() : '',
                order: live.gyro_axis_order(),
                delay: live.gyro_delay_ms(),
            },
            anchors: placed,
            hits,
            surfaces: changed ? surfaces : null,
        };
        post(result);
    };
    /** A camera frame: read, turned the right way up, then tracked. The frame is closed whatever happens. */
    const videoFrame = async (message, live) => {
        const source = message.frame;
        const began = performance.now();
        const unread = (reason, text) => post({ type: 'unread', generation: message.generation, seq: message.seq, reason, message: text });
        try {
            const noted = turnNoted(source);
            let planes;
            try {
                planes = await planesOf(source, planesScratch);
            }
            catch (err) {
                unread('format', messageOf(err));
                return;
            }
            planesScratch = planes.data;
            // Which way up: told once per tracker, and again if the frames' own
            // note of it changes.
            if (!turn || !sameTurn(turn.noted, noted)) {
                turn = null;
                if (!message.thumbnail) {
                    unread('turn', 'Which way up the camera\'s frames come is not known yet.');
                    return;
                }
                const found = chooseTurn(planes, message.thumbnail);
                if (!found.turn) {
                    unread('turn', `The camera's frame looks like the page's picture of it at best ${found.likeness.toFixed(2)}, against ${found.next.toFixed(2)} the next way round.`);
                    return;
                }
                turn = { turn: found.turn, noted, studio: found.studio };
            }
            const picture = pictureFor(planes, turn.turn, message.width, message.height, turn.studio);
            rgbaScratch = greyToRgba(picture, rgbaScratch);
            track(message, rgbaScratch, live, performance.now() - began, turn.turn);
        }
        finally {
            source.close();
        }
    };
    /** Do what the page asked; a promise where it goes on after this (a camera frame being read). */
    const handle = (message, engineModule) => {
        switch (message.type) {
            case 'begin': {
                drop();
                const made = new engineModule.Tracker6DoFHandle(message.width, message.height);
                made.set_field_of_view(message.fieldOfView);
                const reading = message.gyroReading;
                if (reading && typeof made.set_gyro_reading === 'function')
                    made.set_gyro_reading(reading.order, reading.delay);
                tracker = made;
                generation = message.generation;
                return;
            }
            case 'motion':
                tracker?.push_rotation_rate(message.t, message.alpha, message.beta, message.gamma, message.angle);
                return;
            case 'acceleration':
                tracker?.push_acceleration(message.t, message.x, message.y, message.z, message.gx, message.gy, message.gz, message.angle);
                return;
            case 'orientation':
                tracker?.push_orientation(message.t, message.alpha, message.beta, message.gamma, message.angle);
                return;
            case 'frame':
                // A frame for a tracker that has gone since is not wanted.
                if (tracker && message.generation === generation)
                    track(message, new Uint8Array(message.data), tracker, 0, null);
                return;
            case 'videoframe':
                if (tracker && message.generation === generation)
                    return videoFrame(message, tracker);
                message.frame.close();
                return;
            case 'rescale':
                if (tracker && message.generation === generation)
                    tracker.set_scale(tracker.get_scale() * message.factor);
                return;
            case 'place': {
                if (!tracker || message.generation !== generation)
                    return;
                // The page may have placed it while the frame that resized the world
                // was here: its place, and the size of what stands on it, follow.
                const now = tracker.get_scale();
                const larger = message.scale && message.scale > 0 && now > 0 ? now / message.scale : 1;
                const engineId = tracker.place_anchor(message.x * larger, message.y * larger, message.z * larger);
                if (typeof engineId === 'number')
                    anchors.set(message.id, { engineId, larger });
                return;
            }
            case 'remove': {
                if (!tracker || message.generation !== generation)
                    return;
                const known = anchors.get(message.id);
                if (known)
                    tracker.remove_anchor(known.engineId);
                anchors.delete(message.id);
                return;
            }
            case 'end':
                drop();
                return;
        }
    };
    const failed = (err) => post({ type: 'error', message: messageOf(err) });
    /** Do what has come, in order, until it is done or a camera frame is being read. */
    const drain = () => {
        while (loaded && !reading && waiting.length > 0) {
            const message = waiting.shift();
            try {
                const going = handle(message, loaded);
                if (going) {
                    reading = true;
                    going.catch(failed).finally(() => {
                        reading = false;
                        drain();
                    });
                }
            }
            catch (err) {
                failed(err);
            }
        }
    };
    scope.onmessage = (event) => {
        const message = event.data;
        if (broken) {
            if (message.type === 'videoframe')
                message.frame.close();
            return;
        }
        waiting.push(message);
        drain();
    };
    Promise.resolve(engine).then((module) => {
        loaded = module;
        post({ type: 'ready', version: typeof module.version === 'function' ? module.version() : '' });
        drain();
    }, (err) => {
        // Nothing asked will be done: the camera's frames are let go.
        broken = true;
        for (const message of waiting.splice(0))
            if (message.type === 'videoframe')
                message.frame.close();
        post({ type: 'error', message: `The tracking engine did not load in the worker (${messageOf(err)}).` });
    });
}

/**
 * QUAR SDK Type Definitions
 */
/**
 * Convert TrackerPose to Pose3D.
 */
function trackerPoseToPose3D(pose) {
    return {
        x: pose.translation[0],
        y: pose.translation[1],
        z: pose.translation[2],
        qx: pose.rotation[0],
        qy: pose.rotation[1],
        qz: pose.rotation[2],
        qw: pose.rotation[3],
    };
}

/**
 * Worker message types and interfaces for QUAR Engine parallel processing.
 */
const DEFAULT_WORKER_CONFIG = {
    enableMetrics: true,
    metricsInterval: 1000,
};
/**
 * Worker error codes.
 */
var WorkerErrorCode;
(function (WorkerErrorCode) {
    WorkerErrorCode["WASM_LOAD_FAILED"] = "WASM_LOAD_FAILED";
    WorkerErrorCode["SHARED_BUFFER_UNAVAILABLE"] = "SHARED_BUFFER_UNAVAILABLE";
    WorkerErrorCode["PROCESSING_ERROR"] = "PROCESSING_ERROR";
    WorkerErrorCode["INVALID_MESSAGE"] = "INVALID_MESSAGE";
    WorkerErrorCode["INIT_FAILED"] = "INIT_FAILED";
})(WorkerErrorCode || (WorkerErrorCode = {}));
/**
 * SharedArrayBuffer layout for frame data.
 * Layout: [control byte][frame data]
 * Control byte: 0 = empty, 1 = filled, 2 = processing
 */
const BUFFER_CONTROL_OFFSET = 0;
const BUFFER_DATA_OFFSET = 4; // Aligned to 4 bytes
const BUFFER_CONTROL_EMPTY = 0;
const BUFFER_CONTROL_FILLED = 1;
const BUFFER_CONTROL_PROCESSING = 2;
const BUFFER_CONTROL_WRITING = 3;
/**
 * Calculate required SharedArrayBuffer size for a frame.
 */
function calculateBufferSize(width, height) {
    // Control word (4 bytes) + RGBA data (width * height * 4)
    return BUFFER_DATA_OFFSET + width * height * 4;
}
/**
 * Check if SharedArrayBuffer is available.
 */
function isSharedArrayBufferAvailable() {
    try {
        // SharedArrayBuffer requires COOP/COEP headers
        return typeof SharedArrayBuffer !== 'undefined' &&
            typeof Atomics !== 'undefined';
    }
    catch {
        return false;
    }
}
/**
 * Check if the current context supports workers.
 */
function isWorkerAvailable() {
    return typeof Worker !== 'undefined';
}

/**
 * SharedFrameBuffer - Manages SharedArrayBuffer for zero-copy frame transfer.
 *
 * Uses double-buffering to allow the main thread to write to one buffer
 * while the worker reads from another, preventing tearing and race conditions.
 */
/**
 * Double-buffered SharedArrayBuffer manager for frame data.
 */
class SharedFrameBuffer {
    /**
     * Create a new SharedFrameBuffer.
     * @param width - Frame width in pixels
     * @param height - Frame height in pixels
     */
    constructor(width, height) {
        this.buffers = [];
        this.controlViews = [];
        this.dataViews = [];
        this.currentWriteIndex = 0;
        this.initialized = false;
        this.width = width;
        this.height = height;
    }
    /**
     * Initialize the shared buffers.
     * @throws Error if SharedArrayBuffer is not available
     */
    init() {
        if (!isSharedArrayBufferAvailable()) {
            throw new Error('SharedArrayBuffer is not available. Ensure COOP/COEP headers are set.');
        }
        if (this.initialized) {
            return;
        }
        const bufferSize = calculateBufferSize(this.width, this.height);
        // Create two buffers for double-buffering
        for (let i = 0; i < 2; i++) {
            const buffer = new SharedArrayBuffer(bufferSize);
            const controlView = new Int32Array(buffer, 0, 1);
            const dataView = new Uint8ClampedArray(buffer, BUFFER_DATA_OFFSET);
            // Initialize control to empty
            Atomics.store(controlView, 0, BUFFER_CONTROL_EMPTY);
            this.buffers.push(buffer);
            this.controlViews.push(controlView);
            this.dataViews.push(dataView);
        }
        this.initialized = true;
    }
    /**
     * Get the SharedArrayBuffers for transfer to worker.
     */
    getBuffers() {
        if (!this.initialized) {
            throw new Error('SharedFrameBuffer not initialized');
        }
        return this.buffers;
    }
    /**
     * Write frame data to the next available buffer.
     * @param imageData - The ImageData to write
     * @returns The buffer index written to, or -1 if no buffer available
     */
    writeFrame(imageData) {
        if (!this.initialized) {
            throw new Error('SharedFrameBuffer not initialized');
        }
        // Find next buffer to write to
        const writeIndex = this.currentWriteIndex;
        const controlView = this.controlViews[writeIndex];
        // Atomically claim the buffer for writing before touching data.
        // Try to transition EMPTY → WRITING. If the buffer is PROCESSING or FILLED, skip.
        const prev = Atomics.compareExchange(controlView, 0, BUFFER_CONTROL_EMPTY, BUFFER_CONTROL_WRITING);
        if (prev !== BUFFER_CONTROL_EMPTY) {
            // Buffer is not empty (worker processing or already filled), skip this frame
            return -1;
        }
        // Get the data to write
        const data = imageData instanceof ImageData ? imageData.data : imageData;
        // Validate size
        if (data.length !== this.width * this.height * 4) {
            // Release the buffer back to EMPTY on error
            Atomics.store(controlView, 0, BUFFER_CONTROL_EMPTY);
            throw new Error(`Invalid frame size: expected ${this.width * this.height * 4}, got ${data.length}`);
        }
        // Write frame data (we own the buffer in WRITING state)
        this.dataViews[writeIndex].set(data);
        // Atomically transition WRITING → FILLED
        Atomics.store(controlView, 0, BUFFER_CONTROL_FILLED);
        // Switch to other buffer for next write
        this.currentWriteIndex = (writeIndex + 1) % 2;
        return writeIndex;
    }
    /**
     * Mark a buffer as being processed (called from worker).
     * @param bufferIndex - The buffer index
     */
    static markProcessing(buffer) {
        const controlView = new Int32Array(buffer, 0, 1);
        Atomics.store(controlView, 0, BUFFER_CONTROL_PROCESSING);
    }
    /**
     * Mark a buffer as empty/available (called from worker after processing).
     * @param buffer - The SharedArrayBuffer
     */
    static markEmpty(buffer) {
        const controlView = new Int32Array(buffer, 0, 1);
        Atomics.store(controlView, 0, BUFFER_CONTROL_EMPTY);
    }
    /**
     * Wait for a buffer to be filled (called from worker).
     * @param buffer - The SharedArrayBuffer
     * @param timeout - Timeout in ms
     * @returns true if buffer is filled, false if timeout
     */
    static waitForFrame(buffer, timeout) {
        const controlView = new Int32Array(buffer, 0, 1);
        // Atomics.wait is only available in worker threads (throws on main thread).
        // Fall back to polling if wait is not available.
        if (typeof Atomics.wait !== 'function') {
            return Atomics.load(controlView, 0) === BUFFER_CONTROL_FILLED;
        }
        try {
            const result = Atomics.wait(controlView, 0, BUFFER_CONTROL_EMPTY, timeout);
            return result === 'ok' || Atomics.load(controlView, 0) === BUFFER_CONTROL_FILLED;
        }
        catch {
            // Atomics.wait throws TypeError on main thread in some browsers
            return Atomics.load(controlView, 0) === BUFFER_CONTROL_FILLED;
        }
    }
    /**
     * Get frame data from a buffer (called from worker).
     * @param buffer - The SharedArrayBuffer
     * @param width - Frame width
     * @param height - Frame height
     */
    static getFrameData(buffer, width, height) {
        return new Uint8ClampedArray(buffer, BUFFER_DATA_OFFSET, width * height * 4);
    }
    /**
     * Check if a buffer is filled and ready for processing.
     * @param buffer - The SharedArrayBuffer
     */
    static isBufferFilled(buffer) {
        const controlView = new Int32Array(buffer, 0, 1);
        return Atomics.load(controlView, 0) === BUFFER_CONTROL_FILLED;
    }
    /**
     * Get frame dimensions.
     */
    getDimensions() {
        return { width: this.width, height: this.height };
    }
    /**
     * Get the index of the buffer currently being written to.
     */
    getCurrentWriteIndex() {
        return this.currentWriteIndex;
    }
    /**
     * Check if initialized.
     */
    isInitialized() {
        return this.initialized;
    }
    /**
     * Clean up resources.
     */
    destroy() {
        this.buffers = [];
        this.controlViews = [];
        this.dataViews = [];
        this.initialized = false;
    }
}
/**
 * Fallback frame buffer using transferable ArrayBuffers.
 * Used when SharedArrayBuffer is not available.
 */
class TransferableFrameBuffer {
    constructor(width, height) {
        this.pendingBuffer = null;
        this.width = width;
        this.height = height;
    }
    /**
     * Create a transferable buffer from image data.
     * @param imageData - The ImageData to transfer
     * @returns ArrayBuffer that can be transferred to worker
     */
    createTransferable(imageData) {
        const data = imageData instanceof ImageData ? imageData.data : imageData;
        // Create a copy since we need to transfer ownership
        const buffer = new ArrayBuffer(data.byteLength);
        new Uint8ClampedArray(buffer).set(data);
        return buffer;
    }
    /**
     * Get frame dimensions.
     */
    getDimensions() {
        return { width: this.width, height: this.height };
    }
    destroy() {
        this.pendingBuffer = null;
    }
}

/**
 * WorkerBridge - Main thread interface for communicating with the AetherWorker.
 *
 * Manages worker lifecycle, frame submission, and message handling.
 * Supports both SharedArrayBuffer (zero-copy) and transferable (fallback) modes.
 */
/**
 * WorkerBridge manages the Web Worker for parallel SLAM processing.
 */
class WorkerBridge {
    constructor(config) {
        this.worker = null;
        this.sharedBuffer = null;
        this.transferableBuffer = null;
        this.callbacks = {};
        this.status = 'initializing';
        this.initPromise = null;
        this.initResolve = null;
        this.initReject = null;
        this.frameCount = 0;
        this.lastFrameTime = 0;
        this.blobUrl = null;
        this.config = config;
        this.useSharedBuffer = config.useSharedBuffer !== false && isSharedArrayBufferAvailable();
    }
    /**
     * Initialize the worker and WASM module.
     */
    async init() {
        if (!isWorkerAvailable()) {
            throw new Error('Web Workers are not available');
        }
        // Create initialization promise with timeout
        let initTimeout;
        this.initPromise = new Promise((resolve, reject) => {
            this.initResolve = resolve;
            this.initReject = reject;
            // Timeout after 10 seconds if worker never responds
            initTimeout = setTimeout(() => {
                reject(new Error('Worker initialization timed out after 10 seconds'));
                this.initResolve = null;
                this.initReject = null;
            }, 10000);
        });
        // Store timeout cleanup for when init succeeds/fails
        const origResolve = this.initResolve;
        const origReject = this.initReject;
        this.initResolve = () => { clearTimeout(initTimeout); origResolve?.(); };
        this.initReject = (error) => { clearTimeout(initTimeout); origReject?.(error); };
        // Create worker
        let blobUrl = null;
        try {
            if (this.config.workerUrl) {
                // Use provided worker URL (for bundled builds)
                this.worker = new Worker(this.config.workerUrl);
            }
            else {
                // Create inline worker from the AetherWorker module
                const workerCode = await this.getWorkerCode();
                const blob = new Blob([workerCode], { type: 'application/javascript' });
                blobUrl = URL.createObjectURL(blob);
                this.worker = new Worker(blobUrl);
                // Store blob URL for deferred revocation (immediate revocation breaks Firefox)
                this.blobUrl = blobUrl;
            }
        }
        catch (error) {
            if (blobUrl)
                URL.revokeObjectURL(blobUrl);
            throw new Error(`Failed to create worker: ${error}`);
        }
        // Set up message handler
        this.worker.onmessage = this.handleMessage.bind(this);
        this.worker.onerror = this.handleError.bind(this);
        // Initialize frame buffer
        if (this.useSharedBuffer) {
            try {
                this.sharedBuffer = new SharedFrameBuffer(this.config.width, this.config.height);
                this.sharedBuffer.init();
            }
            catch (error) {
                // Fall back to transferable mode
                console.warn('SharedArrayBuffer unavailable, using transferable mode:', error);
                this.useSharedBuffer = false;
                this.transferableBuffer = new TransferableFrameBuffer(this.config.width, this.config.height);
            }
        }
        else {
            this.transferableBuffer = new TransferableFrameBuffer(this.config.width, this.config.height);
        }
        // Send init message with shared buffers if available
        const initMessage = {
            type: 'init',
            wasmPath: this.config.wasmPath,
            config: { ...DEFAULT_WORKER_CONFIG, ...this.config.workerConfig },
            width: this.config.width,
            height: this.config.height,
        };
        if (this.useSharedBuffer && this.sharedBuffer) {
            initMessage.buffers = this.sharedBuffer.getBuffers();
        }
        this.worker.postMessage(initMessage);
        // Wait for ready message
        return this.initPromise;
    }
    /**
     * Submit a frame for processing.
     * @param imageData - The frame data to process, at the camera's own
     *   aspect ratio and the size the bridge was configured with
     * @param timeMs - When the frame was captured, on the clock of
     *   `performance.now()` (`requestVideoFrameCallback` gives a
     *   `captureTime`). Now, if left out.
     * @returns true if frame was submitted, false if skipped (worker busy)
     */
    submitFrame(imageData, timeMs) {
        if (!this.worker || this.status !== 'ready') {
            return false;
        }
        const timestamp = timeMs ?? performance.now();
        if (this.useSharedBuffer && this.sharedBuffer) {
            // Zero-copy mode using SharedArrayBuffer
            const bufferIndex = this.sharedBuffer.writeFrame(imageData);
            if (bufferIndex === -1) {
                // Buffer not available (worker still processing)
                return false;
            }
            const message = {
                type: 'frame',
                bufferIndex,
                width: this.config.width,
                height: this.config.height,
                timestamp,
            };
            this.worker.postMessage(message);
        }
        else if (this.transferableBuffer) {
            // Fallback mode using transferable ArrayBuffer
            const buffer = this.transferableBuffer.createTransferable(imageData);
            const message = {
                type: 'frame',
                bufferIndex: 0,
                width: this.config.width,
                height: this.config.height,
                timestamp,
                data: buffer,
            };
            // Transfer ownership of the buffer to avoid copying
            this.worker.postMessage(message, [buffer]);
        }
        else {
            return false;
        }
        this.frameCount++;
        this.lastFrameTime = timestamp;
        return true;
    }
    /**
     * Hand the tracker a gyroscope reading exactly as the browser reports it
     * (see `Tracker6DoF.pushRotationRate`). With this method the bridge can
     * stand in for a tracker: `imu.feedTracker(bridge)`.
     */
    pushRotationRate(timeMs, alpha, beta, gamma, screenAngle = 0) {
        if (!this.worker || this.status !== 'ready')
            return;
        const message = { type: 'motion', timeMs, alpha, beta, gamma, screenAngle };
        this.worker.postMessage(message);
    }
    /**
     * Change the tracker's settings (field of view, scene distance,
     * smoothing) or the worker's own while it runs.
     */
    updateConfig(config) {
        if (!this.worker)
            return;
        const message = {
            type: 'config',
            config,
        };
        this.worker.postMessage(message);
    }
    /**
     * Reset the tracker state.
     */
    reset() {
        if (!this.worker)
            return;
        const message = { type: 'reset' };
        this.worker.postMessage(message);
    }
    /**
     * Register callbacks for worker events.
     */
    setCallbacks(callbacks) {
        this.callbacks = { ...this.callbacks, ...callbacks };
    }
    /**
     * Register a pose callback.
     */
    onPose(callback) {
        this.callbacks.onPose = callback;
    }
    /**
     * Register an error callback.
     */
    onError(callback) {
        this.callbacks.onError = callback;
    }
    /**
     * Register a metrics callback.
     */
    onMetrics(callback) {
        this.callbacks.onMetrics = callback;
    }
    /**
     * Get current worker status.
     */
    getStatus() {
        return this.status;
    }
    /**
     * Check if using SharedArrayBuffer mode.
     */
    isUsingSharedBuffer() {
        return this.useSharedBuffer;
    }
    /**
     * Get frame count since init.
     */
    getFrameCount() {
        return this.frameCount;
    }
    /**
     * Terminate the worker and clean up resources.
     */
    terminate() {
        if (this.worker) {
            // Immediately detach event handlers to prevent stale callbacks
            this.worker.onmessage = null;
            this.worker.onerror = null;
            const message = { type: 'terminate' };
            this.worker.postMessage(message);
            // Give worker time to clean up, then force terminate
            const workerRef = this.worker;
            this.worker = null;
            setTimeout(() => {
                workerRef.terminate();
            }, 100);
        }
        // Reject pending init promise if terminate() called during initialization
        if (this.initReject) {
            this.initReject(new Error('Worker terminated during initialization'));
            this.initResolve = null;
            this.initReject = null;
        }
        this.sharedBuffer?.destroy();
        this.sharedBuffer = null;
        this.transferableBuffer?.destroy();
        this.transferableBuffer = null;
        this.status = 'terminated';
        // Revoke blob URL if still held
        if (this.blobUrl) {
            URL.revokeObjectURL(this.blobUrl);
            this.blobUrl = null;
        }
    }
    /**
     * Handle messages from the worker.
     */
    handleMessage(event) {
        const message = event.data;
        switch (message.type) {
            case 'ready':
                this.status = 'ready';
                // Worker is loaded, safe to revoke blob URL now
                if (this.blobUrl) {
                    URL.revokeObjectURL(this.blobUrl);
                    this.blobUrl = null;
                }
                this.callbacks.onReady?.(message.version);
                this.callbacks.onStatusChange?.(this.status);
                this.initResolve?.();
                break;
            case 'pose':
                this.callbacks.onPose?.({
                    pose: message.pose,
                    trackedPoints: message.trackedPoints,
                    timestamp: message.timestamp,
                    processingTime: message.processingTime,
                    gyroStatus: message.gyroStatus,
                });
                break;
            case 'status':
                this.status = message.status;
                this.callbacks.onStatusChange?.(message.status);
                break;
            case 'error':
                this.callbacks.onError?.(message.code, message.message);
                if (this.status === 'initializing') {
                    this.initReject?.(new Error(message.message));
                }
                break;
            case 'metrics':
                this.callbacks.onMetrics?.(message.metrics);
                break;
        }
    }
    /**
     * Handle worker errors.
     */
    handleError(event) {
        console.error('Worker error:', event);
        this.callbacks.onError?.('WORKER_ERROR', event.message);
        if (this.status === 'initializing') {
            this.initReject?.(new Error(event.message));
        }
    }
    /**
     * Get the worker code as a string for inline worker creation.
     * This is a simplified version - in production, use bundled worker.
     */
    async getWorkerCode() {
        // This returns a minimal inline worker that loads the actual module
        // In production builds, this would be replaced with the bundled worker
        return `
      // Inline worker bootstrap
      let wasmModule = null;
      let trackerHandle = null;
      let sharedBuffers = [];
      let isProcessing = false;

      function applySettings(settings) {
        if (!trackerHandle || !settings) return;
        if (settings.fieldOfView !== undefined) trackerHandle.set_field_of_view(settings.fieldOfView);
        if (settings.sceneDistance !== undefined) trackerHandle.set_scale(settings.sceneDistance);
        if (settings.smoothing !== undefined) trackerHandle.set_smoothing(settings.smoothing);
      }

      async function initWasm(wasmPath, width, height, settings) {
        try {
          const module = await import(wasmPath);
          await module.default();
          wasmModule = module;
          trackerHandle = new module.Tracker6DoFHandle(width || 640, height || 480);
          applySettings(settings);
          return true;
        } catch (error) {
          self.postMessage({ type: 'error', code: 'WASM_LOAD_FAILED', message: String(error) });
          return false;
        }
      }

      function processFrame(data, width, height, timestamp) {
        if (!trackerHandle || isProcessing) return;
        isProcessing = true;
        const startTime = performance.now();
        try {
          const frameData = new Uint8ClampedArray(data);
          const pose = trackerHandle.process_frame_at(frameData, width, height, timestamp);
          const trackedPoints = trackerHandle.tracked_points();
          const processingTime = performance.now() - startTime;
          self.postMessage({ type: 'pose', pose, trackedPoints, timestamp, processingTime, gyroStatus: trackerHandle.gyro_status() });
        } catch (error) {
          self.postMessage({ type: 'error', code: 'PROCESSING_ERROR', message: String(error) });
        } finally {
          isProcessing = false;
        }
      }

      function processSharedFrame(bufferIndex, width, height, timestamp) {
        if (!trackerHandle || isProcessing || bufferIndex >= sharedBuffers.length) return;
        isProcessing = true;
        const startTime = performance.now();
        try {
          const buffer = sharedBuffers[bufferIndex];
          const controlView = new Int32Array(buffer, 0, 1);
          Atomics.store(controlView, 0, 2); // PROCESSING
          const frameData = new Uint8ClampedArray(buffer, 4, width * height * 4);
          const pose = trackerHandle.process_frame_at(frameData, width, height, timestamp);
          const trackedPoints = trackerHandle.tracked_points();
          Atomics.store(controlView, 0, 0); // EMPTY
          const processingTime = performance.now() - startTime;
          self.postMessage({ type: 'pose', pose, trackedPoints, timestamp, processingTime, gyroStatus: trackerHandle.gyro_status() });
        } catch (error) {
          self.postMessage({ type: 'error', code: 'PROCESSING_ERROR', message: String(error) });
        } finally {
          isProcessing = false;
        }
      }

      self.onmessage = async (event) => {
        const msg = event.data;
        if (msg.buffers) sharedBuffers = msg.buffers;

        switch (msg.type) {
          case 'init':
            self.postMessage({ type: 'status', status: 'initializing' });
            const success = await initWasm(msg.wasmPath, msg.width, msg.height, msg.config);
            if (success) {
              self.postMessage({ type: 'ready', version: wasmModule.version() });
            }
            break;
          case 'frame':
            if (msg.data) {
              processFrame(msg.data, msg.width, msg.height, msg.timestamp);
            } else {
              processSharedFrame(msg.bufferIndex, msg.width, msg.height, msg.timestamp);
            }
            break;
          case 'motion':
            if (trackerHandle) trackerHandle.push_rotation_rate(msg.timeMs, msg.alpha, msg.beta, msg.gamma, msg.screenAngle);
            break;
          case 'config':
            applySettings(msg.config);
            break;
          case 'reset':
            if (trackerHandle) trackerHandle.reset();
            self.postMessage({ type: 'status', status: 'ready' });
            break;
          case 'terminate':
            self.postMessage({ type: 'status', status: 'terminated' });
            self.close();
            break;
        }
      };

      self.postMessage({ type: 'status', status: 'initializing' });
    `;
    }
}
/**
 * Check if the worker pipeline is available.
 */
function isWorkerPipelineAvailable() {
    const worker = isWorkerAvailable();
    const sharedBuffer = isSharedArrayBufferAvailable();
    let recommended = 'none';
    if (worker && sharedBuffer) {
        recommended = 'shared';
    }
    else if (worker) {
        recommended = 'transferable';
    }
    return { worker, sharedBuffer, recommended };
}

/**
 * Frame timing analysis for performance monitoring.
 *
 * Provides high-resolution timing for individual frames
 * and aggregate statistics over time.
 */
/**
 * High-resolution frame timer for performance analysis.
 */
class FrameTimer {
    constructor(maxHistory = 300) {
        this.timings = [];
        this.currentFrame = null;
        this.startTime = 0;
        this.maxHistory = maxHistory;
    }
    /**
     * Start timing a new frame.
     */
    startFrame() {
        this.startTime = performance.now();
        this.currentFrame = {
            timestamp: this.startTime,
            grayscaleMs: 0,
            detectionMs: 0,
            trackingMs: 0,
            poseMs: 0,
            featureCount: 0,
            trackedCount: 0,
        };
    }
    /**
     * Record time for a specific stage.
     */
    recordStage(stage, ms) {
        if (!this.currentFrame)
            return;
        switch (stage) {
            case 'grayscale':
                this.currentFrame.grayscaleMs = ms;
                break;
            case 'detection':
                this.currentFrame.detectionMs = ms;
                break;
            case 'tracking':
                this.currentFrame.trackingMs = ms;
                break;
            case 'pose':
                this.currentFrame.poseMs = ms;
                break;
        }
    }
    /**
     * Record feature counts.
     */
    recordCounts(featureCount, trackedCount) {
        if (!this.currentFrame)
            return;
        this.currentFrame.featureCount = featureCount;
        this.currentFrame.trackedCount = trackedCount;
    }
    /**
     * End the current frame and record timing.
     */
    endFrame() {
        if (!this.currentFrame)
            return null;
        const totalMs = performance.now() - this.startTime;
        const timing = {
            ...this.currentFrame,
            totalMs,
        };
        this.timings.push(timing);
        // Limit history size
        while (this.timings.length > this.maxHistory) {
            this.timings.shift();
        }
        this.currentFrame = null;
        return timing;
    }
    /**
     * Get the last N frame timings.
     */
    getRecentTimings(count = 60) {
        return this.timings.slice(-count);
    }
    /**
     * Calculate aggregate statistics.
     */
    getStats() {
        if (this.timings.length === 0) {
            return {
                frameCount: 0,
                avgTotalMs: 0,
                minTotalMs: 0,
                maxTotalMs: 0,
                estimatedFps: 0,
                meets60FpsPercent: 0,
                meets30FpsPercent: 0,
                breakdown: {
                    grayscalePercent: 0,
                    detectionPercent: 0,
                    trackingPercent: 0,
                    posePercent: 0,
                    otherPercent: 0,
                },
            };
        }
        const frameCount = this.timings.length;
        let totalSum = 0;
        let minTotal = Infinity;
        let maxTotal = 0;
        let grayscaleSum = 0;
        let detectionSum = 0;
        let trackingSum = 0;
        let poseSum = 0;
        let meets60 = 0;
        let meets30 = 0;
        for (const t of this.timings) {
            totalSum += t.totalMs;
            minTotal = Math.min(minTotal, t.totalMs);
            maxTotal = Math.max(maxTotal, t.totalMs);
            grayscaleSum += t.grayscaleMs;
            detectionSum += t.detectionMs;
            trackingSum += t.trackingMs;
            poseSum += t.poseMs;
            if (t.totalMs < 16.67)
                meets60++;
            if (t.totalMs < 33.33)
                meets30++;
        }
        const avgTotalMs = totalSum / frameCount;
        const avgGrayscale = grayscaleSum / frameCount;
        const avgDetection = detectionSum / frameCount;
        const avgTracking = trackingSum / frameCount;
        const avgPose = poseSum / frameCount;
        const avgOther = Math.max(0, avgTotalMs - avgGrayscale - avgDetection - avgTracking - avgPose);
        return {
            frameCount,
            avgTotalMs,
            minTotalMs: minTotal === Infinity ? 0 : minTotal,
            maxTotalMs: maxTotal,
            estimatedFps: avgTotalMs > 0 ? 1000 / avgTotalMs : 0,
            meets60FpsPercent: (meets60 / frameCount) * 100,
            meets30FpsPercent: (meets30 / frameCount) * 100,
            breakdown: {
                grayscalePercent: avgTotalMs > 0 ? (avgGrayscale / avgTotalMs) * 100 : 0,
                detectionPercent: avgTotalMs > 0 ? (avgDetection / avgTotalMs) * 100 : 0,
                trackingPercent: avgTotalMs > 0 ? (avgTracking / avgTotalMs) * 100 : 0,
                posePercent: avgTotalMs > 0 ? (avgPose / avgTotalMs) * 100 : 0,
                otherPercent: avgTotalMs > 0 ? (avgOther / avgTotalMs) * 100 : 0,
            },
        };
    }
    /**
     * Reset all recorded timings.
     */
    reset() {
        this.timings = [];
        this.currentFrame = null;
    }
    /**
     * Get timing history length.
     */
    get length() {
        return this.timings.length;
    }
}
/**
 * Measure execution time of an async function.
 */
async function measureAsync(fn) {
    const start = performance.now();
    const result = await fn();
    const timeMs = performance.now() - start;
    return { result, timeMs };
}
/**
 * Measure execution time of a sync function.
 */
function measure(fn) {
    const start = performance.now();
    const result = fn();
    const timeMs = performance.now() - start;
    return { result, timeMs };
}

/**
 * Adaptive quality control for maintaining target FPS.
 *
 * Automatically adjusts tracking parameters based on performance
 * to maintain smooth frame rates across different devices.
 */
var QualityLevel;
(function (QualityLevel) {
    QualityLevel[QualityLevel["High"] = 0] = "High";
    QualityLevel[QualityLevel["Medium"] = 1] = "Medium";
    QualityLevel[QualityLevel["Low"] = 2] = "Low";
    QualityLevel[QualityLevel["Minimal"] = 3] = "Minimal";
})(QualityLevel || (QualityLevel = {}));
/**
 * Get quality settings for a given level.
 */
function getQualitySettings(level) {
    switch (level) {
        case QualityLevel.High:
            return {
                maxFeatures: 200,
                pyramidLevels: 3,
                windowSize: 21,
                fastThreshold: 20,
                frameSkip: 1,
                poseSmoothing: true,
            };
        case QualityLevel.Medium:
            return {
                maxFeatures: 150,
                pyramidLevels: 3,
                windowSize: 15,
                fastThreshold: 25,
                frameSkip: 1,
                poseSmoothing: true,
            };
        case QualityLevel.Low:
            return {
                maxFeatures: 100,
                pyramidLevels: 2,
                windowSize: 11,
                fastThreshold: 30,
                frameSkip: 1,
                poseSmoothing: true,
            };
        case QualityLevel.Minimal:
            return {
                maxFeatures: 50,
                pyramidLevels: 2,
                windowSize: 9,
                fastThreshold: 35,
                frameSkip: 2,
                poseSmoothing: true,
            };
    }
}
/**
 * Adaptive quality controller.
 *
 * Monitors frame times and adjusts quality settings to maintain
 * target frame rate.
 */
class AdaptiveQuality {
    constructor(config = {}) {
        this.currentLevel = QualityLevel.High;
        this.avgFrameTimeMs = 0;
        this.framesSinceAdjustment = 0;
        this.totalFrames = 0;
        this.slowFrames = 0;
        this.isDegraded = false;
        this.config = {
            targetFps: config.targetFps ?? 60,
            minFps: config.minFps ?? 30,
            enabled: config.enabled ?? true,
            smoothing: config.smoothing ?? 0.1,
            adjustmentDelay: config.adjustmentDelay ?? 10,
        };
    }
    /**
     * Record a frame's processing time and potentially adjust quality.
     * @returns true if quality settings changed
     */
    recordFrame(frameTimeMs) {
        this.totalFrames++;
        this.framesSinceAdjustment++;
        // Update exponential moving average
        if (this.avgFrameTimeMs === 0) {
            this.avgFrameTimeMs = frameTimeMs;
        }
        else {
            this.avgFrameTimeMs =
                this.avgFrameTimeMs * (1 - this.config.smoothing) +
                    frameTimeMs * this.config.smoothing;
        }
        // Track slow frames
        const targetTimeMs = 1000 / this.config.targetFps;
        if (frameTimeMs > targetTimeMs) {
            this.slowFrames++;
        }
        // Check if we should adjust
        if (!this.config.enabled || this.framesSinceAdjustment < this.config.adjustmentDelay) {
            return false;
        }
        this.framesSinceAdjustment = 0;
        return this.tryAdjustQuality();
    }
    /**
     * Try to adjust quality based on current performance.
     */
    tryAdjustQuality() {
        const targetTimeMs = 1000 / this.config.targetFps;
        // Check if we need to degrade quality (10% over target)
        if (this.avgFrameTimeMs > targetTimeMs * 1.1) {
            return this.degradeQuality();
        }
        // Check if we can improve quality (30% under target and currently degraded)
        if (this.avgFrameTimeMs < targetTimeMs * 0.7 && this.isDegraded) {
            return this.improveQuality();
        }
        return false;
    }
    /**
     * Decrease quality to improve performance.
     */
    degradeQuality() {
        let newLevel;
        switch (this.currentLevel) {
            case QualityLevel.High:
                newLevel = QualityLevel.Medium;
                break;
            case QualityLevel.Medium:
                newLevel = QualityLevel.Low;
                break;
            case QualityLevel.Low:
                newLevel = QualityLevel.Minimal;
                break;
            case QualityLevel.Minimal:
                return false; // Already at minimum
        }
        this.currentLevel = newLevel;
        this.isDegraded = true;
        this.notifyChange();
        return true;
    }
    /**
     * Increase quality when there's headroom.
     */
    improveQuality() {
        let newLevel;
        switch (this.currentLevel) {
            case QualityLevel.High:
                return false; // Already at maximum
            case QualityLevel.Medium:
                newLevel = QualityLevel.High;
                break;
            case QualityLevel.Low:
                newLevel = QualityLevel.Medium;
                break;
            case QualityLevel.Minimal:
                newLevel = QualityLevel.Low;
                break;
        }
        this.currentLevel = newLevel;
        if (newLevel === QualityLevel.High) {
            this.isDegraded = false;
        }
        this.notifyChange();
        return true;
    }
    notifyChange() {
        if (this.onQualityChange) {
            this.onQualityChange(this.currentLevel, this.getSettings());
        }
    }
    /**
     * Get current quality level.
     */
    getLevel() {
        return this.currentLevel;
    }
    /**
     * Get current quality settings.
     */
    getSettings() {
        return getQualitySettings(this.currentLevel);
    }
    /**
     * Get average frame time in milliseconds.
     */
    getAvgFrameTimeMs() {
        return this.avgFrameTimeMs;
    }
    /**
     * Get estimated FPS based on average frame time.
     */
    getEstimatedFps() {
        return this.avgFrameTimeMs > 0 ? 1000 / this.avgFrameTimeMs : 0;
    }
    /**
     * Get total frames processed.
     */
    getTotalFrames() {
        return this.totalFrames;
    }
    /**
     * Get percentage of slow frames.
     */
    getSlowFramePercentage() {
        return this.totalFrames > 0 ? (this.slowFrames / this.totalFrames) * 100 : 0;
    }
    /**
     * Check if currently in degraded mode.
     */
    getIsDegraded() {
        return this.isDegraded;
    }
    /**
     * Force a specific quality level.
     */
    setLevel(level) {
        this.currentLevel = level;
        this.isDegraded = level !== QualityLevel.High;
        this.notifyChange();
    }
    /**
     * Set callback for quality changes.
     */
    setOnQualityChange(callback) {
        this.onQualityChange = callback;
    }
    /**
     * Reset statistics.
     */
    reset() {
        this.avgFrameTimeMs = 0;
        this.framesSinceAdjustment = 0;
        this.totalFrames = 0;
        this.slowFrames = 0;
    }
    /**
     * Get quality level name.
     */
    static getLevelName(level) {
        switch (level) {
            case QualityLevel.High:
                return 'High';
            case QualityLevel.Medium:
                return 'Medium';
            case QualityLevel.Low:
                return 'Low';
            case QualityLevel.Minimal:
                return 'Minimal';
        }
    }
}

/**
 * Performance dashboard for real-time performance visualization.
 *
 * Provides a lightweight overlay showing FPS, frame times, and
 * quality level in real-time.
 */
/**
 * Performance dashboard overlay.
 */
class PerformanceDashboard {
    constructor(config = {}) {
        this.container = null;
        this.fpsElement = null;
        this.frameTimeElement = null;
        this.qualityElement = null;
        this.breakdownElement = null;
        this.graphCanvas = null;
        this.graphCtx = null;
        this.frameTimer = null;
        this.adaptiveQuality = null;
        this.updateIntervalId = null;
        this.graphData = [];
        this.isVisible = false;
        this.config = {
            parent: config.parent ?? document.body,
            position: config.position ?? 'top-right',
            updateInterval: config.updateInterval ?? 500,
            showBreakdown: config.showBreakdown ?? true,
            showGraph: config.showGraph ?? true,
            graphHistory: config.graphHistory ?? 60,
        };
    }
    /**
     * Connect to frame timer and adaptive quality controller.
     */
    connect(frameTimer, adaptiveQuality) {
        this.frameTimer = frameTimer;
        this.adaptiveQuality = adaptiveQuality ?? null;
    }
    /**
     * Show the dashboard.
     */
    show() {
        if (this.container) {
            this.container.style.display = 'block';
            this.isVisible = true;
            return;
        }
        this.createDashboard();
        this.startUpdates();
        this.isVisible = true;
    }
    /**
     * Hide the dashboard.
     */
    hide() {
        if (this.container) {
            this.container.style.display = 'none';
        }
        this.isVisible = false;
    }
    /**
     * Toggle dashboard visibility.
     */
    toggle() {
        if (this.isVisible) {
            this.hide();
        }
        else {
            this.show();
        }
    }
    /**
     * Destroy the dashboard.
     */
    destroy() {
        this.stopUpdates();
        if (this.container && this.container.parentNode) {
            this.container.parentNode.removeChild(this.container);
        }
        this.container = null;
        this.isVisible = false;
    }
    /**
     * Record a frame time for the graph.
     */
    recordFrameTime(timeMs) {
        this.graphData.push(timeMs);
        while (this.graphData.length > this.config.graphHistory) {
            this.graphData.shift();
        }
    }
    createDashboard() {
        this.container = document.createElement('div');
        this.container.id = 'aether-performance-dashboard';
        this.container.style.cssText = this.getContainerStyle();
        // Header with FPS and frame time
        const header = document.createElement('div');
        header.style.cssText = 'display: flex; justify-content: space-between; margin-bottom: 8px;';
        this.fpsElement = document.createElement('span');
        this.fpsElement.style.cssText = 'font-size: 18px; font-weight: bold;';
        this.fpsElement.textContent = '-- FPS';
        this.frameTimeElement = document.createElement('span');
        this.frameTimeElement.style.cssText = 'font-size: 12px; opacity: 0.8;';
        this.frameTimeElement.textContent = '-- ms';
        header.appendChild(this.fpsElement);
        header.appendChild(this.frameTimeElement);
        this.container.appendChild(header);
        // Quality level
        if (this.adaptiveQuality) {
            const qualityDiv = document.createElement('div');
            qualityDiv.style.cssText = 'margin-bottom: 8px; font-size: 12px;';
            const qualityLabel = document.createElement('span');
            qualityLabel.textContent = 'Quality: ';
            this.qualityElement = document.createElement('span');
            this.qualityElement.style.fontWeight = 'bold';
            this.qualityElement.textContent = 'High';
            qualityDiv.appendChild(qualityLabel);
            qualityDiv.appendChild(this.qualityElement);
            this.container.appendChild(qualityDiv);
        }
        // Breakdown
        if (this.config.showBreakdown) {
            this.breakdownElement = document.createElement('div');
            this.breakdownElement.style.cssText = 'font-size: 11px; opacity: 0.9;';
            this.container.appendChild(this.breakdownElement);
        }
        // Graph
        if (this.config.showGraph) {
            this.graphCanvas = document.createElement('canvas');
            this.graphCanvas.width = 180;
            this.graphCanvas.height = 50;
            this.graphCanvas.style.cssText = 'margin-top: 8px; border-radius: 4px; background: rgba(0,0,0,0.3);';
            this.graphCtx = this.graphCanvas.getContext('2d');
            this.container.appendChild(this.graphCanvas);
        }
        this.config.parent.appendChild(this.container);
    }
    getContainerStyle() {
        const base = `
      position: fixed;
      z-index: 10000;
      background: rgba(0, 0, 0, 0.75);
      color: white;
      font-family: monospace;
      padding: 12px;
      border-radius: 8px;
      min-width: 180px;
      pointer-events: none;
    `;
        switch (this.config.position) {
            case 'top-left':
                return `${base} top: 10px; left: 10px;`;
            case 'top-right':
                return `${base} top: 10px; right: 10px;`;
            case 'bottom-left':
                return `${base} bottom: 10px; left: 10px;`;
            case 'bottom-right':
                return `${base} bottom: 10px; right: 10px;`;
        }
    }
    startUpdates() {
        this.updateIntervalId = window.setInterval(() => {
            this.updateDisplay();
        }, this.config.updateInterval);
    }
    stopUpdates() {
        if (this.updateIntervalId !== null) {
            clearInterval(this.updateIntervalId);
            this.updateIntervalId = null;
        }
    }
    updateDisplay() {
        if (!this.frameTimer)
            return;
        const stats = this.frameTimer.getStats();
        this.updateFps(stats);
        this.updateQuality();
        this.updateBreakdown(stats);
        this.updateGraph();
    }
    updateFps(stats) {
        if (this.fpsElement) {
            const fps = stats.estimatedFps;
            const color = fps >= 55 ? '#4ade80' : fps >= 30 ? '#facc15' : '#f87171';
            this.fpsElement.style.color = color;
            this.fpsElement.textContent = `${fps.toFixed(0)} FPS`;
        }
        if (this.frameTimeElement) {
            this.frameTimeElement.textContent = `${stats.avgTotalMs.toFixed(1)} ms`;
        }
    }
    updateQuality() {
        if (!this.qualityElement || !this.adaptiveQuality)
            return;
        const level = this.adaptiveQuality.getLevel();
        const name = AdaptiveQuality.getLevelName(level);
        let color;
        switch (level) {
            case QualityLevel.High:
                color = '#4ade80';
                break;
            case QualityLevel.Medium:
                color = '#60a5fa';
                break;
            case QualityLevel.Low:
                color = '#facc15';
                break;
            case QualityLevel.Minimal:
                color = '#f87171';
                break;
        }
        this.qualityElement.style.color = color;
        this.qualityElement.textContent = name;
        if (this.adaptiveQuality.getIsDegraded()) {
            this.qualityElement.textContent += ' ⚠';
        }
    }
    updateBreakdown(stats) {
        if (!this.breakdownElement)
            return;
        const b = stats.breakdown;
        this.breakdownElement.innerHTML = `
      <div style="display: flex; gap: 4px; flex-wrap: wrap;">
        <span>Gray: ${b.grayscalePercent.toFixed(0)}%</span>
        <span>Det: ${b.detectionPercent.toFixed(0)}%</span>
        <span>Track: ${b.trackingPercent.toFixed(0)}%</span>
        <span>Pose: ${b.posePercent.toFixed(0)}%</span>
      </div>
    `;
    }
    updateGraph() {
        if (!this.graphCtx || !this.graphCanvas || this.graphData.length === 0)
            return;
        const ctx = this.graphCtx;
        const w = this.graphCanvas.width;
        const h = this.graphCanvas.height;
        // Clear
        ctx.clearRect(0, 0, w, h);
        // Draw target lines
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 1;
        // 60 FPS line (16.67ms)
        const y60 = h - (16.67 / 50) * h;
        ctx.beginPath();
        ctx.moveTo(0, y60);
        ctx.lineTo(w, y60);
        ctx.stroke();
        // 30 FPS line (33.33ms)
        const y30 = h - (33.33 / 50) * h;
        ctx.beginPath();
        ctx.moveTo(0, y30);
        ctx.lineTo(w, y30);
        ctx.stroke();
        // Draw frame time graph
        if (this.graphData.length > 1) {
            ctx.beginPath();
            ctx.strokeStyle = '#60a5fa';
            ctx.lineWidth = 1.5;
            const step = w / (this.config.graphHistory - 1);
            for (let i = 0; i < this.graphData.length; i++) {
                const x = i * step;
                const frameTime = Math.min(this.graphData[i], 50); // Cap at 50ms
                const y = h - (frameTime / 50) * h;
                if (i === 0) {
                    ctx.moveTo(x, y);
                }
                else {
                    ctx.lineTo(x, y);
                }
            }
            ctx.stroke();
        }
    }
}

/**
 * IMU (Inertial Measurement Unit) types and interfaces.
 *
 * @module imu/types
 */
/**
 * IMU calibration state.
 */
var CalibrationState;
(function (CalibrationState) {
    /** Not calibrated */
    CalibrationState["Uncalibrated"] = "uncalibrated";
    /** Calibration in progress */
    CalibrationState["Calibrating"] = "calibrating";
    /** Calibration complete */
    CalibrationState["Calibrated"] = "calibrated";
    /** Calibration failed */
    CalibrationState["Failed"] = "failed";
})(CalibrationState || (CalibrationState = {}));
/**
 * IMU manager state.
 */
var IMUState;
(function (IMUState) {
    /** Not initialized */
    IMUState["Uninitialized"] = "uninitialized";
    /** Waiting for permission */
    IMUState["WaitingPermission"] = "waiting_permission";
    /** Permission denied */
    IMUState["PermissionDenied"] = "permission_denied";
    /** Running and collecting data */
    IMUState["Running"] = "running";
    /** Paused */
    IMUState["Paused"] = "paused";
    /** Error state */
    IMUState["Error"] = "error";
})(IMUState || (IMUState = {}));
/**
 * Permission state for DeviceMotion API.
 */
var PermissionState;
(function (PermissionState) {
    /** Not requested yet */
    PermissionState["NotRequested"] = "not_requested";
    /** Permission granted */
    PermissionState["Granted"] = "granted";
    /** Permission denied */
    PermissionState["Denied"] = "denied";
    /** Not supported by browser */
    PermissionState["NotSupported"] = "not_supported";
})(PermissionState || (PermissionState = {}));
/**
 * Check if DeviceMotion API is available.
 */
function isDeviceMotionSupported() {
    return typeof DeviceMotionEvent !== 'undefined';
}
/**
 * Check if DeviceMotion requires permission (iOS 13+).
 */
function requiresPermission() {
    return (typeof DeviceMotionEvent !== 'undefined' &&
        typeof DeviceMotionEvent
            .requestPermission === 'function');
}
/**
 * Create a zero Vector3.
 */
function zeroVector3() {
    return { x: 0, y: 0, z: 0 };
}
/**
 * Create a zero IMUBias.
 */
function zeroBias() {
    return {
        gyroscope: zeroVector3(),
        accelerometer: zeroVector3(),
        timestamp: 0,
    };
}
/**
 * Calculate magnitude of a Vector3.
 */
function magnitude(v) {
    return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}
/**
 * Subtract two Vector3s.
 */
function subtract(a, b) {
    return {
        x: a.x - b.x,
        y: a.y - b.y,
        z: a.z - b.z,
    };
}
/**
 * Add two Vector3s.
 */
function add(a, b) {
    return {
        x: a.x + b.x,
        y: a.y + b.y,
        z: a.z + b.z,
    };
}
/**
 * Scale a Vector3.
 */
function scale(v, s) {
    return {
        x: v.x * s,
        y: v.y * s,
        z: v.z * s,
    };
}

/**
 * Ring buffer for IMU readings.
 *
 * Provides O(1) append and efficient access to recent readings.
 *
 * @module imu/RingBuffer
 */
/**
 * Fixed-size ring buffer for IMU readings.
 */
class RingBuffer {
    constructor(capacity) {
        this.head = 0;
        this.count = 0;
        if (capacity <= 0) {
            throw new Error('Ring buffer capacity must be positive');
        }
        this.capacity = capacity;
        this.buffer = new Array(capacity);
    }
    /**
     * Add an item to the buffer.
     * If full, overwrites the oldest item.
     */
    push(item) {
        this.buffer[this.head] = item;
        this.head = (this.head + 1) % this.capacity;
        if (this.count < this.capacity) {
            this.count++;
        }
    }
    /**
     * Get the most recent item.
     */
    peek() {
        if (this.count === 0)
            return undefined;
        const idx = (this.head - 1 + this.capacity) % this.capacity;
        return this.buffer[idx];
    }
    /**
     * Get the Nth most recent item (0 = most recent).
     */
    get(n) {
        if (n < 0 || n >= this.count)
            return undefined;
        const idx = (this.head - 1 - n + this.capacity * 2) % this.capacity;
        return this.buffer[idx];
    }
    /**
     * Get the oldest item.
     */
    oldest() {
        if (this.count === 0)
            return undefined;
        if (this.count < this.capacity) {
            return this.buffer[0];
        }
        return this.buffer[this.head];
    }
    /**
     * Get all items in order from oldest to newest.
     */
    toArray() {
        const result = [];
        if (this.count === 0)
            return result;
        if (this.count < this.capacity) {
            for (let i = 0; i < this.count; i++) {
                result.push(this.buffer[i]);
            }
        }
        else {
            for (let i = 0; i < this.capacity; i++) {
                const idx = (this.head + i) % this.capacity;
                result.push(this.buffer[idx]);
            }
        }
        return result;
    }
    /**
     * Get items within a time window (in milliseconds).
     * Assumes items have a timestamp property.
     */
    getInTimeWindow(durationMs, now) {
        const currentTime = now ?? performance.now();
        const startTime = currentTime - durationMs;
        const result = [];
        for (let i = 0; i < this.count; i++) {
            const item = this.get(i);
            if (item && item.timestamp >= startTime) {
                result.push(item);
            }
        }
        // Reverse to get oldest first
        return result.reverse();
    }
    /**
     * Get current number of items.
     */
    get length() {
        return this.count;
    }
    /**
     * Get buffer capacity.
     */
    getCapacity() {
        return this.capacity;
    }
    /**
     * Check if buffer is full.
     */
    isFull() {
        return this.count === this.capacity;
    }
    /**
     * Check if buffer is empty.
     */
    isEmpty() {
        return this.count === 0;
    }
    /**
     * Clear the buffer.
     */
    clear() {
        this.buffer = new Array(this.capacity);
        this.head = 0;
        this.count = 0;
    }
    /**
     * Iterate over items from oldest to newest.
     */
    *[Symbol.iterator]() {
        for (const item of this.toArray()) {
            yield item;
        }
    }
}
/**
 * Specialized ring buffer for IMU readings with timestamp-based access.
 */
class IMURingBuffer extends RingBuffer {
    /**
     * Get readings for a specific duration before the current time.
     */
    getBuffer(durationMs) {
        return this.getInTimeWindow(durationMs);
    }
    /**
     * Get readings between two timestamps.
     */
    getRange(startTime, endTime) {
        const result = [];
        for (const reading of this) {
            if (reading.timestamp >= startTime && reading.timestamp <= endTime) {
                result.push(reading);
            }
        }
        return result;
    }
    /**
     * Get the time span covered by the buffer in milliseconds.
     */
    getTimeSpan() {
        if (this.length < 2)
            return 0;
        const oldest = this.oldest();
        const newest = this.peek();
        if (!oldest || !newest)
            return 0;
        return newest.timestamp - oldest.timestamp;
    }
    /**
     * Calculate the actual sampling rate.
     */
    getSampleRate() {
        const span = this.getTimeSpan();
        if (span === 0)
            return 0;
        return ((this.length - 1) / span) * 1000;
    }
}

/**
 * Low-pass filter for IMU sensor noise reduction.
 *
 * Implements a simple first-order IIR (Infinite Impulse Response) filter.
 *
 * @module imu/LowPassFilter
 */
/**
 * First-order low-pass filter for a single value.
 */
class LowPassFilter {
    /**
     * Create a low-pass filter.
     * @param cutoffHz - Cutoff frequency in Hz
     * @param sampleRateHz - Sampling rate in Hz
     */
    constructor(cutoffHz, sampleRateHz) {
        this.lastValue = null;
        this.alpha = this.calculateAlpha(cutoffHz, sampleRateHz);
    }
    /**
     * Calculate filter coefficient from cutoff and sample rate.
     */
    calculateAlpha(cutoffHz, sampleRateHz) {
        const dt = 1 / sampleRateHz;
        const rc = 1 / (2 * Math.PI * cutoffHz);
        return dt / (rc + dt);
    }
    /**
     * Update cutoff frequency.
     */
    setCutoff(cutoffHz, sampleRateHz) {
        this.alpha = this.calculateAlpha(cutoffHz, sampleRateHz);
    }
    /**
     * Apply filter to a new value.
     */
    filter(value) {
        if (this.lastValue === null) {
            this.lastValue = value;
            return value;
        }
        this.lastValue = this.alpha * value + (1 - this.alpha) * this.lastValue;
        return this.lastValue;
    }
    /**
     * Reset filter state.
     */
    reset() {
        this.lastValue = null;
    }
    /**
     * Get current filtered value without updating.
     */
    getValue() {
        return this.lastValue;
    }
}
/**
 * Low-pass filter for 3D vectors.
 */
class Vector3Filter {
    constructor(cutoffHz, sampleRateHz) {
        this.filterX = new LowPassFilter(cutoffHz, sampleRateHz);
        this.filterY = new LowPassFilter(cutoffHz, sampleRateHz);
        this.filterZ = new LowPassFilter(cutoffHz, sampleRateHz);
    }
    /**
     * Update cutoff frequency.
     */
    setCutoff(cutoffHz, sampleRateHz) {
        this.filterX.setCutoff(cutoffHz, sampleRateHz);
        this.filterY.setCutoff(cutoffHz, sampleRateHz);
        this.filterZ.setCutoff(cutoffHz, sampleRateHz);
    }
    /**
     * Apply filter to a new vector.
     */
    filter(v) {
        return {
            x: this.filterX.filter(v.x),
            y: this.filterY.filter(v.y),
            z: this.filterZ.filter(v.z),
        };
    }
    /**
     * Reset filter state.
     */
    reset() {
        this.filterX.reset();
        this.filterY.reset();
        this.filterZ.reset();
    }
    /**
     * Get current filtered value.
     */
    getValue() {
        return {
            x: this.filterX.getValue() ?? 0,
            y: this.filterY.getValue() ?? 0,
            z: this.filterZ.getValue() ?? 0,
        };
    }
}
/**
 * Complete IMU filter set for all sensor channels.
 */
class IMUFilter {
    constructor(cutoffHz = 20, sampleRateHz = 60) {
        this.accelerationFilter = new Vector3Filter(cutoffHz, sampleRateHz);
        this.accelerationGravityFilter = new Vector3Filter(cutoffHz, sampleRateHz);
        this.rotationRateFilter = new Vector3Filter(cutoffHz, sampleRateHz);
    }
    /**
     * Update cutoff frequency for all filters.
     */
    setCutoff(cutoffHz, sampleRateHz) {
        this.accelerationFilter.setCutoff(cutoffHz, sampleRateHz);
        this.accelerationGravityFilter.setCutoff(cutoffHz, sampleRateHz);
        this.rotationRateFilter.setCutoff(cutoffHz, sampleRateHz);
    }
    /**
     * Filter acceleration data.
     */
    filterAcceleration(v) {
        return this.accelerationFilter.filter(v);
    }
    /**
     * Filter acceleration including gravity.
     */
    filterAccelerationGravity(v) {
        return this.accelerationGravityFilter.filter(v);
    }
    /**
     * Filter rotation rate data.
     */
    filterRotationRate(v) {
        return this.rotationRateFilter.filter(v);
    }
    /**
     * Reset all filters.
     */
    reset() {
        this.accelerationFilter.reset();
        this.accelerationGravityFilter.reset();
        this.rotationRateFilter.reset();
    }
}
/**
 * Complementary filter for combining accelerometer and gyroscope data.
 * Used for stable orientation estimation.
 */
class ComplementaryFilter {
    /**
     * Create a complementary filter.
     * @param alpha - Weight for gyroscope (0-1). Higher = more gyro, less drift but more noise
     */
    constructor(alpha = 0.98) {
        this.pitch = 0;
        this.roll = 0;
        this.initialized = false;
        this.alpha = alpha;
    }
    /**
     * Update orientation estimate.
     * @param accel - Accelerometer reading (including gravity)
     * @param gyro - Gyroscope reading in rad/s
     * @param dt - Time delta in seconds
     */
    update(accel, gyro, dt) {
        // Calculate angles from accelerometer
        const accelPitch = Math.atan2(accel.y, Math.sqrt(accel.x * accel.x + accel.z * accel.z));
        const accelRoll = Math.atan2(-accel.x, accel.z);
        if (!this.initialized) {
            this.pitch = accelPitch;
            this.roll = accelRoll;
            this.initialized = true;
            return { pitch: this.pitch, roll: this.roll };
        }
        // Integrate gyroscope
        const gyroPitch = this.pitch + gyro.x * dt;
        const gyroRoll = this.roll + gyro.y * dt;
        // Complementary filter: combine gyro (high-pass) and accel (low-pass)
        this.pitch = this.alpha * gyroPitch + (1 - this.alpha) * accelPitch;
        this.roll = this.alpha * gyroRoll + (1 - this.alpha) * accelRoll;
        return { pitch: this.pitch, roll: this.roll };
    }
    /**
     * Reset filter state.
     */
    reset() {
        this.pitch = 0;
        this.roll = 0;
        this.initialized = false;
    }
    /**
     * Get current orientation estimate.
     */
    getOrientation() {
        return { pitch: this.pitch, roll: this.roll };
    }
}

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
/**
 * Default IMU configuration.
 */
const DEFAULT_CONFIG = {
    sampleRate: 60,
    bufferSize: 120,
    enableFiltering: true,
    filterCutoff: 20,
    autoCalibrate: true,
    calibrationDuration: 2000,
    axisOrder: 'standard',
};
/**
 * Ask for the orientation sensor where a browser wants to be asked (an
 * iPhone, from a tap). Resolves to whether its readings may be had.
 */
function askForOrientation() {
    if (typeof DeviceOrientationEvent === 'undefined')
        return Promise.resolve(false);
    const asks = DeviceOrientationEvent
        .requestPermission;
    if (typeof asks !== 'function')
        return Promise.resolve(true);
    return asks.call(DeviceOrientationEvent).then((answer) => answer === 'granted', () => false);
}
/** The screen's angle, where the browser says. */
function currentScreenAngle() {
    const orientation = typeof screen !== 'undefined' ? screen.orientation : undefined;
    if (orientation && typeof orientation.angle === 'number')
        return orientation.angle;
    const legacy = globalThis.orientation;
    return typeof legacy === 'number' ? legacy : 0;
}
/**
 * IMU Manager class.
 *
 * Handles DeviceMotion API access, iOS permission flow,
 * sensor preprocessing, and calibration.
 */
class IMUManager {
    constructor(config = {}) {
        this.state = IMUState.Uninitialized;
        this.permissionState = PermissionState.NotRequested;
        this.calibrationState = CalibrationState.Uncalibrated;
        this.bias = zeroBias();
        this.eventHandler = null;
        this.orientationHandler = null;
        this.lastReading = null;
        // Calibration state
        this.calibrationSamples = [];
        this.calibrationGyroSamples = [];
        this.calibrationStartTime = 0;
        this.calibrationResolve = null;
        this.calibrationReject = null;
        // Timer IDs for cleanup
        this.calibrationTimerId = null;
        // Event callbacks
        this.onReadingCallbacks = [];
        this.onStateChangeCallbacks = [];
        this.onCalibrationCallbacks = [];
        this.onErrorCallbacks = [];
        this.onRawRotationCallbacks = [];
        this.onRawOrientationCallbacks = [];
        this.onRawAccelerationCallbacks = [];
        this.config = { ...DEFAULT_CONFIG, ...config };
        this.buffer = new IMURingBuffer(this.config.bufferSize);
        this.filter = new IMUFilter(this.config.filterCutoff, this.config.sampleRate);
    }
    /**
     * Check if DeviceMotion is supported.
     */
    static isSupported() {
        return isDeviceMotionSupported();
    }
    /**
     * Check if permission is required (iOS 13+).
     */
    static requiresPermission() {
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
    async requestPermission() {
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
            const DeviceMotionEventWithPermission = DeviceMotionEvent;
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
                }
                catch {
                    // localStorage not available
                }
                return true;
            }
            else {
                this.permissionState = PermissionState.Denied;
                this.setState(IMUState.PermissionDenied);
                return false;
            }
        }
        catch (error) {
            this.permissionState = PermissionState.Denied;
            this.setState(IMUState.Error);
            this.emitError(error instanceof Error ? error : new Error(String(error)));
            return false;
        }
    }
    /**
     * Start listening to IMU sensor data.
     */
    async start() {
        if (!isDeviceMotionSupported()) {
            throw new Error('DeviceMotion API not supported');
        }
        // Check permission state
        if (requiresPermission() && this.permissionState !== PermissionState.Granted) {
            throw new Error('Permission not granted. Call requestPermission() first.');
        }
        // Create event handler
        this.eventHandler = (event) => this.handleDeviceMotion(event);
        // Add event listener
        window.addEventListener('devicemotion', this.eventHandler);
        // The orientation sensor too, where there is one. (Where the page was
        // refused it, no events come.)
        if (typeof DeviceOrientationEvent !== 'undefined') {
            this.orientationHandler = (event) => this.handleDeviceOrientation(event);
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
    stop() {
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
    async calibrate() {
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
    getLatestReading() {
        return this.lastReading;
    }
    /**
     * Get IMU readings for a duration (in milliseconds).
     */
    getBuffer(durationMs) {
        return this.buffer.getBuffer(durationMs);
    }
    /**
     * Get all buffered readings.
     */
    getAllReadings() {
        return this.buffer.toArray();
    }
    /**
     * Get current state.
     */
    getState() {
        return this.state;
    }
    /**
     * Get permission state.
     */
    getPermissionState() {
        return this.permissionState;
    }
    /**
     * Get calibration state.
     */
    getCalibrationState() {
        return this.calibrationState;
    }
    /**
     * Get current bias estimates.
     */
    getBias() {
        return this.bias;
    }
    /**
     * Get actual sample rate.
     */
    getSampleRate() {
        return this.buffer.getSampleRate();
    }
    /**
     * Register callback for new readings.
     * @returns Unsubscribe function
     */
    onReading(callback) {
        this.onReadingCallbacks.push(callback);
        return () => {
            this.onReadingCallbacks = this.onReadingCallbacks.filter(cb => cb !== callback);
        };
    }
    /**
     * Register callback for state changes.
     * @returns Unsubscribe function
     */
    onStateChange(callback) {
        this.onStateChangeCallbacks.push(callback);
        return () => {
            this.onStateChangeCallbacks = this.onStateChangeCallbacks.filter(cb => cb !== callback);
        };
    }
    /**
     * Register callback for calibration state changes.
     * @returns Unsubscribe function
     */
    onCalibration(callback) {
        this.onCalibrationCallbacks.push(callback);
        return () => {
            this.onCalibrationCallbacks = this.onCalibrationCallbacks.filter(cb => cb !== callback);
        };
    }
    /**
     * Register callback for errors.
     * @returns Unsubscribe function
     */
    onError(callback) {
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
    onRawRotationRate(callback) {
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
    onRawAcceleration(callback) {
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
    onRawOrientation(callback) {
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
    feedTracker(tracker) {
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
    getAxisOrder() {
        return this.config.axisOrder;
    }
    /**
     * Say which axis each rotation rate is about, as the tracker found it.
     * Readings from here on follow it. The gyroscope's bias, if it was
     * calibrated under the other order, is carried over.
     */
    setAxisOrder(order) {
        if (order === this.config.axisOrder)
            return;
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
    clearCallbacks() {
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
    reset() {
        this.buffer.clear();
        this.filter.reset();
        this.lastReading = null;
    }
    /**
     * Destroy the manager and clean up resources.
     */
    destroy() {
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
    toDeviceAxes(alpha, beta, gamma) {
        return this.config.axisOrder === 'webkit'
            ? { x: alpha, y: beta, z: gamma }
            : { x: beta, y: gamma, z: alpha };
    }
    handleDeviceOrientation(event) {
        // Without a tilt there is nothing to say about which way is up.
        if (typeof event.beta !== 'number' || typeof event.gamma !== 'number')
            return;
        // The same clock as the motion events (see `handleDeviceMotion`).
        const arrived = performance.now();
        const stamped = event.timeStamp;
        const raw = {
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
    handleDeviceMotion(event) {
        // One clock for everything: the event's own time stamp, which is on the
        // clock of performance.now() in current browsers. (An old one that
        // stamps events with the time of day gets the time of arrival instead.)
        const arrived = performance.now();
        const stamped = event.timeStamp;
        const timestamp = typeof stamped === 'number' && Math.abs(stamped - arrived) < 1000 ? stamped : arrived;
        // Extract raw sensor data
        let acceleration = zeroVector3();
        let accelerationIncludingGravity = zeroVector3();
        let rotationRate = zeroVector3();
        let rawRotationRate = null;
        const orientation = null;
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
            const reported = (value) => (typeof value === 'number' ? value : Number.NaN);
            const rawAcceleration = {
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
            accelerationIncludingGravity = this.filter.filterAccelerationGravity(accelerationIncludingGravity);
            rotationRate = this.filter.filterRotationRate(rotationRate);
        }
        // Create reading. (WebKit gives the interval in seconds; nothing
        // samples slower than once a second, so a value under 1 is seconds.)
        const interval = event.interval ?? 16.67;
        const reading = {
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
    updateCalibration(event, timestamp) {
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
            this.calibrationGyroSamples.push(scale(this.toDeviceAxes(rates.alpha ?? 0, rates.beta ?? 0, rates.gamma ?? 0), Math.PI / 180));
        }
        // Check if calibration duration has elapsed
        const elapsed = timestamp - this.calibrationStartTime;
        if (elapsed >= this.config.calibrationDuration) {
            this.finishCalibration();
        }
    }
    finishCalibration() {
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
    calculateMean(samples) {
        if (samples.length === 0)
            return zeroVector3();
        let sum = zeroVector3();
        for (const sample of samples) {
            sum = add(sum, sample);
        }
        return scale(sum, 1 / samples.length);
    }
    setState(state) {
        if (this.state !== state) {
            this.state = state;
            for (const callback of this.onStateChangeCallbacks) {
                callback(state);
            }
        }
    }
    emitCalibration(state, bias) {
        for (const callback of this.onCalibrationCallbacks) {
            callback(state, bias);
        }
    }
    emitError(error) {
        for (const callback of this.onErrorCallbacks) {
            callback(error);
        }
    }
}

/**
 * The 6DoF tracker, as the engine's `Tracker6DoFHandle` offers it.
 *
 * The engine works out the camera's orientation and position from its
 * picture, with the phone's gyroscope as a witness of rotation where there
 * is one. This wrapper adds types, a tracking-confidence reading and the
 * conversion from the engine's axes to Three.js.
 *
 * Three things to know:
 *
 * - **Axes.** The engine speaks computer vision axes (X right, Y down, Z
 *   forward). Three.js has Y up and Z towards the viewer, so Y and Z change
 *   sign on the way: use `applyToCamera` or `getPoseForThreeJS`.
 * - **Scale.** One camera cannot measure distance. Positions are scaled so
 *   that the typical scene point is `sceneDistance` units away (1.5 unless
 *   set). Hand over the accelerometer's readings raw (`pushAcceleration`)
 *   and the engine measures distances itself once the phone has been moved
 *   about, side to side say, for five seconds or so: it then puts its world
 *   in metres (`units`). Otherwise something of known size (a QR code, an
 *   image target) seen from two places says how many units make a metre.
 * - **The gyroscope** is given raw, as the browser reports it
 *   (`pushRotationRate`), and frames must then come with their capture time
 *   (`processFrame(image, timeMs)`). The engine weighs every way of reading
 *   the gyroscope against the picture before it uses it; `gyroStatus` says
 *   where that stands. What it finds is about the device, so it is worth
 *   keeping from one visit to the next (`gyroReading`, and the `gyroReading`
 *   option): the check takes the first second or so of a session, and until
 *   it is done a camera carried past a floor takes its own travel for
 *   turning.
 *
 * And a fourth, for anything that stands on a floor or hangs on a wall:
 *
 * - **Which way is up, and surfaces.** The tracker's world starts out
 *   aligned with the screen, however the phone is held. Hand over the
 *   orientation sensor's readings raw (`pushOrientation`) and the engine
 *   learns which way is really up in that world (`up`). With that it finds
 *   the flat parts of the scene in its map (`getSurfaces`: floors and table
 *   tops, walls) and says what a line of sight lands on (`hitTest`). A
 *   surface is found once the camera has travelled a little while looking
 *   at it, and only where it has something on it to see.
 *
 * And a fifth, for anything that is to stay where it was put:
 *
 * - **Anchors.** The tracker revises its own past. When it finds its way
 *   back to a part of its map that it had drifted away from, what it mapped
 *   in between is moved by the drift that is taken out, and a thing placed
 *   in between has to move with it or it ends up beside the wall it was
 *   hung on. Give the engine the place (`placeAnchor`) and read it again
 *   every frame (`getAnchor`): the engine carries anchors along.
 */
/**
 * 6DoF Tracker wrapper for QUAR WASM engine.
 *
 * @example
 * ```typescript
 * const tracker = createTracker6DoF(engine, { width: 640, height: 480 });
 *
 * // The gyroscope, exactly as the browser reports it.
 * window.addEventListener('devicemotion', (event) => {
 *   const r = event.rotationRate;
 *   if (r && r.alpha !== null && r.beta !== null && r.gamma !== null) {
 *     tracker.pushRotationRate(event.timeStamp, r.alpha, r.beta, r.gamma, screen.orientation.angle);
 *   }
 * });
 *
 * // Per camera frame, with the time it was captured (same clock).
 * const pose = tracker.processFrame(imageData, captureTime);
 * if (pose) tracker.applyToCamera(camera, pose); // flips Y and Z for Three.js
 * ```
 */
class Tracker6DoF {
    constructor(wasmHandle, options) {
        this._lastPose = null;
        this._confidence = 'lost';
        this._disposed = false;
        this.handle = wasmHandle;
        // The field of view first: setting it restarts tracking.
        if (options?.fieldOfView !== undefined) {
            this.setFieldOfView(options.fieldOfView);
        }
        if (options?.sceneDistance !== undefined) {
            this.handle.set_scale(options.sceneDistance);
        }
        if (options?.smoothing !== undefined) {
            this.handle.set_smoothing(options.smoothing);
        }
        if (options?.gyroReading !== undefined) {
            this.setGyroReading(options.gyroReading);
        }
    }
    /**
     * Destroy the tracker and free WASM resources.
     */
    destroy() {
        if (this._disposed)
            return;
        this._disposed = true;
        if (this.handle?.free) {
            this.handle.free();
        }
        this.handle = null;
        this._lastPose = null;
    }
    /**
     * Check if the tracker has been disposed.
     */
    get isDisposed() {
        return this._disposed;
    }
    ensureNotDisposed() {
        if (this._disposed || !this.handle) {
            throw new Error('Tracker6DoF has been destroyed');
        }
        return this.handle;
    }
    /**
     * Process a camera frame and return the camera's pose.
     *
     * @param frame - RGBA pixels at the camera's own aspect ratio (do not
     *   stretch or crop them to another shape)
     * @param timeMs - When the frame was captured, on the clock the motion
     *   events are stamped with (`requestVideoFrameCallback`'s `captureTime`,
     *   or `performance.now()` when the frame is taken). Without it the
     *   gyroscope cannot be lined up with the picture and is not used.
     * @returns The pose, or null if there is none yet
     */
    processFrame(frame, timeMs) {
        const handle = this.ensureNotDisposed();
        const pose = timeMs === undefined
            ? handle.process_frame(frame.data, frame.width, frame.height)
            : handle.process_frame_at(frame.data, frame.width, frame.height, timeMs);
        this._lastPose = pose ?? null;
        this.updateConfidence();
        return this._lastPose;
    }
    /**
     * Hand over a gyroscope reading exactly as the browser reports it: the
     * event's `timeStamp`, `rotationRate.alpha`, `.beta` and `.gamma` in
     * degrees per second, and the screen's angle. Do not convert or reorder
     * them: browsers disagree about which axis each rate belongs to, and the
     * engine finds out for itself by comparing with the camera.
     */
    pushRotationRate(timeMs, alpha, beta, gamma, screenAngle = 0) {
        this.ensureNotDisposed().push_rotation_rate(timeMs, alpha, beta, gamma, screenAngle);
    }
    /**
     * Hand over an accelerometer reading exactly as the browser reports it:
     * the event's `timeStamp`, `acceleration.x`, `.y` and `.z`, then
     * `accelerationIncludingGravity.x`, `.y` and `.z` (metres per second
     * squared; NaN for any the browser gives as null), and the screen's
     * angle. Do not convert them: browsers disagree about their sign, and the
     * engine finds out for itself. Frames must come with their capture time.
     */
    pushAcceleration(timeMs, x, y, z, gx, gy, gz, screenAngle = 0) {
        this.ensureNotDisposed().push_acceleration(timeMs, x, y, z, gx, gy, gz, screenAngle);
    }
    /**
     * What the world's units are. "assumed" until the engine has measured
     * distances with the accelerometer (`pushAcceleration`), "metres" after:
     * the world was then made larger or smaller about its origin, poses, map
     * and anchors together (`getAnchor` says by how much under each anchor).
     * Setting `sceneDistance` after that takes the world out of metres again
     * until tracking starts afresh.
     */
    get units() {
        return this.ensureNotDisposed().units() === 'metres' ? 'metres' : 'assumed';
    }
    /**
     * While the world is not in metres: what the measure is waiting for, or
     * null while it is measuring (and once the world is in metres).
     *
     * - `readings`: no accelerometer readings, or they reach the engine more
     *   than a tenth of a second apart.
     * - `times`: frames are given without their capture time.
     * - `motion`: the phone has to be moved, side to side say, with something
     *   near enough in view for the picture to show the motion.
     * - `tracking`: the pose was held back, lost or put right too often for
     *   two seconds of it to be compared.
     */
    get metresWaitingFor() {
        const waiting = this.ensureNotDisposed().metres_waiting_for();
        return waiting === 'readings' || waiting === 'times' || waiting === 'motion' || waiting === 'tracking'
            ? waiting
            : null;
    }
    /** How far the measure of metres has come: 0 to 1 (1 once the world is in metres). */
    get metresProgress() {
        return this.ensureNotDisposed().metres_progress();
    }
    /**
     * Metres per unit of the world by the accelerometer so far, on the part
     * of the map the camera stands on, or null before any stretch of motion
     * there has agreed. Before the world is put in metres it is the factor it
     * would be made larger by; after, it stays near 1 for as long as that
     * part keeps its scale, and where it clearly does not, the part is
     * measured again (`metresMeasuredAgain`).
     */
    get metresPerUnit() {
        const perUnit = this.ensureNotDisposed().metres_per_unit();
        return Number.isFinite(perUnit) ? perUnit : null;
    }
    /**
     * How many times, since the world was put in metres, the part of the map
     * the camera stood on was measured again and made larger or smaller
     * (`frameReport().metres_again` says in which frames).
     */
    get metresMeasuredAgain() {
        return this.ensureNotDisposed().metres_measured_again();
    }
    /**
     * Whether the gyroscope is in use.
     */
    get gyroStatus() {
        const status = this.ensureNotDisposed().gyro_status();
        return status === 'checking' || status === 'used' || status === 'rejected' ? status : 'none';
    }
    /**
     * While the gyroscope is being checked: what the check has mostly been
     * waiting for in the last ten frames or so, or null when frames are being
     * weighed (and when the gyroscope is in use or absent).
     *
     * - `turning`: the phone has to turn by a degree or more; that is what
     *   tells one way of reading the gyroscope from another.
     * - `readings`: the readings reach the engine more than a tenth of a
     *   second apart, so the turn between two frames cannot be followed. A
     *   page too busy with each frame to be handed them shows this.
     * - `matches`: too few points in view.
     * - `times`: frames are given without their capture time.
     */
    get gyroWaitingFor() {
        const waiting = this.ensureNotDisposed().gyro_waiting_for();
        return waiting === 'turning' || waiting === 'readings' || waiting === 'matches' || waiting === 'times'
            ? waiting
            : null;
    }
    /**
     * Share of the picture's matches that the gyroscope has explained of late
     * under the best way found of reading it (1 is all of them).
     */
    get gyroAgreement() {
        return this.ensureNotDisposed().gyro_agreement();
    }
    /**
     * Once the gyroscope is in use: how many milliseconds after the motion it
     * shows a camera frame is stamped. Null before that.
     */
    get gyroDelayMs() {
        const delay = this.ensureNotDisposed().gyro_delay_ms();
        return Number.isNaN(delay) ? null : delay;
    }
    /**
     * Once the gyroscope is in use: the order in which this browser names its
     * axes, "standard" (alpha about Z, beta about X, gamma about Y) or
     * "webkit" (X, Y, Z). Null before that.
     */
    get gyroAxisOrder() {
        const order = this.ensureNotDisposed().gyro_axis_order();
        return order === 'standard' || order === 'webkit' ? order : null;
    }
    /**
     * Once the gyroscope is in use: how it is read. Worth keeping for the next
     * session on the same device (see the `gyroReading` option). Null before
     * that.
     */
    get gyroReading() {
        const axisOrder = this.gyroAxisOrder;
        const delayMs = this.gyroDelayMs;
        return axisOrder !== null && delayMs !== null ? { axisOrder, delayMs } : null;
    }
    /**
     * Tell the tracker how this device's gyroscope was read in an earlier
     * session, before the first reading is handed over. See the `gyroReading`
     * option.
     * @returns false if the reading makes no sense (nothing changes)
     */
    setGyroReading(reading) {
        return this.ensureNotDisposed().set_gyro_reading(reading.axisOrder, reading.delayMs);
    }
    /**
     * What the tracker made of the last frame: which explanation of the
     * picture it settled on, and on what evidence.
     */
    frameReport() {
        return this.ensureNotDisposed().frame_report();
    }
    /**
     * Get the current pose.
     */
    getPose() {
        return this.ensureNotDisposed().get_pose() ?? null;
    }
    /**
     * Get the last processed pose.
     */
    get lastPose() {
        return this._lastPose;
    }
    /**
     * Get current tracking confidence.
     */
    get confidence() {
        return this._confidence;
    }
    /**
     * Start tracking afresh from the next frame. The settings are kept.
     */
    reset() {
        this.ensureNotDisposed().reset();
        this._lastPose = null;
        this._confidence = 'lost';
    }
    // ==================== Settings ====================
    /**
     * Distance to the typical scene point, in the world's units: assumed
     * (1.5 unless set) until the engine has measured it (`units`).
     */
    get sceneDistance() {
        return this.ensureNotDisposed().get_scale();
    }
    /**
     * Changing it while tracking rescales the world about its origin: the
     * camera's position, the map and the anchors move together, so anything
     * placed by position and not on an anchor has to be rescaled the same
     * way. Once the world is in metres, setting it takes the world out of
     * them until tracking starts afresh; before, the engine's own measure
     * replaces it when it comes.
     */
    set sceneDistance(distance) {
        this.ensureNotDisposed().set_scale(distance);
    }
    /**
     * Smoothing of the returned pose, 0 (off) to 1.
     */
    get smoothing() {
        return this.ensureNotDisposed().get_smoothing();
    }
    set smoothing(strength) {
        this.ensureNotDisposed().set_smoothing(strength);
    }
    /**
     * Field of view the tracker assumes along the longer side of the frame,
     * in degrees.
     */
    get fieldOfView() {
        return this.ensureNotDisposed().get_field_of_view();
    }
    /**
     * Set the field of view (20 to 150 degrees). Tracking starts afresh.
     * @returns false if the value is out of range (nothing changes)
     */
    setFieldOfView(degrees) {
        const accepted = this.ensureNotDisposed().set_field_of_view(degrees);
        if (accepted) {
            this._lastPose = null;
            this._confidence = 'lost';
        }
        return accepted;
    }
    /**
     * Set the camera's intrinsics in pixels, where they are known. Tracking
     * starts afresh.
     * @returns false if they are not usable (nothing changes)
     */
    setIntrinsics(fx, fy, cx, cy) {
        const accepted = this.ensureNotDisposed().set_intrinsics(fx, fy, cx, cy);
        if (accepted) {
            this._lastPose = null;
            this._confidence = 'lost';
        }
        return accepted;
    }
    // ==================== The map ====================
    /**
     * How many points the map holds: points seen from two places far enough
     * apart to be placed in the world.
     */
    getMapPointCount() {
        return this.ensureNotDisposed().map_point_count();
    }
    /**
     * The map's points, each once, in world coordinates and the engine's axes
     * (the frame the pose is given in), including points not in view.
     * @returns Flat array [x1, y1, z1, x2, y2, z2, ...]
     */
    getMapPoints() {
        return Float64Array.from(this.ensureNotDisposed().get_map_points());
    }
    /**
     * The map's points in Three.js axes (Y and Z change sign), ready for a
     * `BufferGeometry`.
     * @returns Flat array [x1, y1, z1, x2, y2, z2, ...]
     */
    getMapPointsForThreeJS() {
        const points = this.getMapPoints();
        for (let i = 0; i + 2 < points.length; i += 3) {
            points[i + 1] = -points[i + 1];
            points[i + 2] = -points[i + 2];
        }
        return points;
    }
    /**
     * The mapped points whose place is known well: those seen from two places
     * far enough apart that their distance is not a rough guess. (A point is
     * first placed early, to have something to steer by, and placed again as
     * the camera travels on.) These are the ones to measure surfaces by.
     * @returns Flat array [x1, y1, z1, x2, y2, z2, ...] in the engine's axes
     */
    getSettledMapPoints() {
        return Float64Array.from(this.ensureNotDisposed().get_settled_map_points());
    }
    /**
     * The same in Three.js axes (Y and Z change sign): what to hand a plane
     * detector that takes Y as up.
     */
    getSettledMapPointsForThreeJS() {
        const points = this.getSettledMapPoints();
        for (let i = 0; i + 2 < points.length; i += 3) {
            points[i + 1] = -points[i + 1];
            points[i + 2] = -points[i + 2];
        }
        return points;
    }
    /**
     * Empty the map. The pose is then worked out from the keyframe alone
     * until a new map has formed.
     */
    clearMapPoints() {
        this.ensureNotDisposed().clear_map_points();
    }
    // ==================== Which way is up ====================
    /**
     * Hand over a reading of the orientation sensor exactly as the browser
     * reports it (`deviceorientation`): the event's `timeStamp`, its `alpha`,
     * `beta` and `gamma` in degrees (null where the browser gives none), and
     * the screen's angle. Do not convert them. The engine learns from them
     * which way is up in its world, which is what tells a floor from a wall.
     */
    pushOrientation(timeMs, alpha, beta, gamma, screenAngle = 0) {
        const degrees = (value) => (value === null ? Number.NaN : value);
        this.ensureNotDisposed().push_orientation(timeMs, degrees(alpha), degrees(beta), degrees(gamma), screenAngle);
    }
    /**
     * Which way is up in the tracker's world, a unit vector in the engine's
     * axes (Y points down, so a phone held upright at the start has up at
     * about `[0, -1, 0]`). See `upSource` for where it comes from.
     */
    get up() {
        const up = this.ensureNotDisposed().get_up();
        return [up[0], up[1], up[2]];
    }
    /**
     * The same in Three.js axes (Y and Z change sign): what to level a scene
     * by.
     */
    getUpForThreeJS() {
        const up = this.up;
        return [up[0], -up[1], -up[2]];
    }
    /**
     * On whose word `up` is given.
     */
    get upSource() {
        const source = this.ensureNotDisposed().up_source();
        return source === 'sensor' || source === 'told' ? source : 'assumed';
    }
    /**
     * Say which way is up in the tracker's world (the engine's axes), for a
     * page that knows and has no orientation sensor to pass on. It holds
     * until `reset()`.
     * @returns false if that is no direction (nothing changes)
     */
    setUp(x, y, z) {
        return this.ensureNotDisposed().set_up(x, y, z);
    }
    // ==================== Surfaces ====================
    /**
     * The flat parts of the scene found so far: floors and table tops,
     * walls. In world coordinates and the engine's axes. The engine looks a
     * few times a second while it is tracking; this returns what it has.
     */
    getSurfaces() {
        return this.ensureNotDisposed().surfaces();
    }
    /**
     * The same in Three.js axes (Y and Z change sign in every position and
     * direction).
     */
    getSurfacesForThreeJS() {
        return this.getSurfaces().map((surface) => ({
            ...surface,
            centre: flipped(surface.centre),
            normal: flipped(surface.normal),
            outline: surface.outline.map((value, index) => (index % 3 === 0 ? value : -value)),
        }));
    }
    /**
     * How many surfaces `getSurfaces()` would give.
     */
    getSurfaceCount() {
        return this.ensureNotDisposed().surface_count();
    }
    /**
     * What the line of sight through a point of the picture lands on, from
     * the pose last returned. `x` and `y` are in pixels of the frames given
     * to `processFrame` (half the width and half the height is the middle of
     * the picture). Null where the map shows nothing there.
     */
    hitTest(x, y) {
        return this.ensureNotDisposed().hit_test(x, y) ?? null;
    }
    /**
     * The same for any line of sight: where it starts and which way it runs,
     * in world coordinates and the engine's axes.
     */
    hitTestRay(origin, direction) {
        return (this.ensureNotDisposed().hit_test_ray(origin[0], origin[1], origin[2], direction[0], direction[1], direction[2]) ?? null);
    }
    /**
     * `hitTest` with the answer in Three.js axes.
     */
    hitTestForThreeJS(x, y) {
        const landing = this.hitTest(x, y);
        return landing
            ? { ...landing, position: flipped(landing.position), normal: flipped(landing.normal) }
            : null;
    }
    // ==================== Anchors ====================
    /**
     * Ask the engine to keep a place of the world where it is: `position` in
     * world coordinates and the engine's axes, as `hitTest` gives a landing's
     * `position`. Returns the anchor's number, or null for a position that is
     * not one.
     *
     * Put what you place on an anchor and read the anchor again every frame
     * (`getAnchor`). The tracker revises its own past: when it finds its way
     * back to a part of its map that it had drifted away from, what it mapped
     * in between moves by the drift that is taken out, and an anchor placed
     * in between moves with it. Anchors last until they are removed or
     * tracking starts afresh (`reset`, a new field of view); a number is not
     * given out twice.
     */
    placeAnchor(position) {
        return (this.ensureNotDisposed().place_anchor(position[0], position[1], position[2]) ?? null);
    }
    /**
     * `placeAnchor` for a position in Three.js axes (an object's `position`).
     */
    placeAnchorForThreeJS(position) {
        return this.placeAnchor(flipped(position));
    }
    /**
     * Where an anchor is now, or null for a number that is not in use.
     */
    getAnchor(id) {
        return this.ensureNotDisposed().anchor_pose(id) ?? null;
    }
    /**
     * The same in Three.js axes: set an object's `position` from `position`,
     * and its `quaternion` to `rotation` times the quaternion it had when it
     * was placed.
     */
    getAnchorForThreeJS(id) {
        const anchor = this.getAnchor(id);
        if (!anchor)
            return null;
        const [x, y, z, w] = anchor.rotation;
        return { ...anchor, position: flipped(anchor.position), rotation: [x, -y, -z, w] };
    }
    /**
     * Let an anchor go. Returns whether there was one of that number.
     */
    removeAnchor(id) {
        return this.ensureNotDisposed().remove_anchor(id);
    }
    /**
     * How many anchors the engine is keeping.
     */
    getAnchorCount() {
        return this.ensureNotDisposed().anchor_count();
    }
    // ==================== Statistics ====================
    /**
     * Get number of tracked feature points.
     */
    getTrackedPointCount() {
        return this.ensureNotDisposed().tracked_points();
    }
    /**
     * Median parallax in degrees between the keyframe and the current view
     * (near zero while the camera only turns).
     */
    getLastParallax() {
        return this.ensureNotDisposed().get_last_parallax();
    }
    /**
     * Get comprehensive tracker statistics.
     */
    getStats() {
        const h = this.ensureNotDisposed();
        const report = h.frame_report();
        return {
            trackedPoints: h.tracked_points(),
            mapPointCount: h.map_point_count(),
            mapPointsInUse: report.map_points,
            mode: report.mode,
            sceneDistance: h.get_scale(),
            units: this.units,
            gyroStatus: this.gyroStatus,
        };
    }
    // ==================== Three.js Helpers ====================
    /**
     * Apply pose to a Three.js camera.
     * Handles coordinate system conversion (CV to Three.js).
     */
    applyToCamera(camera, pose) {
        const p = pose ?? this._lastPose;
        if (!p)
            return false;
        // Convert from CV coordinates (Y down, Z forward) to Three.js (Y up, Z backward)
        camera.position.set(p.translation[0], -p.translation[1], -p.translation[2]);
        camera.quaternion.set(p.rotation[0], -p.rotation[1], -p.rotation[2], p.rotation[3]);
        return true;
    }
    /**
     * Get pose as Three.js-compatible vectors.
     */
    getPoseForThreeJS(pose) {
        const p = pose ?? this._lastPose;
        if (!p)
            return null;
        return {
            position: {
                x: p.translation[0],
                y: -p.translation[1],
                z: -p.translation[2],
            },
            quaternion: {
                x: p.rotation[0],
                y: -p.rotation[1],
                z: -p.rotation[2],
                w: p.rotation[3],
            },
        };
    }
    // Private methods
    updateConfidence() {
        const points = this.ensureNotDisposed().tracked_points();
        if (points === 0) {
            this._confidence = 'lost';
        }
        else if (points < 20) {
            this._confidence = 'low';
        }
        else if (points < 50) {
            this._confidence = 'medium';
        }
        else {
            this._confidence = 'high';
        }
    }
}
/** A point or direction of the engine's axes in Three.js axes, and back. */
function flipped(v) {
    return [v[0], -v[1], -v[2]];
}
/**
 * Create a Tracker6DoF from the engine's module (what `import('.../quar_engine.js')`
 * gives after its default export has been awaited).
 */
function createTracker6DoF(wasmModule, options) {
    const handle = new wasmModule.Tracker6DoFHandle(options.width, options.height);
    return new Tracker6DoF(handle, options);
}

/**
 * Debug Overlay for QUAR SDK
 *
 * Provides visual debugging tools:
 * - FPS counter
 * - Tracking statistics
 * - Feature point visualization
 * - How many surfaces have been found
 */
/**
 * Debug overlay for AR development.
 *
 * @example
 * ```typescript
 * const debug = new DebugOverlay({
 *   showFPS: true,
 *   showStats: true,
 *   showSurfaces: true,
 * });
 *
 * debug.setTracker(tracker);
 * document.body.appendChild(debug.element);
 *
 * // In render loop:
 * debug.update();
 * ```
 */
class DebugOverlay {
    constructor(config) {
        this.tracker = null;
        this.surfaceCount = null;
        this._element = null;
        this.frameCount = 0;
        this.lastFpsTime = 0;
        this.lastFrameTime = 0;
        this.updateTimer = null;
        this.config = {
            showFPS: true,
            showStats: true,
            showFeatures: false,
            showSurfaces: false,
            showMapPoints: false,
            updateInterval: 100,
            position: 'top-left',
            opacity: 0.8,
            ...config,
        };
        this._stats = this.createEmptyStats();
    }
    /**
     * Get the overlay DOM element.
     */
    get element() {
        if (!this._element) {
            this._element = this.createOverlayElement();
        }
        return this._element;
    }
    /**
     * Get current debug stats.
     */
    get stats() {
        return { ...this._stats };
    }
    /**
     * Set the tracker to monitor.
     */
    setTracker(tracker) {
        this.tracker = tracker;
    }
    /**
     * Say where the number of surfaces found comes from: for an AR session,
     * `() => session.surfaces.length`; for a tracker,
     * `() => tracker.getSurfaces().length`.
     */
    setSurfaceCount(count) {
        this.surfaceCount = count;
    }
    /**
     * Update the overlay. Call this in your render loop.
     */
    update() {
        const now = performance.now();
        // Update FPS
        this.frameCount++;
        if (now - this.lastFpsTime >= 1000) {
            this._stats.fps = this.frameCount;
            this.frameCount = 0;
            this.lastFpsTime = now;
        }
        // Update frame time
        if (this.lastFrameTime > 0) {
            this._stats.frameTime = now - this.lastFrameTime;
        }
        this.lastFrameTime = now;
        // Update tracker stats
        if (this.tracker) {
            const trackerStats = this.tracker.getStats();
            this._stats.trackedPoints = trackerStats.trackedPoints;
            this._stats.mapPointCount = trackerStats.mapPointCount;
            this._stats.mapPointsInUse = trackerStats.mapPointsInUse;
            this._stats.mode = trackerStats.mode;
            this._stats.sceneDistance = trackerStats.sceneDistance;
            this._stats.gyroStatus = trackerStats.gyroStatus;
            this._stats.confidence = this.tracker.confidence;
        }
        // Surfaces found
        if (this.surfaceCount) {
            this._stats.surfaceCount = this.surfaceCount();
        }
    }
    /**
     * Start automatic updates.
     */
    startAutoUpdate() {
        if (this.updateTimer !== null)
            return;
        this.updateTimer = window.setInterval(() => {
            this.updateDisplay();
        }, this.config.updateInterval);
    }
    /**
     * Stop automatic updates.
     */
    stopAutoUpdate() {
        if (this.updateTimer !== null) {
            clearInterval(this.updateTimer);
            this.updateTimer = null;
        }
    }
    /**
     * Update the display immediately.
     */
    updateDisplay() {
        if (!this._element)
            return;
        const content = this.buildDisplayContent();
        this._element.innerHTML = content;
    }
    /**
     * Show the overlay.
     */
    show() {
        if (this._element) {
            this._element.style.display = 'block';
        }
    }
    /**
     * Hide the overlay.
     */
    hide() {
        if (this._element) {
            this._element.style.display = 'none';
        }
    }
    /**
     * Toggle overlay visibility.
     */
    toggle() {
        if (this._element) {
            this._element.style.display =
                this._element.style.display === 'none' ? 'block' : 'none';
        }
    }
    /**
     * Destroy the overlay and clean up.
     */
    destroy() {
        this.stopAutoUpdate();
        if (this._element && this._element.parentNode) {
            this._element.parentNode.removeChild(this._element);
        }
        this._element = null;
    }
    /**
     * Get stats as formatted string.
     */
    getStatsString() {
        const lines = [];
        if (this.config.showFPS) {
            lines.push(`FPS: ${this._stats.fps} (${this._stats.frameTime.toFixed(1)}ms)`);
        }
        if (this.config.showStats) {
            lines.push(`Points: ${this._stats.trackedPoints}`);
            lines.push(`Map: ${this._stats.mapPointsInUse} of ${this._stats.mapPointCount}`);
            lines.push(`Confidence: ${this._stats.confidence}`);
            lines.push(`Frame: ${this._stats.mode}`);
            lines.push(`Gyroscope: ${this._stats.gyroStatus}`);
            lines.push(`Scene distance: ${this._stats.sceneDistance.toFixed(2)}`);
        }
        if (this.config.showSurfaces) {
            lines.push(`Surfaces: ${this._stats.surfaceCount}`);
        }
        return lines.join('\n');
    }
    // Private methods
    createEmptyStats() {
        return {
            fps: 0,
            frameTime: 0,
            trackedPoints: 0,
            mapPointCount: 0,
            surfaceCount: 0,
            mapPointsInUse: 0,
            mode: 'first',
            sceneDistance: 0,
            confidence: 'lost',
            gyroStatus: 'none',
        };
    }
    createOverlayElement() {
        const div = document.createElement('div');
        div.id = 'quar-debug-overlay';
        // Position styles
        const positionStyles = this.getPositionStyles();
        div.style.cssText = `
      position: fixed;
      ${positionStyles}
      padding: 10px;
      background: rgba(0, 0, 0, ${this.config.opacity});
      color: #00ff00;
      font-family: monospace;
      font-size: 12px;
      line-height: 1.4;
      z-index: 10000;
      pointer-events: none;
      border-radius: 4px;
      min-width: 150px;
    `;
        return div;
    }
    getPositionStyles() {
        switch (this.config.position) {
            case 'top-left':
                return 'top: 10px; left: 10px;';
            case 'top-right':
                return 'top: 10px; right: 10px;';
            case 'bottom-left':
                return 'bottom: 10px; left: 10px;';
            case 'bottom-right':
                return 'bottom: 10px; right: 10px;';
            default:
                return 'top: 10px; left: 10px;';
        }
    }
    buildDisplayContent() {
        const lines = [];
        if (this.config.showFPS) {
            const fpsColor = this._stats.fps >= 50 ? '#00ff00' : this._stats.fps >= 30 ? '#ffff00' : '#ff0000';
            lines.push(`<span style="color: ${fpsColor}">FPS: ${this._stats.fps}</span> <span style="color: #888">(${this._stats.frameTime.toFixed(1)}ms)</span>`);
        }
        if (this.config.showStats) {
            const confColor = this.getConfidenceColor();
            lines.push(`<span style="color: #888">Points:</span> ${this._stats.trackedPoints}`);
            lines.push(`<span style="color: #888">Map:</span> ${this._stats.mapPointsInUse} <span style="color: #888">of ${this._stats.mapPointCount}</span>`);
            lines.push(`<span style="color: #888">Confidence:</span> <span style="color: ${confColor}">${this._stats.confidence}</span>`);
            lines.push(`<span style="color: #888">Frame:</span> ${this._stats.mode}`);
            const gyroColor = this._stats.gyroStatus === 'used' ? '#00ff00' : this._stats.gyroStatus === 'rejected' ? '#ff0000' : '#ffff00';
            lines.push(`<span style="color: #888">Gyroscope:</span> <span style="color: ${gyroColor}">${this._stats.gyroStatus}</span>`);
            lines.push(`<span style="color: #888">Scene distance:</span> ${this._stats.sceneDistance.toFixed(2)}`);
        }
        if (this.config.showSurfaces) {
            lines.push(`<span style="color: #888">Surfaces:</span> ${this._stats.surfaceCount}`);
        }
        return lines.join('<br>');
    }
    getConfidenceColor() {
        switch (this._stats.confidence) {
            case 'high':
                return '#00ff00';
            case 'medium':
                return '#ffff00';
            case 'low':
                return '#ff8800';
            case 'lost':
                return '#ff0000';
            default:
                return '#888888';
        }
    }
}
/**
 * Simple FPS counter.
 */
class FPSCounter {
    constructor() {
        this.frameCount = 0;
        this.lastTime = 0;
        this._fps = 0;
    }
    /**
     * Get current FPS.
     */
    get fps() {
        return this._fps;
    }
    /**
     * Call this every frame.
     */
    tick() {
        const now = performance.now();
        this.frameCount++;
        if (now - this.lastTime >= 1000) {
            this._fps = this.frameCount;
            this.frameCount = 0;
            this.lastTime = now;
        }
    }
    /**
     * Reset the counter.
     */
    reset() {
        this.frameCount = 0;
        this.lastTime = performance.now();
        this._fps = 0;
    }
}
/**
 * Frame time tracker with averaging.
 */
class FrameTimeTracker {
    constructor(maxSamples = 60) {
        this.times = [];
        this.lastTime = 0;
        this.maxSamples = maxSamples;
    }
    /**
     * Get average frame time in ms.
     */
    get average() {
        if (this.times.length === 0)
            return 0;
        return this.times.reduce((a, b) => a + b, 0) / this.times.length;
    }
    /**
     * Get min frame time.
     */
    get min() {
        return this.times.length > 0 ? Math.min(...this.times) : 0;
    }
    /**
     * Get max frame time.
     */
    get max() {
        return this.times.length > 0 ? Math.max(...this.times) : 0;
    }
    /**
     * Call this every frame.
     */
    tick() {
        const now = performance.now();
        if (this.lastTime > 0) {
            this.times.push(now - this.lastTime);
            if (this.times.length > this.maxSamples) {
                this.times.shift();
            }
        }
        this.lastTime = now;
    }
    /**
     * Reset the tracker.
     */
    reset() {
        this.times = [];
        this.lastTime = 0;
    }
}

/**
 * Lighting Estimator - WASM Wrapper
 *
 * Provides JavaScript interface to the Rust lighting estimation module.
 * Analyzes camera frames to estimate scene lighting conditions.
 */
/** Default lighting estimate when WASM is not available */
const DEFAULT_ESTIMATE = {
    ambient_intensity: 0.5,
    ambient_color: [1.0, 1.0, 1.0],
    directional_intensity: 0.0,
    directional_direction: [0.0, -1, 0.0],
    color_temperature: 6500.0,
    confidence: 0.0,
};
/**
 * Lighting Estimator class.
 *
 * Wraps the WASM lighting estimation module and provides a convenient
 * JavaScript API for analyzing camera frames.
 *
 * @example
 * ```typescript
 * const estimator = new LightingEstimator({ smoothing: 0.7 });
 *
 * // In your render loop:
 * const estimate = estimator.analyzeFrame(imageData);
 * if (estimate.confidence > 0.5) {
 *   ambientLight.intensity = estimate.ambient_intensity;
 *   directionalLight.intensity = estimate.directional_intensity;
 * }
 * ```
 */
class LightingEstimator {
    constructor(config = {}) {
        this.handle = null;
        this.lastEstimate = { ...DEFAULT_ESTIMATE };
        this.wasmModule = null;
        this.config = {
            smoothing: config.smoothing ?? 0.8,
            analysisInterval: config.analysisInterval ?? 6,
        };
    }
    /**
     * Initialize the estimator with a WASM module.
     *
     * @param wasmModule - The loaded WASM module containing LightingEstimatorHandle
     */
    init(wasmModule) {
        this.wasmModule = wasmModule;
        try {
            // Create handle with configured smoothing
            const HandleClass = wasmModule.LightingEstimatorHandle;
            if (this.config.smoothing !== 0.8 && typeof HandleClass.with_smoothing === 'function') {
                this.handle = HandleClass.with_smoothing(this.config.smoothing);
            }
            else {
                this.handle = new HandleClass();
            }
            this.handle.set_analysis_interval(this.config.analysisInterval);
        }
        catch (error) {
            console.warn('[QUAR Lighting] WASM initialization failed:', error);
            this.handle = null;
        }
    }
    /**
     * Check if the estimator is ready (WASM loaded).
     */
    get isReady() {
        return this.handle !== null;
    }
    /**
     * Analyze a frame and return the lighting estimate.
     *
     * @param imageData - ImageData from canvas or video frame
     * @returns Lighting estimate for the frame
     */
    analyzeFrame(imageData) {
        if (!this.handle) {
            return this.lastEstimate;
        }
        try {
            const estimate = this.handle.analyze_frame(imageData.data, imageData.width, imageData.height);
            if (estimate) {
                this.lastEstimate = estimate;
            }
        }
        catch (error) {
            console.warn('[QUAR Lighting] Frame analysis error:', error);
        }
        return this.lastEstimate;
    }
    /**
     * Analyze raw RGBA data.
     *
     * @param rgba - RGBA pixel data as Uint8ClampedArray
     * @param width - Image width in pixels
     * @param height - Image height in pixels
     * @returns Lighting estimate for the frame
     */
    analyzeRgba(rgba, width, height) {
        if (!this.handle) {
            return this.lastEstimate;
        }
        try {
            const estimate = this.handle.analyze_frame(rgba, width, height);
            if (estimate) {
                this.lastEstimate = estimate;
            }
        }
        catch (error) {
            console.warn('[QUAR Lighting] Frame analysis error:', error);
        }
        return this.lastEstimate;
    }
    /**
     * Get the current estimate without processing a new frame.
     */
    getEstimate() {
        if (!this.handle) {
            return this.lastEstimate;
        }
        try {
            const estimate = this.handle.get_estimate();
            if (estimate) {
                this.lastEstimate = estimate;
            }
        }
        catch {
            // Use cached estimate
        }
        return this.lastEstimate;
    }
    /**
     * Reset the estimator state.
     */
    reset() {
        if (this.handle) {
            this.handle.reset();
        }
        this.lastEstimate = { ...DEFAULT_ESTIMATE };
    }
    /**
     * Get individual estimate properties (for convenience).
     */
    get ambientIntensity() {
        return this.lastEstimate.ambient_intensity;
    }
    get ambientColor() {
        return this.lastEstimate.ambient_color;
    }
    get directionalIntensity() {
        return this.lastEstimate.directional_intensity;
    }
    get directionalDirection() {
        return this.lastEstimate.directional_direction;
    }
    get colorTemperature() {
        return this.lastEstimate.color_temperature;
    }
    get confidence() {
        return this.lastEstimate.confidence;
    }
    /**
     * Set the analysis interval (frames between full analysis).
     */
    setAnalysisInterval(interval) {
        this.config.analysisInterval = Math.max(1, interval);
        if (this.handle) {
            this.handle.set_analysis_interval(this.config.analysisInterval);
        }
    }
    /**
     * Destroy the estimator and free resources.
     */
    destroy() {
        if (this.handle) {
            try {
                this.handle.free?.();
            }
            catch (_) {
                /* WASM may already be cleaned up */
            }
        }
        this.handle = null;
        this.wasmModule = null;
        this.lastEstimate = { ...DEFAULT_ESTIMATE };
    }
}
/**
 * Convert color temperature in Kelvin to RGB.
 *
 * Uses Tanner Helland's algorithm for approximation.
 *
 * @param kelvin - Color temperature in Kelvin (1000-40000)
 * @returns RGB color as [r, g, b] (0.0-1.0)
 */
function colorTemperatureToRgb(kelvin) {
    const temp = Math.max(10, Math.min(400, kelvin / 100));
    let r;
    let g;
    let b;
    // Red
    if (temp <= 66) {
        r = 255;
    }
    else {
        r = Math.max(0, Math.min(255, 329.698727446 * Math.pow(temp - 60, -0.1332047592)));
    }
    // Green
    if (temp <= 66) {
        g = Math.max(0, Math.min(255, 99.4708025861 * Math.log(temp) - 161.1195681661));
    }
    else {
        g = Math.max(0, Math.min(255, 288.1221695283 * Math.pow(temp - 60, -0.0755148492)));
    }
    // Blue
    if (temp >= 66) {
        b = 255;
    }
    else if (temp <= 19) {
        b = 0;
    }
    else {
        b = Math.max(0, Math.min(255, 138.5177312231 * Math.log(temp - 10) - 305.0447927307));
    }
    return [r / 255, g / 255, b / 255];
}
/**
 * Convert RGB color to a hex integer (useful for Three.js).
 *
 * @param rgb - RGB color as [r, g, b] (0.0-1.0)
 * @returns Hex color integer
 */
function rgbToHex(rgb) {
    const r = Math.round(rgb[0] * 255);
    const g = Math.round(rgb[1] * 255);
    const b = Math.round(rgb[2] * 255);
    return (r << 16) | (g << 8) | b;
}

/**
 * Lighting Manager - Three.js Integration
 *
 * Provides automatic lighting updates for Three.js scenes based on
 * real-time lighting estimation from camera frames.
 */
/**
 * Lighting Manager class.
 *
 * Manages real-time lighting updates for Three.js scenes based on
 * camera frame analysis.
 *
 * @example
 * ```typescript
 * import * as THREE from 'three';
 *
 * const manager = new LightingManager({
 *   createAmbientLight: (color, intensity) => new THREE.AmbientLight(color, intensity),
 *   createDirectionalLight: (color, intensity, dir) => {
 *     const light = new THREE.DirectionalLight(color, intensity);
 *     light.position.set(dir.x * 10, -dir.y * 10, -dir.z * 10);
 *     return light;
 *   },
 *   updateAmbientLight: (light, color, intensity) => {
 *     light.color.setHex(color);
 *     light.intensity = intensity;
 *   },
 *   updateDirectionalLight: (light, color, intensity, dir) => {
 *     light.color.setHex(color);
 *     light.intensity = intensity;
 *     light.position.set(dir.x * 10, -dir.y * 10, -dir.z * 10);
 *   },
 * });
 *
 * scene.add(manager.ambientLight!);
 * scene.add(manager.directionalLight!);
 *
 * // In render loop:
 * manager.update(imageData);
 * ```
 */
class LightingManager {
    constructor(callbacks, config = {}) {
        this._ambientLight = null;
        this._directionalLight = null;
        this.lastUpdateTime = 0;
        this.eventHandlers = new Map();
        this.lastConfidenceState = 'low';
        this.callbacks = callbacks;
        this.config = {
            enableEstimation: config.enableEstimation ?? true,
            updateFrequency: config.updateFrequency ?? 100,
            smoothing: config.smoothing ?? 0.8,
            autoCreateLights: config.autoCreateLights ?? true,
            minConfidence: config.minConfidence ?? 0.3,
            ambientIntensityScale: config.ambientIntensityScale ?? 0.5,
            directionalIntensityScale: config.directionalIntensityScale ?? 0.8,
        };
        this.estimator = new LightingEstimator({
            smoothing: this.config.smoothing,
        });
        if (this.config.autoCreateLights) {
            this.createLights();
        }
    }
    /**
     * Initialize with WASM module.
     */
    init(wasmModule) {
        this.estimator.init(wasmModule);
    }
    /**
     * Check if the manager is ready (WASM loaded).
     */
    get isReady() {
        return this.estimator.isReady;
    }
    /**
     * Get the ambient light object.
     */
    get ambientLight() {
        return this._ambientLight;
    }
    /**
     * Get the directional light object.
     */
    get directionalLight() {
        return this._directionalLight;
    }
    /**
     * Get the current lighting estimate.
     */
    getEstimate() {
        return this.estimator.getEstimate();
    }
    /**
     * Update lighting based on a new frame.
     *
     * @param imageData - ImageData from canvas or video frame
     * @returns The lighting estimate, or null if update was skipped
     */
    update(imageData) {
        if (!this.config.enableEstimation) {
            return null;
        }
        // Rate limiting
        const now = performance.now();
        if (now - this.lastUpdateTime < this.config.updateFrequency) {
            return null;
        }
        this.lastUpdateTime = now;
        // Analyze frame
        const estimate = this.estimator.analyzeFrame(imageData);
        // Check confidence threshold
        const newConfidenceState = estimate.confidence >= this.config.minConfidence ? 'high' : 'low';
        if (newConfidenceState !== this.lastConfidenceState) {
            this.lastConfidenceState = newConfidenceState;
            this.emit('confidenceChanged', estimate);
        }
        if (estimate.confidence < this.config.minConfidence) {
            return estimate;
        }
        // Update lights
        this.applyEstimate(estimate);
        // Emit event
        this.emit('lightingUpdated', estimate);
        return estimate;
    }
    /**
     * Manually apply a lighting estimate to the lights.
     */
    applyEstimate(estimate) {
        const ambientColor = rgbToHex(estimate.ambient_color);
        const ambientIntensity = estimate.ambient_intensity * this.config.ambientIntensityScale;
        if (this._ambientLight) {
            this.callbacks.updateAmbientLight(this._ambientLight, ambientColor, ambientIntensity);
        }
        // Derive directional light color from color temperature (not ambient color)
        const directionalColor = estimate.color_temperature > 0
            ? rgbToHex(colorTemperatureToRgb(estimate.color_temperature))
            : rgbToHex(estimate.ambient_color);
        const directionalIntensity = estimate.directional_intensity * this.config.directionalIntensityScale;
        const direction = {
            x: estimate.directional_direction[0],
            y: estimate.directional_direction[1],
            z: estimate.directional_direction[2],
        };
        if (this._directionalLight) {
            this.callbacks.updateDirectionalLight(this._directionalLight, directionalColor, directionalIntensity, direction);
        }
    }
    /**
     * Enable or disable lighting estimation.
     */
    setEnabled(enabled) {
        this.config.enableEstimation = enabled;
    }
    /**
     * Set the update frequency in milliseconds.
     */
    setUpdateFrequency(ms) {
        this.config.updateFrequency = Math.max(16, ms);
    }
    /**
     * Set the minimum confidence threshold.
     */
    setMinConfidence(confidence) {
        this.config.minConfidence = Math.max(0, Math.min(1, confidence));
    }
    /**
     * Subscribe to an event.
     *
     * @param event - Event type
     * @param handler - Event handler
     */
    on(event, handler) {
        if (!this.eventHandlers.has(event)) {
            this.eventHandlers.set(event, new Set());
        }
        this.eventHandlers.get(event).add(handler);
    }
    /**
     * Unsubscribe from an event.
     *
     * @param event - Event type
     * @param handler - Event handler
     */
    off(event, handler) {
        this.eventHandlers.get(event)?.delete(handler);
    }
    /**
     * Reset the lighting manager state.
     */
    reset() {
        this.estimator.reset();
        this.lastUpdateTime = 0;
        this.lastConfidenceState = 'low';
        // Reset lights to defaults
        if (this._ambientLight) {
            this.callbacks.updateAmbientLight(this._ambientLight, 0xffffff, 0.25);
        }
        if (this._directionalLight) {
            this.callbacks.updateDirectionalLight(this._directionalLight, 0xffffff, 0.4, {
                x: 0,
                y: -1,
                z: 0,
            });
        }
    }
    /**
     * Destroy the manager and free resources.
     */
    destroy() {
        this.estimator.destroy();
        this._ambientLight = null;
        this._directionalLight = null;
        this.eventHandlers.clear();
    }
    /**
     * Create lights using the callbacks.
     */
    createLights() {
        this._ambientLight = this.callbacks.createAmbientLight(0xffffff, 0.25);
        this._directionalLight = this.callbacks.createDirectionalLight(0xffffff, 0.4, {
            x: 0,
            y: -1,
            z: 0,
        });
    }
    /**
     * Emit an event to all handlers.
     */
    emit(event, estimate) {
        const handlers = this.eventHandlers.get(event);
        if (handlers) {
            for (const handler of handlers) {
                try {
                    handler(estimate);
                }
                catch (error) {
                    console.warn(`[QUAR Lighting] Error in ${event} handler:`, error);
                }
            }
        }
    }
}
/**
 * Create a default Three.js lighting callbacks object.
 *
 * This is a convenience function for common Three.js usage.
 * Requires Three.js to be available in the environment.
 *
 * @param THREE - The Three.js module
 * @returns Lighting callbacks object
 */
function createThreeLightingCallbacks(THREE) {
    return {
        createAmbientLight: (color, intensity) => {
            return new THREE.AmbientLight(color, intensity);
        },
        createDirectionalLight: (color, intensity, direction) => {
            const light = new THREE.DirectionalLight(color, intensity);
            // The direction points at the bright side of the picture, X right and Y
            // down: up is the other way for the light. (It stays on the viewer's
            // side, in the camera's own axes.)
            if (light.position) {
                light.position.x = direction.x * 10;
                light.position.y = -direction.y * 10;
                light.position.z = -direction.z * 10;
            }
            return light;
        },
        updateAmbientLight: (light, color, intensity) => {
            if (light.color) {
                light.color.setHex(color);
            }
            if (light.intensity !== undefined) {
                light.intensity = intensity;
            }
        },
        updateDirectionalLight: (light, color, intensity, direction) => {
            if (light.color) {
                light.color.setHex(color);
            }
            if (light.intensity !== undefined) {
                light.intensity = intensity;
            }
            if (light.position) {
                light.position.x = direction.x * 10;
                light.position.y = -direction.y * 10;
                light.position.z = -direction.z * 10;
            }
        },
    };
}

/**
 * Utilities Module for QUAR SDK
 *
 * Provides common utilities and helpers:
 * - Coordinate system conversions
 * - Matrix and vector operations
 * - Quaternion math
 */

var index = /*#__PURE__*/Object.freeze({
    __proto__: null,
    FORWARD_VEC3: FORWARD_VEC3,
    IDENTITY_QUATERNION: IDENTITY_QUATERNION,
    RIGHT_VEC3: RIGHT_VEC3,
    UP_VEC3: UP_VEC3,
    ZERO_VEC3: ZERO_VEC3,
    add: add$2,
    axisAngleToQuaternion: axisAngleToQuaternion,
    coverFieldOfViewY: coverFieldOfViewY,
    cross: cross$1,
    cvToThreePosition: cvToThreePosition,
    cvToThreeQuaternion: cvToThreeQuaternion,
    deviceToCameraAccel: deviceToCameraAccel,
    deviceToCameraGyro: deviceToCameraGyro,
    dot: dot$1,
    eulerToQuaternion: eulerToQuaternion,
    invertMat4: invertMat4,
    invertQuaternion: invertQuaternion,
    length: length$1,
    lerp: lerp,
    multiplyMat4: multiplyMat4,
    multiplyQuaternion: multiplyQuaternion,
    ndcToScreen: ndcToScreen,
    normalize: normalize,
    poseToMat4: poseToMat4,
    quaternionToMat4: quaternionToMat4,
    scale: scale$1,
    screenToNDC: screenToNDC,
    slerp: slerp,
    subtract: subtract$1,
    threeToCvPosition: threeToCvPosition,
    threeToCvQuaternion: threeToCvQuaternion,
    transformDirection: transformDirection,
    transformPoint: transformPoint
});

/**
 * Keeping how the engine reads a device's gyroscope from one visit to the
 * next.
 *
 * Browsers disagree about which axis each of the three rotation rates
 * belongs to, and devices about how late a camera frame is stamped, so the
 * engine works both out from the picture. That takes the first second or so
 * of a session, and it is a fact about the device, not about the session:
 * what was found once can be handed to the next tracker
 * (`Tracker6DoFOptions.gyroReading`), which then has the gyroscope from its
 * first frame. The reading stays on trial there, so a stale one does no
 * lasting harm.
 */
/** Where the reading is kept in `localStorage`. */
const GYRO_READING_KEY = 'quar-gyro-reading';
/**
 * The reading kept on this device, or null if there is none (or no storage,
 * or nothing sensible in it).
 */
function loadGyroReading() {
    try {
        const text = globalThis.localStorage?.getItem(GYRO_READING_KEY);
        if (!text)
            return null;
        const stored = JSON.parse(text);
        if (typeof stored !== 'object' || stored === null)
            return null;
        const { order, delay } = stored;
        if ((order === 'standard' || order === 'webkit') && typeof delay === 'number' && delay >= -20 && delay <= 150) {
            return { axisOrder: order, delayMs: delay };
        }
    }
    catch {
        // No storage here, or it is not ours to read: the engine works it out.
    }
    return null;
}
/**
 * Keep a reading for the next visit.
 * @returns whether it could be kept
 */
function saveGyroReading(reading) {
    try {
        const storage = globalThis.localStorage;
        if (!storage || !Number.isFinite(reading.delayMs))
            return false;
        storage.setItem(GYRO_READING_KEY, JSON.stringify({ order: reading.axisOrder, delay: Math.round(reading.delayMs * 10) / 10 }));
        return true;
    }
    catch {
        return false;
    }
}
/** Forget the reading kept on this device (the engine has dropped it). */
function forgetGyroReading() {
    try {
        globalThis.localStorage?.removeItem(GYRO_READING_KEY);
    }
    catch {
        // Nothing was kept.
    }
}

/**
 * QUAR SDK: AR on the web, written once.
 *
 * `ARSession` runs on the QUAR engine (this project's Rust core, given the
 * camera and the motion sensors: an iPhone, and anywhere the browser has no
 * AR of its own) or on the browser's own AR (WebXR: Chrome and Samsung
 * Internet on Android phones with Google's ARCore), and reports one world,
 * the same surfaces, hit tests and anchors on both. Below it are the
 * engine's own wrappers: the tracker, the motion sensors, light estimation
 * and the worker.
 * @packageDocumentation
 */
// The AR session, and the engine's path it is built from
/**
 * What this browser offers the engine: the camera, the motion sensors,
 * WebAssembly, workers and shared memory. Whether the browser has AR of its
 * own is a question for `ARSession.supportsWebXR()`, which has to ask the
 * browser and so answers later.
 */
function checkCompatibility() {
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

export { AFRAME_COMPONENTS, ARSession, ARSessionError, AdaptiveQuality, BUFFER_CONTROL_EMPTY, BUFFER_CONTROL_FILLED, BUFFER_CONTROL_OFFSET, BUFFER_CONTROL_PROCESSING, BUFFER_CONTROL_WRITING, BUFFER_DATA_OFFSET, CHECK_LEAST_OPENING, CHECK_LEAST_SIGHTINGS, CHECK_MOST_SIGHTINGS, COACHING_GONE_AFTER_MS, COACHING_SETTLE_MS, COACHING_SHOWN_AT_LEAST_MS, COACHING_WORDS, CalibrationState, CameraBackdrop, Coaching, ComplementaryFilter, index as CoordinateUtils, DEFAULT_FIELD_OF_VIEW, DEFAULT_WORKER_CONFIG, DebugOverlay, DistanceCheck, EngineAnchors, FIELD_OF_VIEW_KEY, FOLLOW_AFTER_DEG, FPSCounter, FRAME_RATE_SMOOTHING_MS, FrameGrabber, FrameRate, FrameTimeTracker, FrameTimer, GESTURE_QUIET_MS, GRAB_MARGIN_DEG, GRAB_MARGIN_PX, GYRO_READING_KEY, Gestures, HEADSET_COACHING_WORDS, IMUFilter, IMUManager, IMURingBuffer, IMUState, KEPT_KEY_PREFIX, Levelling, LightingEstimator, LightingManager, LowPassFilter, MOST_KEPT, PANEL_PX_PER_M, PANEL_WIDTH, PHOTO_LONGEST, PICTURE_WAY_PROBE_EVERY, PINCH_DEAD, PerformanceDashboard, PermissionState, PictureWay, PointerRay, QualityLevel, ROOM_EMPTY_AFTER_MS, ROOM_OCCLUDER_ORDER, RingBuffer, RoomOccluder, SIZE_CATCH, SIZE_LEAST, SIZE_MOST, SettledAdvice, SharedFrameBuffer, SurfaceOutlines, TAP_MS, TAP_PX, TOO_FAST_DEG_PER_FRAME, TOO_FAST_DEG_PER_S, TURN_HELD_MS, TWIST_DEAD_DEG, TargetAnchor, Tracker6DoF, TrackerWorker, TransferableFrameBuffer, TurnMeter, VIDEO_FRAME_RATE, VIDEO_LONGEST, VIDEO_TYPES, Vector3Filter, WAY_UP_KEY, WorkerBridge, WorkerErrorCode, XRPanel, activate, add, adviceFor, aframeSession, backdropFromAddress, between$1 as between, calculateBufferSize, cameraErrorMessage, cameraFieldOfView, canRecord, checkCompatibility, choose, coachingState, colorTemperatureToRgb, coverRect, createThreeLightingCallbacks, createTracker6DoF, currentMotionWatcher, cut, diagonalsMeet, engineFocal, eventTaken, flipYZ, flipYZQuat, forgetGyroReading, frameTime, getQualitySettings, gyroLabel, gyroReadingGiven, intrinsicsFrom, isDeviceMotionSupported, isSharedArrayBufferAvailable, isTap, isThePages, isWorkerAvailable, isWorkerPipelineAvailable, landingInWorld, layOut, lineOfSight, loadGyroReading, magnitude, measure, measureAsync, nameOf, newTracker, noteGyroReading, onVideoFrame, onVideoResize, orientationReading, outsideOutline, pictureSizeFor, preferenceFromAddress, processingSize, readPanel, registerAFrame, rememberedGyroReading, requestSensorAccess, requiresPermission, rgbToHex, rotationReading, sameTarget, saveGyroReading, scale, screenAngle, seenAt, seenCode, serveTracker, setCameraFieldOfView, shareAlong, shiftBetween, shiftFromTurn, shown, signatureOf, sizedShare, slideEnd, slideTo, slowDownAdvice, startCamera, stopCamera, subtract, surfacesInWorld, takeEvent, targetAt, threadFromAddress, tooFastFor, trackFrame, trackerPoseToPose3D, turnBetween, turnedOver, unfeedTracker, videoTypeFor, vrInsteadOfAR, vrSupported, wallAxes, watchMotion, watchOrientation, webKitAgent, webxrSupported, whereLinesMeet, wordsOf, wrap, zeroBias, zeroVector3 };
