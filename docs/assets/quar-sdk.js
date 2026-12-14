// Built from sdk/src/session by `npm run build:site` (in sdk/). Do not edit by hand.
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
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [
        v[0] + w * tx + (y * tz - z * ty),
        v[1] + w * ty + (z * tx - x * tz),
        v[2] + w * tz + (x * ty - y * tx),
    ];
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
        try {
            this.gl = new GlFrameReader(video, width, height);
            this.trial = { frames: 0, canvas: [], webgl: [] };
        }
        catch {
            // No WebGL to be had here: the canvas it is.
        }
    }
    /** The current camera frame as ImageData (`width` x `height`). */
    grab() {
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
        this.way = way === 'webgl' && this.gl ? 'webgl' : 'canvas';
        this.trial = null;
        if (this.way === 'canvas' && this.gl) {
            this.gl.free();
            this.gl = null;
        }
    }
    /** Let go of the graphics context, if one is held. */
    free() {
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
 * from the next frame on.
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
     * Start a worker from `url` (a script that calls `serveTracker`) and wait
     * until it has loaded the engine. Rejects if it cannot, or takes too long.
     */
    static start(url, readyWithinMs = READY_WITHIN_MS) {
        return new Promise((resolve, reject) => {
            let worker;
            try {
                worker = new Worker(url, { type: 'module' });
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
        return this.latest ? this.latest.metres : { units: 'assumed', waiting: 'readings', progress: 0, applied: 0 };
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
        // The engine refuses a place that is not a number; so does this.
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
            return undefined;
        const id = this.nextAnchor;
        this.nextAnchor += 1;
        this.post({ type: 'place', generation: this.generation, id, x, y, z });
        return id;
    }
    /** Where an anchor was after the last frame; null until the worker has placed it. */
    anchor_pose(id) {
        return this.anchors.get(id) ?? null;
    }
    remove_anchor(id) {
        this.anchors.delete(id);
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
 * Ask for the motion and orientation sensors, once. iOS grants them only
 * from inside a tap and asks the person; elsewhere there is nothing to ask.
 * Resolves to whether the sensors may be used.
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
        sensorAccess = Promise.all(asks).then((answers) => answers.every((answer) => answer === 'granted'));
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
    if (orientationWatcher)
        return orientationWatcher;
    const sinks = new Set();
    const listeners = [];
    const watcher = {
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
    if (typeof window === 'undefined' || !window.DeviceOrientationEvent || !(await requestSensorAccess()))
        return watcher;
    window.addEventListener('deviceorientation', (event) => {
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
    });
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
    if (motionWatcher)
        return motionWatcher;
    const sinks = new Set();
    const listeners = [];
    const arrivals = []; // when the last readings were handed on, on the page's clock
    let firstArrival = null;
    const watcher = {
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
    };
    motionWatcher = watcher;
    if (typeof window === 'undefined' || !window.DeviceMotionEvent || !(await requestSensorAccess()))
        return watcher;
    window.addEventListener('devicemotion', (event) => {
        // One time and one screen angle for everything the event says.
        const now = performance.now();
        const reading = rotationReading(event, now);
        const acceleration = accelerationReading(event, now);
        if (reading && acceleration)
            acceleration.angle = reading.angle;
        const handed = reading ?? acceleration;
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
    });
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
/** While which way up the camera's frames come is not told: a small picture of the page's to tell it by at most this often, and this many before the page reads the frames itself. */
const THUMBNAIL_EVERY_MS = 500;
const MOST_THUMBNAILS = 20;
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
        this.stream = null;
        this.grabber = null;
        /** For the camera's pictures, where the page reads them. */
        this.pictureGrabber = null;
        /** The picture of the last camera frame tracked, until a frame is drawn with it. */
        this.picture = null;
        /** The picture of the frame being drawn, if a new one came with it. */
        this.pictureNow = null;
        /** The tracker, where it runs on the page. */
        this.tracker = null;
        this.motion = null;
        this.orientation = null;
        this.levelling = new Levelling();
        this.stopFrames = null;
        this.stopResize = null;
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
        this.meter = new Meter();
        this.can = { surfaces: true, anchors: true, light: false, cameraPicture: Boolean(options.cameraPicture), overlay: true };
    }
    /** 'metres' once the tracker has measured distances with the accelerometer. */
    get units() {
        return this.metric ? 'metres' : 'assumed';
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
        this.motion = await watchMotion();
        this.orientation = await watchOrientation();
        const { video, stream } = this.wantsWorker() ? await this.startWithWorker() : await this.startOnPage();
        this.video = video;
        this.stream = stream;
        this.options.stage.prepend(video);
        this.makeTracker();
        // A phone turned between portrait and landscape gives frames of
        // another shape: a new tracker, and a new world.
        this.stopResize = onVideoResize(video, () => {
            this.makeTracker();
            this.host.reset();
        });
        window.addEventListener('resize', this.fitToStage);
        this.stopFrames = onVideoFrame(video, (at, metadata) => this.track(at, metadata), (err) => this.host.error(err));
    }
    /** The engine on the page, then the camera. */
    async startOnPage() {
        this.engine = await loadEngine(this.options.engine);
        return startCamera();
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
            camera = await startCamera();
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
        window.removeEventListener('resize', this.fitToStage);
        stopCamera(this.stream);
        this.stream = null;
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
        this.tracking = 'starting';
    }
    update() {
        const fresh = this.fresh;
        this.fresh = false;
        this.pictureNow = this.picture;
        this.picture = null;
        return fresh;
    }
    afterFrame() {
        this.pictureNow = null;
    }
    cameraPicture() {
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
        const { camera } = this.options;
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
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.fov = coverFieldOfViewY(grabber.width, grabber.height, width, height, this.fieldOfView);
        camera.updateProjectionMatrix();
    }
    /** The camera's picture of the frame in hand, at its own size, where the page reads pictures. */
    readPicture() {
        const pictures = this.pictureGrabber;
        if (!pictures)
            return null;
        const reading = performance.now();
        const image = pictures.grab();
        return { image, readMs: performance.now() - reading };
    }
    /** One camera frame: to the tracker, and the pose and what is held into the world. */
    track(at, metadata) {
        const { grabber, tracker, remote } = this;
        if (!grabber || !this.made)
            return;
        if (remote) {
            // One frame at a time: one that comes while the worker is busy is let
            // go, as one that comes while the page is busy is.
            if (remote.busy)
                return;
            if (this.frameSource === 'camera' && this.handOver(remote, at, metadata))
                return;
            const grabStart = performance.now();
            const frame = grabber.grab();
            const grabMs = performance.now() - grabStart;
            // The picture of the same camera frame, read now and given the frame's
            // pose when that comes back (where the last frame had one: without a
            // pose a picture is no use).
            const picture = this.posed ? this.readPicture() : null;
            remote.track(frame, frameTime(at, metadata), (result) => {
                this.meter.tick(result.engineMs, grabMs, metadata);
                noteGyroReading(remote.gyro);
                this.apply(remoteOutcome(result), () => picture);
            });
            return;
        }
        if (!tracker)
            return;
        const grabStart = performance.now();
        const frame = grabber.grab();
        const began = performance.now();
        const pose = trackFrame(tracker, frame, at, metadata);
        this.meter.tick(performance.now() - began, began - grabStart, metadata);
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
            if (began - this.thumbnailAt < THUMBNAIL_EVERY_MS)
                return true;
            if (!this.thumbnails || this.thumbnailsTaken >= MOST_THUMBNAILS) {
                return this.readOnPage(`Which way up the camera's frames come could not be told (${this.lastUnread || 'no answer'}).`);
            }
            thumbnail = this.thumbnails.take();
            this.thumbnailAt = began;
            this.thumbnailsTaken += 1;
        }
        let frame;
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
            remote.trackVideoFrame(frame, grabber.width, grabber.height, frameTime(at, metadata), thumbnail, (result) => {
                this.meter.tick(result.engineMs, handMs + result.readMs, metadata);
                noteGyroReading(remote.gyro);
                this.apply(remoteOutcome(result), () => picture);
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
            const { camera } = this.options;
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
        // The world was made larger or smaller with this frame (put in metres):
        // what is held has been carried along; the page hears of it to carry
        // anything else it keeps in the world's units.
        if (outcome.rescaled > 0)
            this.host.rescaled(outcome.rescaled);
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
    hitTest(x, y) {
        const { grabber, tracker, remote } = this;
        if (!grabber || !this.made || !this.posed)
            return null;
        // From a point of the stage to a pixel of the frames the tracker is
        // given: the picture covers the stage, centred.
        const { width, height } = this.options.stage.getBoundingClientRect();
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
            thread: remote ? 'worker' : 'page',
            tracker,
        };
    }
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
 * Reads the camera's picture that the browser's AR hands over as a WebGL
 * texture (WebXR's camera access): scaled down on the graphics chip, so that
 * only the small picture is fetched from it.
 *
 * It works in the renderer's own WebGL 2 context, during the browser's frame
 * (the texture is only valid then). It changes WebGL's state as it goes: the
 * caller has Three.js take stock again afterwards (`renderer.resetState()`)
 * and puts the frame's render target back.
 */
const VERTEX = `#version 300 es
out vec2 at;
void main() {
  // One triangle that covers the whole drawing: corners (0, 0), (2, 0), (0, 2).
  vec2 p = vec2(float((gl_VertexID & 1) << 1), float(gl_VertexID & 2));
  at = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
// A quarter of a pixel of the small picture, in the texture's coordinates.
uniform vec2 spread;
// 1 where the texture's first row is the bottom of the picture.
uniform float bottomUp;
in vec2 at;
out vec4 colour;
void main() {
  // readPixels hands back the drawing's bottom row first, and that row has
  // to be the top of the picture.
  vec2 uv = vec2(at.x, mix(at.y, 1.0 - at.y, bottomUp));
  // Four samples over each pixel of the small picture, each the mean of the
  // four texels about it: fine detail (a QR code's modules) is averaged, not
  // skipped.
  vec3 sum = texture(picture, uv + vec2(-spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(-spread.x, spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, spread.y)).rgb;
  colour = vec4(sum * 0.25, 1.0);
}`;
class CameraTextureReader {
    constructor(gl) {
        this.gl = gl;
        this.target = null;
        this.framebuffer = null;
        this.width = 0;
        this.height = 0;
        this.pixels = new Uint8Array(0);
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
        gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
            throw new Error(gl.getProgramInfoLog(program) || 'Program did not link');
        this.program = program;
        this.at = {
            picture: gl.getUniformLocation(program, 'picture'),
            spread: gl.getUniformLocation(program, 'spread'),
            bottomUp: gl.getUniformLocation(program, 'bottomUp'),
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
    /** The small picture's texture and framebuffer, made again when its size changes. */
    prepare(width, height) {
        if (this.framebuffer && width === this.width && height === this.height)
            return;
        const gl = this.gl;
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
        this.target = target;
        this.framebuffer = framebuffer;
        this.width = width;
        this.height = height;
        this.pixels = new Uint8Array(width * height * 4);
    }
    /**
     * The texture's picture, `width` x `height`, RGBA rows from the top.
     * `bottomUp`: the texture's first row is the bottom of the picture, as
     * WebGL draws. The pixels are valid until the next call.
     */
    read(texture, width, height, bottomUp) {
        const gl = this.gl;
        this.prepare(width, height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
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
        gl.uniform1f(this.at.bottomUp, bottomUp ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, this.pixels);
        gl.bindSampler(0, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindVertexArray(null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return this.pixels;
    }
    release() {
        const gl = this.gl;
        if (this.framebuffer)
            gl.deleteFramebuffer(this.framebuffer);
        if (this.target)
            gl.deleteTexture(this.target);
        this.framebuffer = null;
        this.target = null;
        this.width = 0;
        this.height = 0;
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
 * Where the page reads the camera's picture (to look for QR codes in it),
 * the browser is asked for camera access as well; it then hands the page
 * each frame's picture as a texture, which is read back scaled down.
 */
/** The longer side of the camera's pictures, unless the page says. */
const PICTURE_SIZE = 960;
/** Pictures that could not be read before camera pictures are given up for the session. */
const PICTURE_FAILURES = 3;
const placementOf = (transform) => ({
    p: [transform.position.x, transform.position.y, transform.position.z],
    q: normalizeQuat([transform.orientation.x, transform.orientation.y, transform.orientation.z, transform.orientation.w]),
});
/** `a` followed by `b`: the placement of something placed at `b` relative to `a`. */
const compose = (a, b) => ({
    p: add(a.p, rotate(a.q, b.p)),
    q: normalizeQuat(multiply(a.q, b.q)),
});
const inverse = (a) => {
    const q = conjugate(a.q);
    const p = rotate(q, a.p);
    return { p: [-p[0], -p[1], -p[2]], q };
};
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** Whether a place has moved by more than a millimetre or a thousandth of a radian. */
const moved = (a, b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) > 1e-3 ||
    Math.abs(a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3]) < Math.cos(5e-4);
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
        this.levelled = true;
        this.can = { surfaces: false, anchors: false, light: false, cameraPicture: false, overlay: false };
        this.tracking = 'starting';
        this.session = null;
        this.space = null;
        this.viewerSpace = null;
        /** The frame being drawn: valid only while it is. */
        this.frame = null;
        this.viewer = null;
        /** The inverse of the first view's projection, for lines of sight through other points of the screen. */
        this.unproject = null;
        this.sights = new Map();
        /** Each plane's number, and how it stood when it was last reported. */
        this.planes = new WeakMap();
        this.nextPlaneId = 1;
        this.surfacesCache = [];
        this.surfacesFrame = -1;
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
        this.onEnd = () => this.ended();
        this.onSelect = () => this.host.select();
        /** Taps on the page's own controls are not taps on the AR view. */
        this.onBeforeSelect = (event) => {
            const target = event.target;
            if (target && typeof target.closest === 'function' && target.closest('button, a, input, select, textarea, label, details, [role="button"], [data-xr-ui]')) {
                event.preventDefault();
            }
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
        let session;
        try {
            // First thing: the browser grants AR only from inside a tap.
            session = await xr.requestSession('immersive-ar', {
                requiredFeatures: picture === 'needed' ? ['hit-test', 'camera-access'] : ['hit-test'],
                optionalFeatures: ['anchors', 'plane-detection', 'light-estimation', 'dom-overlay', ...(picture === 'wanted' ? ['camera-access'] : [])],
                domOverlay: { root: stage },
            });
        }
        catch (err) {
            throw new ARSessionError('The browser did not start its AR view.', err);
        }
        this.session = session;
        try {
            renderer.xr.enabled = true;
            renderer.xr.setReferenceSpaceType('local');
            await renderer.xr.setSession(session);
            this.space = renderer.xr.getReferenceSpace();
            this.viewerSpace = await session.requestReferenceSpace('viewer');
        }
        catch (err) {
            await session.end().catch(() => undefined);
            this.session = null;
            throw new ARSessionError('The browser started its AR view but the scene could not be drawn in it.', err);
        }
        const enabled = Array.isArray(session.enabledFeatures) ? session.enabledFeatures : null;
        const has = (feature, fallback) => (enabled ? enabled.includes(feature) : fallback);
        const withLight = session;
        this.can = {
            surfaces: has('plane-detection', false),
            anchors: has('anchors', typeof XRFrame !== 'undefined' && 'createAnchor' in XRFrame.prototype),
            light: has('light-estimation', false) && typeof withLight.requestLightProbe === 'function',
            // The picture is read back through WebGL 2, by the renderer's context.
            cameraPicture: Boolean(picture) &&
                has('camera-access', false) &&
                typeof globalThis.XRWebGLBinding === 'function' &&
                typeof WebGL2RenderingContext !== 'undefined' &&
                renderer.getContext() instanceof WebGL2RenderingContext,
            // The browser says it shows the page over the AR view only once it does.
            overlay: Boolean(session.domOverlayState),
        };
        if (picture === 'needed' && !this.can.cameraPicture) {
            // Granted, but not to be read here (no WebGL 2): the page cannot do
            // without it, and on 'auto' the engine runs instead.
            await session.end().catch(() => undefined);
            this.session = null;
            this.space = null;
            this.viewerSpace = null;
            renderer.xr.enabled = false;
            throw new ARSessionError('The browser\'s AR does not hand its camera picture to this page.');
        }
        if (this.can.light && withLight.requestLightProbe) {
            this.lightProbe = await withLight.requestLightProbe().catch(() => null);
            if (!this.lightProbe)
                this.can = { ...this.can, light: false };
        }
        session.addEventListener('end', this.onEnd);
        session.addEventListener('select', this.onSelect);
        stage.addEventListener('beforexrselect', this.onBeforeSelect);
        // The middle of the view is what pages aim with: ask for it at once.
        this.sight(0.5, 0.5);
    }
    async end() {
        const session = this.session;
        if (!session)
            return;
        // The browser ends the session and says so ('end'), which lets go of
        // the rest; ending it twice is an error, which there is no need for.
        await session.end().catch(() => undefined);
        this.ended();
    }
    ended() {
        const session = this.session;
        if (!session)
            return;
        session.removeEventListener('end', this.onEnd);
        session.removeEventListener('select', this.onSelect);
        this.options.stage.removeEventListener('beforexrselect', this.onBeforeSelect);
        for (const sight of this.sights.values())
            sight.source?.cancel();
        this.sights.clear();
        for (const entry of this.held.values())
            entry.anchor?.delete();
        this.held.clear();
        this.session = null;
        this.space = null;
        this.viewerSpace = null;
        this.frame = null;
        this.viewer = null;
        this.view = null;
        this.binding = null;
        this.reader?.dispose();
        this.reader = null;
        this.pictureFailures = 0;
        this.pictureOfFrame = undefined;
        this.lightProbe = null;
        this.lastLight = null;
        this.surfacesCache = [];
        this.tracking = 'starting';
        this.options.renderer.xr.enabled = false;
        this.host.ended();
    }
    update(_time, xrFrame) {
        if (!xrFrame || !this.session || !this.space)
            return false;
        this.frame = xrFrame;
        this.frameCount += 1;
        const pose = xrFrame.getViewerPose(this.space);
        if (!pose) {
            this.tracking = 'lost';
            return false;
        }
        this.tracking = pose.emulatedPosition ? 'limited' : 'tracking';
        this.viewer = placementOf(pose.transform);
        const view = pose.views[0];
        this.view = view ?? null;
        if (view)
            this.unproject = invert4(view.projectionMatrix);
        // The camera as the page sees it in its callbacks. (Three.js puts the
        // views' own poses on it again when it draws.)
        const { camera } = this.options;
        camera.position.set(this.viewer.p[0], this.viewer.p[1], this.viewer.p[2]);
        camera.quaternion.set(this.viewer.q[0], this.viewer.q[1], this.viewer.q[2], this.viewer.q[3]);
        for (const sight of this.sights.values())
            sight.hit = sight.source ? this.hitFrom(xrFrame, sight.source) : null;
        this.updateHeld(xrFrame);
        this.updateLight(xrFrame);
        return true;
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
    readPicture() {
        const { frame, view, session } = this;
        if (!this.can.cameraPicture || !frame || !view || !session)
            return null;
        const camera = view.camera;
        if (!camera || camera.width <= 0 || camera.height <= 0)
            return null;
        const { renderer } = this.options;
        const began = performance.now();
        // The frame's render target, which Three.js has set for drawing this frame.
        const target = renderer.getRenderTarget();
        try {
            const gl = renderer.getContext();
            if (!this.binding) {
                // Three.js's own, where it draws through WebXR layers; else one of ours.
                const own = renderer.xr.getBinding() ?? null;
                const Maker = globalThis.XRWebGLBinding;
                this.binding = own && typeof own.getCameraImage === 'function' ? own : new Maker(session, gl);
            }
            const texture = this.binding.getCameraImage(camera);
            if (!texture)
                return null;
            const size = pictureSizeFor(camera.width, camera.height, this.options.pictureSize ?? PICTURE_SIZE);
            if (!this.reader)
                this.reader = new CameraTextureReader(gl);
            // The browser does not say which way up its texture is: it is read as
            // WebGL draws, its first row the bottom of the picture.
            const data = this.reader.read(texture, size.width, size.height, true);
            const { fx, fy, cx, cy } = intrinsicsFrom(view.projectionMatrix, size.width, size.height);
            const at = placementOf(view.transform);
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
                orientationKnown: false,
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
    /** The line of sight through a point of the screen, asked for the first time it is wanted. */
    sight(x, y) {
        const key = `${x.toFixed(3)} ${y.toFixed(3)}`;
        let sight = this.sights.get(key);
        if (sight)
            return sight;
        const { session, viewerSpace } = this;
        if (!session || !viewerSpace || typeof session.requestHitTestSource !== 'function')
            return null;
        let offsetRay;
        if (Math.abs(x - 0.5) > 1e-3 || Math.abs(y - 0.5) > 1e-3) {
            const direction = this.directionThrough(x, y);
            if (!direction || typeof XRRay === 'undefined')
                return null; // asked again next frame
            offsetRay = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: direction[0], y: direction[1], z: direction[2], w: 0 });
        }
        sight = { source: null, asked: true, hit: null };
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
            const { p, q } = placementOf(pose.transform);
            // A hit test result's Y axis is the surface's normal.
            const normal = rotate(q, [0, 1, 0]);
            const distance = Math.hypot(p[0] - this.viewer.p[0], p[1] - this.viewer.p[1], p[2] - this.viewer.p[2]);
            return { position: p, normal, upright: Math.abs(normal[1]) < 0.5, distance, kind: 'surface', surface: null, points: null };
        }
        return null;
    }
    hitTest(x, y) {
        const sight = this.sight(x, y);
        return sight ? sight.hit : null;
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
            const at = placementOf(pose.transform);
            // A plane's outline is given against the plane's own place, which the
            // browser may move without counting it a change: either makes it new.
            let known = this.planes.get(plane);
            if (!known) {
                known = { id: this.nextPlaneId, time: plane.lastChangedTime, at, version: 0 };
                this.nextPlaneId += 1;
                this.planes.set(plane, known);
            }
            else if (known.time !== plane.lastChangedTime || moved(known.at, at)) {
                known.time = plane.lastChangedTime;
                known.at = at;
                known.version += 1;
            }
            const id = known.id;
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
                const p = add(at.p, rotate(at.q, corner));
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
            found.push({
                id,
                upright: plane.orientation ? plane.orientation === 'vertical' : Math.abs(normal[1]) < 0.5,
                floor: false,
                centre: corners.length ? centre : at.p,
                normal,
                outline,
                area: Math.abs(area) / 2,
                changed: known.version,
                label: plane.semanticLabel ? String(plane.semanticLabel).toLowerCase() : null,
            });
        }
        // The floor: the one the browser calls the floor, or else the lowest
        // level surface facing up, well below where the phone started.
        const named = found.find((surface) => surface.label === 'floor');
        const floor = named || found
            .filter((surface) => !surface.upright && surface.normal[1] > 0.9 && surface.centre[1] < -0.3)
            .sort((a, b) => a.centre[1] - b.centre[1])[0];
        if (floor)
            floor.floor = true;
        this.surfacesCache = found;
        return found;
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
            const anchorAt = placementOf(pose.transform);
            if (!entry.relative)
                entry.relative = compose(inverse(anchorAt), entry.at);
            const now = compose(anchorAt, entry.relative);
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
        const turn = pose ? placementOf(pose.transform).q : [0, 0, 0, 1];
        const d = estimate.primaryLightDirection;
        const i = estimate.primaryLightIntensity;
        const direction = d ? unit(rotate(turn, [d.x, d.y, d.z])) : null;
        this.lastLight = {
            direction,
            intensity: i ? [i.x, i.y, i.z] : [0, 0, 0],
            harmonics: estimate.sphericalHarmonicsCoefficients ? Array.from(estimate.sphericalHarmonicsCoefficients) : null,
        };
    }
    light() {
        return this.lastLight;
    }
    details() {
        return null;
    }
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
/** The back end to prefer, from a page's address: `?tracking=engine` or `?tracking=webxr`. */
function preferenceFromAddress(search = typeof location !== 'undefined' ? location.search : '') {
    const asked = new URLSearchParams(search).get('tracking');
    return asked === 'engine' || asked === 'webxr' ? asked : 'auto';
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
     * A session on the back end the phone offers (`prefer`, 'auto' unless
     * given: WebXR where the browser has AR of its own, the engine
     * elsewhere). Nothing starts until `start()`.
     */
    static async create(options) {
        const prefer = options.prefer ?? 'auto';
        let backend = 'engine';
        if (prefer !== 'engine' && (await webxrSupported()))
            backend = 'webxr';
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
        this.isRunning = false;
        this.starting = false;
        this.lastTime = null;
        this.host = {
            reset: () => this.resets.call(),
            rescaled: (factor) => this.rescales.call(factor),
            ended: () => this.stopLoop(true),
            select: () => this.selects.call(),
            error: (err) => this.fail(err),
        };
        this.backendInUse = this.makeBackend(backend);
    }
    makeBackend(name) {
        return name === 'webxr' ? new WebXRBackend(this.options, this.host) : new EngineBackend(this.options, this.host);
    }
    /** Which back end runs the session: 'engine' or 'webxr'. */
    get backend() {
        return this.backendInUse.name;
    }
    /**
     * 'metres' (WebXR; the engine once it has measured distances with the
     * accelerometer, see `onRescale`), or 'assumed' (the engine until then:
     * the tracker's own units, roughly metres).
     */
    get units() {
        return this.backendInUse.units;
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
     */
    async start() {
        if (this.isRunning || this.starting)
            return;
        this.starting = true;
        this.lastTime = null;
        const { renderer } = this.options;
        // The loop is set before the browser's AR begins: Three.js then runs it
        // from the browser's own frames.
        renderer.setAnimationLoop((time, frame) => this.loop(time, frame ?? null));
        try {
            try {
                await this.backendInUse.start();
            }
            catch (err) {
                if (this.backendInUse.name !== 'webxr' || (this.options.prefer ?? 'auto') !== 'auto')
                    throw err;
                console.warn('[QUAR] The browser\'s AR did not start; the engine runs instead.', err);
                this.backendInUse = this.makeBackend('engine');
                await this.backendInUse.start();
            }
            this.isRunning = true;
        }
        catch (err) {
            renderer.setAnimationLoop(null);
            throw err;
        }
        finally {
            this.starting = false;
        }
    }
    /** Stop: the camera and the browser's AR are let go. `onEnd` callbacks are called. */
    async end() {
        if (!this.isRunning)
            return;
        await this.backendInUse.end();
        this.stopLoop(true);
    }
    stopLoop(tell) {
        const wasRunning = this.isRunning;
        this.isRunning = false;
        this.options.renderer.setAnimationLoop(null);
        if (tell && wasRunning)
            this.ends.call();
    }
    fail(err) {
        this.backendInUse.end().catch(() => undefined);
        this.stopLoop(false);
        if (this.errors.size)
            this.errors.call(err);
        else
            console.error(err);
    }
    loop(time, xrFrame) {
        const backend = this.backendInUse;
        try {
            const tracked = backend.update(time, xrFrame);
            if (!backend.ready)
                return;
            const delta = this.lastTime === null ? 0 : Math.max(0, (time - this.lastTime) / 1000);
            this.lastTime = time;
            this.frames.call({ time, delta, tracked });
            this.options.renderer.render(this.options.scene, this.options.camera);
        }
        catch (err) {
            this.fail(err);
        }
        finally {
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
     * its origin: on the engine, once, when it has measured distances with the
     * accelerometer and puts its world in metres (`units` then reads
     * 'metres'). The camera, the surfaces and the hit tests are in the new
     * units from that frame on, and what is held is carried along and made
     * `factor` times larger with it, so it keeps its place and size against
     * the scene. Anything else the page keeps in the world's units (a
     * distance, a path, an object not held) should be multiplied by `factor`
     * too. Called before that frame's `onFrame` callbacks.
     */
    onRescale(callback) {
        return this.rescales.add(callback);
    }
    /**
     * Call `callback` for a tap on the AR view where the page has no control
     * (WebXR). Where the browser does not show the page over its AR view
     * (`can.overlay` false), this is the only way a person can act.
     */
    onSelect(callback) {
        return this.selects.add(callback);
    }
    /** Call `callback` with what went wrong when an error stops the session. */
    onError(callback) {
        return this.errors.add(callback);
    }
    /**
     * What the line of sight through a point of the screen lands on, or null.
     * `x` and `y` run from 0 to 1 across the stage (the middle, 0.5 and 0.5,
     * unless given). On WebXR a point other than the middle is answered from
     * the next frame on.
     */
    hitTest(x = 0.5, y = 0.5) {
        return this.isRunning ? this.backendInUse.hitTest(x, y) : null;
    }
    /** The floors, table tops and walls found so far. */
    get surfaces() {
        return this.isRunning ? this.backendInUse.surfaces() : [];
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
     * Keep `object` where it is now, against the world as the back end puts
     * it right (on the engine's anchors, or the browser's). Its position and
     * turn are taken for its place in the world, so it has to be in the scene
     * itself (or in a group that is at the origin, unturned). Returns whether
     * it is held.
     */
    hold(object) {
        return this.isRunning ? this.backendInUse.hold(object) : false;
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
 * Coaching: what the person holding the phone should do next, from how the
 * session stands.
 *
 * One piece of advice at a time, the most pressing first: the tracker needs
 * something to hold on to before anything placed can be found again, a map
 * before surfaces, and surfaces before distances are worth measuring. Advice
 * is shown only once it has been wanted for a moment, and stays a moment
 * once shown, so that it neither flickers nor lingers.
 */
/** The usual words for each topic. */
const COACHING_WORDS = {
    detail: 'Point the camera at something with more detail, in good light.',
    slowly: 'Move the phone slowly to look around the room.',
    lookBack: 'Point the camera back at where you placed things.',
    depth: 'Move the phone a little to one side, keeping the same things in view.',
    surfaces: 'Point at a floor, a table or a wall, and move the phone a little to one side.',
    metres: 'Move the phone side to side for a few seconds to measure distances.',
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
    detail: 1000,
    slowly: 1500,
    lookBack: 800,
    depth: 2000,
    surfaces: 2500,
    metres: 1000,
};
/** Advice once shown stays at least this long (ms)... */
const COACHING_SHOWN_AT_LEAST_MS = 2000;
/** ...and until it has not been wanted for this long (ms), unless other advice has settled. */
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
    };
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
    // The tracker first: without something to hold on to, nothing else holds.
    if (engine) {
        if (state.tracking === 'lost' || state.tracking === 'limited')
            return advice('detail', COACHING_WORDS.detail);
    }
    else if (state.tracking === 'starting' || state.tracking === 'lost') {
        return advice('slowly', COACHING_WORDS.slowly);
    }
    else if (state.tracking === 'limited') {
        return advice('detail', LIMITED_IN_XR);
    }
    // Something placed is drawn at a best guess until its surroundings are seen again.
    if (state.unlocated > 0)
        return advice('lookBack', COACHING_WORDS.lookBack);
    // The engine's map: what surfaces and distances are found in.
    if (engine && options.depth !== false && state.mapPoints === 0)
        return advice('depth', COACHING_WORDS.depth);
    const kind = options.surfaces;
    if (kind && state.surfacesReported) {
        const found = kind === 'level' ? state.level : kind === 'upright' ? state.upright : state.level + state.upright;
        if (found === 0)
            return advice('surfaces', SURFACE_WORDS[kind]);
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
class Coaching {
    /**
     * `options` says what the page wants besides what the tracker needs. It
     * may be changed at any time (a page that no longer needs surfaces once
     * its thing is placed, say).
     */
    constructor(session, options = {}) {
        this.session = session;
        this.options = options;
        this.wantedTopic = null;
        this.wantedSince = 0;
        this.shownTopic = null;
        this.shownSince = 0;
        this.shownLastWanted = 0;
        this.shown = null;
    }
    /** The advice to show now, or null. `now` in milliseconds, as `performance.now()`. */
    update(now = performance.now()) {
        if (!this.session.running) {
            this.reset();
            return null;
        }
        return this.settle(adviceFor(coachingState(this.session), this.options), now);
    }
    /** The advice the last `update` gave. */
    get advice() {
        return this.shown;
    }
    /** Begin afresh, as though nothing had been wanted or shown. */
    reset() {
        this.wantedTopic = null;
        this.shownTopic = null;
        this.shown = null;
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
            this.shownLastWanted = now;
            this.shown = wanted;
            return wanted;
        }
        // Other advice that has been wanted long enough takes its place.
        if (wanted && now - this.wantedSince >= COACHING_SETTLE_MS[wanted.topic]) {
            this.shownTopic = wanted.topic;
            this.shownSince = now;
            this.shownLastWanted = now;
            this.shown = wanted;
            return wanted;
        }
        // Otherwise what is shown stays a moment, then goes.
        if (this.shown &&
            (now - this.shownSince < COACHING_SHOWN_AT_LEAST_MS || now - this.shownLastWanted < COACHING_GONE_AFTER_MS)) {
            return this.shown;
        }
        this.shownTopic = null;
        this.shown = null;
        return null;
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
        for (const [id, engineId] of anchors) {
            const where = live.anchor_pose(engineId);
            if (where) {
                placed.push({
                    id,
                    position: Array.from(where.position),
                    rotation: Array.from(where.rotation),
                    scale: typeof where.scale === 'number' ? where.scale : 1,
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
            case 'place': {
                if (!tracker || message.generation !== generation)
                    return;
                const engineId = tracker.place_anchor(message.x, message.y, message.z);
                if (typeof engineId === 'number')
                    anchors.set(message.id, engineId);
                return;
            }
            case 'remove': {
                if (!tracker || message.generation !== generation)
                    return;
                const engineId = anchors.get(message.id);
                if (engineId !== undefined)
                    tracker.remove_anchor(engineId);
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

export { ARSession, ARSessionError, COACHING_GONE_AFTER_MS, COACHING_SETTLE_MS, COACHING_SHOWN_AT_LEAST_MS, COACHING_WORDS, Coaching, DEFAULT_FIELD_OF_VIEW, EngineAnchors, FIELD_OF_VIEW_KEY, FrameGrabber, Levelling, SurfaceOutlines, TrackerWorker, adviceFor, cameraErrorMessage, cameraFieldOfView, coachingState, coverRect, engineFocal, flipYZ, flipYZQuat, frameTime, gyroLabel, gyroReadingGiven, intrinsicsFrom, landingInWorld, newTracker, noteGyroReading, onVideoFrame, onVideoResize, orientationReading, pictureSizeFor, preferenceFromAddress, processingSize, rememberedGyroReading, requestSensorAccess, rotationReading, screenAngle, serveTracker, setCameraFieldOfView, startCamera, stopCamera, surfacesInWorld, threadFromAddress, trackFrame, turnedOver, unfeedTracker, wallAxes, watchMotion, watchOrientation, webxrSupported };
