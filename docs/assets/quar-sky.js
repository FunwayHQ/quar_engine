// Built from sdk/src/modules/sky by `npm run build:site` (in sdk/). Do not edit by hand.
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

/**
 * The camera's frame as the sky model sees it, and the way back.
 *
 * The model looks at an upright picture, the sky at its top: one 144 pixels
 * wide and 256 high (`MODEL_SHORT` by `MODEL_LONG`). A frame is turned by
 * quarter turns until the world's up is at its top (by the camera's turn in
 * the world, so a phone held sideways with its screen locked upright still
 * shows the model an upright picture), then scaled to the model's picture.
 * An upright picture wider than it is high goes to the model laid out for
 * landscape pictures (256 by 144, see `segmenter.ts`).
 *
 * A frame of another shape is squeezed into the model's, up to 1.35 times
 * (`MOST_SQUEEZE`: a 3:4 frame into 9:16), and its middle is cut out beyond
 * that. Measured on 213 views of three real panoramas (CC0, Poly Haven),
 * against what the model says of the same directions looking at them
 * upright in its own shape: 3:4 frames squeezed agreed at 0.98 (intersection
 * over union of the sky), 9:20 frames 0.99, landscape frames through the
 * model laid out for landscape 0.97, and turned on their side for the
 * portrait model 0.49 to 0.55, some views at 0. So a wide frame is never
 * turned on its side: until the landscape model is ready its middle is cut
 * out (0.94 on that middle), and the map fills the sides.
 *
 * Pixels are counted from the top left; a pixel's middle is at +0.5. A
 * frame's lens is in its own pixels (`ARCameraFrame`), and the camera's axes
 * are a Three.js camera's: X right, Y up, looking along -Z.
 */
/** The model's picture, upright: this many pixels across its shorter side... */
const MODEL_SHORT = 144;
/** ...and this many along its longer side. */
const MODEL_LONG = 256;
/** A quaternion [x, y, z, w] as a rotation matrix, row by row. */
function matrixOf([x, y, z, w]) {
    return [
        1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
        2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
        2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
    ];
}
/** `a` transposed, then times `b`: from `b`'s axes to `a`'s, for two rotations into one world. */
function relative(a, b) {
    const out = new Array(9).fill(0);
    for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 3; c += 1) {
            out[r * 3 + c] = a[r] * b[c] + a[3 + r] * b[3 + c] + a[6 + r] * b[6 + c];
        }
    }
    return out;
}
/** The angle between two rotations, in radians. */
function angleBetween(a, b) {
    const m = relative(a, b);
    const cosine = (m[0] + m[4] + m[8] - 1) / 2;
    return Math.acos(Math.max(-1, Math.min(1, cosine)));
}
/** How far the world's up may be from straight ahead or behind, in the picture, before the picture's turn is trusted to it: within this of looking straight up or down the turn stays as it was. */
const LEAST_TILT = 0.2;
/** How far past the half-way mark (45 degrees) the world's up must turn before the picture's turn follows it. */
const TURN_MARGIN = (10 * Math.PI) / 180;
/**
 * The quarter turns that put the world's up at the top of the picture, for
 * a camera turned `rotation` (from its axes to the world's, Y up). The turn
 * changes only once up is clearly nearer another side, and not while the
 * camera looks nearly straight up or down, where up is no side of the
 * picture.
 */
function uprightTurn(rotation, before = 0) {
    // Up in the camera's axes is the second row of the rotation.
    const right = rotation[3];
    const up = rotation[4];
    if (Math.hypot(right, up) < LEAST_TILT)
        return before;
    // From the picture's top towards its right.
    const angle = Math.atan2(right, up);
    const centre = (turn) => (turn === 3 ? -Math.PI / 2 : (turn * Math.PI) / 2);
    const off = (turn) => {
        let d = angle - centre(turn);
        while (d > Math.PI)
            d -= 2 * Math.PI;
        while (d < -Math.PI)
            d += 2 * Math.PI;
        return Math.abs(d);
    };
    if (off(before) < Math.PI / 4 + TURN_MARGIN)
        return before;
    let best = 0;
    for (const turn of [1, 2, 3])
        if (off(turn) < off(best))
            best = turn;
    return best;
}
/** The frame's size once turned. */
function turnedSize(width, height, turn) {
    return turn % 2 ? [height, width] : [width, height];
}
/** How much a frame of another shape may be squeezed into the model's picture: beyond this, its middle is cut out. */
const MOST_SQUEEZE = 1.35;
/**
 * From a frame's pixels to the model's: turned by `turn` quarter turns
 * anticlockwise, the middle of the turned frame cut out where its shape is
 * further than `squeeze` times from the model's picture's, then scaled to
 * `modelWidth` by `modelHeight`.
 */
function frameToModel(width, height, turn, modelWidth, modelHeight, squeeze = MOST_SQUEEZE) {
    const [turnedWidth, turnedHeight] = turnedSize(width, height, turn);
    const shape = modelWidth / modelHeight;
    let keptWidth = turnedWidth;
    let keptHeight = turnedHeight;
    if (turnedWidth / turnedHeight > shape * squeeze)
        keptWidth = turnedHeight * shape * squeeze;
    else if (turnedWidth / turnedHeight < shape / squeeze)
        keptHeight = (turnedWidth * squeeze) / shape;
    const sx = modelWidth / keptWidth;
    const sy = modelHeight / keptHeight;
    const ox = (-(turnedWidth - keptWidth) / 2) * sx;
    const oy = (-(turnedHeight - keptHeight) / 2) * sy;
    // The turned frame's (x', y') from the frame's (x, y), then (sx x' + ox, sy y' + oy).
    switch (turn) {
        case 0:
            return [sx, 0, 0, sy, ox, oy];
        case 1:
            // The frame's right side becomes the top: x' = y, y' = width - x.
            return [0, -sy, sx, 0, ox, sy * width + oy];
        case 2:
            return [-sx, 0, 0, -sy, sx * width + ox, sy * height + oy];
        default:
            // The frame's left side becomes the top: x' = height - y, y' = x.
            return [0, sy, -sx, 0, sx * height + ox, oy];
    }
}
/** The inverse of an affine map. */
function inverted([a, b, c, d, e, f]) {
    const det = a * d - b * c;
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
/** Where `map` takes the point (x, y). */
function apply(map, x, y) {
    return [map[0] * x + map[2] * y + map[4], map[1] * x + map[3] * y + map[5]];
}
/**
 * How a frame is to be shown to the model: its quarter turns (`upright`, the
 * turn that puts the world's up at the top), and the model's picture:
 * portrait (144 by 256), or laid out for landscape (256 by 144) for a wide
 * frame where `landscape` is ready. A wide frame without it has its middle
 * cut out for the portrait model.
 */
function chooseFraming(frame, rotation, upright, landscape) {
    const wide = wantsLandscape(frame, upright);
    const turn = upright;
    const modelWidth = wide && landscape ? MODEL_LONG : MODEL_SHORT;
    const modelHeight = wide && landscape ? MODEL_SHORT : MODEL_LONG;
    const toModel = frameToModel(frame.width, frame.height, turn, modelWidth, modelHeight);
    return {
        width: frame.width,
        height: frame.height,
        fx: frame.fx,
        fy: frame.fy,
        cx: frame.cx,
        cy: frame.cy,
        turn,
        modelWidth,
        modelHeight,
        toModel,
        toFrame: inverted(toModel),
        rotation,
    };
}
/** Whether a frame would be shown to the model as a wide picture: the model laid out for landscape is wanted. */
function wantsLandscape(frame, upright) {
    const [turnedWidth, turnedHeight] = turnedSize(frame.width, frame.height, upright);
    return turnedWidth > turnedHeight;
}
/** The line of sight through a point of the model's picture, in the camera's axes (not of unit length: its z is -1). */
function sightThrough(framing, i, j) {
    const [u, v] = apply(framing.toFrame, i, j);
    return [(u - framing.cx) / framing.fx, -(v - framing.cy) / framing.fy, -1];
}
/**
 * Where a direction in the camera's axes is seen in the model's picture
 * (pixels, their middles at +0.5), or null behind the camera.
 */
function seenAt(framing, x, y, z) {
    if (z > -1e-9)
        return null;
    const u = framing.cx + (framing.fx * x) / -z;
    const v = framing.cy - (framing.fy * y) / -z;
    return apply(framing.toModel, u, v);
}
/** Two framings that take the same pixels to the same places. */
function sameFraming(a, b) {
    return (a.width === b.width &&
        a.height === b.height &&
        a.fx === b.fx &&
        a.fy === b.fy &&
        a.cx === b.cx &&
        a.cy === b.cy &&
        a.turn === b.turn &&
        a.modelWidth === b.modelWidth &&
        a.modelHeight === b.modelHeight);
}
/**
 * The lines of sight through the middle of every pixel of the model's
 * picture, in the camera's axes, three numbers each, row by row.
 */
function sightsOf(framing) {
    const { modelWidth, modelHeight } = framing;
    const out = new Float32Array(modelWidth * modelHeight * 3);
    let k = 0;
    for (let j = 0; j < modelHeight; j += 1) {
        for (let i = 0; i < modelWidth; i += 1) {
            const [x, y, z] = sightThrough(framing, i + 0.5, j + 0.5);
            out[k] = x;
            out[k + 1] = y;
            out[k + 2] = z;
            k += 3;
        }
    }
    return out;
}
/**
 * Draw a frame into the model's picture (a canvas of the model's size), as
 * `framing` says. An `ImageData` is put on `scratch` first (a canvas the
 * size of the frame), since a canvas draws only images turned.
 */
function drawForModel(context, image, framing, scratch) {
    let source;
    if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
        if (!scratch)
            throw new Error('A picture given as ImageData needs a canvas to be put on first.');
        const put = scratch();
        if (put.canvas.width !== image.width || put.canvas.height !== image.height) {
            put.canvas.width = image.width;
            put.canvas.height = image.height;
        }
        put.putImageData(image, 0, 0);
        source = put.canvas;
    }
    else {
        source = image;
    }
    const [a, b, c, d, e, f] = framing.toModel;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, framing.modelWidth, framing.modelHeight);
    context.setTransform(a, b, c, d, e, f);
    context.drawImage(source, 0, 0, framing.width, framing.height);
    context.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * The sky in the camera's view, steadied from look to look.
 *
 * Each look gives, for every pixel of the model's picture, how likely it is
 * to be sky. From one look to the next the camera turns, so the last look's
 * values are first carried to where the same lines of sight fall in the new
 * picture (the sky is so far off that only the camera's turn moves it), then
 * the new look is mixed in. A pixel whose line of sight the last look did not
 * see takes the new look's value as it is. What moves in front of the sky
 * (a bird, a branch in the wind) is followed a look or two late; the edges
 * flicker less.
 *
 * The ground is kept the same way, from the class the model gives each pixel
 * (a road, grass, sand...). It is not so far off, so carried over by the turn
 * alone it is placed as well as the camera holds still between two looks: a
 * thirtieth of a second, mostly.
 */
/**
 * The model's classes, in the order of its outputs (8th Wall's names for
 * them, `reality/engine/semantics/semantics-classifier.cc`).
 */
const SKY_CLASSES = [
    'sky',
    'ground',
    'natural_ground',
    'artificial_ground',
    'water',
    'person',
    'building',
    'flower',
    'foliage',
    'tree_trunk',
    'pet',
    'sand',
    'grass',
    'tv',
    'dirt',
    'vehicle',
    'road',
    'food',
    'loungeable',
    'snow',
];
/** The classes counted as ground: what a person stands on out of doors (not water). */
const GROUND_CLASSES = [1, 2, 3, 11, 12, 14, 16, 19];
const GROUND = new Uint8Array(256);
for (const c of GROUND_CLASSES)
    GROUND[c] = 1;
/** Looks further apart than this (milliseconds) are not mixed: the view may have changed in between. */
const GAP_MS = 500;
/** A turn faster than this between two looks (radians a second) is taken for the world starting afresh, not for the camera turning. */
const FASTEST_TURN = 12;
/** How much of a new look to take after `dt` milliseconds, for `smoothing` 0 to 1. */
function shareOfNew(dt, smoothing) {
    if (smoothing <= 0)
        return 1;
    // A time constant of up to 120 ms: half of it at 0.5, so that a look a
    // thirtieth of a second after the last takes 42% of the new.
    const tau = 120 * smoothing;
    return 1 - Math.exp(-Math.max(0, dt) / tau);
}
/** Bilinear sample of `values` (`width` by `height`, row by row) at (x, y) in pixel coordinates (middles at +0.5). */
function sample(values, width, height, x, y) {
    const fx = Math.min(width - 1, Math.max(0, x - 0.5));
    const fy = Math.min(height - 1, Math.max(0, y - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(width - 1, x0 + 1);
    const y1 = Math.min(height - 1, y0 + 1);
    const ax = fx - x0;
    const ay = fy - y0;
    const top = values[y0 * width + x0] * (1 - ax) + values[y0 * width + x1] * ax;
    const bottom = values[y1 * width + x0] * (1 - ax) + values[y1 * width + x1] * ax;
    return top * (1 - ay) + bottom * ay;
}
/** The sky (and the ground) of the last look, steadied. */
class SkyView {
    constructor() {
        this.sky = new Float32Array(0);
        this.ground = new Float32Array(0);
        this.classes = new Uint8Array(0);
        this.share = 0;
        this.time = -Infinity;
        /** How the last look's frame became the model's picture; null before the first look. */
        this.framing = null;
        /** Bumped with every look, so that what is drawn from the view knows when to change. */
        this.version = 0;
        this.sights = null;
        this.sightsFor = null;
    }
    /** The model's picture's size in the last look. */
    get width() {
        return this.framing?.modelWidth ?? 0;
    }
    get height() {
        return this.framing?.modelHeight ?? 0;
    }
    /** Forget what was seen: the next look is taken as it is. */
    forget() {
        this.framing = null;
        this.share = 0;
        this.time = -Infinity;
        this.version += 1;
    }
    /** Take a look in: mixed with the last one, carried over by the camera's turn between them. */
    take(look, smoothing) {
        const { framing } = look;
        const count = framing.modelWidth * framing.modelHeight;
        if (look.sky.length !== count)
            throw new Error(`A look of ${look.sky.length} values for a picture of ${count} pixels.`);
        const before = this.framing;
        const dt = look.time - this.time;
        const steady = before !== null && Number.isFinite(dt) && dt > 0 && dt < GAP_MS && angleBetween(before.rotation, framing.rotation) / (dt / 1000) < FASTEST_TURN;
        const mix = steady ? shareOfNew(dt, smoothing) : 1;
        const oldSky = this.sky;
        const oldGround = this.ground;
        const sky = new Float32Array(count);
        const ground = new Float32Array(count);
        const classes = look.classes && look.classes.length === count ? look.classes : null;
        if (mix >= 1 || !before || !steady) {
            sky.set(look.sky);
            if (classes)
                for (let k = 0; k < count; k += 1)
                    ground[k] = GROUND[classes[k]];
        }
        else {
            if (!this.sights || !this.sightsFor || !sameFraming(this.sightsFor, framing)) {
                this.sights = sightsOf(framing);
                this.sightsFor = framing;
            }
            const sights = this.sights;
            // From this look's camera to the last look's.
            const m = relative(before.rotation, framing.rotation);
            const oldWidth = before.modelWidth;
            const oldHeight = before.modelHeight;
            for (let k = 0, s = 0; k < count; k += 1, s += 3) {
                const x = sights[s];
                const y = sights[s + 1];
                const z = sights[s + 2];
                const fresh = look.sky[k];
                const freshGround = classes ? GROUND[classes[k]] : 0;
                const at = seenAt(before, m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z);
                if (at && at[0] >= 0 && at[1] >= 0 && at[0] <= oldWidth && at[1] <= oldHeight) {
                    const was = sample(oldSky, oldWidth, oldHeight, at[0], at[1]);
                    const wasGround = sample(oldGround, oldWidth, oldHeight, at[0], at[1]);
                    sky[k] = was + mix * (fresh - was);
                    ground[k] = wasGround + mix * (freshGround - wasGround);
                }
                else {
                    sky[k] = fresh;
                    ground[k] = freshGround;
                }
            }
        }
        let skyPixels = 0;
        for (let k = 0; k < count; k += 1)
            if (sky[k] > 0.5)
                skyPixels += 1;
        this.sky = sky;
        this.ground = ground;
        this.classes = classes ? classes.slice() : new Uint8Array(count);
        this.share = skyPixels / count;
        this.framing = framing;
        this.time = look.time;
        this.version += 1;
    }
    /** How likely the line of sight `direction` (in the world, any length) is sky, as the last look saw it: null where it did not see it. */
    skyAlong(direction) {
        const framing = this.framing;
        if (!framing)
            return null;
        const r = framing.rotation;
        const [dx, dy, dz] = direction;
        // Into the camera's axes: the rotation transposed.
        const x = r[0] * dx + r[3] * dy + r[6] * dz;
        const y = r[1] * dx + r[4] * dy + r[7] * dz;
        const z = r[2] * dx + r[5] * dy + r[8] * dz;
        const at = seenAt(framing, x, y, z);
        if (!at || at[0] < 0 || at[1] < 0 || at[0] > framing.modelWidth || at[1] > framing.modelHeight)
            return null;
        return sample(this.sky, framing.modelWidth, framing.modelHeight, at[0], at[1]);
    }
}

/**
 * Where the sky has been seen, all round: a map of the world's directions
 * (a degree of latitude and longitude each), each with how likely it is sky
 * and how lately it was seen.
 *
 * The sky is so far off that only the direction counts, so every look is
 * written into the map by the camera's turn, and the map tells where the sky
 * is in directions the last look did not see: the edge of the view that came
 * in while the camera turned since, or the sky behind the person. What is not
 * seen again fades in some seconds, since the world's directions drift a
 * little as tracking goes on.
 *
 * What is drawn from the map (`pack`) also guesses the directions not seen
 * lately, from what was seen beside them at the same height and below them:
 * at a turn's leading edge, what comes into view before the model has looked
 * at it is drawn as the sky beside it, not left as the day showing through a
 * night. A guess is never taken for a sight: `skyAt` says nothing of it.
 *
 * Directions: longitude from straight ahead at the session's start (-Z)
 * towards +X, latitude up from the horizon. Row 0 is straight up, column 0
 * straight behind.
 */
/** The map's columns (longitude) and rows (latitude): a degree each. */
const MAP_WIDTH = 360;
const MAP_HEIGHT = 180;
/** How long a direction stays known once it is out of view: its trust halves in this many milliseconds. */
const FADE_MS = 10000;
/** How much of a new look a direction seen lately takes. */
const RATE = 0.5;
/**
 * How far a guess reaches from what was seen, in degrees: its trust falls
 * by e over this many (a guess is drawn in full to about 12 degrees, the
 * shader's `smoothstep(0.15, 0.45, trust)`, and not at all from about 28).
 * A turn of 30 degrees a second takes the view 9 degrees past the last look
 * in the 0.3 s a slow phone may take between two looks.
 */
const GUESS_REACH_DEG = 15;
/** Trust below this is nothing: a row no more trusted than this is not guessed along. */
const NOTHING = 1e-3;
/** The sine and cosine of each column's longitude and each row's latitude, at their middles. */
const COLUMN_SIN = new Float64Array(MAP_WIDTH);
const COLUMN_COS = new Float64Array(MAP_WIDTH);
const ROW_SIN = new Float64Array(MAP_HEIGHT);
const ROW_COS = new Float64Array(MAP_HEIGHT);
/** How much of a guess's trust is left one column further along each row: a column is cos(latitude) degrees there. */
const ROW_DECAY = new Float64Array(MAP_HEIGHT);
/** How much is left one row further up. */
const UP_DECAY = Math.exp(-1 / GUESS_REACH_DEG);
for (let c = 0; c < MAP_WIDTH; c += 1) {
    const lon = -Math.PI + ((c + 0.5) * 2 * Math.PI) / MAP_WIDTH;
    COLUMN_SIN[c] = Math.sin(lon);
    COLUMN_COS[c] = Math.cos(lon);
}
for (let r = 0; r < MAP_HEIGHT; r += 1) {
    const lat = Math.PI / 2 - ((r + 0.5) * Math.PI) / MAP_HEIGHT;
    ROW_SIN[r] = Math.sin(lat);
    ROW_COS[r] = Math.cos(lat);
    ROW_DECAY[r] = Math.exp(-ROW_COS[r] / GUESS_REACH_DEG);
}
/** The cell a direction falls in (any length; not zero). */
function cellOf([x, y, z]) {
    const length = Math.hypot(x, y, z);
    const lon = Math.atan2(x, -z);
    const lat = Math.asin(Math.max(-1, Math.min(1, y / length)));
    const column = Math.min(MAP_WIDTH - 1, Math.max(0, Math.floor(((lon + Math.PI) / (2 * Math.PI)) * MAP_WIDTH)));
    const row = Math.min(MAP_HEIGHT - 1, Math.max(0, Math.floor(((Math.PI / 2 - lat) / Math.PI) * MAP_HEIGHT)));
    return [column, row];
}
class SkyMap {
    constructor() {
        /** How likely each direction is sky, 0 to 1, row by row. */
        this.sky = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
        /** How lately each direction was seen: 1 in the last look, fading towards 0. */
        this.seen = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
        /** Bumped with every change, so that what is drawn from the map knows when to change. */
        this.version = 0;
        this.time = -Infinity;
        /** The most any cell of each row is trusted (or a little more): rows trusted no more than `NOTHING` are not guessed along. */
        this.rowTrust = new Float32Array(MAP_HEIGHT);
        /**
         * The map as drawn: how far each direction is trusted (seen or guessed),
         * and how likely it is sky times that trust (so that the blend weighs it).
         */
        this.drawnTrust = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
        this.drawnWeighed = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
        /** Rows of the blend, blended across (how likely sky weighed, then how far trusted), and the sky carried up each column. */
        this.rowAbove = new Float32Array(2 * MAP_WIDTH);
        this.rowHere = new Float32Array(2 * MAP_WIDTH);
        this.rowBelow = new Float32Array(2 * MAP_WIDTH);
        this.carried = new Float32Array(MAP_WIDTH);
    }
    /** Forget everything seen. */
    forget() {
        this.sky.fill(0);
        this.seen.fill(0);
        this.rowTrust.fill(0);
        this.time = -Infinity;
        this.version += 1;
    }
    /** Write the view's last look into the map. */
    take(view) {
        const framing = view.framing;
        if (!framing)
            return;
        this.fade(view.time);
        const r = framing.rotation;
        // Straight ahead in the world, and how far from it the picture reaches.
        const ahead = [-r[2], -r[5], -r[8]];
        const reach = reachOf(framing) + (2 * Math.PI) / 180;
        const lat = Math.asin(Math.max(-1, Math.min(1, ahead[1])));
        const lon = Math.atan2(ahead[0], -ahead[2]);
        const rowOf = (latitude) => ((Math.PI / 2 - latitude) / Math.PI) * MAP_HEIGHT;
        const firstRow = Math.max(0, Math.floor(rowOf(Math.min(Math.PI / 2, lat + reach))));
        const lastRow = Math.min(MAP_HEIGHT - 1, Math.ceil(rowOf(Math.max(-Math.PI / 2, lat - reach))));
        let columns;
        if (Math.abs(lat) + reach >= Math.PI / 2 - 1e-6) {
            columns = Array.from({ length: MAP_WIDTH }, (_, c) => c);
        }
        else {
            const half = Math.asin(Math.min(1, Math.sin(reach) / Math.cos(lat)));
            const from = Math.floor(((lon - half + Math.PI) / (2 * Math.PI)) * MAP_WIDTH);
            const to = Math.ceil(((lon + half + Math.PI) / (2 * Math.PI)) * MAP_WIDTH);
            columns = [];
            for (let c = from; c <= to; c += 1)
                columns.push(((c % MAP_WIDTH) + MAP_WIDTH) % MAP_WIDTH);
        }
        const { modelWidth, modelHeight } = framing;
        let changed = false;
        for (let row = firstRow; row <= lastRow; row += 1) {
            const up = ROW_SIN[row];
            const out = ROW_COS[row];
            for (const column of columns) {
                const dx = out * COLUMN_SIN[column];
                const dy = up;
                const dz = -out * COLUMN_COS[column];
                const at = seenAt(framing, r[0] * dx + r[3] * dy + r[6] * dz, r[1] * dx + r[4] * dy + r[7] * dz, r[2] * dx + r[5] * dy + r[8] * dz);
                if (!at || at[0] < 0 || at[1] < 0 || at[0] > modelWidth || at[1] > modelHeight)
                    continue;
                const k = row * MAP_WIDTH + column;
                const value = sample(view.sky, modelWidth, modelHeight, at[0], at[1]);
                const rate = Math.max(RATE, 1 - this.seen[k]);
                this.sky[k] += rate * (value - this.sky[k]);
                this.seen[k] = 1;
                this.rowTrust[row] = 1;
                changed = true;
            }
        }
        if (changed)
            this.version += 1;
    }
    /** How likely a direction is sky, where it was seen lately; null where it was not. */
    skyAt(direction, trusted = 0.3) {
        const [column, row] = cellOf(direction);
        const k = row * MAP_WIDTH + column;
        return this.seen[k] >= trusted ? this.sky[k] : null;
    }
    /**
     * The map as it is drawn, two bytes a direction (how likely sky, and how
     * far that is trusted), row by row, into `into` (MAP_WIDTH * MAP_HEIGHT * 2
     * bytes). Where a direction was seen, what was seen, as lately as it was;
     * where it was not seen lately, what its neighbours say (`guess`), trusted
     * as far as they are and less with the distance from them. Each cell is
     * then blended with its neighbours (`blend`), so that the edges between
     * what is sky and what is not, and between what was seen and what is
     * guessed, do not show the map's degree steps.
     */
    pack(into) {
        // Nothing below the lowest row seen is guessed, and the blend reaches one row further.
        let lowest = MAP_HEIGHT - 1;
        while (lowest >= 0 && this.rowTrust[lowest] <= NOTHING)
            lowest -= 1;
        const rows = lowest < 0 ? 0 : Math.min(MAP_HEIGHT, lowest + 2);
        this.guess(rows);
        this.blend(rows);
        const weighed = this.drawnWeighed;
        const trust = this.drawnTrust;
        // Rounded, and kept between 0 and 255, as they are written.
        const bytes = new Uint8ClampedArray(into.buffer, into.byteOffset, into.length);
        const end = rows * MAP_WIDTH;
        for (let k = 0, b = 0; k < end; k += 1, b += 2) {
            const t = trust[k];
            bytes[b] = t > 1e-6 ? (weighed[k] / t) * 255 : 0;
            bytes[b + 1] = t * 255;
        }
        bytes.fill(0, 2 * end);
    }
    /**
     * What each direction of the first `rows` rows is likely to be, and how far
     * that is trusted (`drawnWeighed`, `drawnTrust`): what was seen there, and
     * where it was not seen lately, what was seen beside it at the same height
     * (both ways round, the nearest first) and below it (sky goes on up;
     * nothing else does, and what is seen not to be sky stops it). A guess is
     * trusted as far as what it comes from, by e less over `GUESS_REACH_DEG`,
     * so it fades as the map does.
     */
    guess(rows) {
        const { sky, seen, rowTrust, carried } = this;
        // The guess's value, until it is put together with what was seen.
        const value = this.drawnWeighed;
        const trust = this.drawnTrust;
        const width = MAP_WIDTH;
        for (let row = 0; row < rows; row += 1) {
            const base = row * width;
            if (rowTrust[row] <= NOTHING) {
                value.fill(0, base, base + width);
                trust.fill(0, base, base + width);
                continue;
            }
            const decay = ROW_DECAY[row];
            // Once round each way from the row's most trusted cell, which nothing
            // carried to it can outweigh: the guess from the left of each cell,
            // and then from its right (the cell itself left out of both), the
            // nearest seen counting most.
            let most = base;
            for (let k = base + 1; k < base + width; k += 1)
                if (seen[k] > seen[most])
                    most = k;
            const end = base + width;
            let t = seen[most];
            let v = sky[most];
            for (let k = most + 1;; k += 1) {
                if (k === end)
                    k = base;
                t *= decay;
                value[k] = v;
                trust[k] = t;
                if (k === most)
                    break;
                if (seen[k] > t) {
                    t = seen[k];
                    v = sky[k];
                }
            }
            t = seen[most];
            v = sky[most];
            for (let k = most - 1;; k -= 1) {
                if (k < base)
                    k = end - 1;
                t *= decay;
                const left = trust[k];
                const both = left + t;
                value[k] = both > 0 ? (value[k] * left + v * t) / both : 0;
                trust[k] = left > t ? left : t;
                if (k === most)
                    break;
                if (seen[k] > t) {
                    t = seen[k];
                    v = sky[k];
                }
            }
        }
        // Row by row from the lowest up: the sky carried up each column from
        // below, then put together with what was seen, which counts for as
        // much as it is trusted, the guess filling in the rest (the value
        // weighed by the trust, for the blend). A direction is trusted as far
        // as the more trusted of the two: a guess adds nothing to what was
        // seen as lately as what it comes from.
        carried.fill(0);
        for (let row = rows - 1; row >= 0; row -= 1) {
            const base = row * width;
            for (let c = 0; c < width; c += 1) {
                const k = base + c;
                const up = carried[c] * UP_DECAY;
                let g = trust[k];
                let guessed = value[k];
                if (up > NOTHING) {
                    guessed = (guessed * g + up) / (g + up);
                    g = g > up ? g : up;
                }
                const s = seen[k];
                const v = sky[k];
                const both = s > g ? s : g;
                const weights = s + g * (1 - s);
                value[k] = weights > 0 ? ((v * s + guessed * g * (1 - s)) / weights) * both : 0;
                trust[k] = both;
                // Sky seen here goes on up, no more trusted than it was seen; what
                // is seen not to be sky stops what came from below, as far as it
                // is trusted.
                const skyHere = s * v;
                const through = up * (1 - s + skyHere);
                carried[c] = skyHere > through ? skyHere : through;
            }
        }
    }
    /**
     * The first `rows` rows blended, [1 2 1] across (the row's ends meeting)
     * and down (the top row with itself beyond the pole, and nothing below
     * the last row drawn), how likely sky weighed by how far it is trusted,
     * so that what is not trusted does not darken what is. Each row is
     * blended across as it is reached, and written once the row below it has
     * been.
     */
    blend(rows) {
        const weighed = this.drawnWeighed;
        const trust = this.drawnTrust;
        const width = MAP_WIDTH;
        let above = this.rowAbove;
        let here = this.rowHere;
        let below = this.rowBelow;
        if (rows === 0)
            return;
        this.across(0, here);
        above.set(here);
        for (let row = 0; row < rows; row += 1) {
            if (row + 1 < rows)
                this.across(row + 1, below);
            else if (row === MAP_HEIGHT - 1)
                below.set(here);
            else
                below.fill(0);
            const base = row * width;
            for (let c = 0; c < width; c += 1) {
                weighed[base + c] = (above[c] + 2 * here[c] + below[c]) * 0.25;
                trust[base + c] = (above[width + c] + 2 * here[width + c] + below[width + c]) * 0.25;
            }
            const spare = above;
            above = here;
            here = below;
            below = spare;
        }
    }
    /** A row blended [1 2 1] across, its ends meeting, into `out`: how likely sky weighed, then how far trusted. */
    across(row, out) {
        const weighed = this.drawnWeighed;
        const trust = this.drawnTrust;
        const width = MAP_WIDTH;
        const base = row * width;
        const last = base + width - 1;
        out[0] = (weighed[last] + 2 * weighed[base] + weighed[base + 1]) * 0.25;
        out[width] = (trust[last] + 2 * trust[base] + trust[base + 1]) * 0.25;
        for (let c = 1; c < width - 1; c += 1) {
            const k = base + c;
            out[c] = (weighed[k - 1] + 2 * weighed[k] + weighed[k + 1]) * 0.25;
            out[width + c] = (trust[k - 1] + 2 * trust[k] + trust[k + 1]) * 0.25;
        }
        out[width - 1] = (weighed[last - 1] + 2 * weighed[last] + weighed[base]) * 0.25;
        out[2 * width - 1] = (trust[last - 1] + 2 * trust[last] + trust[base]) * 0.25;
    }
    /** Let what was seen fade, by the time since the last look. */
    fade(time) {
        if (Number.isFinite(this.time) && time > this.time) {
            const keep = Math.pow(0.5, (time - this.time) / FADE_MS);
            for (let k = 0; k < this.seen.length; k += 1)
                this.seen[k] *= keep;
            for (let row = 0; row < MAP_HEIGHT; row += 1)
                this.rowTrust[row] *= keep;
        }
        this.time = Math.max(this.time, time);
    }
}
/** How far from straight ahead the frame's corners are, in radians. */
function reachOf(framing) {
    let most = 0;
    for (const [i, j] of [
        [0, 0],
        [framing.modelWidth, 0],
        [0, framing.modelHeight],
        [framing.modelWidth, framing.modelHeight],
    ]) {
        const [x, y, z] = sightThrough(framing, i, j);
        most = Math.max(most, Math.acos(-z / Math.hypot(x, y, z)));
    }
    return most;
}

/**
 * The sky model, run by Google's MediaPipe image segmenter, loaded from
 * wherever the page hosts it (see `../mediapipe.ts`).
 *
 * The model is 8th Wall's (MIT): a picture 144 pixels wide and 256 high in,
 * twenty classes out, the sky first. It is a network of convolutions only,
 * so the same network looks at a picture 256 wide and 144 high once the
 * sizes written into the file are swapped (`landscapeModel`): every
 * picture-sized tensor's height and width, and the four sizes its resizes go
 * to. That copy is made in memory from the bytes fetched, for upright
 * pictures wider than they are high.
 */
/** MediaPipe's image segmenter with the sky model, made from the page's copy of MediaPipe. */
const loadSkySegmenter = async (options) => {
    const size = modelPictureSize(options.model);
    const vision = await mediaPipeModule(fromThePage(options.files.bundle));
    const files = fileset(options.files, options.wasm);
    try {
        const segmenter = await vision.ImageSegmenter.createFromOptions({ wasmLoaderPath: files.wasmLoaderPath, wasmBinaryPath: files.wasmBinaryPath }, {
            // A copy each time: the bytes are needed again if the graphics chip fails and the processor is tried.
            baseOptions: { modelAssetBuffer: options.model.slice(), delegate: options.delegate === 'gpu' ? 'GPU' : 'CPU' },
            runningMode: 'VIDEO',
            outputConfidenceMasks: true,
            outputCategoryMask: true,
        });
        return {
            delegate: options.delegate,
            size,
            segment(source, timeMs) {
                const got = [];
                // The masks are MediaPipe's only while the callback runs (it is
                // called before segmentForVideo returns): the sky and the classes
                // are copied out of it, and the other nineteen masks never read.
                segmenter.segmentForVideo(source, timeMs, (result) => {
                    const sky = result.confidenceMasks?.[0];
                    if (!sky)
                        return;
                    const category = result.categoryMask;
                    got.push({
                        sky: sky.getAsFloat32Array().slice(),
                        classes: category ? category.getAsUint8Array().slice() : null,
                        width: sky.width,
                        height: sky.height,
                    });
                });
                const out = got[0];
                if (!out)
                    throw new Error('The sky model gave no mask.');
                return out;
            },
            close: () => segmenter.close(),
        };
    }
    finally {
        files.free();
    }
};
// ------------------------------------------------------- the model's file
/** A reader of a TFLite model's flatbuffer, as far as it is needed here. */
function reader(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u32 = (at) => view.getUint32(at, true);
    const i32 = (at) => view.getInt32(at, true);
    const u16 = (at) => view.getUint16(at, true);
    const deref = (at) => at + u32(at);
    const table = (at) => {
        const vt = at - i32(at);
        const size = u16(vt);
        return (id) => {
            const slot = 4 + 2 * id;
            if (slot >= size)
                return 0;
            const off = u16(vt + slot);
            return off ? at + off : 0;
        };
    };
    const vector = (field) => {
        if (!field)
            return [];
        const start = deref(field);
        return Array.from({ length: u32(start) }, (_, k) => start + 4 + 4 * k);
    };
    return { view, u32, i32, deref, table, vector };
}
/** The model's tensors and operators: where each tensor's shape is, its buffer's data, and each operator's code and inputs. */
function anatomy(bytes) {
    if (bytes.length < 8 || String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) !== 'TFL3')
        throw new Error('Not a TensorFlow Lite model.');
    const r = reader(bytes);
    const root = r.table(r.u32(0));
    // The operator codes: the old one-byte code, or the newer 32-bit one.
    const codes = r.vector(root(1)).map((at) => {
        const t = r.table(r.deref(at));
        const old = t(0) ? bytes[t(0)] : 0;
        return t(3) ? r.i32(t(3)) : old;
    });
    const data = r.vector(root(4)).map((at) => {
        const t = r.table(r.deref(at));
        if (!t(0))
            return null;
        const start = r.deref(t(0));
        return { at: start + 4, length: r.u32(start) };
    });
    const subgraph = r.table(r.deref(r.vector(root(2))[0]));
    const tensors = r.vector(subgraph(0)).map((at) => {
        const t = r.table(r.deref(at));
        return { shape: t(0) ? r.deref(t(0)) : 0, signature: t(7) ? r.deref(t(7)) : 0, buffer: t(2) ? r.u32(t(2)) : 0 };
    });
    const ints = (field) => (field ? r.vector(field).map((at) => r.i32(at)) : []);
    const ops = r.vector(subgraph(3)).map((at) => {
        const t = r.table(r.deref(at));
        return { code: codes[t(0) ? r.u32(t(0)) : 0], inputs: ints(t(1)) };
    });
    const inputs = ints(subgraph(1));
    return { r, data, tensors, ops, inputs };
}
/** TFLite's code for a bilinear resize. */
const RESIZE_BILINEAR = 23;
/** A tensor's shape, from where its vector is. */
function shapeAt(r, at) {
    if (!at)
        return [];
    return Array.from({ length: r.u32(at) }, (_, k) => r.i32(at + 4 + 4 * k));
}
/** The picture a model looks at: its width and height, from its input's shape [1, height, width, 3]. */
function modelPictureSize(bytes) {
    const { r, tensors, inputs } = anatomy(bytes);
    const shape = shapeAt(r, tensors[inputs[0]]?.shape ?? 0);
    if (shape.length !== 4 || shape[0] !== 1 || shape[3] !== 3)
        throw new Error(`The sky model takes a tensor of shape [${shape.join(', ')}], not one picture.`);
    return [shape[2], shape[1]];
}
/**
 * The model laid out for pictures as wide as it was high, and as high as it
 * was wide: a copy of `bytes` in which every picture-sized tensor [1, H, W,
 * C] (one not held in the file: the weights are left alone) is [1, W, H,
 * C], and each bilinear resize goes to the swapped size. The convolutions
 * are the same, so the network looks at an upright landscape picture as it
 * looks at an upright portrait one. Refuses a model it would break: one with
 * an operator that depends on the picture's shape otherwise (a reshape), or
 * a resize to a size that is not a constant.
 */
function landscapeModel(bytes) {
    const out = bytes.slice();
    const { r, data, tensors, ops } = anatomy(out);
    const constant = (buffer) => buffer > 0 && (data[buffer]?.length ?? 0) > 0;
    // A reshape (22) or a strided slice (45) would need its own constants changed.
    for (const op of ops) {
        if (op.code === 22 || op.code === 45)
            throw new Error('The sky model reshapes its pictures: it cannot be laid out for landscape.');
    }
    const swapped = new Set();
    for (const tensor of tensors) {
        if (constant(tensor.buffer))
            continue;
        for (const at of [tensor.shape, tensor.signature]) {
            if (!at || swapped.has(at) || r.u32(at) !== 4)
                continue;
            const height = r.i32(at + 8);
            const width = r.i32(at + 12);
            if (r.i32(at + 4) !== 1 || height === width)
                continue;
            r.view.setInt32(at + 8, width, true);
            r.view.setInt32(at + 12, height, true);
            swapped.add(at);
        }
    }
    for (const op of ops) {
        if (op.code !== RESIZE_BILINEAR)
            continue;
        const sizes = data[tensors[op.inputs[1]]?.buffer ?? 0];
        if (!sizes || sizes.length !== 8)
            throw new Error('The sky model resizes to a size it works out: it cannot be laid out for landscape.');
        const height = r.i32(sizes.at);
        const width = r.i32(sizes.at + 4);
        r.view.setInt32(sizes.at, width, true);
        r.view.setInt32(sizes.at + 4, height, true);
    }
    return out;
}

/**
 * The sky, found by 8th Wall's sky model (run by Google's MediaPipe) in the
 * camera's picture of a session, and kept in that session's world.
 *
 * The sky rides on the session: every frame drawn in which a new camera
 * frame came, the model looks at it (on the page, before the scene is
 * drawn) unless it looked a moment ago, turned so that the sky is at the top
 * whichever way the phone is held. What it saw is steadied from look to look
 * (`view.ts`) and written into a map of the world's directions (`map.ts`),
 * which says where the sky is beyond the edge of the last look. `SkyMask`
 * (`shader.ts`) hands both to Three.js, so that a new sky, or anything far
 * off, is drawn only where the real sky is, behind roofs and trees.
 *
 * @example
 * ```ts
 * const sky = await Sky.create({ session, mediapipe, model });
 * const mask = new SkyMask(THREE, sky);
 * scene.add(new SkyLayer(THREE, mask, { fragment: NIGHT }).object);
 * mask.apply(balloon.material);
 * ```
 */
/** The view is let go when no camera frame has come for this long (the session ended, or the camera stalled). */
const STALE_MS = 500;
/** The model looks at no more than a third of the frames' time, unless the page says otherwise (`every`). */
const BUSY_SHARE = 3;
class Sky {
    /**
     * Set the sky up on a session, before the tap that starts it: MediaPipe's
     * runtime and the sky model begin to load at once (14 MB the first time,
     * about 6 MB over the wire where the server compresses the WebAssembly;
     * the runtime is shared with the face and hands modules). The sky is
     * looked for whenever the session runs, once the model is ready.
     */
    static async create(options) {
        const sky = new Sky(options);
        // A failure is told through `loading`, `onError` and `error`.
        sky.prepare().catch(() => undefined);
        return sky;
    }
    constructor(options) {
        /** The sky as the last look saw it, steadied. */
        this.view = new SkyView();
        /** Where the sky has been seen, all round. */
        this.map = new SkyMap();
        this.lastSession = null;
        /** Whether each session's world was levelled at the last frame drawn. */
        this.levelledBefore = new Map();
        /** The model's bytes as fetched, for the copy laid out for landscape. */
        this.modelBytes = null;
        this.portrait = null;
        /** The model laid out for landscape pictures, made the first time one is wanted. */
        this.wide = null;
        this.wideComing = false;
        this.coming = null;
        this.failure = null;
        /** While the processor is being tried after the graphics chip failed. */
        this.switching = false;
        this.closed = false;
        this.turn = 0;
        this.lastLook = -Infinity;
        /** When the last look began (page time). */
        this.lastLookAt = -Infinity;
        /** Whether the model has looked at all where it runs now. */
        this.warm = false;
        /** When the last camera frame came (page time), to let go of the view when frames stop. */
        this.lastCameraFrame = -Infinity;
        this.looks = new LastSecond();
        this.canvases = new Map();
        this.scratch = null;
        this.frames = new Callbacks();
        this.errors = new Callbacks();
        const { mediapipe, model } = options;
        const sessions = Array.isArray(options.session) ? options.session : [options.session];
        if (!sessions.length || sessions.some((session) => !session || typeof session.cameraFrame !== 'function' || typeof session.onFrame !== 'function')) {
            throw new ARSessionError('The sky needs a session to look in: the AR session (the back camera).');
        }
        if (!mediapipe || !model)
            throw new ARSessionError('The sky needs where MediaPipe (mediapipe) and the sky model (model) are hosted.');
        this.sessions = sessions;
        this.files = mediapipe;
        this.smoothing = Math.max(0, Math.min(1, options.smoothing ?? 0.5));
        this.every = typeof options.every === 'number' && options.every >= 0 ? options.every : null;
        this.factory = options.segmenter ?? loadSkySegmenter;
        this.chosen = (options.delegate ?? 'auto') === 'auto';
        this.load = new ModelLoad({
            name: 'sky',
            files: mediapipe,
            model,
            modelSize: options.modelSize,
            delegate: options.delegate ?? 'auto',
            make: (bytes, delegate) => {
                this.modelBytes = bytes.model;
                return this.factory({ files: mediapipe, model: bytes.model, wasm: bytes.wasm, delegate });
            },
        });
        this.stops = sessions.map((session) => session.onFrame(() => this.frame(session)));
        for (const session of sessions) {
            if (typeof session.onReset === 'function')
                this.stops.push(session.onReset(() => this.forget()));
        }
    }
    /** Load MediaPipe and the model (begun by `create`). Rejects with a message for people. */
    prepare() {
        if (!this.coming) {
            this.coming = this.load.load();
            this.coming.then((segmenter) => {
                if (this.closed) {
                    segmenter.close();
                    return;
                }
                this.portrait = segmenter;
                this.load.settle('ready');
            }, (err) => {
                this.failure = err;
                this.load.settle('failed');
                this.tell(err);
            });
        }
        return this.coming.then(() => undefined);
    }
    /** Whether the model is ready, so that the sky is looked for whenever the session runs. */
    get ready() {
        return this.portrait !== null;
    }
    /** Why the sky cannot be looked for (a message for people, `ARSessionError`), or null. */
    get error() {
        return this.failure;
    }
    /** How far MediaPipe's runtime and the sky model have come (see `FaceSession.loading`). */
    get loading() {
        return this.load.loading;
    }
    /** Called at once with how loading stands, then whenever that changes. Returns a function that stops it. */
    onLoading(callback) {
        return this.load.onLoading(callback);
    }
    /** How much of the camera's view was sky in the last look, 0 to 1. */
    get share() {
        return this.view.share;
    }
    /**
     * How likely a direction in the world is sky (any length): as the last look
     * saw it, or where it did not see it, as the map remembers it; null where
     * neither knows.
     */
    skyAt(direction) {
        return this.view.skyAlong(direction) ?? this.map.skyAt(direction);
    }
    /** What the sky reports about itself, for a readout. */
    get details() {
        const now = performance.now();
        return {
            delegate: this.portrait?.delegate ?? null,
            modelMs: this.looks.average(),
            looksPerSecond: this.looks.rate(now),
            share: this.view.share,
            turn: this.view.framing?.turn ?? this.turn,
        };
    }
    /** Called with every frame drawn, once the sky of that frame is known, before the scene is drawn. Returns a function that stops it. */
    onFrame(callback) {
        return this.frames.add(callback);
    }
    /** Called when the model cannot be loaded, or fails on a frame. */
    onError(callback) {
        return this.errors.add(callback);
    }
    /** Forget the sky seen so far (the world starts afresh, or another camera runs). */
    forget() {
        this.view.forget();
        this.map.forget();
    }
    /** Stop looking for the sky, and let the model go. */
    close() {
        if (this.closed)
            return;
        this.closed = true;
        for (const stop of this.stops)
            stop();
        this.portrait?.close();
        this.wide?.close();
        this.portrait = null;
        this.wide = null;
        this.forget();
    }
    // ------------------------------------------------------------ each frame
    frame(session) {
        if (this.closed)
            return;
        const time = performance.now();
        // The world levelled since the sky was seen has turned under it (on the
        // engine, by as much as the phone was tilted at the start): what was
        // seen lies in the old world's directions. On a slow machine no look
        // came between the turn and a reading, and the sky 40 degrees up ahead
        // was read where the old world had it, out of the view (CI, 2026-12-16).
        const levelled = session.levelled;
        if (typeof levelled === 'boolean') {
            if (levelled && this.levelledBefore.get(session) === false)
                this.forget();
            this.levelledBefore.set(session, levelled);
        }
        const frame = session.cameraFrame();
        let looked = false;
        if (frame) {
            if (session !== this.lastSession) {
                // Another camera, another world.
                this.lastSession = session;
                this.forget();
            }
            this.lastCameraFrame = time;
            if (this.portrait && !this.switching && this.due(time))
                looked = this.look(frame);
        }
        else if (this.view.framing && time - this.lastCameraFrame > STALE_MS) {
            this.view.forget();
        }
        this.frames.callSafely({ time, looked, share: this.view.share });
    }
    /** Whether the model may look again: not while it would take more than its share of the time. */
    due(time) {
        const least = this.every ?? BUSY_SHARE * this.looks.average();
        return time - this.lastLookAt >= least;
    }
    /** Look at a camera frame. */
    look(frame) {
        const rotation = matrixOf(frame.rotation);
        this.turn = uprightTurn(rotation, this.turn);
        const wide = wantsLandscape(frame, this.turn);
        if (wide && !this.wide && !this.wideComing)
            this.makeWide();
        const segmenter = wide && this.wide ? this.wide : this.portrait;
        if (!segmenter)
            return false;
        const framing = chooseFraming(frame, rotation, this.turn, wide && this.wide !== null);
        if (framing.modelWidth !== segmenter.size[0] || framing.modelHeight !== segmenter.size[1])
            return false;
        const began = performance.now();
        this.lastLookAt = began;
        // MediaPipe needs its times to grow from one frame to the next.
        const at = Math.max(frame.time, this.lastLook + 1);
        this.lastLook = at;
        let context;
        try {
            context = this.canvas(framing.modelWidth, framing.modelHeight);
            drawForModel(context, frame.image, framing, () => this.scratchCanvas());
        }
        catch (err) {
            // It would fail the same way on every frame.
            this.giveUp(err instanceof ARSessionError ? err : new ARSessionError('The camera\'s picture could not be drawn for the sky model.', err));
            return false;
        }
        let result;
        try {
            result = segmenter.segment(context.canvas, at);
        }
        catch (err) {
            this.modelFailed(segmenter, err);
            return false;
        }
        // (The first look sets the model up as well: counted, it kept the next
        // one waiting for three times as long.)
        this.looks.note(performance.now(), this.warm ? performance.now() - began : null);
        this.warm = true;
        if (result.width !== framing.modelWidth || result.height !== framing.modelHeight)
            return false;
        this.view.take({ sky: result.sky, classes: result.classes, framing, time: frame.time }, this.smoothing);
        this.map.take(this.view);
        return true;
    }
    /** Make the model laid out for landscape pictures, where it runs now. */
    makeWide() {
        const bytes = this.modelBytes;
        const delegate = this.portrait?.delegate;
        if (!bytes || !delegate)
            return;
        this.wideComing = true;
        let model;
        try {
            model = landscapeModel(bytes);
        }
        catch (err) {
            // The portrait model then looks at the middle of wide pictures, for good.
            console.warn('The sky model could not be laid out for landscape pictures: it looks at their middle instead.', err);
            return;
        }
        this.factory({ files: this.files, model, delegate }).then((segmenter) => {
            if (this.closed)
                segmenter.close();
            else
                this.wide = segmenter;
        }, (err) => console.warn('The sky model laid out for landscape pictures did not start: it looks at their middle instead.', err));
    }
    /** The model failed on a frame: on the graphics chip, chosen here, the processor is tried; otherwise the sky is given up. */
    modelFailed(segmenter, err) {
        const delegate = segmenter.delegate;
        for (const model of [this.portrait, this.wide]) {
            try {
                model?.close();
            }
            catch {
                // It failed already.
            }
        }
        this.portrait = null;
        this.wide = null;
        this.wideComing = false;
        this.looks.clear();
        this.warm = false;
        if (delegate === 'gpu' && this.chosen) {
            console.warn('The sky model failed on the graphics chip, so it runs on the processor.', err);
            this.switching = true;
            this.load.make('cpu').then((next) => {
                this.switching = false;
                if (this.closed)
                    next.close();
                else
                    this.portrait = next;
            }, (failed) => {
                this.switching = false;
                this.giveUp(failed);
            });
            return;
        }
        this.giveUp(new ARSessionError('The sky model stopped working. Reload the page to try again.', err));
    }
    /** Stop looking for the sky, saying why. */
    giveUp(err) {
        for (const model of [this.portrait, this.wide]) {
            try {
                model?.close();
            }
            catch {
                // It failed already.
            }
        }
        this.portrait = null;
        this.wide = null;
        this.failure = err;
        this.load.settle('failed');
        this.tell(err);
    }
    tell(err) {
        if (this.errors.size)
            this.errors.callSafely(err);
        else
            console.error(err);
    }
    /** A canvas of the model's picture's size. */
    canvas(width, height) {
        const key = `${width}x${height}`;
        let context = this.canvases.get(key);
        if (!context) {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const made = canvas.getContext('2d');
            if (!made)
                throw new ARSessionError('This browser cannot draw the camera\'s picture for the sky model.');
            context = made;
            this.canvases.set(key, context);
        }
        return context;
    }
    /** A canvas the size of a frame, for one given as `ImageData`. */
    scratchCanvas() {
        if (!this.scratch) {
            const made = document.createElement('canvas').getContext('2d');
            if (!made)
                throw new ARSessionError('This browser cannot draw the camera\'s picture for the sky model.');
            this.scratch = made;
        }
        return this.scratch;
    }
}

/**
 * The sky handed to Three.js: a mask any material can be drawn through, and
 * a layer that draws a new sky where the real one is. Made with the page's
 * own copy of Three.js; the module imports none.
 *
 * The mask is two textures and a few uniforms (`SkyMask`): the last look,
 * steadied, with how it was taken (so that a direction in the world is
 * looked up where that look saw it, exactly where the camera's picture shows
 * it), and the map of where the sky has been seen all round, for directions
 * outside that look (and where it was not seen lately, what was seen beside
 * it at the same height says: `SkyMap.pack`). `SKY_GLSL` holds the
 * functions that read them: `quarSkyAt(direction)` is how much a direction
 * in the world is sky, 0 to 1.
 *
 * `SkyLayer` is drawn before anything else, all over the view: where the sky
 * is, the page's new sky; elsewhere, what the page lays over the rest of the
 * picture (a dark blue for night, say), or nothing. Things far off are given
 * the mask (`SkyMask.apply`) so that they show only where the sky is, behind
 * roofs and trees.
 */
/** The view's texture: room for the model's picture either way round. */
const VIEW_SIZE = MODEL_LONG;
/**
 * GLSL for reading the sky (the uniforms of `SkyMask.uniforms`):
 * `quarSkyMasks(direction)` gives, for a direction in the world (any
 * length), how much it is sky (x) and ground (y), each 0 to 1, and how much
 * of it the last look saw (z); `quarSkyAt(direction)` the first alone.
 */
const SKY_GLSL = /* glsl */ `
uniform sampler2D quarSkyView;
uniform sampler2D quarSkyMap;
uniform mat3 quarSkyCamera;
uniform vec4 quarSkyLens;
uniform mat3 quarSkyToView;
uniform vec2 quarSkyViewSize;
uniform float quarSkyFresh;
uniform vec2 quarSkyEdges;

vec3 quarSkyMasks(vec3 direction) {
  vec3 seen = vec3(0.0);
  // Where the last look saw this direction: in the camera's axes, then its
  // frame's pixels, then the model's.
  vec3 c = quarSkyCamera * direction;
  if (quarSkyFresh > 0.5 && c.z < -1e-5) {
    vec2 frame = vec2(quarSkyLens.z + quarSkyLens.x * c.x / -c.z, quarSkyLens.w - quarSkyLens.y * c.y / -c.z);
    vec2 px = (quarSkyToView * vec3(frame, 1.0)).xy;
    vec2 inside = min(px, quarSkyViewSize - px);
    float within = clamp(min(inside.x, inside.y) / 3.0, 0.0, 1.0);
    if (within > 0.0) seen = vec3(texture2D(quarSkyView, px / ${VIEW_SIZE.toFixed(1)}).rg, within);
  }
  // Elsewhere, the map: where the sky was seen lately, or is guessed from
  // what was seen beside it (its second byte says how far it is trusted).
  float lon = atan(direction.x, -direction.z);
  float lat = asin(clamp(direction.y / max(length(direction), 1e-6), -1.0, 1.0));
  vec2 kept = texture2D(quarSkyMap, vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.1415927)).rg;
  float remembered = kept.r * smoothstep(0.15, 0.45, kept.g);
  float sky = mix(remembered, seen.x, seen.z);
  float ground = seen.y * seen.z;
  return vec3(smoothstep(quarSkyEdges.x, quarSkyEdges.y, sky), smoothstep(quarSkyEdges.x, quarSkyEdges.y, ground), seen.z);
}

float quarSkyAt(vec3 direction) {
  return quarSkyMasks(direction).x;
}
`;
/** Where a mesh's point is in the world, for the mask (after Three.js's `project_vertex`). */
const WORLD_VERTEX = /* glsl */ `
  vec4 quarSkyPoint = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    quarSkyPoint = batchingMatrix * quarSkyPoint;
  #endif
  #ifdef USE_INSTANCING
    quarSkyPoint = instanceMatrix * quarSkyPoint;
  #endif
  vQuarSkyWorld = (modelMatrix * quarSkyPoint).xyz;
`;
/**
 * The sky as textures and uniforms for Three.js, kept up to date with every
 * look. One mask serves every material drawn through it.
 */
class SkyMask {
    constructor(THREE, sky, options = {}) {
        this.THREE = THREE;
        this.sky = sky;
        /** The GLSL that reads them (`SKY_GLSL`). */
        this.glsl = SKY_GLSL;
        this.viewData = new Uint8Array(VIEW_SIZE * VIEW_SIZE * 2);
        this.mapData = new Uint8Array(MAP_WIDTH * MAP_HEIGHT * 2);
        this.viewVersion = -1;
        /** The materials drawn through it already. */
        this.masked = new WeakSet();
        this.mapVersion = -1;
        this.shape = '';
        const view = new THREE.DataTexture(this.viewData, VIEW_SIZE, VIEW_SIZE, THREE.RGFormat, THREE.UnsignedByteType);
        const map = new THREE.DataTexture(this.mapData, MAP_WIDTH, MAP_HEIGHT, THREE.RGFormat, THREE.UnsignedByteType);
        for (const texture of [view, map]) {
            texture.minFilter = THREE.LinearFilter;
            texture.magFilter = THREE.LinearFilter;
            texture.generateMipmaps = false;
            texture.needsUpdate = true;
        }
        // Round the world, and round again.
        map.wrapS = THREE.RepeatWrapping;
        const [low, high] = options.edges ?? [0.35, 0.65];
        this.uniforms = {
            quarSkyView: { value: view },
            quarSkyMap: { value: map },
            quarSkyCamera: { value: new THREE.Matrix3() },
            quarSkyLens: { value: new THREE.Vector4(1, 1, 0, 0) },
            quarSkyToView: { value: new THREE.Matrix3() },
            quarSkyViewSize: { value: new THREE.Vector2(1, 1) },
            quarSkyFresh: { value: 0 },
            quarSkyEdges: { value: new THREE.Vector2(low, Math.max(high, low + 1e-3)) },
        };
        this.stop = sky.onFrame(() => this.update());
        this.update();
    }
    /** Bring the textures and uniforms up to date with the sky's last look (done with every frame the sky is told of). */
    update() {
        const { view, map } = this.sky;
        const u = this.uniforms;
        if (view.version !== this.viewVersion) {
            this.viewVersion = view.version;
            const framing = view.framing;
            u.quarSkyFresh.value = framing ? 1 : 0;
            if (framing) {
                const { modelWidth: w, modelHeight: h } = framing;
                const shape = `${w}x${h}`;
                if (shape !== this.shape) {
                    this.viewData.fill(0);
                    this.shape = shape;
                }
                const data = this.viewData;
                for (let j = 0; j < h; j += 1) {
                    for (let i = 0; i < w; i += 1) {
                        const k = j * w + i;
                        const b = (j * VIEW_SIZE + i) * 2;
                        data[b] = Math.round(Math.max(0, Math.min(1, view.sky[k])) * 255);
                        data[b + 1] = Math.round(Math.max(0, Math.min(1, view.ground[k])) * 255);
                    }
                }
                u.quarSkyView.value.needsUpdate = true;
                const r = framing.rotation;
                // From the world to the camera's axes: the rotation transposed.
                u.quarSkyCamera.value.set(r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]);
                u.quarSkyLens.value.set(framing.fx, framing.fy, framing.cx, framing.cy);
                const [a, b, c, d, e, f] = framing.toModel;
                u.quarSkyToView.value.set(a, c, e, b, d, f, 0, 0, 1);
                u.quarSkyViewSize.value.set(w, h);
            }
        }
        if (map.version !== this.mapVersion) {
            this.mapVersion = map.version;
            map.pack(this.mapData);
            u.quarSkyMap.value.needsUpdate = true;
        }
    }
    /**
     * Draw a material only where the sky is: its alpha is multiplied by how
     * much the direction from the camera to each of its points is sky, so that
     * what it covers shows behind roofs and trees. For Three.js's own materials
     * (a `ShaderMaterial` includes `SKY_GLSL` and multiplies by `quarSkyAt`
     * itself). The material is made transparent.
     */
    apply(material) {
        if (material.isShaderMaterial) {
            throw new ARSessionError('A ShaderMaterial is drawn through the sky by including the mask\'s GLSL (SKY_GLSL) and its uniforms, and multiplying by quarSkyAt(direction).');
        }
        // Once is enough, however many meshes share it: a second time would put
        // the same GLSL in again, and it would no longer compile.
        if (this.masked.has(material))
            return;
        this.masked.add(material);
        const uniforms = this.uniforms;
        const before = material.onBeforeCompile;
        const key = material.customProgramCacheKey;
        material.onBeforeCompile = function (shader, renderer) {
            before.call(this, shader, renderer);
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = shader.vertexShader
                .replace('void main() {', 'varying vec3 vQuarSkyWorld;\nvoid main() {')
                .replace('#include <project_vertex>', `#include <project_vertex>\n${WORLD_VERTEX}`);
            const masked = '  gl_FragColor.a *= quarSkyAt(normalize(vQuarSkyWorld - cameraPosition));\n';
            let fragment = shader.fragmentShader.replace('void main() {', `varying vec3 vQuarSkyWorld;\n${SKY_GLSL}\nvoid main() {`);
            if (fragment.includes('#include <premultiplied_alpha_fragment>')) {
                fragment = fragment.replace('#include <premultiplied_alpha_fragment>', `${masked}#include <premultiplied_alpha_fragment>`);
            }
            else if (fragment.includes('#include <dithering_fragment>')) {
                fragment = fragment.replace('#include <dithering_fragment>', `${masked}#include <dithering_fragment>`);
            }
            else {
                fragment = fragment.replace(/\}\s*$/, `${masked}}`);
            }
            shader.fragmentShader = fragment;
        };
        material.customProgramCacheKey = function () {
            return `quar-sky:${key.call(this)}`;
        };
        material.transparent = true;
        material.needsUpdate = true;
    }
    /** Stop following the sky, and let the textures go. */
    dispose() {
        this.stop();
        this.uniforms.quarSkyView.value.dispose();
        this.uniforms.quarSkyMap.value.dispose();
    }
}
/**
 * A new sky, drawn all over the view before anything else: the page's sky
 * where the real sky is, and what it lays over the rest of the picture
 * elsewhere. It goes in the scene like anything else (`object`); it keeps
 * itself round the camera.
 */
class SkyLayer {
    constructor(THREE, mask, options) {
        if (!options || typeof options.fragment !== 'string' || !/\bskyColour\s*\(/.test(options.fragment)) {
            throw new ARSessionError('A sky layer needs GLSL that defines vec4 skyColour(vec3 direction).');
        }
        const ground = /\bgroundColour\s*\(/.test(options.fragment);
        this.material = new THREE.ShaderMaterial({
            uniforms: { ...mask.uniforms, ...(options.uniforms ?? {}) },
            vertexShader: /* glsl */ `
        varying vec3 vQuarSkyWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vQuarSkyWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
            fragmentShader: /* glsl */ `
        varying vec3 vQuarSkyWorld;
        ${SKY_GLSL}
        ${options.fragment}
        ${ground ? '' : 'vec4 groundColour(vec3 direction, float ground) { return vec4(0.0); }'}
        void main() {
          vec3 direction = normalize(vQuarSkyWorld - cameraPosition);
          vec3 masks = quarSkyMasks(direction);
          // Each colour is worked out only where it shows.
          vec4 under = masks.x < 0.999 ? groundColour(direction, masks.y) : vec4(0.0);
          vec4 over = masks.x > 0.001 ? skyColour(direction) : vec4(0.0);
          gl_FragColor = mix(under, over, masks.x);
        }
      `,
            side: THREE.BackSide,
            depthTest: false,
            depthWrite: false,
            // Drawn first, among the opaque, with its colours premultiplied: what
            // is drawn after it lies over it.
            transparent: false,
            blending: THREE.CustomBlending,
            blendEquation: THREE.AddEquation,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            blendSrcAlpha: THREE.OneFactor,
            blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
            toneMapped: false,
        });
        const object = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), this.material);
        object.name = 'quar-sky-layer';
        object.frustumCulled = false;
        object.renderOrder = -1e6;
        object.onBeforeRender = (_renderer, _scene, camera) => {
            // Round the camera, between its near and far planes.
            object.position.setFromMatrixPosition(camera.matrixWorld);
            const lens = camera;
            const near = typeof lens.near === 'number' ? lens.near : 0.1;
            const far = typeof lens.far === 'number' ? lens.far : 1000;
            object.scale.setScalar((near + far) / 2);
            object.updateMatrixWorld();
        };
        this.object = object;
    }
    dispose() {
        this.object.geometry.dispose();
        this.material.dispose();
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
 * The sky in an A-Frame scene (tried with A-Frame 1.8), on the scene's AR
 * session (`quar-ar`, the back camera). Three components:
 *
 * - `quar-sky`, on `<a-scene>` beside `quar-ar`: looks for the sky in the
 *   session's camera.
 * - `quar-sky-layer`: draws a new sky where the real one is, from a picture
 *   (`src`, an equirectangular panorama, as `a-sky` takes) or from two
 *   colours (`top` and `horizon`), and darkens the rest of the picture by
 *   `dim` (0 to 1, in `dimColour`). Put it on an entity of its own.
 * - `quar-sky-mask`: draws its entity's meshes (and its children's) only
 *   where the sky is, so that what is far off shows behind roofs and trees.
 *
 * Register them once, before A-Frame starts the scene (from a module script,
 * before anything is awaited), after or before the session's own.
 *
 * @example
 * ```html
 * <a-scene embedded quar-ar quar-sky xr-mode-ui="enabled: false" device-orientation-permission-ui="enabled: false">
 *   <a-entity camera="far: 3000"></a-entity>
 *   <a-entity quar-sky-layer="top: #0b1030; horizon: #3b3f7a; dim: 0.4"></a-entity>
 *   <a-sphere quar-sky-mask position="0 300 -800" radius="60" color="#f4ecd8"></a-sphere>
 * </a-scene>
 * <script type="module">
 *   registerAFrame(AFRAME, { engine: loadEngine });
 *   registerSkyAFrame(AFRAME, { mediapipe, model });
 * </script>
 * ```
 */
/** The components' names. */
const SKY_AFRAME_COMPONENTS = ['quar-sky', 'quar-sky-layer', 'quar-sky-mask'];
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
/** The sky of a scene with `quar-sky`, once its session is made. */
function aframeSky(scene) {
    const found = made.get(scene);
    return found ? Promise.resolve(found.sky) : waitingFor(scene).promise;
}
/** The mask of a scene's sky, for materials of the page's own (`SkyMask.apply`, or its uniforms and GLSL). */
function aframeSkyMask(scene) {
    const found = made.get(scene);
    if (found)
        return Promise.resolve(found.mask);
    return waitingFor(scene).promise.then(() => {
        const now = made.get(scene);
        if (!now)
            throw new ARSessionError('The scene\'s sky was let go before its mask was asked for.');
        return now.mask;
    });
}
function madeFor(el) {
    const scene = el.sceneEl;
    return scene ? made.get(scene) ?? null : null;
}
const DELEGATES = ['auto', 'gpu', 'cpu'];
/** A colour as GLSL, from what an attribute gives (#rgb, #rrggbb or a name Three.js knows). */
function colourGlsl(THREE, value) {
    const colour = new THREE.Color();
    try {
        colour.setStyle(value, THREE.NoColorSpace);
    }
    catch {
        colour.set(0, 0, 0);
    }
    return `vec3(${colour.r.toFixed(4)}, ${colour.g.toFixed(4)}, ${colour.b.toFixed(4)})`;
}
/** An image an attribute names: an element, or a selector of one. */
function imageOf(value) {
    let found = value;
    if (typeof value === 'string') {
        const text = value.trim();
        if (!text)
            return null;
        found = text.startsWith('#') ? document.querySelector(text) : null;
        if (!found) {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.src = text;
            found = img;
        }
    }
    if (found instanceof HTMLImageElement || found instanceof HTMLCanvasElement || found instanceof HTMLVideoElement)
        return found;
    return null;
}
/**
 * Register the components with A-Frame (`AFRAME`), with the sky's options for
 * every scene that has `quar-sky` (its own attributes `delegate` and
 * `smoothing` come first). Call it once, before A-Frame starts the scene; a
 * second call changes nothing.
 */
function registerSkyAFrame(aframe, options) {
    if (aframe.components['quar-sky'])
        return;
    const { THREE } = aframe;
    const scene = {
        schema: {
            delegate: { type: 'string', default: '' },
            smoothing: { type: 'number', default: -1 },
        },
        sceneOnly: true,
        init() {
            this.made = null;
            this.stopWaiting = null;
            const el = this.el;
            const entry = waitingFor(el);
            const failed = (err) => {
                entry.reject(err);
                el.emit('quar-error', { error: err }, false);
                console.error(err);
            };
            if (!el.hasAttribute('quar-ar')) {
                failed(new ARSessionError('quar-sky looks for the sky in the camera of the scene\'s AR session: give the scene quar-ar as well.'));
                return;
            }
            const { delegate, smoothing } = this.data;
            if (delegate && !DELEGATES.includes(delegate)) {
                failed(new ARSessionError(`quar-sky: delegate is 'auto', 'gpu' or 'cpu', not '${delegate}'.`));
                return;
            }
            const begin = (session) => {
                Sky.create({
                    ...options,
                    session,
                    ...(delegate ? { delegate: delegate } : {}),
                    ...(smoothing >= 0 ? { smoothing } : {}),
                }).then((sky) => {
                    if (waiting.get(el) !== entry) {
                        // Removed while it was being made.
                        sky.close();
                        return;
                    }
                    const both = { sky, mask: new SkyMask(THREE, sky) };
                    this.made = both;
                    made.set(el, both);
                    entry.resolve(sky);
                    el.emit('quar-sky-ready', { sky, mask: both.mask }, false);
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
            this.made?.mask.dispose();
            this.made?.sky.close();
            this.made = null;
            made.delete(this.el);
            waiting.delete(this.el);
        },
    };
    const layer = {
        schema: {
            // An equirectangular panorama: an <img> by selector, or an address.
            src: { default: '' },
            top: { type: 'string', default: '#0d1b4b' },
            horizon: { type: 'string', default: '#5a6fb0' },
            // Degrees: turns the panorama about the up axis.
            turn: { type: 'number', default: 0 },
            opacity: { type: 'number', default: 1 },
            dim: { type: 'number', default: 0 },
            dimColour: { type: 'string', default: '#000000' },
        },
        init() {
            this.layer = null;
            this.on = null;
            this.texture = null;
        },
        update() {
            // Made afresh at the next tick, as the attributes now say.
            this.on = null;
        },
        tick() {
            const found = madeFor(this.el);
            if (!found || this.on === found.mask)
                return;
            this.on = found.mask;
            if (this.layer) {
                this.el.removeObject3D('quar-sky-layer');
                this.layer.dispose();
                this.layer = null;
            }
            this.texture?.dispose();
            this.texture = null;
            const { src, top, horizon, turn, opacity, dim, dimColour } = this.data;
            const picture = imageOf(src);
            const uniforms = {};
            let sky;
            if (picture) {
                const texture = picture instanceof HTMLVideoElement ? new THREE.VideoTexture(picture) : new THREE.Texture(picture);
                // Read as it is shown: the layer's colours go out unconverted.
                texture.colorSpace = THREE.NoColorSpace;
                texture.wrapS = THREE.RepeatWrapping;
                texture.minFilter = THREE.LinearFilter;
                texture.generateMipmaps = false;
                const ready = () => (texture.needsUpdate = true);
                if (picture instanceof HTMLImageElement && !picture.complete)
                    picture.addEventListener('load', ready, { once: true });
                else
                    ready();
                this.texture = texture;
                uniforms.quarSkyPicture = { value: texture };
                sky = /* glsl */ `
          uniform sampler2D quarSkyPicture;
          vec4 skyColour(vec3 d) {
            float lon = atan(d.x, -d.z) + ${((turn * Math.PI) / 180).toFixed(5)};
            vec2 uv = vec2(lon / 6.2831853 + 0.5, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.1415927);
            return vec4(texture2D(quarSkyPicture, uv).rgb, 1.0) * ${Math.max(0, Math.min(1, opacity)).toFixed(4)};
          }`;
            }
            else {
                sky = /* glsl */ `
          vec4 skyColour(vec3 d) {
            float up = clamp(d.y, 0.0, 1.0);
            return vec4(mix(${colourGlsl(THREE, horizon)}, ${colourGlsl(THREE, top)}, sqrt(up)), 1.0) * ${Math.max(0, Math.min(1, opacity)).toFixed(4)};
          }`;
            }
            const ground = dim > 0
                ? /* glsl */ `
          vec4 groundColour(vec3 d, float ground) {
            return vec4(${colourGlsl(THREE, dimColour)}, 1.0) * ${Math.max(0, Math.min(1, dim)).toFixed(4)};
          }`
                : '';
            this.layer = new SkyLayer(THREE, found.mask, { fragment: sky + ground, uniforms });
            this.el.setObject3D('quar-sky-layer', this.layer.object);
        },
        remove() {
            this.el.removeObject3D('quar-sky-layer');
            this.layer?.dispose();
            this.layer = null;
            this.texture?.dispose();
            this.texture = null;
            this.on = null;
        },
    };
    const masked = {
        init() {
            this.on = null;
            this.masked = new WeakSet();
        },
        tick() {
            const found = madeFor(this.el);
            if (!found)
                return;
            if (this.on !== found.mask) {
                this.on = found.mask;
                this.masked = new WeakSet();
            }
            // Every mesh under the entity, models loaded later included.
            this.el.object3D.traverse((object) => {
                const mesh = object;
                if (!mesh.isMesh)
                    return;
                for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                    if (this.masked.has(material))
                        continue;
                    this.masked.add(material);
                    try {
                        found.mask.apply(material);
                    }
                    catch (err) {
                        console.warn(`quar-sky-mask: ${err instanceof Error ? err.message : String(err)}`);
                    }
                }
            });
        },
    };
    aframe.registerComponent('quar-sky', scene);
    aframe.registerComponent('quar-sky-layer', layer);
    aframe.registerComponent('quar-sky-mask', masked);
}

export { ARSessionError, GROUND_CLASSES, MAP_HEIGHT, MAP_WIDTH, MODEL_LONG, MODEL_SHORT, MOST_SQUEEZE, SKY_AFRAME_COMPONENTS, SKY_CLASSES, SKY_GLSL, Sky, SkyLayer, SkyMap, SkyMask, SkyView, aframeSky, aframeSkyMask, chooseFraming, fetchBytes, hasWasmSimd, hasWebGL2, landscapeModel, lengthToRead, loadSkySegmenter, modelPictureSize, registerSkyAFrame, uprightTurn };
