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
 * Fitting points of a known shape to where they were seen, for the hands
 * module (see `handInCamera` in `geometry.ts`): the place alone that puts
 * them on their lines of sight (`slideOntoSight`), the turn and place
 * together (`placeOnSight`, Levenberg-Marquardt), and the turn that best
 * lays one set of points on another (`bestTurn`, Horn's method).
 *
 * Lines of sight are in the camera's own axes (x right, y down, z ahead),
 * given as x and y over z.
 */
const NO_TURN = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** No point may come nearer the camera than this, in metres. */
const NEAREST$1 = 0.01;
function turned(R, v) {
    return [
        R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
        R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
        R[6] * v[0] + R[7] * v[1] + R[8] * v[2],
    ];
}
/** `A` after `B`: the turn that turns by `B`, then by `A`. */
function after(A, B) {
    const C = new Array(9).fill(0);
    for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 3; j += 1) {
            C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
        }
    }
    return C;
}
/** The turn back. */
function undone(R) {
    return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
}
/** The turn about `w` by its length, in radians. */
function turnAbout(w) {
    const angle = Math.hypot(w[0], w[1], w[2]);
    if (angle < 1e-12)
        return [1, -w[2], w[1], w[2], 1, -w[0], -w[1], w[0], 1];
    const [x, y, z] = [w[0] / angle, w[1] / angle, w[2] / angle];
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const v = 1 - c;
    return [
        c + x * x * v, x * y * v - z * s, x * z * v + y * s,
        y * x * v + z * s, c + y * y * v, y * z * v - x * s,
        z * x * v - y * s, z * y * v + x * s, c + z * z * v,
    ];
}
/** The turn that takes the camera's line of sight straight ahead (0, 0, 1) to `direction` the shortest way. */
function turnFromAhead(direction) {
    const length = Math.hypot(direction[0], direction[1], direction[2]);
    if (!(length > 0))
        return NO_TURN.slice();
    const d = [direction[0] / length, direction[1] / length, direction[2] / length];
    // The axis is (0, 0, 1) x d.
    const axis = [-d[1], d[0], 0];
    const sin = Math.hypot(axis[0], axis[1]);
    if (sin < 1e-12)
        return d[2] > 0 ? NO_TURN.slice() : turnAbout([Math.PI, 0, 0]);
    const angle = Math.atan2(sin, d[2]);
    return turnAbout([(axis[0] / sin) * angle, (axis[1] / sin) * angle, 0]);
}
function middleOf(points) {
    const middle = [0, 0, 0];
    for (const p of points) {
        middle[0] += p[0] / points.length;
        middle[1] += p[1] / points.length;
        middle[2] += p[2] / points.length;
    }
    return middle;
}
/**
 * The move that puts points on their lines of sight, without turning them,
 * by least squares, or null where there is none (every point in one place).
 */
function slideOntoSight(points, sights) {
    // (p + t).x = rx (p + t).z and the same for y: rows [1, 0, -rx] t = rx z - x and [0, 1, -ry] t = ry z - y.
    let a02 = 0;
    let a12 = 0;
    let a22 = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    const n = Math.min(points.length, sights.length);
    for (let i = 0; i < n; i += 1) {
        const [rx, ry] = sights[i];
        const [x, y, z] = points[i];
        const ex = rx * z - x;
        const ey = ry * z - y;
        a02 -= rx;
        a12 -= ry;
        a22 += rx * rx + ry * ry;
        b0 += ex;
        b1 += ey;
        b2 -= rx * ex + ry * ey;
    }
    return solveSymmetric3(n, 0, a02, n, a12, a22, b0, b1, b2);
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
/**
 * The turn that best lays `from` on `to` (each about its own middle, point
 * for point), by Horn's method: the quaternion that is the leading
 * eigenvector of his 4x4 matrix.
 */
function bestTurn(from, to) {
    const cf = middleOf(from);
    const ct = middleOf(to);
    const S = new Array(9).fill(0);
    for (let i = 0; i < Math.min(from.length, to.length); i += 1) {
        const a = [from[i][0] - cf[0], from[i][1] - cf[1], from[i][2] - cf[2]];
        const b = [to[i][0] - ct[0], to[i][1] - ct[1], to[i][2] - ct[2]];
        for (let r = 0; r < 3; r += 1)
            for (let c = 0; c < 3; c += 1)
                S[r * 3 + c] += a[r] * b[c];
    }
    const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S;
    const N = [
        [xx + yy + zz, yz - zy, zx - xz, xy - yx],
        [yz - zy, xx - yy - zz, xy + yx, zx + xz],
        [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
        [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
    ];
    const [w, x, y, z] = leadingEigenvector4(N);
    return [
        w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y),
        2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x),
        2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z,
    ];
}
/** The eigenvector of the largest eigenvalue of a symmetric 4x4 matrix, by Jacobi's method. */
function leadingEigenvector4(matrix) {
    const a = matrix.map((row) => row.slice());
    const v = [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
    ];
    for (let sweep = 0; sweep < 50; sweep += 1) {
        let off = 0;
        let scale = 0;
        for (let p = 0; p < 4; p += 1) {
            scale += a[p][p] * a[p][p];
            for (let q = p + 1; q < 4; q += 1)
                off += a[p][q] * a[p][q];
        }
        if (off <= 1e-30 * (scale + 1e-300))
            break;
        for (let p = 0; p < 3; p += 1) {
            for (let q = p + 1; q < 4; q += 1) {
                if (a[p][q] === 0)
                    continue;
                const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
                const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
                const c = 1 / Math.sqrt(t * t + 1);
                const s = t * c;
                for (let k = 0; k < 4; k += 1) {
                    const [kp, kq] = [a[k][p], a[k][q]];
                    a[k][p] = c * kp - s * kq;
                    a[k][q] = s * kp + c * kq;
                }
                for (let k = 0; k < 4; k += 1) {
                    const [pk, qk] = [a[p][k], a[q][k]];
                    a[p][k] = c * pk - s * qk;
                    a[q][k] = s * pk + c * qk;
                }
                for (let k = 0; k < 4; k += 1) {
                    const [kp, kq] = [v[k][p], v[k][q]];
                    v[k][p] = c * kp - s * kq;
                    v[k][q] = s * kp + c * kq;
                }
            }
        }
    }
    let best = 0;
    for (let i = 1; i < 4; i += 1)
        if (a[i][i] > a[best][best])
            best = i;
    const q = [v[0][best], v[1][best], v[2][best], v[3][best]];
    const length = Math.hypot(...q) || 1;
    return q.map((value) => value / length);
}
/**
 * The turn and place of `points` (a shape, in its own axes) that put them
 * on `sights` (where each was seen), from `start`, by Levenberg-Marquardt:
 * the least squares of how far each falls from its line of sight in the
 * picture, plus `hold` times the sine squared of the angle to `heldTo`.
 * Null where no placement keeps every point in front of the camera.
 */
function placeOnSight(points, sights, start, options = {}) {
    const n = Math.min(points.length, sights.length);
    const scale = options.scale ?? 1;
    const heldTo = options.heldTo;
    const hold = heldTo ? options.hold ?? 0 : 0;
    const iterations = options.iterations ?? 40;
    const offTurn = (R) => {
        // The turn from heldTo to R: (E - E^T) / 2 holds sin(angle) times its axis.
        const E = after(R, undone(heldTo));
        return [(E[7] - E[5]) / 2, (E[2] - E[6]) / 2, (E[3] - E[1]) / 2];
    };
    const sightCost = (R, t) => {
        let cost = 0;
        for (let i = 0; i < n; i += 1) {
            const p = turned(R, points[i]);
            const z = p[2] + t[2];
            if (!(z > NEAREST$1))
                return Infinity;
            const u = scale * ((p[0] + t[0]) / z - sights[i][0]);
            const v = scale * ((p[1] + t[1]) / z - sights[i][1]);
            cost += u * u + v * v;
        }
        return cost;
    };
    const costOf = (R, t) => {
        let cost = sightCost(R, t);
        if (hold > 0 && Number.isFinite(cost)) {
            const e = offTurn(R);
            cost += hold * (e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
        }
        return cost;
    };
    let R = start.turn.slice();
    let t = start.at.slice();
    let cost = costOf(R, t);
    if (!Number.isFinite(cost))
        return null;
    let damping = 1e-3;
    const JtJ = new Float64Array(36);
    const Jtr = new Float64Array(6);
    const Ju = new Float64Array(6);
    const Jv = new Float64Array(6);
    for (let iteration = 0; iteration < iterations; iteration += 1) {
        JtJ.fill(0);
        Jtr.fill(0);
        for (let i = 0; i < n; i += 1) {
            const a = turned(R, points[i]);
            const x = a[0] + t[0];
            const y = a[1] + t[1];
            const z = a[2] + t[2];
            const iz = 1 / z;
            const ru = scale * (x * iz - sights[i][0]);
            const rv = scale * (y * iz - sights[i][1]);
            // d(u)/dX = scale (1/z, 0, -x/z^2), d(v)/dX = scale (0, 1/z, -y/z^2);
            // a small turn w moves the point by w x a: dX/dw = -[a]x; dX/dt = I.
            const ux = scale * iz;
            const uz = -scale * x * iz * iz;
            const vy = scale * iz;
            const vz = -scale * y * iz * iz;
            Ju[0] = uz * a[1];
            Ju[1] = ux * a[2] - uz * a[0];
            Ju[2] = -ux * a[1];
            Ju[3] = ux;
            Ju[4] = 0;
            Ju[5] = uz;
            Jv[0] = vz * a[1] - vy * a[2];
            Jv[1] = -vz * a[0];
            Jv[2] = vy * a[0];
            Jv[3] = 0;
            Jv[4] = vy;
            Jv[5] = vz;
            for (let r = 0; r < 6; r += 1) {
                Jtr[r] += Ju[r] * ru + Jv[r] * rv;
                for (let c = 0; c < 6; c += 1)
                    JtJ[r * 6 + c] += Ju[r] * Ju[c] + Jv[r] * Jv[c];
            }
        }
        if (hold > 0) {
            // For a small turn away, the angle to heldTo grows by it.
            const e = offTurn(R);
            for (let k = 0; k < 3; k += 1) {
                JtJ[k * 6 + k] += hold;
                Jtr[k] += hold * e[k];
            }
        }
        let moved = false;
        for (let attempt = 0; attempt < 10; attempt += 1) {
            const A = Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (__, c) => JtJ[r * 6 + c] + (r === c ? damping * JtJ[r * 6 + r] + 1e-15 : 0)));
            const step = solve6(A, Array.from(Jtr, (value) => -value));
            if (!step)
                break;
            const Rn = after(turnAbout([step[0], step[1], step[2]]), R);
            const tn = [t[0] + step[3], t[1] + step[4], t[2] + step[5]];
            const costN = costOf(Rn, tn);
            if (costN < cost) {
                const small = Math.hypot(step[0], step[1], step[2]) < 1e-9 && Math.hypot(step[3], step[4], step[5]) < 1e-11;
                R = Rn;
                t = tn;
                const gain = cost - costN;
                cost = costN;
                damping = Math.max(1e-9, damping / 3);
                moved = !small && gain > 1e-14 * (cost + 1e-30);
                break;
            }
            damping *= 4;
        }
        if (!moved)
            break;
    }
    const sight = sightCost(R, t);
    if (!Number.isFinite(sight))
        return null;
    return { turn: R, at: t, misfit: Math.sqrt(sight / Math.max(1, n)) / scale };
}
/** The solution of a 6x6 system by Gaussian elimination with partial pivoting, or null where it has none. */
function solve6(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c += 1) {
        let pivot = c;
        for (let r = c + 1; r < n; r += 1)
            if (Math.abs(M[r][c]) > Math.abs(M[pivot][c]))
                pivot = r;
        if (!(Math.abs(M[pivot][c]) > 1e-300))
            return null;
        [M[c], M[pivot]] = [M[pivot], M[c]];
        for (let r = c + 1; r < n; r += 1) {
            const f = M[r][c] / M[c][c];
            if (f === 0)
                continue;
            for (let k = c; k <= n; k += 1)
                M[r][k] -= f * M[c][k];
        }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r -= 1) {
        let sum = M[r][n];
        for (let k = r + 1; k < n; k += 1)
            sum -= M[r][k] * x[k];
        x[r] = sum / M[r][r];
    }
    return x.every(Number.isFinite) ? x : null;
}

/**
 * Where a hand found by MediaPipe lies in front of the camera, and in the
 * session's world.
 *
 * MediaPipe gives each hand's 21 points twice: where it saw them in the
 * picture, and in metres about the hand's middle, in its own axes (x to the
 * right of the picture, y down it, z away from the camera). The points in
 * the picture are good (a few per cent of the palm's length on drawn hands);
 * the shape in metres is the model's guess, and it is least sure of depth:
 * a hand lying tilted away from the camera comes out turned towards it, and
 * flattened. `handInCamera` therefore trusts the picture and an average
 * palm more than the model's shape (see there). Each point is then put on
 * its own line of sight at the depth found for it, so that what is drawn on
 * a hand lies exactly over the picture, at the distance of an average hand.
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
 * hand held palm on, turned, tilted and further off, 2026-12-15), and the
 * generic hands' of the WebXR input profiles from joint to joint. Seen from
 * the back, the same drawn hand came out half that size, which put it at
 * half its distance: a hand does not change size, so the model's points
 * are made one size before they are placed, that of the average palm as
 * the model marks it (`PALM_SHAPE`, 0.932 times this).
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
 * The palm of an average right hand as the model marks it, its wrist and
 * four knuckles (`PALM`), in the hand's own axes as `handAxes` gives them
 * (x across, towards the thumb; y from the wrist to the middle finger's
 * knuckle; z out of the palm), in metres. A left hand's palm is its mirror
 * image (x the other way). The palm bends little, so its shape is known
 * better than the model's guess of it.
 *
 * Made from the mean of the generic hands of the WebXR input profiles
 * (`@webxr-input-profiles/assets` 1.0.20, MIT; the left one mirrored),
 * `HAND_SIZE` large, with each point moved to where MediaPipe 0.10.35 marks
 * it on them: read off 770 looks at 44 poses of the drawn hands of the site
 * tests (2026-12-16), each mark taken back onto the palm's plane, weighed
 * by how squarely the palm faced the camera. The model marks the wrist
 * about 1.7 cm along the hand from the joint and the knuckles about 1 cm
 * towards the fingers, so the palm it sees is 7% smaller than its joints
 * (`HAND_SIZE` times 0.932) and shorter for its width: 1.37 times as long
 * from the wrist to the middle knuckle as the knuckles are wide, against
 * the joints' 1.50.
 *
 * Fitted to the joints' palm, the drawn hands came out 7% too far typically
 * (15% at the 90th percentile; a real hand photographed beside a card of
 * known size, 6%); fitted to this one, 2.8% (8%), and 3 to 4% at poses left
 * out of the reading. The palm's facing came out 8.2 degrees off typically,
 * against 9.2: 2 degrees nearer on hands tilted, 6 to 7 on hands turned
 * aside and on hands both tilted and turned (whose 90th percentile fell from
 * 26 to 15), 1 further on hands facing the camera or seen from the back. A
 * right hand turned 50 degrees aside is now read turned the other way, as
 * the left one was already (see `handPlacements`): the 90th percentile over
 * all the poses rose from 26 to 32 degrees by it.
 */
const PALM_SHAPE = [
    [0, 0, 0],
    [0.02321, 0.09678, 0.00879],
    [0, 0.09224, 0],
    [-0.0215, 0.08495, 0.00148],
    [-0.04065, 0.07499, 0.00681],
];
/**
 * How large the model's own shape of a hand is made before it is placed:
 * the size of the average palm as the model marks it (`PALM_SHAPE`, 0.932
 * times `HAND_SIZE`), so that the fingers hang from its knuckles at their
 * length (see `handInCamera`, step 3).
 */
const MARKED_SIZE = [1, 2, 3, 4].reduce((sum, k) => sum + Math.hypot(...sub$1(PALM_SHAPE[k], PALM_SHAPE[0])), 0) / 4;
/**
 * Where each point's finger joins the palm, to hang it from: the thumb at
 * the wrist, each other finger at its knuckle (the palm's own points at
 * themselves).
 */
const JOINED_AT = [0, 0, 0, 0, 0, 5, 5, 5, 5, 9, 9, 9, 9, 13, 13, 13, 13, 17, 17, 17, 17];
/**
 * How strongly the palm is kept to the model's own turn of it, against the
 * picture: per sine squared of the angle away from it, with the picture's
 * distances measured in average palms (`HAND_SIZE`) where the hand is (see
 * `placeOnSight`). Where the palm is seen tilted the picture outweighs it
 * many times over; where the palm faces the camera, a palm a little longer
 * or shorter than the average one looks like a palm tilted by a good many
 * degrees, and the model is the better guide. Chosen on 56 poses of drawn
 * hands, 2026-12-15, between 0.003 and 0.024, which did about as well; with
 * none, one pose came out 35 degrees off.
 */
const PALM_HELD = 0.012;
/**
 * The hand's points in front of the camera, from where the model saw them
 * (`landmarks`, 0 to 1 across and down the picture) and how they lie about
 * the hand's middle (`world`, metres, made the size of the average palm as
 * the model marks it first, `PALM_SHAPE`), for a hand
 * of `side`. Null where the hand would be behind the camera or the points
 * say nothing (too few of them, or all in one place).
 *
 * In three steps:
 * 1. The model's shape, seen as from along the line of sight to the palm
 *    (the model looks at the hand alone, as if it were straight ahead), is
 *    turned and moved to fall where the points were seen: how far off the
 *    hand is, roughly.
 * 2. An average palm (`PALM_SHAPE`), turned at first as the model's own
 *    palm is seen, is turned and moved to fall where the wrist and the four
 *    knuckles were seen, kept a little to the model's turn (`PALM_HELD`).
 *    The picture says how far the palm is tilted and how far off it is; the
 *    model says which way, where a palm, nearly flat, could be read as
 *    tilted one way or the other about as well. The model's shape alone
 *    came out turned 30 degrees towards the camera from a drawn hand that
 *    lay tilted away (76 at worst), and up to 55% too far.
 * 3. Each finger is hung from where it joins the palm (the thumb from the
 *    wrist), lying against the palm as it does in the model's shape, and
 *    turned with the palm as step 2 found it. Hung as step 1 turned the
 *    whole shape, the fingers of a drawn hand lying palm up once bent back
 *    away from the camera (step 1 had found the shape's mirror image), and
 *    their points came out 32% of the distance astray, the palm's 6%.
 * Each point is then put on its own line of sight at the depth found for it.
 */
function handInCamera(landmarks, world, lens, side) {
    return handPlacements(landmarks, world, lens, side)?.model ?? null;
}
/**
 * The hand placed as `handInCamera` places it, and also the other way its
 * picture can be read. A palm, nearly flat, tilted one way about the line
 * of sight to it is seen much as one tilted as far the other way, nearer or
 * further off; the picture tells the two apart only where the palm is seen
 * well tilted, and otherwise the model's own turn of the palm decides. On a
 * phone's video of a left hand turning over and back (2026-12-15), the
 * model's turn went over to the other reading for a twentieth to half a
 * second at a time, five times in 13 seconds, and the hand with it: tilted
 * the other way, its wrist a quarter further off or nearer. In those frames
 * the picture said the other reading, the one kept until then, was the
 * better (its palm 5 px off where it was seen, against 12 to 16 px). Which
 * reading to take from frame to frame is the follower's business (see
 * `HandFollower` in `steady.ts`).
 */
function handPlacements(landmarks, world, lens, side) {
    const count = Math.min(landmarks.length, world.length, HAND_POINTS);
    if (count < 4)
        return null;
    const size = count === HAND_POINTS ? handSize(world) : 0;
    const grow = size > 1e-4 ? MARKED_SIZE / size : 1;
    // Each point's line of sight: x and y over z.
    const sights = [];
    for (let i = 0; i < count; i += 1) {
        sights.push([(landmarks[i].x * lens.width - lens.cx) / lens.fx, (landmarks[i].y * lens.height - lens.cy) / lens.fy]);
    }
    const model = [];
    for (let i = 0; i < count; i += 1)
        model.push([world[i].x * grow, world[i].y * grow, world[i].z * grow]);
    // Moved, not turned: where to begin, and all there is with fewer points than a hand's.
    const moved = slideOntoSight(model, sights);
    if (!moved || !(moved[2] > 0.01))
        return null;
    const pixels = Math.sqrt(lens.fx * lens.fy);
    const palmPixels = count > 9 ? Math.hypot(lens.fx * (sights[9][0] - sights[0][0]), lens.fy * (sights[9][1] - sights[0][1])) : 0;
    const onSight = (depths) => {
        const points = new Float64Array(count * 3);
        for (let i = 0; i < count; i += 1) {
            const z = Math.max(0.01, depths[i]);
            points[i * 3] = sights[i][0] * z;
            points[i * 3 + 1] = sights[i][1] * z;
            points[i * 3 + 2] = z;
        }
        return points;
    };
    const placed = count === HAND_POINTS ? placeHand(model, sights, moved, side) : null;
    if (placed) {
        const asPlaced = (p) => ({
            points: onSight(p.depths),
            depth: p.depth,
            misfit: p.misfit * pixels,
            by: p.by,
            turn: p.turn ? quaternionOfTurn(p.turn) : null,
        });
        return { model: asPlaced(placed.model), mirror: placed.mirror ? asPlaced(placed.mirror) : null, palmPixels };
    }
    // Where the moved hand falls, against where it was seen.
    let misfit = 0;
    for (let i = 0; i < count; i += 1) {
        const [x, y, z] = model[i];
        const Z = Math.max(0.01, z + moved[2]);
        misfit += Math.hypot(lens.fx * ((x + moved[0]) / Z - sights[i][0]), lens.fy * ((y + moved[1]) / Z - sights[i][1])) ** 2;
    }
    const depths = model.map((p) => p[2] + moved[2]);
    return { model: { points: onSight(depths), depth: moved[2], misfit: Math.sqrt(misfit / count), by: 'moved', turn: null }, mirror: null, palmPixels };
}
/** Reflects depth along the camera's line of sight, and the palm out of its own plane. */
const DEPTH_FLIPPED = [1, 0, 0, 0, 1, 0, 0, 0, -1];
/**
 * Steps 1 to 3 of `handInCamera`, for the palm kept to the model's turn of
 * it and to that turn's mirror image about the line of sight to the palm;
 * null where no step comes to anything in front of the camera.
 */
function placeHand(model, sights, moved, side) {
    // Distances in the picture are weighed as shares of the hand's size where it is.
    let inHands = moved[2] / HAND_SIZE;
    // 1. The model's shape as seen along the line of sight to the palm, turned and moved to fit.
    const towards = [0, 0, 0];
    for (const i of PALM$1) {
        towards[0] += sights[i][0];
        towards[1] += sights[i][1];
        towards[2] += 1;
    }
    const alongSight = turnFromAhead(towards);
    const seen = model.map((p) => turned(alongSight, p));
    const start = slideOntoSight(seen, sights);
    const hand = start ? placeOnSight(seen, sights, { turn: NO_TURN.slice(), at: start }, { scale: inHands }) : null;
    if (!hand)
        return null;
    const posed = seen.map((p) => add$1(turned(hand.turn, p), hand.at));
    const byHand = { depths: posed.map((p) => p[2]), depth: middle(PALM$1.map((i) => posed[i]))[2], misfit: hand.misfit, by: 'hand', turn: null };
    // From here, where the whole hand was fitted (the model only moved can be well off).
    inHands = byHand.depth / HAND_SIZE;
    // 2. An average palm, turned at first as the model's own palm is seen, and kept a little to that turn.
    const shape = PALM_SHAPE.map((p) => [side === 'left' ? -p[0] : p[0], p[1], p[2]]);
    const centre = middle(shape);
    const palmShape = shape.map((p) => sub$1(p, centre));
    const palmSights = PALM$1.map((i) => sights[i]);
    const asModelled = bestTurn(palmShape, PALM$1.map((i) => seen[i]));
    const palmFrom = (reference) => {
        const at = slideOntoSight(palmShape.map((p) => turned(reference, p)), palmSights);
        const palm = at ? placeOnSight(palmShape, palmSights, { turn: reference, at }, { scale: inHands, heldTo: reference, hold: PALM_HELD }) : null;
        // A palm placed far from where the whole hand is is not believed.
        if (!palm || !(palm.at[2] > 0.4 * byHand.depth && palm.at[2] < 2.5 * byHand.depth))
            return null;
        const fitted = palmShape.map((p) => add$1(turned(palm.turn, p), palm.at));
        // 3. Each finger from where it joins the palm, lying against the palm as the model has it, carried with the palm as fitted.
        const carried = after(palm.turn, undone(asModelled));
        const joints = new Array(HAND_POINTS);
        PALM$1.forEach((i, k) => (joints[i] = fitted[k]));
        for (let i = 0; i < HAND_POINTS; i += 1) {
            if (joints[i])
                continue;
            const base = JOINED_AT[i];
            joints[i] = add$1(joints[base], turned(carried, sub$1(seen[i], seen[base])));
        }
        return { depths: joints.map((p) => p[2]), depth: palm.at[2], misfit: palm.misfit, by: 'palm', turn: palm.turn };
    };
    // The mirror image of the model's turn about the line of sight to the palm: depth along that line reflected, and the palm out of its own plane.
    const mirrored = after(after(after(alongSight, DEPTH_FLIPPED), after(undone(alongSight), asModelled)), DEPTH_FLIPPED);
    return { model: palmFrom(asModelled) ?? byHand, mirror: palmFrom(mirrored) };
}
/** The quaternion [x, y, z, w] of a turn given row by row. */
function quaternionOfTurn(R) {
    return quaternionFromAxes([R[0], R[3], R[6]], [R[1], R[4], R[7]], [R[2], R[5], R[8]]);
}
function middle(points) {
    const m = [0, 0, 0];
    for (const p of points) {
        m[0] += p[0] / points.length;
        m[1] += p[1] / points.length;
        m[2] += p[2] / points.length;
    }
    return m;
}
function add$1(a, b) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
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
 * How far apart two of a hand's points are (`a` and `b`, by number), in
 * metres, as on an average hand: across, where the picture shows them, at
 * the distance they were placed at (`points`, in the camera's axes, each
 * on its line of sight, as `handInCamera` gives them); in depth, as the
 * model's own shape (`world`) has them, along the line of sight to the palm
 * (which the model's shape is seen along). The tips of the thumb and the
 * index finger touching read as touching, which the placed points alone
 * need not say: each finger hangs from its own place on the palm, and the
 * palm is an average one.
 */
function pointsApart(points, world, a, b) {
    const count = Math.min(Math.floor(points.length / 3), world.length);
    if (!(a < count && b < count))
        return Infinity;
    const size = count === HAND_POINTS ? handSize(world) : 0;
    const grow = size > 1e-4 ? MARKED_SIZE / size : 1;
    // Into the axes the model's shape is in: along the line of sight to the palm (the camera's, with fewer points than a hand's).
    let back = NO_TURN;
    if (count === HAND_POINTS) {
        const towards = [0, 0, 0];
        for (const i of PALM$1) {
            const z = points[i * 3 + 2];
            if (!(z > 0))
                return Infinity;
            towards[0] += points[i * 3] / z;
            towards[1] += points[i * 3 + 1] / z;
            towards[2] += 1;
        }
        back = undone(turnFromAhead(towards));
    }
    const pa = turned(back, [points[a * 3], points[a * 3 + 1], points[a * 3 + 2]]);
    const pb = turned(back, [points[b * 3], points[b * 3 + 1], points[b * 3 + 2]]);
    if (!(pa[2] > 0 && pb[2] > 0))
        return Infinity;
    const middle = (pa[2] + pb[2]) / 2;
    const deeper = ((world[a].z - world[b].z) * grow) / 2;
    const [da, db] = [Math.max(0.01, middle + deeper), Math.max(0.01, middle - deeper)];
    return Math.hypot((pa[0] / pa[2]) * da - (pb[0] / pb[2]) * db, (pa[1] / pa[2]) * da - (pb[1] / pb[2]) * db, da - db);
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
    const index = sub$1(at(5), wrist);
    const little = sub$1(at(17), wrist);
    const along = unit(sub$1(at(9), wrist));
    // The palm's side: on a right hand the turn from the index finger's
    // knuckle to the little finger's, about the wrist, is out of the palm.
    let out = cross$1(index, little);
    if (side === 'left')
        out = [-out[0], -out[1], -out[2]];
    if (!along)
        return null;
    // Out of the palm, square to the hand's length.
    const square = unit(sub$1(out, scale$1(along, dot$1(out, along))));
    if (!square)
        return null;
    const across = cross$1(along, square);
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
function sub$1(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function scale$1(a, s) {
    return [a[0] * s, a[1] * s, a[2] * s];
}
function dot$1(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross$1(a, b) {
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
 * A followed hand kept steady from look to look: which of the two ways its
 * picture can be read is taken (`ReadingKeeper`), and its pose filtered
 * (`PoseFilter`), so that what is worn on it stays on it.
 *
 * MediaPipe's points are good where they are seen in the picture, and the
 * hand is put on their lines of sight (see `geometry.ts`); how far along
 * those lines it lies and how it is turned come from an average palm fitted
 * to them, which a palm nearly facing the camera leaves loose. On a phone's
 * video of a left hand turning over and back (2026-12-15) the wrist's place
 * across the picture shook by about 1.5 pixels from frame to frame, its
 * distance by 1% to 2% and the palm's tilt by 1 to 2 degrees; and five
 * times the hand went over to the other reading of its picture, tilted the
 * other way and a quarter further off or nearer, for a twentieth to half a
 * second. A watch on the wrist jumped, and grew or shrank, each time.
 *
 * The pose is filtered in the world's directions about the camera: the way
 * from the camera to the wrist, how far off the wrist is, and the hand's
 * turn, all in the session's world axes, so that the phone turning (which
 * moves the picture of a hand that stays still) changes none of them. Each
 * is a Kalman filter that takes the hand to keep its speed (or its rate of
 * turning), with what is measured across the picture (the way to the wrist,
 * the turn about the line of sight) trusted far more than what is measured
 * along the line of sight (its distance, its tilt), and a still hand
 * smoothed most. The phone travelling is taken for the hand moving: how far
 * the phone has travelled, in metres, is not always known.
 */
// ------------------------------------------------------------ turns
const NO_TURN_Q = [0, 0, 0, 1];
/** `a` after `b`: the turn that turns by `b`, then by `a`. */
function multiply(a, b) {
    const [ax, ay, az, aw] = a;
    const [bx, by, bz, bw] = b;
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}
/** The turn back. */
function inverse(q) {
    return [-q[0], -q[1], -q[2], q[3]];
}
function normalised(q) {
    const length = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}
/** The turn about `w` by its length, in radians. */
function turnOf(w) {
    const angle = Math.hypot(w[0], w[1], w[2]);
    if (angle < 1e-12)
        return normalised([w[0] / 2, w[1] / 2, w[2] / 2, 1]);
    const s = Math.sin(angle / 2) / angle;
    return [w[0] * s, w[1] * s, w[2] * s, Math.cos(angle / 2)];
}
/** The axis of `q` times its angle in radians, the shorter way round. */
function axisAngle(q) {
    let [x, y, z, w] = q;
    if (w < 0)
        [x, y, z, w] = [-x, -y, -z, -w];
    const s = Math.hypot(x, y, z);
    if (s < 1e-12)
        return [2 * x, 2 * y, 2 * z];
    const angle = 2 * Math.atan2(s, w);
    return [(x / s) * angle, (y / s) * angle, (z / s) * angle];
}
/** How far apart two turns are, in radians. */
function turnBetween(a, b) {
    const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
    return 2 * Math.acos(Math.min(1, d));
}
/** From the camera's own axes (x right, y down, z ahead) to a Three.js camera's (x right, y up, z back): half a turn about x. */
const CAMERA_AXES = [1, 0, 0, 0];
/** From the camera's own axes to the world's, for a camera turned by `rotation` (from a Three.js camera's axes to the world's). */
function cameraToWorld(rotation) {
    return multiply(rotation, CAMERA_AXES);
}
// ------------------------------------------------------------ the filter
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The inverse of a symmetric 3x3 matrix (row by row), or null. */
function inverse3(m) {
    const [a, b, c, , e, f, , , i] = m;
    const d = m[3];
    const g = m[6];
    const h = m[7];
    const A = e * i - f * h;
    const B = -(d * i - f * g);
    const C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (!(Math.abs(det) > 1e-300))
        return null;
    const out = new Float64Array(9);
    out[0] = A / det;
    out[1] = -(b * i - c * h) / det;
    out[2] = (b * f - c * e) / det;
    out[3] = B / det;
    out[4] = (a * i - c * g) / det;
    out[5] = -(a * f - c * d) / det;
    out[6] = C / det;
    out[7] = -(a * h - b * g) / det;
    out[8] = (a * e - b * d) / det;
    return out;
}
/** The variance a I + (b - a) s s^T: `a` across the unit direction `s`, `b` along it. */
function acrossAndAlong(s, a, b) {
    const R = new Float64Array(9);
    for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 3; j += 1)
            R[i * 3 + j] = (i === j ? a : 0) + (b - a) * s[i] * s[j];
    }
    return R;
}
/**
 * A Kalman filter's sums for something that keeps its rate (a place and its
 * speed, a turn and its rate of turning), three of each: the variance of
 * how far the estimate may be out, 6 by 6. The estimate itself is kept by
 * whoever uses it, who applies the corrections.
 */
class Steady3 {
    constructor() {
        this.P = new Float64Array(36);
    }
    start(variance, rateVariance) {
        this.P.fill(0);
        for (let i = 0; i < 3; i += 1) {
            for (let j = 0; j < 3; j += 1)
                this.P[i * 6 + j] = variance[i * 3 + j];
            this.P[(3 + i) * 6 + 3 + i] = rateVariance;
        }
    }
    /** `dt` seconds on, the rate changing at random by `q` (its square per second). */
    predict(dt, q) {
        const P = this.P;
        const next = new Float64Array(36);
        for (let i = 0; i < 3; i += 1) {
            for (let j = 0; j < 3; j += 1) {
                const a = P[i * 6 + j];
                const b = P[i * 6 + 3 + j];
                const c = P[(3 + i) * 6 + j];
                const d = P[(3 + i) * 6 + 3 + j];
                const same = i === j ? 1 : 0;
                next[i * 6 + j] = a + dt * (b + c) + dt * dt * d + (same * q * dt * dt * dt) / 3;
                next[i * 6 + 3 + j] = b + dt * d + (same * q * dt * dt) / 2;
                next[(3 + i) * 6 + j] = c + dt * d + (same * q * dt * dt) / 2;
                next[(3 + i) * 6 + 3 + j] = d + same * q * dt;
            }
        }
        P.set(next);
    }
    /** How far out the estimate is expected to be, with a measurement of variance `R`: S = P + R (3 by 3). */
    expected(R) {
        const S = new Float64Array(9);
        for (let i = 0; i < 3; i += 1)
            for (let j = 0; j < 3; j += 1)
                S[i * 3 + j] = this.P[i * 6 + j] + R[i * 3 + j];
        return S;
    }
    /** Take in a measurement `y` away from the estimate, of variance `R`: the correction to the estimate (3) and to its rate (3). */
    correct(y, R) {
        const P = this.P;
        const Si = inverse3(this.expected(R));
        if (!Si)
            return null;
        // K = P H^T S^-1, H = [I 0].
        const K = new Float64Array(18);
        for (let r = 0; r < 6; r += 1) {
            for (let c = 0; c < 3; c += 1) {
                let sum = 0;
                for (let k = 0; k < 3; k += 1)
                    sum += P[r * 6 + k] * Si[k * 3 + c];
                K[r * 3 + c] = sum;
            }
        }
        const delta = new Float64Array(6);
        for (let r = 0; r < 6; r += 1)
            delta[r] = K[r * 3] * y[0] + K[r * 3 + 1] * y[1] + K[r * 3 + 2] * y[2];
        // Joseph's form: (I - K H) P (I - K H)^T + K R K^T.
        const IKH = new Float64Array(36);
        for (let r = 0; r < 6; r += 1) {
            for (let c = 0; c < 6; c += 1)
                IKH[r * 6 + c] = (r === c ? 1 : 0) - (c < 3 ? K[r * 3 + c] : 0);
        }
        const left = new Float64Array(36);
        for (let r = 0; r < 6; r += 1) {
            for (let c = 0; c < 6; c += 1) {
                let sum = 0;
                for (let k = 0; k < 6; k += 1)
                    sum += IKH[r * 6 + k] * P[k * 6 + c];
                left[r * 6 + c] = sum;
            }
        }
        for (let r = 0; r < 6; r += 1) {
            for (let c = r; c < 6; c += 1) {
                let sum = 0;
                for (let k = 0; k < 6; k += 1)
                    sum += left[r * 6 + k] * IKH[c * 6 + k];
                for (let i = 0; i < 3; i += 1)
                    for (let j = 0; j < 3; j += 1)
                        sum += K[r * 3 + i] * R[i * 3 + j] * K[c * 3 + j];
                P[r * 6 + c] = sum;
                P[c * 6 + r] = sum;
            }
        }
        return delta;
    }
}
/** How far the way to the wrist is taken to be out, in pixels of the picture. */
const ACROSS_PX = 2;
/** ...and how far off it is, as a share of that. */
const ALONG_SHARE = 0.04;
/** How far the hand's tilt is taken to be out, and its turn about the line of sight, in radians. */
const TILT = (3 * Math.PI) / 180;
const ROLL = (1 * Math.PI) / 180;
/**
 * How fast the way to the wrist may change its rate at random while the
 * hand is still, in pixels of the picture squared a second cubed, and how
 * much more it may for each radian a second squared of its rate (a hand
 * that moves may move otherwise; a still hand is smoothed most), at a
 * smoothing of 0.5. Likewise how far off it is (as a share of that) and
 * the hand's rate of turning (in radians).
 */
const STILL_PX = 1000;
const MOVING = 2;
const STILL_TURNING = 0.1;
const TURNING = 3;
/** A look whose distance is this many of its expected spreads from the estimate, or whose turn is (squared, over its three ways), is not believed. */
const ALONG_GATE = 4;
const TURN_GATE = 5;
/** Looks not believed this many times running, for this long at least, are believed: the hand did move so. */
const DOUBTED_LOOKS = 4;
const DOUBTED_MS = 200;
/** How far the rates may be out when a hand is first seen: of the way to it (radians a second), of how far off it is (a share a second) and of its turn. */
const FIRST_AIMING = 1;
const FIRST_NEARING = 1;
const FIRST_TURNING = 3;
/**
 * The same sums for one number that keeps its rate (the variance of the
 * estimate and of its rate, and how the two go together).
 */
class Steady1 {
    constructor() {
        this.a = 0;
        this.b = 0;
        this.d = 0;
    }
    start(variance, rateVariance) {
        this.a = variance;
        this.b = 0;
        this.d = rateVariance;
    }
    predict(dt, q) {
        this.a += 2 * dt * this.b + dt * dt * this.d + (q * dt * dt * dt) / 3;
        this.b += dt * this.d + (q * dt * dt) / 2;
        this.d += q * dt;
    }
    expected(R) {
        return this.a + R;
    }
    /** The correction to the estimate and to its rate, for a measurement `y` away of variance `R`. */
    correct(y, R) {
        const S = this.a + R;
        const [k0, k1] = [this.a / S, this.b / S];
        [this.a, this.b, this.d] = [(1 - k0) * this.a, (1 - k0) * this.b, this.d - k1 * this.b];
        return [k0 * y, k1 * y];
    }
}
function unit3(v) {
    const length = Math.hypot(v[0], v[1], v[2]);
    return length > 1e-12 ? [v[0] / length, v[1] / length, v[2] / length] : [0, 0, -1];
}
/**
 * The pose of one hand, filtered (see the top of this file). `measure` takes
 * a look and gives the pose to draw; `predict` says where the hand is
 * expected at a time, for the next look to be read by.
 *
 * The wrist is kept as the way to it from the camera (a direction in the
 * world's axes, which the picture is sure of) and how far off it is (which
 * it is not), each filtered on its own: kept as one point, a hand moved
 * across the picture by a tenth of its distance in a look was taken for one
 * a third nearer.
 */
class PoseFilter {
    constructor(options = {}) {
        this.started_ = false;
        /** The way to the wrist from the camera (a unit vector), and how fast it turns. */
        this.aim = [0, 0, -1];
        this.aimRate = [0, 0, 0];
        /** How far off the wrist is (its logarithm, of metres), and how fast that changes. */
        this.far = 0;
        this.farRate = 0;
        this.rotation = NO_TURN_Q;
        this.turning = [0, 0, 0];
        this.aimed = new Steady3();
        this.distance = new Steady1();
        this.turn = new Steady3();
        this.time = 0;
        this.doubted = 0;
        this.doubtedSince = 0;
        this.smoothing = Math.max(0, Math.min(1, options.smoothing ?? 0.5));
    }
    /** Whether it has a pose. */
    get started() {
        return this.started_;
    }
    /** Forget the pose: the next look starts afresh. */
    reset() {
        this.started_ = false;
        this.doubted = 0;
    }
    /** The wrist's place and the hand's turn expected at `time` (milliseconds), or null before any look. */
    predict(time) {
        if (!this.started_)
            return null;
        const dt = Math.max(0, Math.min(0.5, (time - this.time) / 1000));
        const aim = unit3([this.aim[0] + this.aimRate[0] * dt, this.aim[1] + this.aimRate[1] * dt, this.aim[2] + this.aimRate[2] * dt]);
        const far = Math.exp(this.far + this.farRate * dt);
        return {
            wrist: [aim[0] * far, aim[1] * far, aim[2] * far],
            rotation: normalised(multiply(turnOf([this.turning[0] * dt, this.turning[1] * dt, this.turning[2] * dt]), this.rotation)),
        };
    }
    /** Take in a look; gives the pose to draw and whether the look's distance and turn were believed. */
    measure(look) {
        const aim = unit3(look.wrist);
        const far = Math.log(Math.max(1e-6, Math.hypot(...look.wrist)));
        if (this.smoothing <= 0 || !this.started_) {
            this.start(look, aim, far);
            return { ...this.pose(), believed: true };
        }
        const dt = Math.max(0.001, Math.min(0.5, (look.time - this.time) / 1000));
        this.time = look.time;
        // On.
        const scale = 10 ** (4 * (0.5 - this.smoothing));
        const pixel = 1 / Math.max(1, look.focal);
        const still = STILL_PX * pixel * pixel;
        this.aimed.predict(dt, scale * (still + MOVING * dot3(this.aimRate, this.aimRate)));
        this.aim = unit3([this.aim[0] + this.aimRate[0] * dt, this.aim[1] + this.aimRate[1] * dt, this.aim[2] + this.aimRate[2] * dt]);
        this.distance.predict(dt, scale * (still + MOVING * this.farRate * this.farRate));
        this.far += this.farRate * dt;
        this.turn.predict(dt, scale * (STILL_TURNING + TURNING * dot3(this.turning, this.turning)));
        this.rotation = normalised(multiply(turnOf([this.turning[0] * dt, this.turning[1] * dt, this.turning[2] * dt]), this.rotation));
        // The look against the estimate: how much further or nearer, and how far turned.
        const farOff = far - this.far;
        const farVariance = ALONG_SHARE * ALONG_SHARE;
        const turned = axisAngle(multiply(look.rotation, inverse(this.rotation)));
        const turnVariance = acrossAndAlong(aim, TILT * TILT, ROLL * ROLL);
        const turnExpected = inverse3(this.turn.expected(turnVariance));
        let turnOff = 0;
        if (turnExpected) {
            for (let i = 0; i < 3; i += 1)
                for (let j = 0; j < 3; j += 1)
                    turnOff += turned[i] * turnExpected[i * 3 + j] * turned[j];
        }
        const believed = (farOff * farOff) / this.distance.expected(farVariance) <= ALONG_GATE * ALONG_GATE && turnOff <= TURN_GATE * TURN_GATE;
        if (!believed) {
            if (this.doubted === 0)
                this.doubtedSince = look.time;
            this.doubted += 1;
            if (this.doubted >= DOUBTED_LOOKS && look.time - this.doubtedSince >= DOUBTED_MS) {
                // Not believed for long enough: the hand did turn, or move, so.
                this.start(look, aim, far);
                return { ...this.pose(), believed: true };
            }
        }
        else {
            this.doubted = 0;
        }
        // The way to the wrist always: the picture is sure of that.
        const across = ACROSS_PX * ACROSS_PX * pixel * pixel;
        const aimDelta = this.aimed.correct([aim[0] - this.aim[0], aim[1] - this.aim[1], aim[2] - this.aim[2]], acrossAndAlong(aim, across, across));
        if (aimDelta) {
            this.aim = unit3([this.aim[0] + aimDelta[0], this.aim[1] + aimDelta[1], this.aim[2] + aimDelta[2]]);
            const rate = [this.aimRate[0] + aimDelta[3], this.aimRate[1] + aimDelta[4], this.aimRate[2] + aimDelta[5]];
            // Turning, not lengthening.
            const along = dot3(rate, this.aim);
            this.aimRate = [rate[0] - along * this.aim[0], rate[1] - along * this.aim[1], rate[2] - along * this.aim[2]];
        }
        // How far off it is, and its turn, only where believed.
        if (believed) {
            const [farDelta, farRateDelta] = this.distance.correct(farOff, farVariance);
            this.far += farDelta;
            this.farRate += farRateDelta;
            const turnDelta = this.turn.correct(turned, turnVariance);
            if (turnDelta) {
                this.rotation = normalised(multiply(turnOf([turnDelta[0], turnDelta[1], turnDelta[2]]), this.rotation));
                for (let k = 0; k < 3; k += 1)
                    this.turning[k] += turnDelta[3 + k];
            }
        }
        return { ...this.pose(), believed };
    }
    pose() {
        const far = Math.exp(this.far);
        return { wrist: [this.aim[0] * far, this.aim[1] * far, this.aim[2] * far], rotation: this.rotation.slice() };
    }
    start(look, aim, far) {
        this.started_ = true;
        this.aim = aim;
        this.aimRate = [0, 0, 0];
        this.far = far;
        this.farRate = 0;
        this.rotation = normalised(look.rotation);
        this.turning = [0, 0, 0];
        const across = (ACROSS_PX / Math.max(1, look.focal)) ** 2;
        this.aimed.start(acrossAndAlong(aim, across, across), FIRST_AIMING * FIRST_AIMING);
        this.distance.start(ALONG_SHARE * ALONG_SHARE, FIRST_NEARING * FIRST_NEARING);
        this.turn.start(acrossAndAlong(aim, TILT * TILT, ROLL * ROLL), FIRST_TURNING * FIRST_TURNING);
        this.time = look.time;
        this.doubted = 0;
    }
}
// ------------------------------------------------------------ which reading
/**
 * The picture plainly says one reading rather than the other where the
 * other's palm falls further from where it was seen by this share of the
 * palm's length, and this many times as far. Less than that is no evidence:
 * an average palm fitted to a real one falls a few pixels from it either
 * way, and on the phone's video the reading that fitted better by 2 to 4
 * pixels of a 180-pixel palm changed back and forth while the hand lay
 * still. Where the model's turn went over to the other reading, its palm
 * fell 11 to 16 pixels from where it was seen, against 4 to 6.
 */
const PLAINLY_SHARE = 0.03;
const PLAINLY_TIMES = 1.8;
/** A look in which the picture plainly says the other reading counts this much towards going over to it (four looks running, at thirty looks a second). */
const PICTURE_COUNTS = 0.34;
/** What the picture has said fades over this long (milliseconds). */
const EVIDENCE_FADES_MS = 1000;
/** The model's own turn of the palm, while it gives the other reading, counts this much a second towards going over to it (two seconds of it, unbroken, alone). */
const MODEL_RATE = 0.5;
/**
 * Which of the two readings of a hand's picture to take, look after look.
 * A hand turns smoothly, so the reading nearer the turn expected from the
 * looks before is taken, and goes on being taken while the hand turns over
 * and back; the model's own turn of the palm, which went over to the other
 * reading for a twentieth to half a second at a time on the phone's video,
 * is then no matter. The other is taken where the picture plainly says it
 * (four looks running, see `PLAINLY_SHARE`), or where the model has said it
 * for two seconds unbroken, or the two together. A new hand is read as the
 * model has it, unless the picture plainly says otherwise.
 */
class ReadingKeeper {
    constructor() {
        /** What the picture has said for the other reading, faded. */
        this.picture = 0;
        /** What the model has said for the other reading since it last gave the one kept. */
        this.model = 0;
        this.time = null;
    }
    /** Forget: the next look is a new hand's. */
    reset() {
        this.picture = 0;
        this.model = 0;
        this.time = null;
    }
    /**
     * The reading to take at `time` (milliseconds), from the two (`model` and
     * `mirror`, their turns in the world's axes), the turn expected (null for
     * a new hand) and how long the palm is seen in pixels. `switched` is true
     * where the hand goes over to the reading that is not the nearer the turn
     * expected.
     */
    choose(time, model, mirror, expected, palmPixels) {
        const dt = this.time === null ? 0 : Math.max(0, time - this.time);
        this.time = time;
        this.picture *= Math.exp(-dt / EVIDENCE_FADES_MS);
        if (!mirror || !mirror.turn || !model.turn)
            return { reading: 'model', switched: false };
        const palm = Math.max(1, palmPixels);
        const plainly = (worse, better) => worse - better >= PLAINLY_SHARE * palm && worse >= PLAINLY_TIMES * better;
        if (!expected) {
            this.picture = 0;
            this.model = 0;
            return { reading: plainly(model.misfit, mirror.misfit) ? 'mirror' : 'model', switched: false };
        }
        const kept = turnBetween(model.turn, expected) <= turnBetween(mirror.turn, expected) ? 'model' : 'mirror';
        const other = kept === 'model' ? 'mirror' : 'model';
        const keptMisfit = kept === 'model' ? model.misfit : mirror.misfit;
        const otherMisfit = kept === 'model' ? mirror.misfit : model.misfit;
        // The picture's word, either way.
        if (plainly(keptMisfit, otherMisfit))
            this.picture += PICTURE_COUNTS;
        else if (plainly(otherMisfit, keptMisfit))
            this.picture = Math.max(0, this.picture - PICTURE_COUNTS);
        // The model's word, while it gives the other reading (a gap between looks counting for half a second at most); gone once it gives the one kept.
        this.model = other === 'model' ? this.model + MODEL_RATE * (Math.min(500, dt) / 1000) : 0;
        if (this.picture + this.model >= 1) {
            this.picture = 0;
            this.model = 0;
            return { reading: other, switched: true };
        }
        return { reading: kept, switched: false };
    }
}
/**
 * One followed hand: the reading kept and the pose filtered, look after
 * look (see the top of this file).
 */
class HandFollower {
    constructor(options = {}) {
        this.keeper = new ReadingKeeper();
        this.filter = new PoseFilter(options);
    }
    /** Steady the hand placed in a look at `time` (milliseconds), seen by a camera at `camera`, of focal length `focal` (pixels). Null where it cannot be told how the hand is turned. */
    follow(placements, side, camera, focal, time) {
        const toWorld = cameraToWorld([camera.rotation[0], camera.rotation[1], camera.rotation[2], camera.rotation[3]]);
        const turnOfPlaced = (placed) => {
            const inCamera = placed.turn ?? handAxes(placed.points, side);
            return inCamera ? multiply(toWorld, inCamera) : null;
        };
        const modelTurn = turnOfPlaced(placements.model);
        const mirrorTurn = placements.mirror ? turnOfPlaced(placements.mirror) : null;
        const expected = this.filter.predict(time);
        const { reading, switched } = this.keeper.choose(time, { turn: modelTurn, misfit: placements.model.misfit }, placements.mirror ? { turn: mirrorTurn, misfit: placements.mirror.misfit } : null, expected ? expected.rotation : null, placements.palmPixels);
        const placed = reading === 'mirror' && placements.mirror ? placements.mirror : placements.model;
        const rotation = reading === 'mirror' && mirrorTurn ? mirrorTurn : modelTurn;
        if (!rotation)
            return null;
        // Gone over to the other reading: its pose starts afresh, rather than swinging through the poses between.
        if (switched)
            this.filter.reset();
        const p = placed.points;
        const wristInCamera = [p[0], p[1], p[2]];
        const steady = this.filter.measure({ time, wrist: turn(toWorld, wristInCamera), rotation, focal });
        // Back into the camera's axes: the wrist, and each point on its own line of sight at the depth the steadied pose gives it.
        const fromWorld = inverse(toWorld);
        const wrist = turn(fromWorld, steady.wrist);
        const handTurn = multiply(fromWorld, steady.rotation);
        const placedTurn = multiply(fromWorld, rotation);
        const back = inverse(placedTurn);
        const count = p.length / 3;
        const points = new Float64Array(p.length);
        points[0] = wrist[0];
        points[1] = wrist[1];
        points[2] = wrist[2];
        for (let i = 1; i < count; i += 1) {
            // The point in the hand's own axes, as placed, then where the steadied pose puts it: its depth only.
            const own = turn(back, [p[i * 3] - p[0], p[i * 3 + 1] - p[1], p[i * 3 + 2] - p[2]]);
            const at = turn(handTurn, own);
            const depth = Math.max(0.01, wrist[2] + at[2]);
            const z = p[i * 3 + 2];
            points[i * 3] = (p[i * 3] / z) * depth;
            points[i * 3 + 1] = (p[i * 3 + 1] / z) * depth;
            points[i * 3 + 2] = depth;
        }
        const position = camera.position;
        return {
            points,
            wrist: [steady.wrist[0] + position[0], steady.wrist[1] + position[1], steady.wrist[2] + position[2]],
            rotation: steady.rotation,
            reading,
            placed,
        };
    }
    /** Forget the hand: the next look starts afresh. */
    reset() {
        this.keeper.reset();
        this.filter.reset();
    }
}

/**
 * The forearm as the camera's picture shows it, so that what goes round it
 * (a watch's strap) and what hides behind it (the hand's hider) are as wide
 * as the arm in the picture.
 *
 * A hand is placed as an average hand would be (`HAND_SIZE`), and an
 * average forearm drawn at its wrist is as wide as an average arm would be
 * seen there. A person's hand and arm are not an average's, and a hand's
 * tilt is read from the picture less well than its place in it (see
 * `geometry.ts`): on a phone's video of one person's left hand, held palm
 * up, the arm in the picture was 1.2 to 1.35 times as wide as the average
 * arm drawn at the wrist.
 *
 * So the arm's two edges are looked for in the picture, along seven lines
 * across it from 1.5 to 4.5 cm behind the wrist, where an average arm would
 * be seen (`forearmLines`, `linesAlong`). Each edge has to run straight
 * through at least four of the lines, the two have to run nearly side by
 * side, and what lies between them has to be the colour of the palm: a
 * sleeve is not an arm (`measureForearm`). How far apart they are, against
 * the average arm's width, says how much wider or narrower to make the arm.
 * A hand's readings are weighed over the last two seconds (`ForearmGauge`).
 *
 * The arm need not go straight on from the hand: a wrist bends, and the
 * model's wrist point need not lie on the arm's middle line (on a drawn hand
 * lying palm up, the arm in the picture ran a half-width beside it). So
 * where the arm runs is found in the picture first (`findForearm`): the run
 * of the palm's colour on each line, a straight line through the middles of
 * the runs that agree (`locateForearm`), turned either way where nothing is
 * found straight on; the arm's line in space is then the one on the plane
 * through the camera and that line, bent from the hand's length as little
 * as the picture allows (`axisThrough`). The arm is measured along it, and
 * its line is taken again from the middle of its two edges. A hand's arm
 * line is followed in the hand's own axes from look to look (`ArmFollower`),
 * also once its width is set.
 */
/**
 * The forearm's half-width across the hand and half-thickness out of the
 * palm, in metres: an average arm's, a little behind the wrist.
 */
const FOREARM_RADII = [0.029, 0.021];
/** The arm is looked for along lines across it, from this far behind the wrist joint to this far, in metres. */
const NEAREST = 0.015;
const FURTHEST = 0.045;
const LINES = 7;
/** Where along the arm its width is taken, in metres behind the wrist joint: where a watch's strap goes round it. */
const WIDTH_AT = 0.03;
/** An edge is looked for between these shares of an average arm's half-width from its middle. */
const NARROWEST = 0.45;
const WIDEST = 2.4;
/** How much lightness counts against colour in telling the arm from what lies beside it. */
const LIGHTNESS = 0.35;
/** An edge runs straight where each line's edge lies within this share of the half-width of where the straight edge would have it... */
const STRAIGHT_WITHIN = 0.08;
/** ...on this many of the lines at least. */
const AGREEING = 4;
/** A colour (its two shares of hue) this far from the palm's is not skin. */
const SKIN_APART = 0.22;
/** What lies between the two edges has to be skin in at least this share. */
const SKIN_BETWEEN = 0.75;
/** The two edges' middle may be off the average arm's middle by this share of the arm's half-width at most. */
const OFF_MIDDLE = 0.5;
/** Over the lines' stretch, the arm's width may change by this share of an average arm's half-width at most, and its direction by this. */
const WIDENS = 0.35;
const VEERS = 0.5;
/** How wide an arm may be found, against an average arm. */
const LEAST_RATIO = 0.6;
const MOST_RATIO = 1.8;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length3 = (a) => Math.hypot(a[0], a[1], a[2]);
function unitOf(a) {
    const l = length3(a);
    return l > 1e-12 ? scale(a, 1 / l) : null;
}
/** `p` turned about the unit axis `k` by the angle whose cosine and sine are `c` and `s`. */
function turnedAbout(p, k, c, s) {
    const kp = cross(k, p);
    const along = dot(k, p) * (1 - c);
    return [p[0] * c + kp[0] * s + k[0] * along, p[1] * c + kp[1] * s + k[1] * along, p[2] * c + kp[2] * s + k[2] * along];
}
/** Where `p` (camera axes) is seen through `lens`; null behind the camera or nearly beside it. */
function seenThrough(lens, p) {
    return p[2] > 1e-3 ? [lens.cx + (lens.fx * p[0]) / p[2], lens.cy + (lens.fy * p[1]) / p[2]] : null;
}
/**
 * The forearm taken to run straight on from a hand, along its length: from
 * its wrist joint at `wrist`, the hand's own axes (in the camera's) being
 * `handTurn`.
 */
function straightArm(wrist, handTurn) {
    const y = turn(handTurn, [0, 1, 0]);
    return { origin: [wrist[0], wrist[1], wrist[2]], direction: [-y[0], -y[1], -y[2]], x: turn(handTurn, [1, 0, 0]), z: turn(handTurn, [0, 0, 1]) };
}
/**
 * Lines across the forearm, where an arm of `radii` (an average arm unless
 * given) would be seen behind the wrist of a hand at `points` (in the
 * camera's axes, x right, y down, z ahead, as `handInCamera` gives them):
 * the arm taken to run straight on from the hand, along its length. Null
 * where the hand's axes cannot be told; lines that would lie behind the
 * camera, or that look along the arm, are left out.
 */
function forearmLines(points, lens, side, radii = FOREARM_RADII) {
    const axes = handAxes(points, side);
    if (!axes)
        return null;
    return linesAlong(straightArm([points[0], points[1], points[2]], axes), lens, radii);
}
/**
 * Lines across a forearm of `radii` (an average arm unless given) running
 * along `axis`, where they would be seen through `lens`: seven, from 1.5 to
 * 4.5 cm along it from where it passes the wrist. Lines that would lie
 * behind the camera, or that look along the arm, are left out.
 */
function linesAlong(axis, lens, radii = FOREARM_RADII) {
    const { x, z } = axis;
    // Towards the hand along the arm, as the hand's own y runs on the hand.
    const y = [-axis.direction[0], -axis.direction[1], -axis.direction[2]];
    const wrist = axis.origin;
    const seen = (p) => [lens.cx + (lens.fx * p[0]) / p[2], lens.cy + (lens.fy * p[1]) / p[2]];
    const lines = [];
    for (let k = 0; k < LINES; k += 1) {
        const at = NEAREST + ((FURTHEST - NEAREST) * k) / (LINES - 1);
        const middle = sub(wrist, scale(y, at));
        if (middle[2] < 0.03)
            continue;
        const length = Math.hypot(...middle);
        const sight = scale(middle, 1 / length);
        // The line of sight in the arm's cross-section, an ellipse of radii[0] along x and radii[1] along z: the arm is seen as wide as the ellipse is square to it.
        let dx = dot(sight, x);
        let dz = dot(sight, z);
        const inSection = Math.hypot(dx, dz);
        if (inSection < 0.2)
            continue;
        dx /= inSection;
        dz /= inSection;
        const half = Math.sqrt((radii[0] * dz) ** 2 + (radii[1] * dx) ** 2);
        const square = cross(y, sight);
        const squareLength = Math.hypot(...square);
        if (squareLength < 1e-9)
            continue;
        const out = scale(square, half / squareLength);
        const a = seen(add(middle, out));
        const b = seen(sub(middle, out));
        const centre = seen(middle);
        const further = seen(sub(middle, scale(y, 0.005)));
        const acrossX = (a[0] - b[0]) / 2;
        const acrossY = (a[1] - b[1]) / 2;
        const halfPx = Math.hypot(acrossX, acrossY);
        const alongLength = Math.hypot(further[0] - centre[0], further[1] - centre[1]);
        if (!(halfPx > 1e-6) || !(alongLength > 1e-9))
            continue;
        lines.push({
            centre,
            across: [acrossX / halfPx, acrossY / halfPx],
            along: [(further[0] - centre[0]) / alongLength, (further[1] - centre[1]) / alongLength],
            half: halfPx,
            at,
        });
    }
    return lines;
}
/** The colour at (x, y), bilinearly between pixels, into `out` (r, g, b); false outside the picture. */
function colourAt(pixels, x, y, out) {
    const { width, height, data } = pixels;
    if (!(x >= 0 && y >= 0 && x <= width - 1 && y <= height - 1))
        return false;
    const x0 = Math.min(width - 2, Math.floor(x));
    const y0 = Math.min(height - 2, Math.floor(y));
    const fx = x - x0;
    const fy = y - y0;
    const i00 = (y0 * width + x0) * 4;
    const i10 = i00 + 4;
    const i01 = i00 + width * 4;
    const i11 = i01 + 4;
    for (let c = 0; c < 3; c += 1) {
        out[c] = (data[i00 + c] * (1 - fx) + data[i10 + c] * fx) * (1 - fy) + (data[i01 + c] * (1 - fx) + data[i11 + c] * fx) * fy;
    }
    return true;
}
/** What a colour is taken as: its two shares of hue (red and blue against green), and its lightness, weighed less. */
function feature(r, g, b) {
    return [Math.log((r + 6) / (g + 6)), Math.log((b + 6) / (g + 6)), LIGHTNESS * Math.log(r + g + b + 18)];
}
/** How far apart two colours' hues are (lightness aside). */
function hueApart(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
function apart$1(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
/**
 * The palm's colour: what `feature` makes of the average colour in a disc
 * about `centre` of `radius` pixels. Null where the disc is out of the
 * picture.
 */
function skinColour(pixels, centre, radius) {
    const out = [0, 0, 0];
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (let j = -2; j <= 2; j += 1) {
        for (let i = -2; i <= 2; i += 1) {
            if (i * i + j * j > 5)
                continue;
            if (!colourAt(pixels, centre[0] + (i * radius) / 2, centre[1] + (j * radius) / 2, out))
                continue;
            r += out[0];
            g += out[1];
            b += out[2];
            count += 1;
        }
    }
    return count >= 10 ? feature(r / count, g / count, b / count) : null;
}
/** The colour along a line, `step` pixels apart from `-reach` to `reach` across it, each the average of five samples along the arm; null outside the picture. */
function profile(pixels, line, reach, step) {
    const out = [0, 0, 0];
    const spacing = Math.max(1, 0.06 * line.half);
    const count = Math.round(reach / step);
    const values = [];
    for (let k = -count; k <= count; k += 1) {
        const t = k * step;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let a = -2; a <= 2; a += 1) {
            const x = line.centre[0] + line.across[0] * t + line.along[0] * a * spacing;
            const y = line.centre[1] + line.across[1] * t + line.along[1] * a * spacing;
            if (!colourAt(pixels, x, y, out))
                continue;
            r += out[0];
            g += out[1];
            b += out[2];
            n += 1;
        }
        values.push(n >= 3 ? feature(r / n, g / n, b / n) : null);
    }
    return values;
}
function meanOf(values, from, to) {
    if (from < 0 || to >= values.length || to < from)
        return null;
    const mean = [0, 0, 0];
    for (let i = from; i <= to; i += 1) {
        const v = values[i];
        if (!v)
            return null;
        mean[0] += v[0];
        mean[1] += v[1];
        mean[2] += v[2];
    }
    const n = to - from + 1;
    return [mean[0] / n, mean[1] / n, mean[2] / n];
}
/** Where the arm's edges may be along a line: where the colour changes from like the arm's middle to unlike it. */
function lookAlong(pixels, line, skin) {
    const step = Math.max(0.5, line.half / 40);
    const reach = (WIDEST + 0.3) * line.half;
    const values = profile(pixels, line, reach, step);
    const middle = Math.round(reach / step);
    const window = Math.max(2, Math.round((0.12 * line.half) / step));
    const near = Math.max(1, Math.round((0.3 * line.half) / step));
    const centre = meanOf(values, middle - near, middle + near);
    // A line whose middle is not on skin is not on the arm.
    if (!centre || hueApart(centre, skin) > SKIN_APART)
        return null;
    const first = Math.ceil((NARROWEST * line.half) / step);
    const last = Math.floor((WIDEST * line.half) / step);
    const sides = [[], []];
    [-1, 1].forEach((sign, side) => {
        const strength = [];
        for (let d = first; d <= last; d += 1) {
            const i = middle + sign * d;
            const inside = sign > 0 ? meanOf(values, i - window, i - 1) : meanOf(values, i + 1, i + window);
            const outside = sign > 0 ? meanOf(values, i + 1, i + window) : meanOf(values, i - window, i - 1);
            if (!inside || !outside) {
                strength.push(0);
                continue;
            }
            // Like the arm's middle within, less like it without.
            const change = apart$1(inside, outside);
            const likeness = apart$1(outside, centre) - apart$1(inside, centre);
            strength.push(likeness > 0 ? Math.min(change, likeness) : 0);
        }
        const found = [];
        for (let k = 1; k < strength.length - 1; k += 1) {
            const s = strength[k];
            if (s < 0.03)
                continue;
            let peak = true;
            for (let j = Math.max(0, k - window); j <= Math.min(strength.length - 1, k + window) && peak; j += 1) {
                if (strength[j] > s || (strength[j] === s && j < k))
                    peak = false;
            }
            if (peak)
                found.push({ r: ((first + k) * step) / line.half, strength: s });
        }
        found.sort((a, b) => b.strength - a.strength);
        sides[side] = found.slice(0, 3);
    });
    return { line, values, middle, step, sides };
}
/** The straightest, clearest edge through one side's candidates. */
function straightEdge(looks, side) {
    const hypotheses = [];
    looks.forEach((look, i) => {
        for (const c of look.sides[side]) {
            hypotheses.push([c.r, 0]);
            for (let j = i + 1; j < looks.length; j += 1) {
                const span = looks[j].line.at - look.line.at;
                if (Math.abs(span) < 1e-6)
                    continue;
                for (const e of looks[j].sides[side]) {
                    const b = (e.r - c.r) / span;
                    hypotheses.push([c.r - b * look.line.at, b]);
                }
            }
        }
    });
    let best = null;
    for (const [a, b] of hypotheses) {
        let score = 0;
        let count = 0;
        const through = looks.map((look) => {
            const want = a + b * look.line.at;
            const within = Math.max(STRAIGHT_WITHIN, 1.5 / look.line.half);
            let pick = null;
            for (const c of look.sides[side])
                if (Math.abs(c.r - want) < within && (!pick || c.strength > pick.strength))
                    pick = c;
            if (pick) {
                score += pick.strength;
                count += 1;
            }
            return pick;
        });
        if (count >= AGREEING && (!best || score > best.score))
            best = { score, through, count };
    }
    if (!best)
        return null;
    // The line through the candidates it runs through, fitted.
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    best.through.forEach((c, i) => {
        if (!c)
            return;
        const x = looks[i].line.at;
        n += 1;
        sx += x;
        sy += c.r;
        sxx += x * x;
        sxy += x * c.r;
    });
    const den = n * sxx - sx * sx;
    const b = Math.abs(den) > 1e-12 ? (n * sxy - sx * sy) / den : 0;
    return { a: (sy - b * sx) / n, b, through: best.through, count: best.count };
}
/**
 * The forearm's width in `pixels`, against an average arm's, along `lines`
 * (from `forearmLines`, in the same pixels), the palm's colour being
 * `skin` (`skinColour`). Null where the arm's two edges cannot both be
 * found running straight through at least four lines, side by side about
 * the middle, with skin between them.
 */
function measureForearm(pixels, lines, skin) {
    const looks = [];
    for (const line of lines) {
        const look = lookAlong(pixels, line, skin);
        if (look)
            looks.push(look);
    }
    if (looks.length < AGREEING)
        return null;
    const low = straightEdge(looks, 0);
    const high = straightEdge(looks, 1);
    if (!low || !high)
        return null;
    const rl = low.a + low.b * WIDTH_AT;
    const rh = high.a + high.b * WIDTH_AT;
    if (rl < 0.8 * NARROWEST || rh < 0.8 * NARROWEST)
        return null;
    // Side by side about the middle, running along the arm.
    if (Math.abs(rh - rl) > OFF_MIDDLE * (rl + rh))
        return null;
    const stretch = FURTHEST - NEAREST;
    if (Math.abs(low.b + high.b) * stretch > WIDENS || (Math.abs(high.b - low.b) / 2) * stretch > VEERS)
        return null;
    // Skin between them: not a sleeve, nor the floor beyond an arm missed.
    let skinCount = 0;
    let count = 0;
    looks.forEach((look, i) => {
        const from = low.through[i];
        const to = high.through[i];
        if (!from || !to)
            return;
        const first = look.middle - Math.floor((0.9 * from.r * look.line.half) / look.step);
        const last = look.middle + Math.floor((0.9 * to.r * look.line.half) / look.step);
        for (let k = first; k <= last; k += 1) {
            const v = look.values[k];
            if (!v)
                continue;
            count += 1;
            if (hueApart(v, skin) <= SKIN_APART)
                skinCount += 1;
        }
    });
    if (count === 0 || skinCount < SKIN_BETWEEN * count)
        return null;
    const ratio = (rl + rh) / 2;
    if (ratio < LEAST_RATIO || ratio > MOST_RATIO)
        return null;
    // The arm's middle: halfway between the two edges found on each line,
    // where both are clear (a faint change of colour where the hand covers an
    // edge is not one), the most of them that lie on one straight line.
    const clearest = [0, 1].map((side) => Math.max(...(side ? high : low).through.map((c) => (c ? c.strength : 0))));
    const middles = [];
    looks.forEach(({ line }, i) => {
        const from = low.through[i];
        const to = high.through[i];
        if (!from || !to || from.strength < CLEAR_EDGE * clearest[0] || to.strength < CLEAR_EDGE * clearest[1])
            return;
        const shift = ((to.r - from.r) / 2) * line.half;
        middles.push({ point: [line.centre[0] + line.across[0] * shift, line.centre[1] + line.across[1] * shift], half: line.half });
    });
    const middle = lineThroughMost(middles, alongOf(looks.map((look) => look.line)), MIDDLE_WITHIN);
    return { ratio, edges: [rl, rh], lines: [low.count, high.count], middle };
}
/** Which way lines run along the arm, on the whole (their `along`, summed). */
function alongOf(lines) {
    let x = 0;
    let y = 0;
    for (const line of lines) {
        x += line.along[0];
        y += line.along[1];
    }
    return [x, y];
}
/**
 * The straight line that best fits `points` (pixels), running the way of
 * `along`; null where there are fewer than two, or they spread less than
 * `spread` pixels along it.
 */
function lineThrough(points, along, spread) {
    const n = points.length;
    if (n < 2)
        return null;
    let cx = 0;
    let cy = 0;
    for (const [x, y] of points) {
        cx += x / n;
        cy += y / n;
    }
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (const [x, y] of points) {
        sxx += (x - cx) ** 2;
        sxy += (x - cx) * (y - cy);
        syy += (y - cy) ** 2;
    }
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let direction = [Math.cos(angle), Math.sin(angle)];
    if (direction[0] * along[0] + direction[1] * along[1] < 0)
        direction = [-direction[0], -direction[1]];
    let least = Infinity;
    let most = -Infinity;
    for (const [x, y] of points) {
        const t = (x - cx) * direction[0] + (y - cy) * direction[1];
        least = Math.min(least, t);
        most = Math.max(most, t);
    }
    return most - least >= spread ? { point: [cx, cy], direction } : null;
}
// ------------------------------------------------------------ where the arm runs
/** How far out from each line's middle the arm is looked for when finding where it runs, in shares of an average arm's half-width. */
const LOCATE_REACH = 3.2;
/** A run of the palm's colour narrower than this, in shares of an average arm's half-width, is not an arm. */
const LOCATE_NARROWEST = 0.8;
/** Gaps in a run of skin up to this, in shares of the half-width, are closed (a highlight, a crease). */
const LOCATE_GAP = 0.1;
/** The middles of the runs agree where they lie within this share of a half-width of one straight line... */
const LOCATE_WITHIN = 0.15;
/** ...and the middles between the arm's edges, found more exactly, within this. */
const MIDDLE_WITHIN = 0.06;
/** An edge on a line counts for the arm's middle where it is at least this share as clear as the clearest on its side. */
const CLEAR_EDGE = 0.25;
/** The arm is looked for straight on from the hand, then turned this far either way in the picture (radians). */
const LOOK_TURNED = (35 * Math.PI) / 180;
/** An arm bent from the hand's length by more than this (radians) is not believed. */
const MOST_BENT = (80 * Math.PI) / 180;
/**
 * Where the forearm runs in the picture, roughly, looked for along `lines`
 * (laid across where an arm might be, in the pixels of `pixels`), the
 * palm's colour being `skin`: on each line, the run of the palm's colour
 * at least an arm's width that holds the line's middle, or else lies
 * nearest it, both its ends inside the line; then the straight line
 * through the middles of the runs that most agree, at least four. Null
 * where fewer agree. A run's middle lies on the arm's middle line whatever
 * the slant at which the line crosses it.
 */
function locateForearm(pixels, lines, skin) {
    const middles = [];
    for (const line of lines) {
        const step = Math.max(0.5, line.half / 20);
        const values = profile(pixels, line, LOCATE_REACH * line.half, step);
        const centre = (values.length - 1) / 2;
        const gap = Math.max(1, Math.round((LOCATE_GAP * line.half) / step));
        const isSkin = (i) => {
            const value = values[i];
            return value !== null && hueApart(value, skin) <= SKIN_APART;
        };
        // Runs of the palm's colour, gaps of up to `gap` samples closed, whose
        // two ends are seen: neither at the end of the line nor at the edge of
        // the picture (a sample outside it).
        const runs = [];
        for (let i = 0; i < values.length;) {
            if (!isSkin(i)) {
                i += 1;
                continue;
            }
            const from = i;
            let to = i;
            let j = i + 1;
            while (j < values.length && values[j] !== null) {
                if (isSkin(j))
                    to = j;
                else if (j - to > gap)
                    break;
                j += 1;
            }
            if (from > 0 && values[from - 1] !== null && to < values.length - 1 && values[to + 1] !== null)
                runs.push([from, to]);
            i = j;
        }
        let best = null;
        let nearest = Infinity;
        for (const [from, to] of runs) {
            if ((to - from + 1) * step < LOCATE_NARROWEST * line.half)
                continue;
            const apart = centre < from ? from - centre : centre > to ? centre - to : 0;
            if (apart < nearest) {
                nearest = apart;
                best = [from, to];
            }
        }
        if (!best)
            continue;
        const t = ((best[0] + best[1]) / 2 - centre) * step;
        middles.push({ point: [line.centre[0] + line.across[0] * t, line.centre[1] + line.across[1] * t], half: line.half });
    }
    return lineThroughMost(middles, alongOf(lines));
}
/**
 * The straight line through the most of `middles` (each within `within` of
 * its line's half-width of it, every pair of them tried), fitted to those
 * and running the way of `along`; null where fewer than four agree.
 */
function lineThroughMost(middles, along, within = LOCATE_WITHIN) {
    if (middles.length < AGREEING)
        return null;
    let agreeing = [];
    let spread = Infinity;
    for (let i = 0; i < middles.length; i += 1) {
        for (let j = i + 1; j < middles.length; j += 1) {
            const [ax, ay] = middles[i].point;
            const dx = middles[j].point[0] - ax;
            const dy = middles[j].point[1] - ay;
            const length = Math.hypot(dx, dy);
            if (length < 0.2 * Math.min(middles[i].half, middles[j].half))
                continue;
            const nx = -dy / length;
            const ny = dx / length;
            const near = [];
            let off = 0;
            middles.forEach(({ point, half }, k) => {
                const d = Math.abs((point[0] - ax) * nx + (point[1] - ay) * ny);
                if (d <= within * half) {
                    near.push(k);
                    off += d / half;
                }
            });
            if (near.length > agreeing.length || (near.length === agreeing.length && off < spread)) {
                agreeing = near;
                spread = off;
            }
        }
    }
    if (agreeing.length < AGREEING)
        return null;
    const halves = agreeing.map((k) => middles[k].half);
    return lineThrough(agreeing.map((k) => middles[k].point), along, 0.3 * (halves.reduce((sum, h) => sum + h, 0) / halves.length));
}
/**
 * The forearm's line in space from its line in the picture (`line`, in the
 * pixels of `lens`), for a hand whose arm would run as `straight` has it
 * straight on: on the plane through the camera and the picture's line,
 * passing the wrist where the line passes it as seen, at the wrist's depth,
 * and running the way on that plane nearest to straight on from the hand
 * (the least bend that the picture allows). Null where it would run back
 * towards the hand, or bend more than 80 degrees.
 */
function axisThrough(line, straight, lens) {
    const ray = (p) => [(p[0] - lens.cx) / lens.fx, (p[1] - lens.cy) / lens.fy, 1];
    const wrist = straight.origin;
    const w = seenThrough(lens, wrist);
    if (!w)
        return null;
    // Where the line passes the wrist as seen.
    const t = (w[0] - line.point[0]) * line.direction[0] + (w[1] - line.point[1]) * line.direction[1];
    const passes = [line.point[0] + line.direction[0] * t, line.point[1] + line.direction[1] * t];
    const origin = scale(ray(passes), wrist[2]);
    // The plane through the camera and the line, and the way on it nearest straight on.
    const normal = unitOf(cross(ray(passes), ray([passes[0] + line.direction[0] * 10, passes[1] + line.direction[1] * 10])));
    if (!normal)
        return null;
    const v = straight.direction;
    const direction = unitOf(sub(v, scale(normal, dot(v, normal))));
    if (!direction)
        return null;
    const c = dot(v, direction);
    if (c < Math.cos(MOST_BENT))
        return null;
    // Away from the hand, as the picture's line runs.
    const ahead = seenThrough(lens, add(origin, scale(direction, 0.01)));
    if (!ahead || (ahead[0] - passes[0]) * line.direction[0] + (ahead[1] - passes[1]) * line.direction[1] <= 0)
        return null;
    // The cross-section's axes, turned with the arm from straight on.
    const k = cross(v, direction);
    const s = length3(k);
    if (s < 1e-9)
        return { origin, direction, x: straight.x.slice(), z: straight.z.slice() };
    const about = scale(k, 1 / s);
    return { origin, direction, x: turnedAbout(straight.x, about, c, s), z: turnedAbout(straight.z, about, c, s) };
}
/** The arm's line `straight`, turned in the picture by `angle` (radians) about where the wrist is seen. */
function turnedInPicture(straight, angle, lens) {
    const from = seenThrough(lens, straight.origin);
    const to = seenThrough(lens, add(straight.origin, scale(straight.direction, 0.01)));
    if (!from || !to)
        return null;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (!(length > 1e-9))
        return null;
    const [dx, dy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    return axisThrough({ point: from, direction: [dx * c - dy * s, dx * s + dy * c] }, straight, lens);
}
/** Two of an arm's lines differ enough to measure again along the second: turned by this (radians), or moved by this share of an average arm's half-width. */
const MEASURE_AGAIN_TURN = (1.5 * Math.PI) / 180;
const MEASURE_AGAIN_MOVE = 0.1;
/** ...at most this many times over. */
const REFINE_ROUNDS = 3;
/**
 * The forearm in `pixels` (seen through `lens`), for a hand whose arm
 * would run as `straight` has it straight on, the palm's colour being
 * `skin`: where it runs (`locateForearm`), looked for straight on from the
 * hand, then turned 35 degrees either way in the picture, each line found
 * measured along (`measureForearm`) until one is, then measured once more
 * along its middle as its edges have it, where that differs; failing all
 * of them, measured straight on from the hand. Null where it cannot be
 * measured.
 */
function findForearm(pixels, lens, straight, skin, radii = FOREARM_RADII) {
    const tried = [];
    const measureAlong = (first) => {
        tried.push(first);
        const lines = linesAlong(first, lens, radii);
        let reading = lines.length >= AGREEING ? measureForearm(pixels, lines, skin) : null;
        if (!reading)
            return null;
        let axis = first;
        // Measured again along the middle of the edges found, until that stays put.
        for (let round = 0; round < REFINE_ROUNDS && reading.middle; round += 1) {
            const refined = axisThrough(reading.middle, straight, lens);
            if (!refined || !armsApart(refined, axis, radii))
                break;
            const again = measureForearm(pixels, linesAlong(refined, lens, radii), skin);
            if (!again)
                break;
            reading = again;
            axis = refined;
        }
        return { ...reading, axis };
    };
    for (const angle of [0, LOOK_TURNED, -LOOK_TURNED]) {
        const guess = angle === 0 ? straight : turnedInPicture(straight, angle, lens);
        if (!guess)
            continue;
        const lines = linesAlong(guess, lens, radii);
        if (lines.length < AGREEING)
            continue;
        const located = locateForearm(pixels, lines, skin);
        const axis = located ? axisThrough(located, straight, lens) : null;
        if (!axis || tried.some((other) => !armsApart(axis, other, radii)))
            continue;
        const found = measureAlong(axis);
        if (found)
            return found;
    }
    return tried.some((other) => !armsApart(straight, other, radii)) ? null : measureAlong(straight);
}
function armsApart(a, b, radii) {
    const turned = Math.acos(Math.max(-1, Math.min(1, dot(a.direction, b.direction))));
    return turned > MEASURE_AGAIN_TURN || length3(sub(a.origin, b.origin)) > MEASURE_AGAIN_MOVE * radii[0];
}
// ------------------------------------------------------------ over time
/** A hand's arm is measured once in this long at most. */
const MEASURE_EVERY_MS = 200;
/**
 * ...or 20 times as long as the last measure took, where that is longer,
 * up to this: four readings must fit in the two seconds kept, or a device
 * on which a measure takes over 33 ms would never set the arm.
 */
const MEASURE_LONGEST_MS = 600;
/** Readings are weighed over the last this long. */
const READINGS_KEPT_MS = 2000;
/** A width is set once this many readings agree... */
const AGREE = 4;
/** ...within this share of their middle... */
const AGREE_WITHIN = 0.1;
/** ...taken over this long at least (milliseconds). */
const AGREE_OVER_MS = 500;
/**
 * The width set is kept between these, against an average arm's. On the
 * phone's video (2026-12-15) the arm read 1.19 to 1.33 times an average
 * one with the palm to the camera, and 1.47 to 1.73 with its back, where
 * a card of known size in a photo of the same wrist made it about 1.1: the
 * lines nearest the hand caught the wrist widening into it, and a loose
 * sleeve over the rest of the arm left only those. A watch made for the
 * wider reading stood off the wrist.
 */
const SET_LEAST = 0.8;
const SET_MOST = 1.25;
/** How long to wait between measures of an arm, when the last took `costMs` (milliseconds). */
function measureEvery(costMs) {
    return Math.min(MEASURE_LONGEST_MS, Math.max(MEASURE_EVERY_MS, 20 * (Number.isFinite(costMs) ? costMs : 0)));
}
/**
 * One hand's forearm, measured in the picture and then set: the middle of
 * the readings that agree, once four of the last two seconds, taken over
 * half a second at least, agree within a tenth of their middle, kept
 * between 0.8 and 1.25 times an average arm's width; until then an
 * average arm. Once set it stays while the hand is followed, and is not
 * measured again (asked for on 2026-12-15, "Once it is set, it's scale
 * should not change": a watch made as wide as the arm grew and shrank with
 * each new measure, and on the phone's video the measures went from 1.2 to
 * 1.7 times an average arm as the hand turned over, since how far off the
 * hand is placed changes with its turn).
 */
class ForearmGauge {
    constructor() {
        this.readings = [];
        this.setRatio = null;
        this.lastTry = -Infinity;
    }
    /** Whether it is time to measure (`every` ms after the last try, and not yet set). */
    due(time, every = MEASURE_EVERY_MS) {
        return this.setRatio === null && (time - this.lastTry >= every || time < this.lastTry);
    }
    /** A reading (a ratio, or null where the arm was not found), at `time` ms. */
    note(ratio, time) {
        if (this.setRatio !== null)
            return;
        this.lastTry = time;
        if (ratio !== null && Number.isFinite(ratio))
            this.readings.push({ time, ratio });
        this.readings = this.readings.filter((reading) => time - reading.time <= READINGS_KEPT_MS && reading.time <= time);
        if (this.readings.length < AGREE)
            return;
        const sorted = this.readings.map((reading) => reading.ratio).sort((a, b) => a - b);
        const middle = sorted[Math.floor(sorted.length / 2)];
        const agreeing = this.readings.filter((reading) => Math.abs(reading.ratio - middle) <= AGREE_WITHIN * middle);
        if (agreeing.length < AGREE)
            return;
        const times = agreeing.map((reading) => reading.time);
        if (Math.max(...times) - Math.min(...times) < AGREE_OVER_MS)
            return;
        const ratios = agreeing.map((reading) => reading.ratio).sort((a, b) => a - b);
        this.setRatio = Math.min(SET_MOST, Math.max(SET_LEAST, ratios[Math.floor(ratios.length / 2)]));
        this.readings = [];
    }
    /** The width set, against an average arm's, once readings have agreed; else null. */
    get settled() {
        return this.setRatio;
    }
    /** How wide the forearm is to be drawn: as it was set, an average arm until then. */
    forearm() {
        const ratio = this.setRatio ?? 1;
        return { radii: [FOREARM_RADII[0] * ratio, FOREARM_RADII[1] * ratio], measured: this.setRatio !== null };
    }
}
/** A reading is taken only once one of the last two, at most this long before it (milliseconds), agrees with it... */
const ARM_AGREES_MS = 1000;
/** ...within this (radians) and this (metres). */
const ARM_AGREES_TURN = (10 * Math.PI) / 180;
const ARM_AGREES_MOVE = 0.01;
/** Two readings this far from the line kept (radians, or metres) replace it: the arm has moved. */
const ARM_JUMP_TURN = (12 * Math.PI) / 180;
const ARM_JUMP_MOVE = 0.02;
/** How much of two readings nearer the line than that is taken. */
const ARM_SHARE = 0.5;
/** How long the line takes to go over to what a reading made of it (milliseconds): readings come five times a second, and a step at each shows. */
const ARM_GLIDE_MS = 250;
/** The arm's line is kept this long after it was last seen (milliseconds)... */
const ARM_KEPT_MS = 2000;
/** ...then goes back to straight on from the hand over this long. */
const ARM_FADES_MS = 1000;
const STRAIGHT_ON = [0, -1, 0];
const STRAIGHT = { offset: [0, 0, 0], along: STRAIGHT_ON };
const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
/** Between two lines, `t` of the way from `a` to `b`. */
function between(a, b, t) {
    return {
        offset: add(a.offset, scale(sub(b.offset, a.offset), t)),
        along: unitOf(add(scale(a.along, 1 - t), scale(b.along, t))) ?? b.along,
    };
}
/** Whether two lines are within `turn` radians and `move` metres of each other. */
const near = (a, b, turn, move) => angleBetween(a.along, b.along) <= turn && length3(sub(a.offset, b.offset)) <= move;
/**
 * Where one hand's forearm runs, followed in the hand's own axes from
 * reading to reading (a wrist bends, and the arm with it). A reading is
 * taken only where one of the two before it, from the last second, agrees
 * with it (10 degrees, 1 cm): one alone could be anything that looks like
 * an arm once, such as a stretch of skin and a rug the colour of skin.
 * The two together are then taken in by half, or whole where they are far
 * from the line kept (12 degrees, or 2 cm), and the line goes over to it
 * in a quarter of a second rather than at once. Kept two seconds after
 * the arm was last seen, then let go back to straight on from the hand
 * over a second. It goes on being read once the arm's width is set.
 */
class ArmFollower {
    constructor() {
        this.kept = null;
        /** The line as it was shown when `kept` last changed: it goes over from there to `kept` (null: straight on). */
        this.from = null;
        /** The last readings, with their times, which the next is compared with. */
        this.recent = [];
        this.seenAt = -Infinity;
        this.lastTry = -Infinity;
    }
    /** Whether it is time to look for the arm again (`every` ms after the last try). */
    due(time, every = MEASURE_EVERY_MS) {
        return time - this.lastTry >= every || time < this.lastTry;
    }
    /** A look for the arm at `time` ms: where it was found (in the hand's axes), or null where it was not. */
    note(line, time) {
        this.lastTry = time;
        if (!line)
            return;
        const along = unitOf(line.along);
        if (!along || !line.offset.every(Number.isFinite))
            return;
        const reading = { offset: line.offset.slice(), along };
        const recent = this.recent.filter((r) => time - r.time <= ARM_AGREES_MS && r.time <= time);
        this.recent = [...recent, { line: reading, time }].slice(-2);
        // The latest of those before it that agrees with it, if any.
        let partner = null;
        for (const r of recent)
            if (near(r.line, reading, ARM_AGREES_TURN, ARM_AGREES_MOVE))
                partner = r.line;
        if (!partner)
            return;
        const pair = between(partner, reading, 0.5);
        const kept = this.faded(time);
        this.keep(kept && near(kept, pair, ARM_JUMP_TURN, ARM_JUMP_MOVE) ? between(kept, pair, ARM_SHARE) : pair, time);
    }
    /**
     * The arm's line at `time` ms, in the hand's axes, and whether it was seen
     * lately (rather than going back to straight on); null where it is taken
     * to go straight on from the hand.
     */
    line(time) {
        const shown = this.shown(time);
        if (!shown)
            return null;
        return { ...shown, seen: time - this.seenAt <= ARM_KEPT_MS };
    }
    /** A new line kept from `time` on, gone over to from the line shown then. */
    keep(line, time) {
        this.from = this.shown(time);
        this.kept = line;
        this.seenAt = time;
    }
    /** The line shown: going over from where it was to the line kept, and faded back towards straight on once it has not been seen for a while. */
    shown(time) {
        if (!this.kept)
            return null;
        const since = time - this.seenAt;
        if (since >= 0 && since < ARM_GLIDE_MS) {
            // Eased in and out, so that the line does not set off or stop with a jolt.
            const t = since / ARM_GLIDE_MS;
            return between(this.from ?? STRAIGHT, this.kept, t * t * (3 - 2 * t));
        }
        return this.faded(time);
    }
    /** The line kept, faded back towards straight on once it has not been seen for a while; null once it has gone. */
    faded(time) {
        if (!this.kept)
            return null;
        const unseen = time - this.seenAt;
        if (unseen <= ARM_KEPT_MS)
            return this.kept;
        const left = 1 - (unseen - ARM_KEPT_MS) / ARM_FADES_MS;
        if (!(left > 0)) {
            this.kept = null;
            this.from = null;
            return null;
        }
        return between(STRAIGHT, this.kept, left);
    }
}
/**
 * The arm's line read in the camera (`axis`, from `findForearm`) in the
 * axes of a hand whose wrist joint is at `wrist` and whose own axes are
 * `handTurn` (both in the camera's).
 */
function armInHand(axis, wrist, handTurn) {
    const back = [-handTurn[0], -handTurn[1], -handTurn[2], handTurn[3]];
    return { offset: turn(back, sub(axis.origin, wrist)), along: turn(back, axis.direction) };
}
/**
 * The forearm as a hand reports it: as wide as `width`, running as `line`
 * has it (in the hand's axes; straight on from the hand where null), from a
 * hand whose wrist joint is at `wrist` and whose own axes are `rotation`
 * (both in the session's world).
 */
function forearmFrom(width, line, wrist, rotation) {
    const radii = [width.radii[0], width.radii[1]];
    if (!line)
        return { radii, measured: width.measured, position: [wrist[0], wrist[1], wrist[2]], rotation: [rotation[0], rotation[1], rotation[2], rotation[3]], seen: false };
    return { radii, measured: width.measured, position: add(wrist, turn(rotation, line.offset)), rotation: multiply(rotation, bendOf(line.along)), seen: line.seen };
}
/** The turn from the hand's axes to the arm's, for an arm running `along` (in the hand's axes): the least turn from straight on. */
function bendOf(along) {
    const u = unitOf(along);
    if (!u)
        return [0, 0, 0, 1];
    // From [0, -1, 0] to u: about [0, -1, 0] x u = [-u.z, 0, u.x].
    const c = -u[1];
    const k = [-u[2], 0, u[0]];
    const s = length3(k);
    if (s < 1e-9)
        return c > 0 ? [0, 0, 0, 1] : [0, 0, 1, 0];
    const angle = Math.atan2(s, c);
    const h = Math.sin(angle / 2) / s;
    return [k[0] * h, k[1] * h, k[2] * h, Math.cos(angle / 2)];
}
// ------------------------------------------------------------ the picture
/** The arm is read at about this many pixels from its middle to its edge (an average arm's): enough to see its edges, and little to read. */
const READ_HALF$1 = 40;
/** Where the palm's colour is taken: this share of the way from the wrist to the middle finger's knuckle, in a disc this share of that distance across. */
const PALM_ALONG = 0.4;
const PALM_DISC = 0.15;
/**
 * Reads the part of a camera frame the arm is looked for in. A picture
 * already read (`ImageData`, from the browser's AR) is looked at as it is;
 * a video is drawn, that part only and scaled down to what is needed, onto
 * a canvas of its own and read back.
 */
class ForearmPicture {
    constructor() {
        this.canvas = null;
        this.context = null;
        this.broken = false;
    }
    /**
     * The pixels of `frame` in `box` (its pixels: left, top, right, bottom),
     * at `scale` of their size, and how to carry the frame's pixels to them:
     * `(p - offset) * scale`. Null where they cannot be read.
     */
    read(frame, box, scale) {
        const image = frame.image;
        if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
            return { pixels: image, offset: [0, 0], scale: image.width / frame.width };
        }
        if (this.broken)
            return null;
        const video = image;
        if (!(video.readyState >= 2) || !video.videoWidth || !video.videoHeight)
            return null;
        const left = Math.max(0, Math.floor(box[0]));
        const top = Math.max(0, Math.floor(box[1]));
        const right = Math.min(video.videoWidth, Math.ceil(box[2]));
        const bottom = Math.min(video.videoHeight, Math.ceil(box[3]));
        if (right - left < 4 || bottom - top < 4)
            return null;
        const width = Math.max(4, Math.ceil((right - left) * scale));
        const height = Math.max(4, Math.ceil((bottom - top) * scale));
        try {
            if (!this.context) {
                this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
                this.context = this.canvas.getContext('2d', { willReadFrequently: true });
                if (!this.context)
                    throw new Error('No 2D context');
            }
            const canvas = this.canvas;
            if (canvas.width < width)
                canvas.width = width;
            if (canvas.height < height)
                canvas.height = height;
            this.context.drawImage(video, left, top, right - left, bottom - top, 0, 0, width, height);
            const read = this.context.getImageData(0, 0, width, height);
            return { pixels: read, offset: [left, top], scale: width / (right - left) };
        }
        catch (err) {
            // A picture that cannot be read (a tainted canvas, no 2D context) is not tried again.
            this.broken = true;
            console.warn('The forearm cannot be measured in this camera picture.', err);
            return null;
        }
    }
}
/**
 * The forearm in a camera frame: how wide it is, against an average arm
 * where the hand at `points` (camera axes, from `handInCamera`) is placed,
 * and where it runs (`findForearm`); null where it cannot be told.
 * `landmarks` are where the model saw the hand's points, for the palm's
 * colour; `handTurn` is the hand's own axes in the camera's (taken from
 * `points` unless given).
 */
function forearmInFrame(frame, picture, points, landmarks, side, handTurn) {
    const turnOfHand = handTurn ?? handAxes(points, side);
    if (!turnOfHand)
        return null;
    const straight = straightArm([points[0], points[1], points[2]], turnOfHand);
    if (linesAlong(straight, frame).length < AGREEING)
        return null;
    const wrist = [landmarks[0].x * frame.width, landmarks[0].y * frame.height];
    const knuckle = [landmarks[9].x * frame.width, landmarks[9].y * frame.height];
    const palmLength = Math.hypot(knuckle[0] - wrist[0], knuckle[1] - wrist[1]);
    if (!(palmLength > 2))
        return null;
    const palm = [wrist[0] + (knuckle[0] - wrist[0]) * PALM_ALONG, wrist[1] + (knuckle[1] - wrist[1]) * PALM_ALONG];
    const palmRadius = (PALM_DISC * palmLength) / 2;
    // What has to be read: wherever the arm is looked for (straight on from
    // the hand, and turned either way), as far out as it is looked for, and
    // the palm's disc.
    let box = [palm[0] - palmRadius, palm[1] - palmRadius, palm[0] + palmRadius, palm[1] + palmRadius];
    let widest = 0;
    for (const guess of [straight, turnedInPicture(straight, LOOK_TURNED, frame), turnedInPicture(straight, -LOOK_TURNED, frame)]) {
        if (!guess)
            continue;
        for (const line of linesAlong(guess, frame)) {
            widest = Math.max(widest, line.half);
            const reach = (LOCATE_REACH + 0.4) * line.half;
            const along = 0.15 * line.half;
            for (const s of [-1, 1]) {
                for (const t of [-1, 1]) {
                    const x = line.centre[0] + line.across[0] * reach * s + line.along[0] * along * t;
                    const y = line.centre[1] + line.across[1] * reach * s + line.along[1] * along * t;
                    box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
                }
            }
        }
    }
    const read = picture.read(frame, box, Math.min(1, READ_HALF$1 / Math.max(widest, 1e-6)));
    if (!read)
        return null;
    const { offset } = read;
    const shrink = read.scale;
    // The part read, as a camera of its own: the frame's lens, cropped and scaled.
    const lens = {
        width: read.pixels.width,
        height: read.pixels.height,
        fx: frame.fx * shrink,
        fy: frame.fy * shrink,
        cx: (frame.cx - offset[0]) * shrink,
        cy: (frame.cy - offset[1]) * shrink,
    };
    const skin = skinColour(read.pixels, [(palm[0] - offset[0]) * shrink, (palm[1] - offset[1]) * shrink], palmRadius * shrink);
    if (!skin)
        return null;
    return findForearm(read.pixels, lens, straight, skin);
}

/**
 * A hand kept after it is lost, while its arm is still there.
 *
 * The model finds a hand by its palm and fingers. Brought close to look at
 * what is worn on the wrist, the phone loses them from view, and the model
 * the hand, while the arm is still where it was. So a hand that is lost is
 * kept as it was last placed, and its arm is looked at now and then where
 * something worn on it would sit (`ARM_ALONG`, `ARM_ACROSS`): a dozen small
 * patches, compared with how the same places looked while the hand was
 * followed. While most of them look as they did, the arm is taken to be
 * still there. Their hue is compared, not their lightness: a phone brought
 * close shades the arm, and the camera's exposure changes with it. A sleeve
 * under the watch is compared as a sleeve: what is looked for is the arm as
 * it was seen, not skin.
 */
/**
 * Where the arm is looked at: this far behind where its middle line passes
 * the wrist, in metres, under and behind a watch (its case sits 2 cm behind
 * the wrist in the demo)... Not nearer: where the model puts the wrist can
 * lie on the heel of the hand (on the drawn hands of the site tests, 2 cm
 * along the hand from the joint), which is gone with the hand.
 */
const ARM_ALONG = [0.02, 0.03, 0.04, 0.05];
/** ...and this far across it either side of its middle, in shares of its half-width (inside its outline however it is turned). */
const ARM_ACROSS = [-0.5, 0, 0.5];
/** Each patch's radius, a share of the arm's half-width as seen. */
const PATCH = 0.2;
/** The arm is read at about this many pixels from its middle to its edge: enough for a dozen colours. */
const READ_HALF = 12;
/** A followed hand's arm is looked at this often at most (milliseconds), for what to compare with once it is lost. */
const LOOK_EVERY_MS = 300;
/** A lost hand is kept only if its arm was looked at this lately before (milliseconds). */
const LOOK_FRESH_MS = 1000;
/** A kept hand's arm is compared with the picture this often (milliseconds)... */
const CHECK_EVERY_MS = 250;
/** ...and this soon again once it was not seen there: an arm that has gone is let go the sooner. */
const CHECK_AGAIN_MS = 100;
/** The share of the places seen both times that must look as they did... */
const SAME_SHARE = 0.6;
/** ...of at least this many: with fewer in the picture, nothing is decided. */
const LEAST_SEEN = 4;
/** A kept hand is let go once its arm has not been seen where it was in this many checks running. */
const MISSES = 2;
/**
 * Where a point of the session's world is seen in a camera frame: its
 * pixels across and down, and how far ahead of the camera it is; null
 * behind the camera or nearly beside it.
 */
function seenInFrame(frame, p) {
    const back = [-frame.rotation[0], -frame.rotation[1], -frame.rotation[2], frame.rotation[3]];
    // In a Three.js camera's axes: x right, y up, looking along -z.
    const [x, y, z] = turn(back, [p[0] - frame.position[0], p[1] - frame.position[1], p[2] - frame.position[2]]);
    const ahead = -z;
    if (!(ahead > 0.01))
        return null;
    return [frame.cx + (frame.fx * x) / ahead, frame.cy - (frame.fy * y) / ahead, ahead];
}
/**
 * How the arm of `forearm` (where it passes the wrist and how it runs, in
 * the session's world, and how wide it is) looks in `frame`, where
 * something worn on it would sit; null where none of it can be read.
 */
function armLook(frame, picture, forearm) {
    // The arm's own axes: y along it towards the hand, x across.
    const toHand = turn(forearm.rotation, [0, 1, 0]);
    const across = turn(forearm.rotation, [1, 0, 0]);
    const half = forearm.radii[0];
    const focal = Math.sqrt(frame.fx * frame.fy);
    const places = [];
    let box = [Infinity, Infinity, -Infinity, -Infinity];
    let widest = 0;
    for (const along of ARM_ALONG) {
        for (const share of ARM_ACROSS) {
            const p = [0, 1, 2].map((k) => forearm.position[k] - toHand[k] * along + across[k] * share * half);
            const seen = seenInFrame(frame, p);
            if (!seen) {
                places.push(null);
                continue;
            }
            const halfSeen = (focal * half) / seen[2];
            const radius = Math.max(1, halfSeen * PATCH);
            places.push({ at: [seen[0], seen[1]], radius });
            widest = Math.max(widest, halfSeen);
            box = [Math.min(box[0], seen[0] - radius), Math.min(box[1], seen[1] - radius), Math.max(box[2], seen[0] + radius), Math.max(box[3], seen[1] + radius)];
        }
    }
    if (!(widest > 0) || box[2] < 0 || box[3] < 0 || box[0] > frame.width || box[1] > frame.height)
        return null;
    const read = picture.read(frame, box, Math.min(1, READ_HALF / widest));
    if (!read)
        return null;
    const { pixels, offset, scale } = read;
    return places.map((place) => place ? skinColour(pixels, [(place.at[0] - offset[0]) * scale, (place.at[1] - offset[1]) * scale], Math.max(0.5, place.radius * scale)) : null);
}
/** How many places look as they did (`same`), of those seen both times (`seen`): by their hue, lightness aside. */
function lookAlike(before, now) {
    let same = 0;
    let seen = 0;
    for (let i = 0; i < Math.min(before.length, now.length); i += 1) {
        const a = before[i];
        const b = now[i];
        if (!a || !b)
            continue;
        seen += 1;
        if (hueApart(a, b) <= SKIN_APART)
            same += 1;
    }
    return { same, seen };
}
/** How many places of a look were in the picture. */
function placesSeen(look) {
    return look.reduce((count, colour) => count + (colour ? 1 : 0), 0);
}
/**
 * A hand lost, as it was last placed, kept while its arm is still seen
 * where it was (`check`).
 */
class KeptHand {
    /** `hand` as it was last placed, lost at `now`; `look`, how its arm looked then (`armLook`). */
    constructor(hand, look, now) {
        this.hand = hand;
        this.look = look;
        this.misses = 0;
        this.since = now;
        this.checked = now;
    }
    /**
     * Whether it is still kept, after its arm has been compared with `frame`
     * (at most every `CHECK_EVERY_MS`, or `CHECK_AGAIN_MS` after a look that
     * did not see it): false once the arm has not been seen where it was in
     * `MISSES` checks running. Where the picture cannot tell (the arm's place
     * out of view, the picture unread), it is kept.
     */
    check(frame, picture, now) {
        if (now - this.checked < (this.misses > 0 ? CHECK_AGAIN_MS : CHECK_EVERY_MS))
            return true;
        this.checked = now;
        const seen = armLook(frame, picture, this.hand.forearm);
        if (!seen)
            return true;
        const { same, seen: both } = lookAlike(this.look, seen);
        if (both < LEAST_SEEN)
            return true;
        if (same >= SAME_SHARE * both) {
            this.misses = 0;
            return true;
        }
        this.misses += 1;
        return this.misses < MISSES;
    }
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
 * those of an average hand. From look to look a hand is kept to the way
 * its picture was read and its pose is steadied (see `steady.ts`). Its
 * forearm is measured in the picture once, so that what goes round it can
 * be made as wide as the arm seen (see `forearm.ts`). A hand lost while its
 * arm is still in view (the phone brought close to the wrist) can be kept
 * where it was, with what is worn on it (see `kept.ts`).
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
/** Hands lost are kept while `keptHand` has been asked for this lately (milliseconds), or something attached asks to stay. */
const KEEP_ASKED_MS = 1000;
/** The most hands followed. */
const MOST_HANDS = 2;
/**
 * The model looks for no more than two thirds of the page's time: what is
 * left draws, and hands the page the motion sensors' readings. A look that
 * takes 20 ms still has every frame of a camera that gives 30 a second.
 */
const BUSY_SHARE = 1.5;
/** Hands are let go when no camera frame has come for this long (the session ended, or the camera stalled)... */
const STALE_MS = 500;
/**
 * ...but a hand kept for something that stays (`keptHand`) only after this
 * long: until frames come back there is nothing to say that its arm has
 * gone, and a page slowed down to two or three frames a second let the
 * watch go while the arm was still in view (the site's test with two such
 * tests at once, MediaPipe on the processor in both: frames came 0.6 to
 * 0.7 s apart).
 */
const KEPT_WITHOUT_FRAMES_MS = 2000;
/** A hand found again is one whose palm is within this share of the picture of where a hand was a look ago. */
const SAME_HAND = 0.2;
/**
 * Which hand a followed hand is (the left or the right) is the model's word
 * weighed over about this long: the model's word can turn for half a second
 * while a hand turns over, and a left hand's palm then passes for a right
 * hand's back (on a phone's video of a left hand turning, twice, with scores
 * of 0.52 to 0.81; weighed over a second, the second time came near to
 * turning the hand over). Placed as the other hand, a hand faces the other
 * way. A hand lost is remembered for twice as long.
 */
const SIDE_MEMORY_MS = 1500;
/** A followed hand changes side once the weighed word for the other is this strong (the log-odds of the model's score). */
const SIDE_MARGIN = 0.3;
/** The model's score is taken as at most this sure. */
const SUREST = 0.99;
/** A hand found again within this long of when it was lost goes on from its pose then; one lost for longer is followed afresh (its side and forearm kept). */
const PICKED_UP_MS = 500;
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
/**
 * A speed-adaptive low-pass for the points ("1 euro", Casiez and others,
 * 2012), each point's cutoff raised by how fast it moves. The points but the
 * wrist are given it, each at the depth the steadied pose gives it: the
 * wrist, and the hand's turn, are steadied (`HandFollower`).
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
/** What is kept of a hand when it is lost. */
function lostOf(followed) {
    return { seen: followed.seen, time: followed.time, leftness: followed.leftness, side: followed.hand.side, gauge: followed.gauge, arm: followed.arm, follower: followed.follower };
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
        this.lost = [];
        this.found = [];
        /** Hands lost lately, as they were last placed, kept while their arms are still seen there (`keptHand`), by side. */
        this.kept = {};
        /** When `keptHand` was last asked for (the page's clock). */
        this.keepAsked = -Infinity;
        /** Whether each session's world was levelled at the last frame drawn: a world levelled since has turned under what is kept. */
        this.levelledBefore = new Map();
        /** What the forearm is read from, and how long the last measure took (milliseconds), to measure less often where it is slow. */
        this.armPicture = new ForearmPicture();
        this.armMs = 0;
        this.nextId = 1;
        this.lastLook = -Infinity;
        /** When the last look began (page time), and whether the model has looked at all where it runs now. */
        this.lastLookAt = -Infinity;
        this.warm = false;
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
        this.fitArms = options.forearm ?? true;
        this.factory = options.landmarker ?? loadHandLandmarker;
        this.chosen = (options.delegate ?? 'auto') === 'auto';
        this.every = typeof options.every === 'number' && options.every >= 0 ? options.every : null;
        this.load = new ModelLoad({
            name: 'hand',
            files: mediapipe,
            model,
            modelSize: options.modelSize,
            delegate: options.delegate ?? 'auto',
            make: (bytes, delegate) => this.factory({ files: mediapipe, model: bytes.model, wasm: bytes.wasm, delegate, hands: this.most }),
        });
        this.stopFrames = sessions.map((session) => session.onFrame(() => this.frame(session)));
        // A world begun afresh: what is kept was placed in the old one.
        for (const session of sessions) {
            if (typeof session.onReset === 'function')
                this.stopFrames.push(session.onReset(() => (this.kept = {})));
        }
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
    /**
     * A hand lost lately, as it was when last placed, kept while the camera's
     * picture still shows its arm where it was: the left, the right, or the
     * one lost last ('any', unless given). The model finds a hand by its palm
     * and fingers, and loses it when they leave the view, as when the phone
     * is brought close to the wrist; its arm is compared with the picture
     * four times a second where something worn on it would sit (see
     * `kept.ts`). Null while that hand is found (`hand`), and once its arm is
     * no longer seen there. Hands are kept only while something is attached
     * with `whenLost: 'stay'`, or while this is asked for (each frame).
     */
    keptHand(which = 'any') {
        this.keepAsked = performance.now();
        return this.keptOf(which);
    }
    keptOf(which) {
        if (which !== 'any')
            return this.kept[which]?.hand ?? null;
        const { left, right } = this.kept;
        if (left && right)
            return (left.since >= right.since ? left : right).hand;
        return (left ?? right)?.hand ?? null;
    }
    /** Whether lost hands are kept: while something attached asks to stay, or `keptHand` is asked for. */
    get keeping() {
        if (performance.now() - this.keepAsked < KEEP_ASKED_MS)
            return true;
        for (const attachment of this.attached.values())
            if (attachment.whenLost === 'stay')
                return true;
        return false;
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
     * and, when the hand is lost, hidden, or with `whenLost: 'stay'` left
     * where it was for as long as the hand is kept (`keptHand`). It must be a
     * child of the scene itself; its children are in the hand's own axes, in
     * metres.
     */
    attach(object, { hand = 'any', at = 'palm', whenLost = 'hide' } = {}) {
        if (hand !== 'any' && hand !== 'left' && hand !== 'right')
            throw new ARSessionError(`A hand is 'left', 'right' or 'any', not '${String(hand)}'.`);
        if (whenLost !== 'hide' && whenLost !== 'stay') {
            throw new ARSessionError(`What is attached to a hand is hidden when the hand is lost ('hide') or stays where it was ('stay'), not '${String(whenLost)}'.`);
        }
        let place;
        if (at === 'wrist' || at === 'palm' || at === 'forearm')
            place = at;
        else if (typeof at === 'number') {
            if (!(Number.isInteger(at) && at >= 0 && at < HAND_POINTS))
                throw new ARSessionError(`A hand has points 0 to ${HAND_POINTS - 1}, not ${at}.`);
            place = at;
        }
        else {
            place = HAND_JOINT_NAMES.indexOf(at);
            if (place < 0)
                throw new ARSessionError(`A hand has no point '${String(at)}': it has the wrist, the palm, the forearm and ${HAND_JOINT_NAMES.join(', ')}.`);
        }
        this.attached.set(object, { hand, at: place, whenLost });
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
        this.lost = [];
        this.found = [];
        this.kept = {};
        for (const object of this.attached.keys())
            object.visible = false;
        this.attached.clear();
    }
    // ------------------------------------------------------------ each frame
    frame(session) {
        if (this.closed)
            return;
        const time = performance.now();
        // The world levelled since (the engine, once it knows which way is up): what is kept has turned with it.
        const levelled = session.levelled;
        if (typeof levelled === 'boolean') {
            if (levelled && this.levelledBefore.get(session) === false)
                this.kept = {};
            this.levelledBefore.set(session, levelled);
        }
        const frame = session.cameraFrame();
        let looked = false;
        if (frame) {
            if (session !== this.lastSession) {
                // Another camera, another world.
                this.lastSession = session;
                this.followed = [];
                this.lost = [];
                this.found = [];
                this.kept = {};
            }
            this.lastCameraFrame = time;
            const landmarker = this.landmarker;
            if (landmarker && !this.switching && this.due(time)) {
                // MediaPipe needs its times to grow from one frame to the next.
                const at = Math.max(frame.time, this.lastLook + 1);
                this.lastLook = at;
                const began = performance.now();
                this.lastLookAt = began;
                let result = null;
                try {
                    result = landmarker.detect(frame.image, at);
                }
                catch (err) {
                    this.modelFailed(landmarker, err);
                }
                if (result) {
                    // (The first look sets the model up as well: it says nothing of the next.)
                    this.looks.note(performance.now(), this.warm ? performance.now() - began : null);
                    this.warm = true;
                    this.take(result, frame, at, time);
                    looked = true;
                }
            }
            this.checkKept(frame, time);
        }
        else if (time - this.lastCameraFrame > STALE_MS) {
            // No picture to follow the hands in: they are let go, and kept where
            // something asks to stay, as when the model loses them.
            for (const old of this.followed) {
                this.lost.push(lostOf(old));
                this.keep(old, time);
            }
            this.followed = [];
            this.found = [];
            // Nor is a hand kept for long with no picture to look for its arm in.
            if (time - this.lastCameraFrame > KEPT_WITHOUT_FRAMES_MS)
                this.kept = {};
        }
        this.follow();
        this.frames.callSafely({ time, looked, hands: this.found });
    }
    /** Whether the model may look again: not while it would take more than its share of the page's time. */
    due(time) {
        return time - this.lastLookAt >= (this.every ?? BUSY_SHARE * this.looks.average());
    }
    /** The model failed on a frame: on the graphics chip, chosen here, the processor is tried; otherwise the hands are given up. */
    modelFailed(landmarker, err) {
        this.landmarker = null;
        this.looks.clear();
        this.warm = false;
        try {
            landmarker.close();
        }
        catch {
            // It failed already.
        }
        if (landmarker.delegate === 'gpu' && this.chosen) {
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
                this.giveUp(failed);
            });
            return;
        }
        this.giveUp(new ARSessionError('The hand model stopped working. Reload the page to try again.', err));
    }
    /** No hand is found from here on: what was on one is let go, and the page is told why. */
    giveUp(err) {
        this.failure = err;
        this.followed = [];
        this.lost = [];
        this.found = [];
        this.kept = {};
        this.load.settle('failed');
        this.tell(err);
    }
    tell(err) {
        if (this.errors.size)
            this.errors.callSafely(err);
        else
            console.error(err);
    }
    /** The hands of a look (at `time`, as the model was told; `now` on the page's clock), each followed on from the last look where it can be. */
    take(result, frame, time, now) {
        const before = this.followed;
        // What the model says of each hand.
        const said = [];
        const count = Math.min(result.landmarks?.length ?? 0, result.worldLandmarks?.length ?? 0, this.most);
        for (let i = 0; i < count; i += 1) {
            const landmarks = result.landmarks[i];
            const world = result.worldLandmarks[i];
            if (!landmarks || !world || landmarks.length < HAND_POINTS || world.length < HAND_POINTS)
                continue;
            const category = result.handedness?.[i]?.[0];
            const side = category && category.categoryName.toLowerCase() === 'left' ? 'left' : 'right';
            said.push({ landmarks, world, side, score: category ? category.score : 0.5, seen: palmSeen(landmarks) });
        }
        // Each is the hand of the last look whose palm was nearest: of the side
        // the model says where one is near enough, otherwise of either side (the
        // model's word on the side can turn while a hand turns over).
        const matches = said.map(() => null);
        const taken = new Set();
        for (const strict of [true, false]) {
            said.forEach((look, i) => {
                if (matches[i])
                    return;
                let best = Infinity;
                for (const old of before) {
                    if (taken.has(old))
                        continue;
                    const apart = Math.hypot(old.seen[0] - look.seen[0], old.seen[1] - look.seen[1]) + (strict && old.hand.side !== look.side ? SAME_HAND / 2 : 0);
                    if (apart < SAME_HAND && apart < best) {
                        best = apart;
                        matches[i] = old;
                    }
                }
                const match = matches[i];
                if (match)
                    taken.add(match);
            });
        }
        this.lost = this.lost.filter((lost) => time - lost.time < 2 * SIDE_MEMORY_MS && lost.time <= time);
        for (const old of before) {
            if (taken.has(old))
                continue;
            this.lost.push(lostOf(old));
            this.keep(old, now);
        }
        const placed = [];
        said.forEach((look, i) => {
            const { landmarks, world, seen } = look;
            const match = matches[i];
            // Which hand it is: the model's word, weighed with what was said of it (or of a hand lost just there) over the last second or so.
            const score = Math.min(SUREST, Math.max(0.5, look.score));
            const word = Math.log(score / (1 - score)) * (look.side === 'left' ? 1 : -1);
            const lost = match ? null : this.lostNear(seen, time);
            const earlier = match ? { leftness: match.leftness, time: match.time, side: match.hand.side } : lost;
            let leftness = word;
            let side = look.side;
            let sideScore = look.score;
            if (earlier) {
                const fade = Math.exp(-Math.max(0, time - earlier.time) / SIDE_MEMORY_MS);
                leftness = earlier.leftness * fade + word * (1 - fade);
                side = earlier.side === 'left' ? (leftness < -SIDE_MARGIN ? 'right' : 'left') : leftness > SIDE_MARGIN ? 'left' : 'right';
                sideScore = Math.max(0.5, 1 / (1 + Math.exp(side === 'left' ? -leftness : leftness)));
            }
            // Its forearm (its width set once, where it runs followed) and its pose go on from the hand it was, or a hand lost there lately.
            const gauge = match?.gauge ?? lost?.gauge ?? new ForearmGauge();
            const arm = match?.arm ?? lost?.arm ?? new ArmFollower();
            let follower = match?.follower ?? lost?.follower;
            if (!follower)
                follower = new HandFollower({ smoothing: this.smoothing });
            else if (earlier && (earlier.side !== side || time - earlier.time > PICKED_UP_MS))
                follower.reset();
            const placements = handPlacements(landmarks, world, frame, side);
            const steady = placements ? follower.follow(placements, side, frame, Math.sqrt(frame.fx * frame.fy), time) : null;
            if (!steady) {
                // Not placed this time: remembered as lost, so that its side, its forearm and its pose are kept if it is placed again.
                if (match ?? lost)
                    this.lost.push({ seen, time, leftness, side, gauge, arm, follower });
                if (match)
                    this.keep(match, now);
                return;
            }
            const filter = this.smoothing > 0 ? match?.filter ?? new PointFilter(0.4 + (1 - this.smoothing) * 3, 25) : null;
            const points = filter ? filter.filter(steady.points, time) : steady.points.slice();
            // The wrist as steadied: what is worn there stays on it.
            points[0] = steady.points[0];
            points[1] = steady.points[1];
            points[2] = steady.points[2];
            const joints = handInWorld(points, frame);
            const rotation = steady.rotation;
            const wrist = [joints[0], joints[1], joints[2]];
            // Its forearm, looked for in the picture now and then (less often
            // where that is slow): where it runs, and how wide until that is set.
            const every = measureEvery(this.armMs);
            if (this.fitArms && (gauge.due(time, every) || arm.due(time, every))) {
                const began = performance.now();
                const handTurn = multiply(inverse(cameraToWorld(frame.rotation)), rotation);
                const found = forearmInFrame(frame, this.armPicture, steady.points, landmarks, side, handTurn);
                this.armMs = performance.now() - began;
                gauge.note(found ? found.ratio : null, time);
                arm.note(found ? armInHand(found.axis, [steady.points[0], steady.points[1], steady.points[2]], handTurn) : null, time);
            }
            const hand = {
                id: match ? match.hand.id : this.nextId++,
                side,
                sideScore,
                joints,
                wrist: { position: wrist, rotation },
                palm: { position: palmMiddle(joints), rotation },
                distance: palmMiddle(points)[2],
                openness: opennessOf(world),
                pinch: pointsApart(points, world, 4, 8),
                forearm: forearmFrom(gauge.forearm(), arm.line(time), wrist, rotation),
                landmarks,
                worldLandmarks: world,
            };
            // How its arm looks where something worn on it would sit, now and then: what it is compared with if it is lost.
            let armLooked = match?.look ?? null;
            if (this.keeping && (!armLooked || now - armLooked.at >= LOOK_EVERY_MS)) {
                const colours = armLook(frame, this.armPicture, hand.forearm);
                if (colours && placesSeen(colours) >= LEAST_SEEN)
                    armLooked = { at: now, colours };
            }
            const followed = { hand, seen, filter, leftness, time, gauge, arm, follower, look: armLooked };
            placed.push(match ? Object.assign(match, followed) : followed);
        });
        // The hand followed longest first.
        placed.sort((a, b) => a.hand.id - b.hand.id);
        this.followed = placed;
        this.found = placed.map((followed) => followed.hand);
        // A hand found is no longer kept.
        for (const hand of this.found)
            delete this.kept[hand.side];
    }
    /** A followed hand lost at `now`: kept as it was, where something asks for that and its arm was looked at lately. */
    keep(old, now) {
        const look = old.look;
        if (!this.keeping || !look || now - look.at > LOOK_FRESH_MS || placesSeen(look.colours) < LEAST_SEEN)
            return;
        this.kept[old.hand.side] = new KeptHand(old.hand, look.colours, now);
    }
    /** Each kept hand's arm compared with `frame` now and then (at `now`, the page's clock): let go once it is no longer seen where it was. */
    checkKept(frame, now) {
        for (const side of ['left', 'right']) {
            const kept = this.kept[side];
            if (kept && !kept.check(frame, this.armPicture, now))
                delete this.kept[side];
        }
    }
    /** The hand lost lately nearest to where a hand is seen now, taken from those lost; null where none is near enough. */
    lostNear(seen, time) {
        let best = null;
        let nearest = SAME_HAND;
        for (const lost of this.lost) {
            const apart = Math.hypot(lost.seen[0] - seen[0], lost.seen[1] - seen[1]);
            if (apart < nearest && time - lost.time < 2 * SIDE_MEMORY_MS) {
                nearest = apart;
                best = lost;
            }
        }
        if (best)
            this.lost.splice(this.lost.indexOf(best), 1);
        return best;
    }
    follow() {
        for (const [object, at] of this.attached) {
            const hand = this.hand(at.hand) ?? (at.whenLost === 'stay' ? this.keptOf(at.hand) : null);
            object.visible = Boolean(hand);
            if (!hand)
                continue;
            if (at.at === 'forearm') {
                object.position.fromArray(hand.forearm.position);
                object.quaternion.fromArray(hand.forearm.rotation);
                continue;
            }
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
 * slab for the palm, and the forearm as an elliptic cylinder from the wrist,
 * as wide as the hand's forearm was measured (`Hand.forearm`).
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
        // The forearm: from the wrist back along the arm (as seen, else the hand's length), as wide as a wrist across and thinner out of the palm.
        if (this.forearm) {
            const arm = hand.forearm;
            const [across, thick] = arm?.radii ?? FOREARM_RADII;
            if (arm?.rotation)
                turn.fromArray(arm.rotation);
            along.set(0, -this.reach / 2, 0).applyQuaternion(turn);
            at.fromArray(arm?.position ?? hand.wrist.position).add(along);
            this.forearm.position.copy(at);
            this.forearm.quaternion.copy(turn);
            this.forearm.scale.set(across + grow, this.reach, thick + grow);
        }
    }
    dispose() {
        for (const part of [this.bones, this.ends, this.palm, this.forearm]) {
            if (!part)
                continue;
            part.geometry.dispose();
            part.material.dispose();
            // (An instanced mesh has a buffer of its own for its matrices.)
            if (part === this.bones || part === this.ends)
                part.dispose();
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
/** `whenLost` as an attribute gives it, checked. */
function whenLostOf(value, component) {
    if (value === 'hide' || value === 'stay')
        return value;
    console.warn(`${component}: whenLost is 'hide' or 'stay', not '${value}'; it is taken as 'hide'.`);
    return 'hide';
}
/** `hand` as an attribute gives it, checked. */
function sideOf(value, component) {
    if (SIDES.includes(value))
        return value;
    console.warn(`${component}: hand is 'any', 'left' or 'right', not '${value}'; it is taken as 'any'.`);
    return 'any';
}
/** `at` as an attribute gives it: 'wrist', 'palm', 'forearm', a point's name or its number. */
function placeOf(value) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed))
        return Number(trimmed);
    if (trimmed === 'wrist' || trimmed === 'palm' || trimmed === 'forearm')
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
            // 'wrist', 'palm', 'forearm', one of the 21 points by name (as HAND_JOINT_NAMES has them) or by number.
            at: { type: 'string', default: 'palm' },
            // When the hand is lost: 'hide', or 'stay' where it was while its arm is still seen there.
            whenLost: { type: 'string', default: 'hide' },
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
            const as = `${this.data.hand}:${this.data.at}:${this.data.whenLost}`;
            if (this.on === hands && this.as === as && hands.attaches(this.el.object3D))
                return;
            this.on?.detach(this.el.object3D);
            this.on = hands;
            this.as = as;
            const whenLost = whenLostOf(this.data.whenLost, 'quar-hand');
            try {
                hands.attach(this.el.object3D, { hand: sideOf(this.data.hand, 'quar-hand'), at: placeOf(this.data.at), whenLost });
            }
            catch (err) {
                console.warn(`quar-hand: ${err instanceof Error ? err.message : String(err)} It is put in the palm.`);
                hands.attach(this.el.object3D, { hand: sideOf(this.data.hand, 'quar-hand'), at: 'palm', whenLost });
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
            // When the hand is lost: 'hide', or 'stay' with what is worn on it (a quar-hand with whenLost: stay).
            whenLost: { type: 'string', default: 'hide' },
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
            const stays = whenLostOf(this.data.whenLost, 'quar-hand-occluder') === 'stay';
            const handNow = () => hands.hand(side) ?? (stays ? hands.keptHand(side) : null);
            // Moved in the session's frame, once the hands of that frame are known, before the scene is drawn.
            this.stop = hands.onFrame(() => this.occluder?.update(handNow()));
            this.occluder?.update(handNow());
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

export { ARSessionError, ArmFollower, FINGERTIPS, FOREARM_RADII, HANDS_AFRAME_COMPONENTS, HAND_JOINT_NAMES, HAND_POINTS, HAND_SIZE, HandOccluder, Hands, MOST_HANDS, PALM_SHAPE, aframeHands, fetchBytes, findForearm, forearmLines, handAxes, handInCamera, handInWorld, handSize, hasWasmSimd, hasWebGL2, lengthToRead, linesAlong, loadHandLandmarker, locateForearm, measureForearm, opennessOf, palmLength, palmMiddle, pointsApart, quaternionFromAxes, registerHandsAFrame, skinColour, straightArm, turn };
