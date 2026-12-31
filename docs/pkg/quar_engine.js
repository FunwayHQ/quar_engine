let wasm;

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(ptr, len);
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    }
}

let WASM_VECTOR_LEN = 0;

const ImageTargetDetectorHandleFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_imagetargetdetectorhandle_free(ptr >>> 0, 1));

const LightingEstimatorHandleFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_lightingestimatorhandle_free(ptr >>> 0, 1));

const QrDetectorHandleFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_qrdetectorhandle_free(ptr >>> 0, 1));

const Tracker6DoFHandleFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_tracker6dofhandle_free(ptr >>> 0, 1));

/**
 * WASM handle for image target detector.
 */
export class ImageTargetDetectorHandle {
    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(ImageTargetDetectorHandle.prototype);
        obj.__wbg_ptr = ptr;
        ImageTargetDetectorHandleFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ImageTargetDetectorHandleFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_imagetargetdetectorhandle_free(ptr, 0);
    }
    /**
     * Create a detector with custom configuration.
     *
     * # Arguments
     * * `min_matches` - Minimum matches required (default: 10)
     * * `ransac_threshold` - RANSAC inlier threshold in pixels (default: 3.0)
     * * `min_inliers` - Minimum inliers required (default: 8)
     * @param {number} min_matches
     * @param {number} ransac_threshold
     * @param {number} min_inliers
     * @returns {ImageTargetDetectorHandle}
     */
    static with_config(min_matches, ransac_threshold, min_inliers) {
        const ret = wasm.imagetargetdetectorhandle_with_config(min_matches, ransac_threshold, min_inliers);
        return ImageTargetDetectorHandle.__wrap(ret);
    }
    /**
     * Add a reference image template.
     *
     * # Arguments
     * * `id` - Unique identifier for this template
     * * `rgba` - RGBA pixel data of the template image
     * * `width` - Template width in pixels
     * * `height` - Template height in pixels
     * * `physical_width_meters` - Physical width of the target in meters
     *
     * # Returns
     * True if template was added successfully (has enough features)
     * @param {string} id
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @param {number} physical_width_meters
     * @returns {boolean}
     */
    add_template(id, rgba, width, height, physical_width_meters) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.imagetargetdetectorhandle_add_template(this.__wbg_ptr, ptr0, len0, ptr1, len1, width, height, physical_width_meters);
        return ret !== 0;
    }
    /**
     * Set camera intrinsics for pose estimation.
     *
     * # Arguments
     * * `fx` - Focal length X (pixels)
     * * `fy` - Focal length Y (pixels)
     * * `cx` - Principal point X
     * * `cy` - Principal point Y
     *
     * Returns false, changing nothing, unless both focal lengths are
     * positive and all four values are finite.
     * @param {number} fx
     * @param {number} fy
     * @param {number} cx
     * @param {number} cy
     * @returns {boolean}
     */
    set_intrinsics(fx, fy, cx, cy) {
        const ret = wasm.imagetargetdetectorhandle_set_intrinsics(this.__wbg_ptr, fx, fy, cx, cy);
        return ret !== 0;
    }
    /**
     * Get the number of registered templates.
     * @returns {number}
     */
    template_count() {
        const ret = wasm.imagetargetdetectorhandle_template_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * How many pictures `track` is following.
     * @returns {number}
     */
    following_count() {
        const ret = wasm.imagetargetdetectorhandle_following_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Remove a template by ID.
     *
     * # Returns
     * True if template was found and removed
     * @param {string} id
     * @returns {boolean}
     */
    remove_template(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.imagetargetdetectorhandle_remove_template(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * How many descriptor comparisons `track` may spend in a frame looking
     * for the pictures it is not following: each picture's descriptors
     * times the frame's (up to 400), summed. One picture is always looked
     * for. The default (1.5 million) looks for one or two pictures of 640
     * pixels a frame.
     * @param {number} comparisons
     */
    set_search_budget(comparisons) {
        wasm.imagetargetdetectorhandle_set_search_budget(this.__wbg_ptr, comparisons);
    }
    /**
     * Add a label round a cylinder or a cone (a bottle, a can, a cup).
     *
     * The picture is the label unrolled: its columns go round the axis, its
     * rows down the side from the label's top edge to its bottom edge (for
     * a cone, the label's curved band straightened). It goes round as far
     * as its shape says: its width at the middle is its length down the
     * side times its width over its height.
     *
     * # Arguments
     * * `id` - Unique identifier for this template
     * * `rgba`, `width`, `height` - The picture
     * * `radius_top` - The radius at the label's top edge, in metres
     * * `radius_bottom` - The radius at its bottom edge
     * * `side` - Its length down the side, top edge to bottom edge
     *
     * # Returns
     * False where the measures do not make a label (one not positive, a
     * side shorter than the radii's difference, or a label going round more
     * than once) or the picture has too little in it. A curved label is
     * found only once the camera's intrinsics are set.
     * @param {string} id
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @param {number} radius_top
     * @param {number} radius_bottom
     * @param {number} side
     * @returns {boolean}
     */
    add_curved_template(id, rgba, width, height, radius_top, radius_bottom, side) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.imagetargetdetectorhandle_add_curved_template(this.__wbg_ptr, ptr0, len0, ptr1, len1, width, height, radius_top, radius_bottom, side);
        return ret !== 0;
    }
    /**
     * Get feature count for a template.
     *
     * # Returns
     * Number of features, or 0 if template not found
     * @param {string} id
     * @returns {number}
     */
    get_template_feature_count(id) {
        const ptr0 = passStringToWasm0(id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.imagetargetdetectorhandle_get_template_feature_count(this.__wbg_ptr, ptr0, len0);
        return ret >>> 0;
    }
    /**
     * Create a new image target detector.
     */
    constructor() {
        const ret = wasm.imagetargetdetectorhandle_new();
        this.__wbg_ptr = ret >>> 0;
        ImageTargetDetectorHandleFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Find the registered pictures in a frame of a camera that films on,
     * following those found in the frames before (far cheaper, and more
     * exact, than looking afresh). Pictures not followed are looked for in
     * turn, as many each frame as the search budget allows. Give the frames
     * in the order they were filmed, at one size; `forget()` when the next
     * frame does not follow on from the last.
     *
     * # Returns
     * The pictures found or followed, as `detect` gives them, each with
     * `followed` (true where followed from the frame before).
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @returns {any}
     */
    track(rgba, width, height) {
        const ptr0 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.imagetargetdetectorhandle_track(this.__wbg_ptr, ptr0, len0, width, height);
        return ret;
    }
    /**
     * Detect all registered templates in a camera frame.
     *
     * # Arguments
     * * `rgba` - RGBA pixel data of the camera frame
     * * `width` - Frame width
     * * `height` - Frame height
     *
     * # Returns
     * Array of detected targets as JSON
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @returns {any}
     */
    detect(rgba, width, height) {
        const ptr0 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.imagetargetdetectorhandle_detect(this.__wbg_ptr, ptr0, len0, width, height);
        return ret;
    }
    /**
     * Stop following every picture (the next frame does not follow on from
     * the last: another camera, the picture turned another way).
     */
    forget() {
        wasm.imagetargetdetectorhandle_forget(this.__wbg_ptr);
    }
}
if (Symbol.dispose) ImageTargetDetectorHandle.prototype[Symbol.dispose] = ImageTargetDetectorHandle.prototype.free;

/**
 * WASM-bindgen handle for the lighting estimator.
 *
 * Provides JavaScript-accessible interface to the lighting estimation system.
 */
export class LightingEstimatorHandle {
    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(LightingEstimatorHandle.prototype);
        obj.__wbg_ptr = ptr;
        LightingEstimatorHandleFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        LightingEstimatorHandleFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_lightingestimatorhandle_free(ptr, 0);
    }
    /**
     * Get the overall confidence (0.0-1.0).
     * @returns {number}
     */
    confidence() {
        const ret = wasm.lightingestimatorhandle_confidence(this.__wbg_ptr);
        return ret;
    }
    /**
     * Get the current estimate without processing a new frame.
     * @returns {any}
     */
    get_estimate() {
        const ret = wasm.lightingestimatorhandle_get_estimate(this.__wbg_ptr);
        return ret;
    }
    /**
     * Get the ambient color as [r, g, b] array.
     * @returns {Float32Array}
     */
    ambient_color() {
        const ret = wasm.lightingestimatorhandle_ambient_color(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Analyze a frame and return the lighting estimate as a JavaScript object.
     *
     * # Arguments
     * * `rgba` - RGBA pixel data as Uint8ClampedArray
     * * `width` - Image width in pixels
     * * `height` - Image height in pixels
     *
     * # Returns
     * JsValue containing the LightingEstimate object
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @returns {any}
     */
    analyze_frame(rgba, width, height) {
        const ptr0 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.lightingestimatorhandle_analyze_frame(this.__wbg_ptr, ptr0, len0, width, height);
        return ret;
    }
    /**
     * Create an estimator with custom smoothing factor (0.0-0.99).
     * @param {number} smoothing
     * @returns {LightingEstimatorHandle}
     */
    static with_smoothing(smoothing) {
        const ret = wasm.lightingestimatorhandle_with_smoothing(smoothing);
        return LightingEstimatorHandle.__wrap(ret);
    }
    /**
     * Get the ambient intensity (0.0-1.0).
     * @returns {number}
     */
    ambient_intensity() {
        const ret = wasm.lightingestimatorhandle_ambient_intensity(this.__wbg_ptr);
        return ret;
    }
    /**
     * Get the color temperature in Kelvin.
     * @returns {number}
     */
    color_temperature() {
        const ret = wasm.lightingestimatorhandle_color_temperature(this.__wbg_ptr);
        return ret;
    }
    /**
     * Get the directional light direction as [x, y, z] unit vector.
     * @returns {Float32Array}
     */
    directional_direction() {
        const ret = wasm.lightingestimatorhandle_directional_direction(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Get the directional light intensity (0.0-1.0).
     * @returns {number}
     */
    directional_intensity() {
        const ret = wasm.lightingestimatorhandle_directional_intensity(this.__wbg_ptr);
        return ret;
    }
    /**
     * Set the analysis interval (frames between full analysis).
     * Lower values = more responsive but higher CPU usage.
     * @param {number} interval
     */
    set_analysis_interval(interval) {
        wasm.lightingestimatorhandle_set_analysis_interval(this.__wbg_ptr, interval);
    }
    /**
     * Create a new lighting estimator handle.
     */
    constructor() {
        const ret = wasm.lightingestimatorhandle_new();
        this.__wbg_ptr = ret >>> 0;
        LightingEstimatorHandleFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Reset the estimator state.
     */
    reset() {
        wasm.lightingestimatorhandle_reset(this.__wbg_ptr);
    }
}
if (Symbol.dispose) LightingEstimatorHandle.prototype[Symbol.dispose] = LightingEstimatorHandle.prototype.free;

/**
 * WASM handle for QR code detector.
 */
export class QrDetectorHandle {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        QrDetectorHandleFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_qrdetectorhandle_free(ptr, 0);
    }
    /**
     * Get the current QR size setting in meters.
     * @returns {number}
     */
    get_qr_size() {
        const ret = wasm.qrdetectorhandle_get_qr_size(this.__wbg_ptr);
        return ret;
    }
    /**
     * Set the physical size of QR codes in meters.
     *
     * This is used for pose estimation. Default is 0.05 (5cm).
     * @param {number} size_meters
     */
    set_qr_size(size_meters) {
        wasm.qrdetectorhandle_set_qr_size(this.__wbg_ptr, size_meters);
    }
    /**
     * Set camera intrinsics for pose estimation.
     *
     * # Arguments
     * * `fx` - Focal length X (pixels)
     * * `fy` - Focal length Y (pixels)
     * * `cx` - Principal point X
     * * `cy` - Principal point Y
     *
     * Returns false, changing nothing, unless both focal lengths are
     * positive and all four values are finite.
     * @param {number} fx
     * @param {number} fy
     * @param {number} cx
     * @param {number} cy
     * @returns {boolean}
     */
    set_intrinsics(fx, fy, cx, cy) {
        const ret = wasm.imagetargetdetectorhandle_set_intrinsics(this.__wbg_ptr, fx, fy, cx, cy);
        return ret !== 0;
    }
    /**
     * Create a new QR code detector.
     */
    constructor() {
        const ret = wasm.qrdetectorhandle_new();
        this.__wbg_ptr = ret >>> 0;
        QrDetectorHandleFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Detect QR codes in a camera frame.
     *
     * # Arguments
     * * `rgba` - RGBA pixel data
     * * `width` - Frame width
     * * `height` - Frame height
     *
     * # Returns
     * Array of detected QR codes as JSON
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @returns {any}
     */
    detect(rgba, width, height) {
        const ptr0 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.qrdetectorhandle_detect(this.__wbg_ptr, ptr0, len0, width, height);
        return ret;
    }
}
if (Symbol.dispose) QrDetectorHandle.prototype[Symbol.dispose] = QrDetectorHandle.prototype.free;

/**
 * Opaque handle to a 6DoF tracker instance.
 */
export class Tracker6DoFHandle {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        Tracker6DoFHandleFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_tracker6dofhandle_free(ptr, 0);
    }
    /**
     * How far `get_field_of_view` may be wrong, once the tracker has found
     * it (a share of the focal length); NaN until then, which takes some
     * seconds of moving about. Keep the two, and tell them to the next
     * tracker on this device (`set_field_of_view`, `set_finding_the_lens`).
     * @returns {number}
     */
    lens_doubt() {
        const ret = wasm.tracker6dofhandle_lens_doubt(this.__wbg_ptr);
        return ret;
    }
    /**
     * Where an anchor is now: `{ position: [x, y, z], rotation: [x, y, z,
     * w], scale, located }` in world coordinates, or null for a number
     * that is not in use. `rotation` is how the world has been turned under
     * the anchor since it was placed (none, as a rule: `[0, 0, 0, 1]`);
     * turn what stands on it by the same. `scale` is how many times larger
     * the world has been made under it since (1 as a rule; the tracker
     * putting its world in metres changes it): make what stands on it as
     * many times larger, and it keeps its size on the scene. `located` is
     * false while the tracker stands on a part of its map that it has not
     * tied to the part the anchor lies on (after a swing of the arm that
     * smeared the picture, say): the position is then its best guess, and
     * is put right when the anchor's own part is seen again.
     *
     * When the tracker corrects itself, an anchor in view glides to where
     * it belongs over half a second (`set_anchor_easing`), rather than
     * step there in one frame, and this is where it is on the way.
     * @param {number} id
     * @returns {any}
     */
    anchor_pose(id) {
        const ret = wasm.tracker6dofhandle_anchor_pose(this.__wbg_ptr, id);
        return ret;
    }
    /**
     * Whether the gyroscope is in use: "none" (no readings), "checking"
     * (being weighed against the picture; this takes a third of a second
     * or so of the phone turning by a degree or more), "used", or
     * "rejected" (no way of reading it explains the picture, and it is
     * left out).
     * @returns {string}
     */
    gyro_status() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tracker6dofhandle_gyro_status(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * How many anchors are being kept.
     * @returns {number}
     */
    anchor_count() {
        const ret = wasm.tracker6dofhandle_anchor_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * What the tracker made of the frame last processed, for looking inside
     * it: `{ mode, new_keyframe, matches, turn_inliers, travel_inliers,
     * parallax_deg, travel_share, gyro_gap_deg, gyro_used, gyro_evidence,
     * map_points, map_refound, map_size, map_reseated, map_parted,
     * relocalized, reckoned, metres_doubt, metres_slipped, metres_applied,
     * metres_again, spread_over }`.
     *
     * `mode` is how the frame was explained relative to the keyframe:
     * "first", "turned" (the camera only turned since the keyframe),
     * "travelled", "held" (the estimate had the camera leap further than a
     * hand can move it in one frame: the position was kept), "unmatched"
     * (orientation carried forward, position kept) or "restarted" (new
     * points were detected). `map_points` is how many mapped points the
     * pose rests on (0: it was worked out from the keyframe alone),
     * `map_refound` how many lost map points were found again in this
     * frame, `map_size` how many points the map holds. `map_reseated` is
     * how many followed points had slipped off their map points (in a
     * picture smeared by a jolt) and were put back on them in this frame,
     * `map_parted` how many were parted from them instead. `gyro_evidence` is
     * "matches" if the gyroscope was weighed against this frame's matches
     * with the keyframe, "" if not (the phone had hardly turned since the
     * keyframe, or the frame came without a time). `relocalized` is true
     * when the tracker recognised its map in this picture and took its
     * place from it, after the picture was lost or the pose came adrift.
     * `reckoned` is true when the picture did not say where the camera is
     * in this frame (it was lost, or could be read in more than one way)
     * and the accelerometer did. `metres_doubt` is how far off
     * `metres_per_unit()` may be (a share, one standard deviation; 0 while
     * nothing is known). `metres_slipped` is the factor by which what is in
     * view was made larger in this frame where its size had slipped against
     * what was mapped before (0 otherwise). It is put right along the walk,
     * from where it slipped: the camera's place changes with it, the
     * world's units stay, and what is anchored keeps its size and glides to
     * its place, so a page that anchors what it places has nothing to do.
     * `metres_applied` is the factor every position was multiplied by, about
     * the world's origin, when the world was put in metres in this frame
     * (0 otherwise). Once in metres, the part of the map the camera is on
     * goes on being measured, and where all of it proves to be off it is
     * made larger or smaller the same way (about the place where the
     * tracker walked onto it from another part, where it did so without a
     * break, so that the two stay joined): `metres_applied` is then that
     * factor too, `metres_again` is true, and the rest of the map (other
     * parts, seen apart from this one) is left as it was. Either way, what
     * was anchored there grows with it (`anchor_pose(id).scale`), nothing
     * moves in the picture, and a page multiplies what it keeps in the
     * world's units by the factor. `spread_over` is, in a frame in which
     * the tracker came back to a part of its map it had left and took out
     * the drift of the walk since, how many keyframes of that walk the
     * correction was spread over: what was mapped and anchored early in it
     * moved by little, what was mapped lately by the whole correction (0
     * otherwise, also where the correction moved it all in one piece).
     * @returns {any}
     */
    frame_report() {
        const ret = wasm.tracker6dofhandle_frame_report(this.__wbg_ptr);
        return ret;
    }
    /**
     * As `hit_test`, for a line of sight given in world coordinates: where
     * it starts and which way it runs.
     * @param {number} ox
     * @param {number} oy
     * @param {number} oz
     * @param {number} dx
     * @param {number} dy
     * @param {number} dz
     * @returns {any}
     */
    hit_test_ray(ox, oy, oz, dx, dy, dz) {
        const ret = wasm.tracker6dofhandle_hit_test_ray(this.__wbg_ptr, ox, oy, oz, dx, dy, dz);
        return ret;
    }
    /**
     * Where the accelerometer has been found to sit from the camera,
     * `[x, y, z]` in metres in the camera's axes (X right, Y down, Z
     * ahead): its swing about the camera as the phone turns is taken out of
     * the measure. It shows only as the phone is turned; until then it is
     * next to `[0, 0, 0]`.
     * @returns {Float64Array}
     */
    metres_lever() {
        const ret = wasm.tracker6dofhandle_metres_lever(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * Ask for a place of the world to be kept where it is: `x`, `y`, `z`
     * in world coordinates, as `hit_test` gives a landing's `position`.
     * Returns the anchor's number (undefined for a position that is not
     * one).
     *
     * Put what you place on anchors, and read each anchor's pose again
     * every frame (`anchor_pose`). The tracker revises its own past: when
     * it finds its way back to a part of its map that it had drifted away
     * from, what it mapped in between is moved by the drift that is taken
     * out, and an anchor placed in between moves with it, so that what
     * stands on it stays on the scene. Anchors last until they are removed
     * or tracking starts afresh (`reset`, a new field of view); a number
     * is not given out twice.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @returns {number | undefined}
     */
    place_anchor(x, y, z) {
        const ret = wasm.tracker6dofhandle_place_anchor(this.__wbg_ptr, x, y, z);
        return ret === 0x100000001 ? undefined : ret;
    }
    /**
     * By how many degrees clockwise the frames come turned against the first
     * one: 0, or 90, 180 or 270 once the phone has been turned on its side
     * (or from one side to the other) and the browser gives its pictures
     * upright for that. The world stays as it is, and the pose, the hit tests
     * and the field of view are those of the frames as they are given.
     * @returns {number}
     */
    frames_turned() {
        const ret = wasm.tracker6dofhandle_frames_turned(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * How strongly reported poses are smoothed: 0 (off) to 1 (heaviest).
     * @returns {number}
     */
    get_smoothing() {
        const ret = wasm.tracker6dofhandle_get_smoothing(this.__wbg_ptr);
        return ret;
    }
    /**
     * Once the gyroscope is in use: how many milliseconds after the motion
     * it shows a camera frame is stamped. NaN before that.
     * @returns {number}
     */
    gyro_delay_ms() {
        const ret = wasm.tracker6dofhandle_gyro_delay_ms(this.__wbg_ptr);
        return ret;
    }
    /**
     * Process a frame and return the 6DoF pose `{ rotation: [x, y, z, w],
     * translation: [x, y, z] }`: the camera's orientation and position in
     * the world (camera-to-world), in the frame of the first camera with
     * X right, Y down, Z forward.
     *
     * Null for a frame whose bytes are fewer than its size asks for. A
     * frame of another size than the ones before (a phone turned on its
     * side) begins tracking again.
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @returns {any}
     */
    process_frame(rgba, width, height) {
        const ptr0 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.tracker6dofhandle_process_frame(this.__wbg_ptr, ptr0, len0, width, height);
        return ret;
    }
    /**
     * Let an anchor go. Returns whether there was one of that number.
     * @param {number} id
     * @returns {boolean}
     */
    remove_anchor(id) {
        const ret = wasm.tracker6dofhandle_remove_anchor(this.__wbg_ptr, id);
        return ret !== 0;
    }
    /**
     * Set how strongly reported poses are smoothed: 0 turns smoothing off,
     * 1 is the heaviest. The filter smooths hard while the camera is nearly
     * still and lightly while it moves, so that virtual objects stop
     * shaking without trailing behind the picture. Off (0) by default: on
     * recordings from a phone every strength made virtual objects slide
     * more against the picture.
     * @param {number} strength
     */
    set_smoothing(strength) {
        wasm.tracker6dofhandle_set_smoothing(this.__wbg_ptr, strength);
    }
    /**
     * How many surfaces `surfaces()` would give.
     * @returns {number}
     */
    surface_count() {
        const ret = wasm.tracker6dofhandle_surface_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The map's points as a flat array [x1, y1, z1, x2, y2, z2, ...], each
     * once, in world coordinates (the frame the pose is given in: computer
     * vision axes, origin where the camera started), including points that
     * are not in view at the moment.
     * @returns {Float64Array}
     */
    get_map_points() {
        const ret = wasm.tracker6dofhandle_get_map_points(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * Share of the picture's matches that the gyroscope has explained of
     * late, under the best way found of reading it: 1 is all of them.
     * @returns {number}
     */
    gyro_agreement() {
        const ret = wasm.tracker6dofhandle_gyro_agreement(this.__wbg_ptr);
        return ret;
    }
    /**
     * Set calibrated camera intrinsics, in pixels of the frames passed to
     * `process_frame`: focal lengths and principal point. Returns false,
     * changing nothing, for values that are not finite or focal lengths
     * that are not positive. Tracking restarts.
     * @param {number} fx
     * @param {number} fy
     * @param {number} cx
     * @param {number} cy
     * @returns {boolean}
     */
    set_intrinsics(fx, fy, cx, cy) {
        const ret = wasm.tracker6dofhandle_set_intrinsics(this.__wbg_ptr, fx, fy, cx, cy);
        return ret !== 0;
    }
    /**
     * Get the number of tracked points.
     * @returns {number}
     */
    tracked_points() {
        const ret = wasm.tracker6dofhandle_tracked_points(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Once the gyroscope is in use: the order in which this browser names
     * its axes, "standard" or "webkit". Empty before that.
     * @returns {string}
     */
    gyro_axis_order() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tracker6dofhandle_gyro_axis_order(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * How many points the map holds: points that were seen from two places
     * far enough apart to be placed in the world. The pose is taken from
     * them once enough are in view.
     * @returns {number}
     */
    map_point_count() {
        const ret = wasm.tracker6dofhandle_map_point_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Metres per unit of the world, by the accelerometer so far: before the
     * world is put in metres, the factor it would be multiplied by; after,
     * close to 1 for as long as the map keeps its scale. NaN until it is
     * known to within a half (`frame_report().metres_doubt` says how well).
     * @returns {number}
     */
    metres_per_unit() {
        const ret = wasm.tracker6dofhandle_metres_per_unit(this.__wbg_ptr);
        return ret;
    }
    /**
     * How far the measure of metres has come: 0 to 1 (1 once the world is
     * in metres).
     * @returns {number}
     */
    metres_progress() {
        const ret = wasm.tracker6dofhandle_metres_progress(this.__wbg_ptr);
        return ret;
    }
    /**
     * Empty the map. The pose is then worked out from the keyframe alone
     * until a new map has formed.
     */
    clear_map_points() {
        wasm.tracker6dofhandle_clear_map_points(this.__wbg_ptr);
    }
    /**
     * While the gyroscope is being checked (or has been left out): what
     * the check has mostly been waiting for in the last ten frames or so.
     * "turning" (the phone has to turn by a degree or more: that is what
     * tells one way of reading the gyroscope from another), "readings"
     * (the gyroscope's readings reach the engine too far apart, more than
     * a tenth of a second, for the turn between two frames to be followed;
     * a page too busy to be handed them shows this), "matches" (too few
     * points in view), "times" (frames are given without their capture
     * time: use `process_frame_at`). Empty when frames are being weighed,
     * and when the gyroscope is in use or absent.
     * @returns {string}
     */
    gyro_waiting_for() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tracker6dofhandle_gyro_waiting_for(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Process a frame, saying when the camera captured it: milliseconds on
     * the page's clock (`performance.now()`), which is what
     * `requestVideoFrameCallback` reports as a frame's `captureTime`. Same
     * result as `process_frame`, plus: the time lets gyroscope readings
     * given to `push_rotation_rate` be lined up with the picture.
     * @param {Uint8Array} rgba
     * @param {number} width
     * @param {number} height
     * @param {number} time_ms
     * @returns {any}
     */
    process_frame_at(rgba, width, height, time_ms) {
        const ptr0 = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.tracker6dofhandle_process_frame_at(this.__wbg_ptr, ptr0, len0, width, height, time_ms);
        return ret;
    }
    /**
     * Give the tracker a reading of the orientation sensor exactly as the
     * browser reports it (`deviceorientation`): the event's time in
     * milliseconds, `alpha`, `beta` and `gamma` in degrees (NaN for one
     * the browser gives as null), and the screen's angle in degrees
     * (`screen.orientation.angle`). Nothing is to be converted in
     * JavaScript. This is how the tracker learns which way is up, which is
     * what tells a floor from a wall (see `get_up`), and how far the phone
     * turned while the page stood still, where the gyroscope's readings of
     * that time are lost.
     * @param {number} time_ms
     * @param {number} alpha
     * @param {number} beta
     * @param {number} gamma
     * @param {number} screen_angle
     */
    push_orientation(time_ms, alpha, beta, gamma, screen_angle) {
        wasm.tracker6dofhandle_push_orientation(this.__wbg_ptr, time_ms, alpha, beta, gamma, screen_angle);
    }
    /**
     * Tell the tracker how this device's gyroscope was read the last time:
     * what `gyro_axis_order()` ("standard" or "webkit") and
     * `gyro_delay_ms()` gave once it was in use, kept by the page from an
     * earlier session on the same device and browser.
     *
     * The gyroscope is then used from the first frame instead of after the
     * second or so the check takes, and that second is when it matters
     * most: until the gyroscope is in use, a camera carried past a floor
     * takes its own travel for turning. The reading stays on trial like any
     * other, and is dropped if the picture comes to contradict it. Call it
     * before the first reading is given. Returns false, changing nothing,
     * for an axis order that is neither of the two or a delay outside
     * -20..150.
     * @param {string} axis_order
     * @param {number} delay_ms
     * @returns {boolean}
     */
    set_gyro_reading(axis_order, delay_ms) {
        const ptr0 = passStringToWasm0(axis_order, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.tracker6dofhandle_set_gyro_reading(this.__wbg_ptr, ptr0, len0, delay_ms);
        return ret !== 0;
    }
    /**
     * How long an anchor takes to glide to its place after a correction, in
     * seconds.
     * @returns {number}
     */
    get_anchor_easing() {
        const ret = wasm.tracker6dofhandle_get_anchor_easing(this.__wbg_ptr);
        return ret;
    }
    /**
     * Field of view the tracker assumes along the longer side of the
     * frame, in degrees. 70 unless set.
     * @returns {number}
     */
    get_field_of_view() {
        const ret = wasm.tracker6dofhandle_get_field_of_view(this.__wbg_ptr);
        return ret;
    }
    /**
     * Median parallax in degrees between the keyframe and the current view
     * (near zero while the camera only rotates).
     * @returns {number}
     */
    get_last_parallax() {
        const ret = wasm.tracker6dofhandle_get_last_parallax(this.__wbg_ptr);
        return ret;
    }
    /**
     * Give the tracker an accelerometer reading exactly as the browser
     * reports it in a `devicemotion` event: `event.timeStamp`, then
     * `event.acceleration.x`, `.y`, `.z`, then
     * `event.accelerationIncludingGravity.x`, `.y`, `.z` (metres per second
     * squared; pass `NaN` for any the browser gives as null), then
     * `screen.orientation.angle`.
     *
     * Do not convert anything: browsers disagree about the readings' sign
     * (WebKit gives the opposite of the standard). From them and the
     * picture together the tracker finds how long a unit of its world is,
     * and once that is known to within 5% it puts the world in metres
     * (`units()`). That takes the phone being moved, side to side say, for
     * some seconds. From then on they hold the world at that size, and
     * carry the camera on where the picture is lost for a moment. Frames
     * must be given with `process_frame_at`.
     * @param {number} time_ms
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} gx
     * @param {number} gy
     * @param {number} gz
     * @param {number} screen_angle
     */
    push_acceleration(time_ms, x, y, z, gx, gy, gz, screen_angle) {
        wasm.tracker6dofhandle_push_acceleration(this.__wbg_ptr, time_ms, x, y, z, gx, gy, gz, screen_angle);
    }
    /**
     * Set how long an anchor takes to glide to its place after the tracker
     * has corrected itself, in seconds: 0.5 unless set, 0 to have it step
     * there at once.
     * @param {number} seconds
     */
    set_anchor_easing(seconds) {
        wasm.tracker6dofhandle_set_anchor_easing(this.__wbg_ptr, seconds);
    }
    /**
     * Tell the tracker the camera's field of view along the longer side of
     * the frame, in degrees. Returns false, changing nothing, for a value
     * outside 10..170. Worth getting right: a camera 10 degrees wider than
     * assumed makes the pose several times shakier. Tracking restarts.
     * @param {number} degrees
     * @returns {boolean}
     */
    set_field_of_view(degrees) {
        const ret = wasm.tracker6dofhandle_set_field_of_view(this.__wbg_ptr, degrees);
        return ret !== 0;
    }
    /**
     * While the world is not in metres: what the measure is waiting for.
     * "readings" (no accelerometer readings, or they reach the engine more
     * than a tenth of a second apart), "times" (frames come without their
     * capture time), "motion" (the phone has to be moved, side to side say,
     * with something near enough in view for the picture to show it: no map
     * has formed yet, or the phone is held still), or "tracking" (the pose
     * is held back or lost). Empty while the measure is being taken, and
     * once the world is in metres.
     * @returns {string}
     */
    metres_waiting_for() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tracker6dofhandle_metres_waiting_for(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Give the tracker a gyroscope reading exactly as the browser reports
     * it in a `devicemotion` event: `event.timeStamp`, then
     * `event.rotationRate.alpha`, `.beta`, `.gamma` (degrees per second),
     * then `screen.orientation.angle`.
     *
     * Do not convert or reorder anything. Browsers disagree about which
     * axis each rate belongs to (two orders are in use), and
     * devices about how late a camera frame is stamped, so the tracker
     * works both out itself by weighing every way of reading the gyroscope
     * against the picture, and uses it only once one of them clearly
     * explains how the picture's points have moved. Frames must be given
     * with `process_frame_at` for this to work.
     * @param {number} time_ms
     * @param {number} alpha
     * @param {number} beta
     * @param {number} gamma
     * @param {number} screen_angle
     */
    push_rotation_rate(time_ms, alpha, beta, gamma, screen_angle) {
        wasm.tracker6dofhandle_push_rotation_rate(this.__wbg_ptr, time_ms, alpha, beta, gamma, screen_angle);
    }
    /**
     * Let the tracker find how wide the camera sees by itself, from the
     * picture and the gyroscope, starting from what it was told, which may
     * be wrong by `within` (a share of the focal length: 0.05 for a guess,
     * or what `lens_doubt` said when it was found; 0 leaves it as told, and
     * so does not calling this). It is found while tracking goes on: draw
     * through `get_field_of_view` as it is after each frame. Tracking
     * restarts.
     * @param {number} within
     */
    set_finding_the_lens(within) {
        wasm.tracker6dofhandle_set_finding_the_lens(this.__wbg_ptr, within);
    }
    /**
     * How many times, since the world was put in metres, the part of the
     * map the camera was on had come away from metres and was measured
     * again (see `frame_report().metres_again`).
     * @returns {number}
     */
    metres_measured_again() {
        const ret = wasm.tracker6dofhandle_metres_measured_again(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * The same for the points whose place is known well: those seen from
     * two places far enough apart (their sight lines three degrees apart or
     * more) that their distance is not a rough guess. A point is first
     * placed at half that, to have something to steer by, and placed again
     * as the camera travels on; on recordings, points placed at under three
     * degrees lay two to four times further from the surface they belong to
     * than the rest. This is the array to measure surfaces by.
     * @returns {Float64Array}
     */
    get_settled_map_points() {
        const ret = wasm.tracker6dofhandle_get_settled_map_points(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * Create a new 6DoF tracker for frames of this size. Throws for a size
     * of nothing, as a video's is until its first frame has come.
     * @param {number} width
     * @param {number} height
     */
    constructor(width, height) {
        const ret = wasm.tracker6dofhandle_new(width, height);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0] >>> 0;
        Tracker6DoFHandleFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Reset the tracker.
     */
    reset() {
        wasm.tracker6dofhandle_reset(this.__wbg_ptr);
    }
    /**
     * What the world's units are: "assumed" (the tracker's own: the
     * typical scene point is `get_scale()` units away) or "metres" (once
     * measured with the accelerometer; `get_scale()` is then that distance
     * in metres).
     * @returns {string}
     */
    units() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tracker6dofhandle_units(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * The direction opposite to gravity in the tracker's world, `[x, y,
     * z]`, a unit vector. See `up_source` for where it comes from.
     * @returns {Float64Array}
     */
    get_up() {
        const ret = wasm.tracker6dofhandle_get_up(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * Say which way is up in the tracker's world (the first camera's
     * frame: X right, Y down, Z forward), for a page that knows and has no
     * orientation sensor to pass on. It holds until `reset()`. Returns
     * false, changing nothing, for a direction that is not one.
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @returns {boolean}
     */
    set_up(x, y, z) {
        const ret = wasm.tracker6dofhandle_set_up(this.__wbg_ptr, x, y, z);
        return ret !== 0;
    }
    /**
     * Get the current pose as JSON.
     * @returns {any}
     */
    get_pose() {
        const ret = wasm.tracker6dofhandle_get_pose(this.__wbg_ptr);
        return ret;
    }
    /**
     * What the line of sight through a point of the picture lands on, for
     * the pose last returned: `x` and `y` in pixels of the frames given to
     * `process_frame`. Returns `{ kind, surface, position, normal,
     * distance, upright, points }` or null.
     *
     * `kind` is "surface" (the line meets a surface within its outline;
     * `surface` is its id), "points" (it comes down among mapped points
     * that lie level together but are too few to be a surface yet;
     * `surface` is null) or "beyond" (it meets the plane of a surface
     * outside its outline: a floor is taken to go on, a wall for a little
     * way, anything else only by a hand's width). `position` is where it
     * lands and `normal` which way the surface faces there, both `[x, y,
     * z]` in world coordinates; `distance` is how far along the line that
     * is; `points` how many mapped points say so.
     * @param {number} x
     * @param {number} y
     * @returns {any}
     */
    hit_test(x, y) {
        const ret = wasm.tracker6dofhandle_hit_test(this.__wbg_ptr, x, y);
        return ret;
    }
    /**
     * The flat parts of the scene found in the map so far, as an array of
     * `{ id, upright, floor, centre, normal, outline, area, points,
     * thickness, changed, took_over }`.
     *
     * `upright` is false for a level surface (a floor, a table top) and
     * true for an upright one (a wall, the front of a cabinet); surfaces
     * at other tilts are not reported. `floor` marks the lowest level
     * surface that lies well below the camera. `centre` and `normal` are
     * `[x, y, z]` in world coordinates, the normal a unit vector pointing
     * to the side the surface was seen from. `outline` is the hull of the
     * surface's points as a flat array `[x1, y1, z1, x2, ...]`, in order
     * round it, and `area` what it encloses. `points` is how many mapped
     * points the surface rests on, and `thickness` how far from its plane
     * a point may lie to belong to it (three times how far its own points
     * lie from it: a measure of how flat the map has it). `changed` is the
     * number of the frame in which it last changed, and `took_over` the
     * ids of surfaces that turned out to be part of this one at the latest
     * look.
     *
     * The map is looked over five times a second or so. A surface keeps
     * its `id` for as long as it lasts, and ids are not used twice. A
     * surface shows only where the tracker has points on it and the camera
     * has travelled a little while seeing it: a bare wall is not found.
     * @returns {any}
     */
    surfaces() {
        const ret = wasm.tracker6dofhandle_surfaces(this.__wbg_ptr);
        return ret;
    }
    /**
     * Get the translation scale: the distance (world units) from the camera
     * to the typical tracked scene point. Assumed unless `units()` is
     * "metres", when it is that distance as measured, in metres.
     * @returns {number}
     */
    get_scale() {
        const ret = wasm.tracker6dofhandle_get_scale(this.__wbg_ptr);
        return ret;
    }
    /**
     * Set the translation scale: how far (world units) the scene is from
     * the camera. A single camera cannot measure absolute distance;
     * translation is reported relative to this. Default 1.5.
     *
     * Changing it while tracking rescales the world about its origin: the
     * camera's position and every map point move with it, so anything
     * placed by position has to be rescaled the same way. With the
     * accelerometer's readings given, the tracker measures the scale and
     * puts the world in metres itself: a scale set before that is a guess
     * it replaces, one set after it takes the world out of metres until
     * tracking starts afresh.
     * @param {number} scale
     */
    set_scale(scale) {
        wasm.tracker6dofhandle_set_scale(this.__wbg_ptr, scale);
    }
    /**
     * Where `get_up` comes from: "sensor" (the orientation readings given
     * to `push_orientation`, put together over the last seconds), "told"
     * (`set_up`), or "assumed" (neither yet: up is taken to be the top of
     * the first picture).
     * @returns {string}
     */
    up_source() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.tracker6dofhandle_up_source(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
}
if (Symbol.dispose) Tracker6DoFHandle.prototype[Symbol.dispose] = Tracker6DoFHandle.prototype.free;

/**
 * Detect FAST corners with custom NMS radius.
 *
 * # Arguments
 * * `rgba_data` - RGBA pixel data
 * * `width` - Image width
 * * `height` - Image height
 * * `threshold` - Intensity difference threshold
 * * `nms_radius` - Non-maximum suppression radius in pixels
 *
 * # Returns
 * A JsValue containing a JSON array of keypoints.
 * @param {Uint8Array} rgba_data
 * @param {number} width
 * @param {number} height
 * @param {number} threshold
 * @param {number} nms_radius
 * @returns {any}
 */
export function detect_features_advanced(rgba_data, width, height, threshold, nms_radius) {
    const ptr0 = passArray8ToWasm0(rgba_data, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.detect_features_advanced(ptr0, len0, width, height, threshold, nms_radius);
    return ret;
}

/**
 * Initialize the WASM module with panic hook for better error messages.
 * This function is automatically called when the WASM module is loaded.
 */
export function init() {
    wasm.init();
}

/**
 * Returns the version of the QUAR engine.
 * @returns {string}
 */
export function version() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.version();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

const EXPECTED_RESPONSE_TYPES = new Set(['basic', 'cors', 'default']);

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = module.ok && EXPECTED_RESPONSE_TYPES.has(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else {
                    throw e;
                }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }
}

function __wbg_get_imports() {
    const imports = {};
    imports.wbg = {};
    imports.wbg.__wbg_Error_52673b7de5a0ca89 = function(arg0, arg1) {
        const ret = Error(getStringFromWasm0(arg0, arg1));
        return ret;
    };
    imports.wbg.__wbg___wbindgen_throw_dd24417ed36fc46e = function(arg0, arg1) {
        throw new Error(getStringFromWasm0(arg0, arg1));
    };
    imports.wbg.__wbg_error_7534b8e9a36f1ab4 = function(arg0, arg1) {
        let deferred0_0;
        let deferred0_1;
        try {
            deferred0_0 = arg0;
            deferred0_1 = arg1;
            console.error(getStringFromWasm0(arg0, arg1));
        } finally {
            wasm.__wbindgen_free(deferred0_0, deferred0_1, 1);
        }
    };
    imports.wbg.__wbg_new_1ba21ce319a06297 = function() {
        const ret = new Object();
        return ret;
    };
    imports.wbg.__wbg_new_25f239778d6112b9 = function() {
        const ret = new Array();
        return ret;
    };
    imports.wbg.__wbg_new_8a6f238a6ece86ea = function() {
        const ret = new Error();
        return ret;
    };
    imports.wbg.__wbg_set_3f1d0b984ed272ed = function(arg0, arg1, arg2) {
        arg0[arg1] = arg2;
    };
    imports.wbg.__wbg_set_7df433eea03a5c14 = function(arg0, arg1, arg2) {
        arg0[arg1 >>> 0] = arg2;
    };
    imports.wbg.__wbg_stack_0ed75d68575b0f3c = function(arg0, arg1) {
        const ret = arg1.stack;
        const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
        getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
    };
    imports.wbg.__wbindgen_cast_2241b6af4c4b2941 = function(arg0, arg1) {
        // Cast intrinsic for `Ref(String) -> Externref`.
        const ret = getStringFromWasm0(arg0, arg1);
        return ret;
    };
    imports.wbg.__wbindgen_cast_d6cd19b81560fd6e = function(arg0) {
        // Cast intrinsic for `F64 -> Externref`.
        const ret = arg0;
        return ret;
    };
    imports.wbg.__wbindgen_init_externref_table = function() {
        const table = wasm.__wbindgen_externrefs;
        const offset = table.grow(4);
        table.set(0, undefined);
        table.set(offset + 0, undefined);
        table.set(offset + 1, null);
        table.set(offset + 2, true);
        table.set(offset + 3, false);
    };

    return imports;
}

function __wbg_finalize_init(instance, module) {
    wasm = instance.exports;
    __wbg_init.__wbindgen_wasm_module = module;
    cachedDataViewMemory0 = null;
    cachedFloat32ArrayMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;


    wasm.__wbindgen_start();
    return wasm;
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (typeof module !== 'undefined') {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (typeof module_or_path !== 'undefined') {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (typeof module_or_path === 'undefined') {
        module_or_path = new URL('quar_engine_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync };
export default __wbg_init;
