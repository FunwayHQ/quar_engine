// Built from sdk/src/modules/hands by `npm run build:site` (in sdk/). Do not edit by hand.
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
        return this.values.length ? this.values.reduce((sum, v) => sum + v, 0) / this.values.length : 0;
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

/**
 * Where a hand found by MediaPipe lies in front of the camera, and in the
 * session's world.
 *
 * MediaPipe gives each hand's 21 points twice: where it saw them in the
 * picture, and in metres about the hand's middle, in the camera's axes (x
 * to the right of the picture, y down it, z away from the camera). The
 * second set is made the size of an average hand (`HAND_SIZE`: the model's
 * own sizes change with the view), then moved, not turned, until it falls
 * where the first was seen, through the camera's lens: that says how far
 * off the hand is. Each point is then put on its own line of sight at the
 * depth found for it, so that what is drawn on a hand lies exactly over the
 * picture, at the distance of an average hand.
 */
/** How many points MediaPipe gives a hand. */
const HAND_POINTS = 21;
/**
 * MediaPipe's 21 points of a hand, in its order: the wrist, then each
 * finger from where it joins the hand to its tip (the thumb from its base,
 * by the wrist).
 */
const HAND_JOINT_NAMES = [
    'wrist',
    'thumbBase',
    'thumbKnuckle',
    'thumbJoint',
    'thumbTip',
    'indexKnuckle',
    'indexMiddle',
    'indexEnd',
    'indexTip',
    'middleKnuckle',
    'middleMiddle',
    'middleEnd',
    'middleTip',
    'ringKnuckle',
    'ringMiddle',
    'ringEnd',
    'ringTip',
    'littleKnuckle',
    'littleMiddle',
    'littleEnd',
    'littleTip',
];
/** The fingertips: thumb, index, middle, ring and little finger. */
const FINGERTIPS = [4, 8, 12, 16, 20];
/** Where the palm is: the wrist and the four knuckles. */
const PALM$1 = [0, 5, 9, 13, 17];
/**
 * How large a hand is taken to be: the four bones of its palm, from the
 * wrist to each knuckle, this long on average, in metres. It is the size
 * MediaPipe's model gives a hand it sees well (9.6 to 10.3 cm on a drawn
 * hand held palm on, turned, tilted and further off, 2026-12-15). Seen from
 * the back, the same drawn hand came out half that size, which put it at
 * half its distance: a hand does not change size, so its points are made
 * this size before they are placed.
 */
const HAND_SIZE = 0.098;
/** How large the hand of these points is: the average length of the four bones of its palm, from the wrist to each knuckle. */
function handSize(points) {
    if (points.length < 18)
        return 0;
    const wrist = points[0];
    let sum = 0;
    for (const knuckle of [5, 9, 13, 17]) {
        const k = points[knuckle];
        sum += Math.hypot(k.x - wrist.x, k.y - wrist.y, k.z - wrist.z);
    }
    return sum / 4;
}
/**
 * The hand's points in front of the camera, from where the model saw them
 * (`landmarks`, 0 to 1 across and down the picture) and how they lie about
 * the hand's middle (`world`, metres, made `HAND_SIZE` first). Null where
 * the hand would be behind the camera or the points say nothing (too few of
 * them, or all in one place).
 */
function handInCamera(landmarks, world, lens) {
    const count = Math.min(landmarks.length, world.length, HAND_POINTS);
    if (count < 4)
        return null;
    const size = count === HAND_POINTS ? handSize(world) : 0;
    const grow = size > 1e-4 ? HAND_SIZE / size : 1;
    // Each point's line of sight: x and y over z.
    const rays = new Float64Array(count * 2);
    for (let i = 0; i < count; i += 1) {
        rays[i * 2] = (landmarks[i].x * lens.width - lens.cx) / lens.fx;
        rays[i * 2 + 1] = (landmarks[i].y * lens.height - lens.cy) / lens.fy;
    }
    // Move the hand by t so that each point lies on its line of sight:
    // (W + t).x = rx (W + t).z and the same for y, by least squares in t.
    let a00 = 0;
    let a02 = 0;
    let a11 = 0;
    let a12 = 0;
    let a22 = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < count; i += 1) {
        const rx = rays[i * 2];
        const ry = rays[i * 2 + 1];
        const x = world[i].x * grow;
        const y = world[i].y * grow;
        const z = world[i].z * grow;
        // Rows [1, 0, -rx] t = rx z - x and [0, 1, -ry] t = ry z - y.
        const ex = rx * z - x;
        const ey = ry * z - y;
        a00 += 1;
        a02 -= rx;
        a11 += 1;
        a12 -= ry;
        a22 += rx * rx + ry * ry;
        b0 += ex;
        b1 += ey;
        b2 -= rx * ex + ry * ey;
    }
    const t = solveSymmetric3(a00, 0, a02, a11, a12, a22, b0, b1, b2);
    if (!t || !(t[2] > 0.01))
        return null;
    const points = new Float64Array(count * 3);
    let misfit = 0;
    for (let i = 0; i < count; i += 1) {
        const rx = rays[i * 2];
        const ry = rays[i * 2 + 1];
        const w = world[i];
        const z = Math.max(0.01, w.z * grow + t[2]);
        // Where the moved point falls, against where it was seen.
        misfit += Math.hypot(lens.fx * ((w.x * grow + t[0]) / z - rx), lens.fy * ((w.y * grow + t[1]) / z - ry));
        points[i * 3] = rx * z;
        points[i * 3 + 1] = ry * z;
        points[i * 3 + 2] = z;
    }
    return { points, depth: t[2], misfit: misfit / count };
}
/** The solution of a symmetric 3x3 system given by its upper triangle, or null where it has none. */
function solveSymmetric3(a00, a01, a02, a11, a12, a22, b0, b1, b2) {
    const c00 = a11 * a22 - a12 * a12;
    const c01 = a02 * a12 - a01 * a22;
    const c02 = a01 * a12 - a02 * a11;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (!(Math.abs(det) > 1e-12))
        return null;
    const c11 = a00 * a22 - a02 * a02;
    const c12 = a01 * a02 - a00 * a12;
    const c22 = a00 * a11 - a01 * a01;
    return [
        (c00 * b0 + c01 * b1 + c02 * b2) / det,
        (c01 * b0 + c11 * b1 + c12 * b2) / det,
        (c02 * b0 + c12 * b1 + c22 * b2) / det,
    ];
}
/** `q` (x, y, z, w) turning `v`. */
function turn(q, v) {
    const [x, y, z, w] = q;
    const [vx, vy, vz] = v;
    // t = 2 q.xyz x v; v' = v + w t + q.xyz x t
    const tx = 2 * (y * vz - z * vy);
    const ty = 2 * (z * vx - x * vz);
    const tz = 2 * (x * vy - y * vx);
    return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}
/**
 * The hand's points in the session's world, from where they lie in front of
 * the camera (its own axes, as `handInCamera` gives them) and where the
 * camera was (`frame.position`, `frame.rotation`: from a Three.js camera's
 * axes, X right, Y up, looking along -Z, to the world's).
 */
function handInWorld(inCamera, frame, into = new Float32Array(inCamera.length)) {
    const [px, py, pz] = frame.position;
    for (let i = 0; i < inCamera.length; i += 3) {
        // From the camera's own axes (y down, z ahead) to a Three.js camera's (y up, z back).
        const [x, y, z] = turn(frame.rotation, [inCamera[i], -inCamera[i + 1], -inCamera[i + 2]]);
        into[i] = x + px;
        into[i + 1] = y + py;
        into[i + 2] = z + pz;
    }
    return into;
}
/**
 * The hand's own axes, as a quaternion [x, y, z, w] from them to the
 * world's: y along the hand, from the wrist to the middle finger's knuckle;
 * z out of the palm; x across, y times z (towards the thumb on a right hand,
 * the little finger on a left one). Null where the points do not say (a hand
 * seen edge on, its knuckles in one line with the wrist).
 */
function handAxes(points, side) {
    const at = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    const wrist = at(0);
    const index = sub(at(5), wrist);
    const little = sub(at(17), wrist);
    const along = unit(sub(at(9), wrist));
    // The palm's side: on a right hand the turn from the index finger's
    // knuckle to the little finger's, about the wrist, is out of the palm.
    let out = cross(index, little);
    if (side === 'left')
        out = [-out[0], -out[1], -out[2]];
    if (!along)
        return null;
    // Out of the palm, square to the hand's length.
    const square = unit(sub(out, scale(along, dot(out, along))));
    if (!square)
        return null;
    const across = cross(along, square);
    return quaternionFromAxes(across, along, square);
}
/** Where the palm's middle is: the middle of the wrist and the four knuckles. */
function palmMiddle(points) {
    const middle = [0, 0, 0];
    for (const i of PALM$1) {
        middle[0] += points[i * 3] / PALM$1.length;
        middle[1] += points[i * 3 + 1] / PALM$1.length;
        middle[2] += points[i * 3 + 2] / PALM$1.length;
    }
    return middle;
}
/** How long the hand is from the wrist to the middle finger's knuckle (the palm's length), in the points' units. */
function palmLength(points) {
    return Math.hypot(points[27] - points[0], points[28] - points[1], points[29] - points[2]);
}
function sub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function scale(a, s) {
    return [a[0] * s, a[1] * s, a[2] * s];
}
function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function unit(a) {
    const length = Math.hypot(a[0], a[1], a[2]);
    return length > 1e-9 ? [a[0] / length, a[1] / length, a[2] / length] : null;
}
/** The quaternion [x, y, z, w] of the rotation whose columns are `x`, `y` and `z`. */
function quaternionFromAxes(x, y, z) {
    const [r00, r10, r20] = x;
    const [r01, r11, r21] = y;
    const [r02, r12, r22] = z;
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

/**
 * Google's MediaPipe hand landmarker, loaded from wherever the page hosts
 * it (see `../mediapipe.ts`).
 */
/** MediaPipe's hand landmarker, made from the page's copy of MediaPipe. */
const loadHandLandmarker = async (options) => {
    const vision = await mediaPipeModule(fromThePage(options.files.bundle));
    const files = fileset(options.files, options.wasm);
    try {
        const landmarker = await vision.HandLandmarker.createFromOptions({ wasmLoaderPath: files.wasmLoaderPath, wasmBinaryPath: files.wasmBinaryPath }, {
            // A copy each time: the bytes are needed again if the graphics chip fails and the processor is tried.
            baseOptions: { modelAssetBuffer: options.model.slice(), delegate: options.delegate === 'gpu' ? 'GPU' : 'CPU' },
            runningMode: 'VIDEO',
            numHands: options.hands,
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
 * Hands, found by Google's MediaPipe in the camera's picture of a session
 * (the AR session's back camera, or the face session's front camera), and
 * placed in that session's world.
 *
 * The hands ride on the session: every frame drawn in which a new camera
 * frame came, the model looks at it (on the page, before the scene is
 * drawn), and each hand's 21 points are put on their lines of sight at the
 * distance an average hand would be (see `geometry.ts`). What is drawn on a
 * hand therefore lies over the picture of it; its distance and size are
 * those of an average hand.
 *
 * @example
 * ```ts
 * const hands = await Hands.create({ session, mediapipe, model });
 * hands.attach(watch, { hand: 'left', at: 'wrist' });
 * hands.onFrame(({ hands: found }) => {
 *   for (const hand of found) if (hand.pinch < 0.02) sparkle(hand.joints);
 * });
 * ```
 */
/** The most hands followed. */
const MOST_HANDS = 2;
/** Hands are let go when no camera frame has come for this long (the session ended, or the camera stalled). */
const STALE_MS = 500;
/** A hand found again is one whose palm is within this share of the picture of where a hand was a look ago. */
const SAME_HAND = 0.2;
/** The four fingers: knuckle, middle, end and tip. */
const FINGERS = [
    [5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
    [17, 18, 19, 20],
];
/** Straightness of a finger (from knuckle to tip, over the length of its bones) taken as curled, and as stretched out. */
const CURLED = 0.5;
const STRETCHED = 0.92;
const IDENTITY = [0, 0, 0, 1];
/**
 * A speed-adaptive low-pass for the points ("1 euro", Casiez and others,
 * 2012), each point's cutoff raised by how fast it moves.
 */
class PointFilter {
    constructor(leastCutoff, beta) {
        this.leastCutoff = leastCutoff;
        this.beta = beta;
        this.values = null;
        this.speeds = null;
        this.time = 0;
    }
    filter(points, timeMs) {
        if (!this.values || !this.speeds || this.values.length !== points.length) {
            this.values = points.slice();
            this.speeds = new Float64Array(points.length / 3);
            this.time = timeMs;
            return this.values.slice();
        }
        const dt = Math.max(0.001, (timeMs - this.time) / 1000);
        this.time = timeMs;
        const values = this.values;
        const speeds = this.speeds;
        const speedShare = share(dt, 1);
        for (let j = 0; j < speeds.length; j += 1) {
            const i = j * 3;
            const speed = Math.hypot(points[i] - values[i], points[i + 1] - values[i + 1], points[i + 2] - values[i + 2]) / dt;
            speeds[j] += speedShare * (speed - speeds[j]);
            const a = share(dt, this.leastCutoff + this.beta * speeds[j]);
            for (let k = i; k < i + 3; k += 1)
                values[k] += a * (points[k] - values[k]);
        }
        return values.slice();
    }
}
/** How much of a new value a low-pass with this cutoff (Hz) takes after `dt` seconds. */
function share(dt, cutoff) {
    return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
}
class Hands {
    /**
     * Set the hands up on a session, before the tap that starts it: MediaPipe's
     * runtime and the hand model begin to load at once (19 MB the first time,
     * about 11 MB over the wire where the server compresses the WebAssembly;
     * the runtime is shared with the face module). The hands are looked for
     * whenever the session runs, once the model is ready.
     */
    static async create(options) {
        const hands = new Hands(options);
        // A failure is told through `loading`, `onError` and `error`.
        hands.prepare().catch(() => undefined);
        return hands;
    }
    constructor(options) {
        /** The session the last camera frame came from: hands are not followed from one camera to another. */
        this.lastSession = null;
        this.landmarker = null;
        this.coming = null;
        this.failure = null;
        /** While the processor is being tried after the graphics chip failed. */
        this.switching = false;
        this.closed = false;
        this.followed = [];
        this.found = [];
        this.nextId = 1;
        this.lastLook = -Infinity;
        /** When the last camera frame came (page time), to let go of hands when frames stop. */
        this.lastCameraFrame = -Infinity;
        this.looks = new LastSecond();
        this.attached = new Map();
        this.frames = new Callbacks();
        this.errors = new Callbacks();
        const { mediapipe, model } = options;
        const sessions = Array.isArray(options.session) ? options.session : [options.session];
        if (!sessions.length || sessions.some((session) => !session || typeof session.cameraFrame !== 'function' || typeof session.onFrame !== 'function')) {
            throw new ARSessionError('Hands need a session to look in: the AR session (the back camera) or a face session (the front camera).');
        }
        if (!mediapipe || !model)
            throw new ARSessionError('Hands need where MediaPipe (mediapipe) and the hand model (model) are hosted.');
        this.sessions = sessions;
        this.most = Math.max(1, Math.min(MOST_HANDS, Math.round(options.hands ?? MOST_HANDS)));
        this.smoothing = Math.max(0, Math.min(1, options.smoothing ?? 0.5));
        this.factory = options.landmarker ?? loadHandLandmarker;
        this.load = new ModelLoad({
            name: 'hand',
            files: mediapipe,
            model,
            modelSize: options.modelSize,
            delegate: options.delegate ?? 'auto',
            make: (bytes, delegate) => this.factory({ files: mediapipe, model: bytes.model, wasm: bytes.wasm, delegate, hands: this.most }),
        });
        this.stopFrames = sessions.map((session) => session.onFrame(() => this.frame(session)));
    }
    /** Load MediaPipe and the model (begun by `create`). Rejects with a message for people. */
    prepare() {
        if (!this.coming) {
            this.coming = this.load.load();
            this.coming.then((landmarker) => {
                if (this.closed) {
                    landmarker.close();
                    return;
                }
                this.landmarker = landmarker;
                this.load.settle('ready');
            }, (err) => {
                this.failure = err;
                this.load.settle('failed');
                this.tell(err);
            });
        }
        return this.coming.then(() => undefined);
    }
    /** Whether the model is ready, so that hands are looked for whenever the session runs. */
    get ready() {
        return this.landmarker !== null;
    }
    /** Why the hands cannot be looked for (a message for people, `ARSessionError`), or null. */
    get error() {
        return this.failure;
    }
    /** How far MediaPipe's runtime and the hand model have come (see `FaceSession.loading`). */
    get loading() {
        return this.load.loading;
    }
    /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
    onLoading(callback) {
        return this.load.onLoading(callback);
    }
    /** The hands found in the last look, the one followed longest first. */
    get hands() {
        return this.found;
    }
    /** A hand: the left, the right (the likelier one, where the model says two are), or the one followed longest ('any', unless given). */
    hand(which = 'any') {
        if (which === 'any')
            return this.found[0] ?? null;
        let best = null;
        for (const hand of this.found)
            if (hand.side === which && (!best || hand.sideScore > best.sideScore))
                best = hand;
        return best;
    }
    /** What the hands report about themselves, for a readout. */
    get details() {
        const now = performance.now();
        return {
            delegate: this.landmarker?.delegate ?? null,
            modelMs: this.looks.average(),
            looksPerSecond: this.looks.rate(now),
            found: this.found.length,
        };
    }
    /**
     * Keep `object` on a hand: on its wrist, the middle of its palm or one of
     * its points, turned as the hand is (y along the hand towards the fingers,
     * z out of the palm), in every frame. It is shown while that hand is found
     * and hidden otherwise. It must be a child of the scene itself; its
     * children are in the hand's own axes, in metres.
     */
    attach(object, { hand = 'any', at = 'palm' } = {}) {
        if (hand !== 'any' && hand !== 'left' && hand !== 'right')
            throw new ARSessionError(`A hand is 'left', 'right' or 'any', not '${String(hand)}'.`);
        let place;
        if (at === 'wrist' || at === 'palm')
            place = at;
        else if (typeof at === 'number') {
            if (!(Number.isInteger(at) && at >= 0 && at < HAND_POINTS))
                throw new ARSessionError(`A hand has points 0 to ${HAND_POINTS - 1}, not ${at}.`);
            place = at;
        }
        else {
            place = HAND_JOINT_NAMES.indexOf(at);
            if (place < 0)
                throw new ARSessionError(`A hand has no point '${String(at)}': it has the wrist, the palm and ${HAND_JOINT_NAMES.join(', ')}.`);
        }
        this.attached.set(object, { hand, at: place });
        object.visible = false;
        this.follow();
    }
    /** Stop keeping `object` on a hand; it stays where it was. */
    detach(object) {
        this.attached.delete(object);
    }
    /** Whether `object` is kept on a hand. */
    attaches(object) {
        return this.attached.has(object);
    }
    /** Called with every frame drawn, once the hands of that frame are known, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback) {
        return this.frames.add(callback);
    }
    /** Called when the model cannot be loaded, or fails on a frame. */
    onError(callback) {
        return this.errors.add(callback);
    }
    /** Stop looking for hands, and let the model go. Whatever is attached stays where it is, hidden. */
    close() {
        if (this.closed)
            return;
        this.closed = true;
        for (const stop of this.stopFrames)
            stop();
        this.landmarker?.close();
        this.landmarker = null;
        this.followed = [];
        this.found = [];
        for (const object of this.attached.keys())
            object.visible = false;
        this.attached.clear();
    }
    // ------------------------------------------------------------ each frame
    frame(session) {
        if (this.closed)
            return;
        const time = performance.now();
        const frame = session.cameraFrame();
        let looked = false;
        if (frame) {
            if (session !== this.lastSession) {
                // Another camera, another world.
                this.lastSession = session;
                this.followed = [];
                this.found = [];
            }
            this.lastCameraFrame = time;
            const landmarker = this.landmarker;
            if (landmarker && !this.switching) {
                // MediaPipe needs its times to grow from one frame to the next.
                const at = Math.max(frame.time, this.lastLook + 1);
                this.lastLook = at;
                const began = performance.now();
                let result = null;
                try {
                    result = landmarker.detect(frame.image, at);
                }
                catch (err) {
                    this.modelFailed(landmarker, err);
                }
                if (result) {
                    this.looks.note(performance.now(), performance.now() - began);
                    this.take(result, frame, at);
                    looked = true;
                }
            }
        }
        else if (this.followed.length && time - this.lastCameraFrame > STALE_MS) {
            this.followed = [];
            this.found = [];
        }
        this.follow();
        this.frames.callSafely({ time, looked, hands: this.found });
    }
    /** The model failed on a frame: on the graphics chip, chosen here, the processor is tried; otherwise the hands are given up. */
    modelFailed(landmarker, err) {
        this.landmarker = null;
        landmarker.close();
        if (landmarker.delegate === 'gpu') {
            console.warn('The hand model failed on the graphics chip, so it runs on the processor.', err);
            this.switching = true;
            this.load.make('cpu').then((next) => {
                this.switching = false;
                if (this.closed)
                    next.close();
                else
                    this.landmarker = next;
            }, (failed) => {
                this.switching = false;
                this.failure = failed;
                this.tell(failed);
            });
            return;
        }
        this.failure = new ARSessionError('The hand model stopped working. Reload the page to try again.', err);
        this.tell(this.failure);
    }
    tell(err) {
        if (this.errors.size)
            this.errors.callSafely(err);
        else
            console.error(err);
    }
    /** The hands of a look, each followed on from the last look where it can be. */
    take(result, frame, time) {
        const before = this.followed;
        const now = [];
        const count = Math.min(result.landmarks?.length ?? 0, result.worldLandmarks?.length ?? 0, this.most);
        for (let i = 0; i < count; i += 1) {
            const landmarks = result.landmarks[i];
            const world = result.worldLandmarks[i];
            if (!landmarks || !world || landmarks.length < HAND_POINTS || world.length < HAND_POINTS)
                continue;
            const category = result.handedness?.[i]?.[0];
            const side = category && category.categoryName.toLowerCase() === 'left' ? 'left' : 'right';
            const sideScore = category ? category.score : 0.5;
            const seen = palmSeen(landmarks);
            // The hand of the last look whose palm was nearest, of the same side where there is one.
            let match = null;
            let best = Infinity;
            for (const old of before) {
                if (now.some((taken) => taken === old))
                    continue;
                const apart = Math.hypot(old.seen[0] - seen[0], old.seen[1] - seen[1]) + (old.hand.side === side ? 0 : SAME_HAND / 2);
                if (apart < SAME_HAND && apart < best) {
                    best = apart;
                    match = old;
                }
            }
            const inCamera = handInCamera(landmarks, world, frame);
            if (!inCamera)
                continue;
            const filter = this.smoothing > 0 ? match?.filter ?? new PointFilter(0.4 + (1 - this.smoothing) * 3, 25) : null;
            const points = filter ? filter.filter(inCamera.points, time) : inCamera.points;
            const joints = handInWorld(points, frame);
            const rotation = handAxes(joints, side) ?? match?.hand.palm.rotation ?? IDENTITY;
            const wrist = [joints[0], joints[1], joints[2]];
            const hand = {
                id: match ? match.hand.id : this.nextId++,
                side,
                sideScore,
                joints,
                wrist: { position: wrist, rotation },
                palm: { position: palmMiddle(joints), rotation },
                distance: inCamera.depth,
                openness: opennessOf(world),
                pinch: Math.hypot(joints[12] - joints[24], joints[13] - joints[25], joints[14] - joints[26]),
                landmarks,
                worldLandmarks: world,
            };
            now.push(match ? Object.assign(match, { hand, seen, filter }) : { hand, seen, filter });
        }
        // The hand followed longest first.
        now.sort((a, b) => a.hand.id - b.hand.id);
        this.followed = now;
        this.found = now.map((followed) => followed.hand);
    }
    follow() {
        for (const [object, at] of this.attached) {
            const hand = this.hand(at.hand);
            object.visible = Boolean(hand);
            if (!hand)
                continue;
            if (at.at === 'wrist')
                object.position.fromArray(hand.wrist.position);
            else if (at.at === 'palm')
                object.position.fromArray(hand.palm.position);
            else
                object.position.fromArray(hand.joints, at.at * 3);
            object.quaternion.fromArray(hand.palm.rotation);
        }
    }
}
/** Where the palm was seen: the middle of the wrist and the four knuckles, 0 to 1 across and down. */
function palmSeen(landmarks) {
    const palm = [0, 5, 9, 13, 17];
    let x = 0;
    let y = 0;
    for (const i of palm) {
        x += landmarks[i].x / palm.length;
        y += landmarks[i].y / palm.length;
    }
    return [x, y];
}
/** How open a hand is, 0 to 1, from how straight its four fingers are. */
function opennessOf(world) {
    let sum = 0;
    for (const [knuckle, middle, end, tip] of FINGERS) {
        const bones = apart(world[knuckle], world[middle]) + apart(world[middle], world[end]) + apart(world[end], world[tip]);
        const straightness = bones > 1e-6 ? apart(world[knuckle], world[tip]) / bones : 1;
        sum += Math.max(0, Math.min(1, (straightness - CURLED) / (STRETCHED - CURLED)));
    }
    return sum / FINGERS.length;
}
function apart(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * A hand drawn into the depth only, so that what lies behind the real hand
 * in the picture is hidden by it: the face of a watch on the back of the
 * wrist while the palm is turned to the camera, a flame in the palm while
 * its back is. Made with the page's own copy of Three.js; the module
 * imports none.
 *
 * Its shape is an average hand's: rounded bones between the 21 points, a
 * slab for the palm, and the forearm as an elliptic cylinder from the wrist.
 */
/** Each bone: two points and the radius about the line between them, in metres. */
const BONES = [
    // The thumb, from the wrist.
    [0, 1, 0.016],
    [1, 2, 0.012],
    [2, 3, 0.011],
    [3, 4, 0.0105],
    // The fingers, from the knuckles.
    [5, 6, 0.0095],
    [6, 7, 0.009],
    [7, 8, 0.0085],
    [9, 10, 0.0095],
    [10, 11, 0.009],
    [11, 12, 0.0085],
    [13, 14, 0.009],
    [14, 15, 0.0085],
    [15, 16, 0.008],
    [17, 18, 0.008],
    [18, 19, 0.0075],
    [19, 20, 0.007],
    // The edges of the palm: the knuckles, and its outer side.
    [5, 9, 0.011],
    [9, 13, 0.011],
    [13, 17, 0.011],
    [0, 17, 0.013],
];
/** The radius of the rounded end at each point. */
const ENDS = [
    0.02, 0.016, 0.012, 0.011, 0.0095, 0.011, 0.0095, 0.009, 0.0085, 0.011, 0.0095, 0.009, 0.0085, 0.011, 0.009, 0.0085, 0.008, 0.011, 0.008,
    0.0075, 0.007,
];
/** The palm's outline, round from the wrist: the thumb's base and the four knuckles. */
const PALM = [0, 1, 5, 9, 13, 17];
/** How thick the palm is, in metres. */
const PALM_THICKNESS = 0.026;
/** The forearm's half-width across the hand and half-thickness out of the palm, in metres. */
const FOREARM_RADII = [0.029, 0.021];
class HandOccluder {
    constructor(THREE, { grow = 0, forearm = 0.25 } = {}) {
        const hide = () => new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
        this.grow = grow;
        this.reach = Math.max(0, forearm);
        this.object = new THREE.Group();
        this.object.name = 'quar-hand-occluder';
        // A cylinder of radius 1 from y -0.5 to 0.5, and a ball of radius 1: each bone and each point is one of them, scaled.
        this.bones = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), hide(), BONES.length);
        this.ends = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), hide(), ENDS.length);
        // The palm: a slab round its outline, its middle, top and bottom.
        const corners = PALM.length;
        const geometry = new THREE.BufferGeometry();
        this.palmPositions = new THREE.BufferAttribute(new Float32Array((corners + 1) * 2 * 3), 3);
        geometry.setAttribute('position', this.palmPositions);
        const index = [];
        const top = (i) => i;
        const bottom = (i) => corners + 1 + i;
        for (let i = 0; i < corners; i += 1) {
            const next = (i + 1) % corners;
            // Corner i is vertex i + 1; the middle is vertex 0.
            index.push(top(0), top(i + 1), top(next + 1));
            index.push(bottom(0), bottom(next + 1), bottom(i + 1));
            index.push(top(i + 1), bottom(i + 1), bottom(next + 1), top(i + 1), bottom(next + 1), top(next + 1));
        }
        geometry.setIndex(index);
        this.palm = new THREE.Mesh(geometry, hide());
        if (this.reach > 0) {
            const arm = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false);
            this.forearm = new THREE.Mesh(arm, hide());
        }
        else {
            this.forearm = null;
        }
        for (const part of [this.bones, this.ends, this.palm, this.forearm]) {
            if (!part)
                continue;
            // Drawn before everything else, so that what is behind is hidden whatever its order.
            part.renderOrder = -1;
            part.frustumCulled = false;
            this.object.add(part);
        }
        this.object.visible = false;
        this.matrix = new THREE.Matrix4();
        this.turn = new THREE.Quaternion();
        this.at = new THREE.Vector3();
        this.size = new THREE.Vector3();
        this.up = new THREE.Vector3(0, 1, 0);
        this.along = new THREE.Vector3();
    }
    /** Put it on `hand` (hidden if it is null). */
    update(hand) {
        this.object.visible = Boolean(hand);
        if (!hand)
            return;
        const { joints } = hand;
        const { matrix, turn, at, size, up, along } = this;
        const grow = this.grow;
        BONES.forEach(([from, to, radius], i) => {
            along.set(joints[to * 3] - joints[from * 3], joints[to * 3 + 1] - joints[from * 3 + 1], joints[to * 3 + 2] - joints[from * 3 + 2]);
            const length = along.length();
            at.set(joints[from * 3], joints[from * 3 + 1], joints[from * 3 + 2]).addScaledVector(along, 0.5);
            if (length > 1e-6)
                turn.setFromUnitVectors(up, along.multiplyScalar(1 / length));
            else
                turn.identity();
            size.set(radius + grow, Math.max(length, 1e-6), radius + grow);
            this.bones.setMatrixAt(i, matrix.compose(at, turn, size));
        });
        this.bones.instanceMatrix.needsUpdate = true;
        turn.identity();
        ENDS.forEach((radius, i) => {
            at.fromArray(joints, i * 3);
            size.setScalar(radius + grow);
            this.ends.setMatrixAt(i, matrix.compose(at, turn, size));
        });
        this.ends.instanceMatrix.needsUpdate = true;
        // The palm's slab, about the plane of its outline (out of the palm: the hand's z).
        turn.fromArray(hand.palm.rotation);
        const out = along.set(0, 0, 1).applyQuaternion(turn);
        const half = PALM_THICKNESS / 2 + grow;
        const positions = this.palmPositions.array;
        const middle = hand.palm.position;
        const corners = PALM.length;
        const put = (vertex, x, y, z, side) => {
            positions[vertex * 3] = x + out.x * half * side;
            positions[vertex * 3 + 1] = y + out.y * half * side;
            positions[vertex * 3 + 2] = z + out.z * half * side;
        };
        for (const side of [1, -1]) {
            const first = side > 0 ? 0 : corners + 1;
            put(first, middle[0], middle[1], middle[2], side);
            PALM.forEach((point, i) => put(first + i + 1, joints[point * 3], joints[point * 3 + 1], joints[point * 3 + 2], side));
        }
        this.palmPositions.needsUpdate = true;
        this.palm.geometry.computeBoundingSphere();
        // The forearm: from the wrist back along the hand's length, as wide as a wrist across and thinner out of the palm.
        if (this.forearm) {
            along.set(0, -this.reach / 2, 0).applyQuaternion(turn);
            at.fromArray(hand.wrist.position).add(along);
            this.forearm.position.copy(at);
            this.forearm.quaternion.copy(turn);
            this.forearm.scale.set(FOREARM_RADII[0] + grow, this.reach, FOREARM_RADII[1] + grow);
        }
    }
    dispose() {
        for (const part of [this.bones, this.ends, this.palm, this.forearm]) {
            if (!part)
                continue;
            part.geometry.dispose();
            part.material.dispose();
        }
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
/** The scene's session, made by `quar-ar` or `quar-face`, once it is made; otherwise null (wait for `quar-ready`). */
function sceneSessionOf(scene) {
    return scene[SCENE_SESSION] ?? null;
}

/**
 * Hands in an A-Frame scene (tried with A-Frame 1.8), on the scene's own
 * session: the AR session's (`quar-ar`, the back camera) or the face
 * session's (`quar-face`, the front camera). Three components:
 *
 * - `quar-hands`, on `<a-scene>` beside `quar-ar` or `quar-face`: looks for
 *   hands in that session's camera.
 * - `quar-hand`: keeps its entity on a hand (`hand`: left, right or any), at
 *   its wrist, the middle of its palm or one of its 21 points (`at`), turned
 *   as the hand is, and shows it only while that hand is found. Its children
 *   are in the hand's own axes, in metres (y along the hand towards the
 *   fingers, z out of the palm).
 * - `quar-hand-occluder`: hides what is behind the hand and the forearm,
 *   drawing nothing itself; on an entity left at the origin, unturned.
 *
 * Register them once, before A-Frame starts the scene (from a module script,
 * before anything is awaited), after or before the session's own.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar quar-hands xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera></a-entity>
 *   <a-entity quar-hand="hand: any; at: indexTip"><a-sphere radius="0.01" color="gold"></a-sphere></a-entity>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   registerHandsAFrame(AFRAME, { mediapipe, model });
 * </script>
 * ```
 */
/** The components' names. */
const HANDS_AFRAME_COMPONENTS = ['quar-hands', 'quar-hand', 'quar-hand-occluder'];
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
        promise.catch(() => undefined);
        entry = { promise, resolve, reject };
        waiting.set(scene, entry);
    }
    return entry;
}
/** The hands of a scene with `quar-hands`, once its session is made. */
function aframeHands(scene) {
    const hands = made.get(scene);
    return hands ? Promise.resolve(hands) : waitingFor(scene).promise;
}
function handsOf(el) {
    const scene = el.sceneEl;
    return scene ? made.get(scene) ?? null : null;
}
const SIDES = ['any', 'left', 'right'];
const DELEGATES = ['auto', 'gpu', 'cpu'];
/** `hand` as an attribute gives it, checked. */
function sideOf(value, component) {
    if (SIDES.includes(value))
        return value;
    console.warn(`${component}: hand is 'any', 'left' or 'right', not '${value}'; it is taken as 'any'.`);
    return 'any';
}
/** `at` as an attribute gives it: 'wrist', 'palm', a point's name or its number. */
function placeOf(value) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed))
        return Number(trimmed);
    if (trimmed === 'wrist' || trimmed === 'palm')
        return trimmed;
    return trimmed;
}
/**
 * Register the components with A-Frame (`AFRAME`), with the hands' options
 * for every scene that has `quar-hands` (its own attributes `hands`,
 * `delegate` and `smoothing` come first). Call it once, before A-Frame
 * starts the scene; a second call changes nothing.
 */
function registerHandsAFrame(aframe, options) {
    if (aframe.components['quar-hands'])
        return;
    const { THREE } = aframe;
    const scene = {
        schema: {
            hands: { type: 'int', default: 0 },
            delegate: { type: 'string', default: '' },
            smoothing: { type: 'number', default: -1 },
        },
        sceneOnly: true,
        init() {
            this.hands = null;
            this.stopWaiting = null;
            const el = this.el;
            const entry = waitingFor(el);
            const failed = (err) => {
                entry.reject(err);
                el.emit('quar-error', { error: err }, false);
                console.error(err);
            };
            if (!el.hasAttribute('quar-ar') && !el.hasAttribute('quar-face')) {
                failed(new ARSessionError('quar-hands looks for hands in the camera of the scene\'s session: give the scene quar-ar (the back camera) or quar-face (the front camera) as well.'));
                return;
            }
            const { hands, delegate, smoothing } = this.data;
            if (delegate && !DELEGATES.includes(delegate)) {
                failed(new ARSessionError(`quar-hands: delegate is 'auto', 'gpu' or 'cpu', not '${delegate}'.`));
                return;
            }
            const begin = (session) => {
                Hands.create({
                    ...options,
                    session,
                    ...(hands > 0 ? { hands } : {}),
                    ...(delegate ? { delegate: delegate } : {}),
                    ...(smoothing >= 0 ? { smoothing } : {}),
                }).then((found) => {
                    if (waiting.get(el) !== entry) {
                        // Removed while it was being made.
                        found.close();
                        return;
                    }
                    this.hands = found;
                    made.set(el, found);
                    entry.resolve(found);
                    el.emit('quar-hands-ready', { hands: found }, false);
                }, failed);
            };
            const session = sceneSessionOf(el);
            if (session) {
                begin(session);
                return;
            }
            const ready = (event) => {
                const detail = event.detail;
                if (!detail?.session)
                    return;
                el.removeEventListener('quar-ready', ready);
                this.stopWaiting = null;
                begin(detail.session);
            };
            el.addEventListener('quar-ready', ready);
            this.stopWaiting = () => el.removeEventListener('quar-ready', ready);
        },
        remove() {
            this.stopWaiting?.();
            this.stopWaiting = null;
            this.hands?.close();
            this.hands = null;
            made.delete(this.el);
            waiting.delete(this.el);
        },
    };
    const hand = {
        schema: {
            hand: { type: 'string', default: 'any' },
            // 'wrist', 'palm', one of the 21 points by name (as HAND_JOINT_NAMES has them) or by number.
            at: { type: 'string', default: 'palm' },
        },
        init() {
            this.on = null;
            this.as = '';
            this.el.object3D.visible = false;
        },
        tick() {
            const hands = handsOf(this.el);
            if (!hands)
                return;
            const as = `${this.data.hand}:${this.data.at}`;
            if (this.on === hands && this.as === as && hands.attaches(this.el.object3D))
                return;
            this.on?.detach(this.el.object3D);
            this.on = hands;
            this.as = as;
            try {
                hands.attach(this.el.object3D, { hand: sideOf(this.data.hand, 'quar-hand'), at: placeOf(this.data.at) });
            }
            catch (err) {
                console.warn(`quar-hand: ${err instanceof Error ? err.message : String(err)} It is put in the palm.`);
                hands.attach(this.el.object3D, { hand: sideOf(this.data.hand, 'quar-hand'), at: 'palm' });
            }
        },
        remove() {
            this.on?.detach(this.el.object3D);
            this.on = null;
        },
    };
    const occluder = {
        schema: {
            hand: { type: 'string', default: 'any' },
            grow: { type: 'number', default: 0 },
            forearm: { type: 'number', default: 0.25 },
        },
        init() {
            this.occluder = null;
            this.on = null;
            this.stop = null;
        },
        update() {
            // Followed afresh at the next tick, with the hand as it is now given.
            this.stop?.();
            this.stop = null;
            this.on = null;
            if (this.occluder) {
                this.el.removeObject3D('quar-hand-occluder');
                this.occluder.dispose();
            }
            this.occluder = new HandOccluder(THREE, { grow: this.data.grow, forearm: this.data.forearm });
            this.el.setObject3D('quar-hand-occluder', this.occluder.object);
        },
        tick() {
            const hands = handsOf(this.el);
            if (!hands || this.on === hands)
                return;
            this.stop?.();
            this.on = hands;
            const side = sideOf(this.data.hand, 'quar-hand-occluder');
            // Moved in the session's frame, once the hands of that frame are known, before the scene is drawn.
            this.stop = hands.onFrame(() => this.occluder?.update(hands.hand(side)));
            this.occluder?.update(hands.hand(side));
        },
        remove() {
            this.stop?.();
            this.stop = null;
            this.on = null;
            this.el.removeObject3D('quar-hand-occluder');
            this.occluder?.dispose();
            this.occluder = null;
        },
    };
    aframe.registerComponent('quar-hands', scene);
    aframe.registerComponent('quar-hand', hand);
    aframe.registerComponent('quar-hand-occluder', occluder);
}

export { ARSessionError, FINGERTIPS, HANDS_AFRAME_COMPONENTS, HAND_JOINT_NAMES, HAND_POINTS, HAND_SIZE, HandOccluder, Hands, MOST_HANDS, aframeHands, fetchBytes, handAxes, handInCamera, handInWorld, handSize, hasWasmSimd, hasWebGL2, lengthToRead, loadHandLandmarker, opennessOf, palmLength, palmMiddle, quaternionFromAxes, registerHandsAFrame, turn };
