/**
 * A simulated room and camera for exercising the tracker without a real one.
 *
 * The room is a few hundred small textured tags on a floor, a back wall and
 * in between. Because the camera's path is a formula, the right answer is
 * known for every frame and the engine's estimate can be compared with it.
 *
 * No DOM access: this module runs in a worker, on the page, and under Node.
 *
 * Axes are the engine's: X right, Y down, Z forward. A camera pose is
 * (R, C): its orientation as a camera-to-world rotation (row-major 3x3) and
 * its position. A world point P is seen at R^T (P - C).
 */

export const SIM = {
  width: 480,
  height: 360,
  /** Length of one loop of the camera path, in milliseconds. */
  period: 15000,
  /** Side of one tag in the image, in pixels. */
  tagPx: 10,
  /** Cells per side of a tag's texture. */
  tagCells: 6,
  /** Grey level of the empty room. */
  background: 100,
};

/** Small seeded random generator, so every visitor sees the same room. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------ 3x3 helpers

export function multiply(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    }
  }
  return r;
}

export function transpose(a) {
  return [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
}

export function rotationX(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

export function rotationY(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

/** Rotation matrix of a quaternion given as [x, y, z, w]. */
export function quaternionToMatrix(q) {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

/** Angle in degrees between two rotations. */
export function angleBetween(a, b) {
  const m = multiply(transpose(a), b);
  const trace = m[0] + m[4] + m[8];
  return (Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * 180) / Math.PI;
}

// ------------------------------------------------------------------- room

/** The tags: `{ p: [x, y, z], cells: Float32Array }`, grey levels 40..250. */
export function makeRoom(seed = 7) {
  const random = mulberry32(seed);
  const n = SIM.tagCells;
  const tags = [];
  const add = (x, y, z) => {
    const cells = new Float32Array(n * n);
    for (let i = 0; i < cells.length; i++) {
      cells[i] = random() < 0.5 ? 40 + random() * 40 : 170 + random() * 80;
    }
    tags.push({ p: [x, y, z], cells });
  };
  // Floor, 1.2 m below the camera (Y points down).
  for (let i = 0; i < 160; i++) add((random() - 0.5) * 7, 1.2, 1.5 + random() * 6.5);
  // Back wall, 7 m away.
  for (let i = 0; i < 160; i++) add((random() - 0.5) * 9, -2.0 + random() * 3.2, 7.0);
  // Things at mixed distances in between.
  for (let i = 0; i < 220; i++) add((random() - 0.5) * 6, -1.5 + random() * 2.5, 1.5 + random() * 5);
  return tags;
}

/** The simulated camera's lens: this many degrees along the longer side of its frames. */
export const SIM_FIELD_OF_VIEW = 60;

/** Intrinsics of the simulated camera. */
export function intrinsics(width = SIM.width, height = SIM.height) {
  const f = Math.max(width, height) / 2 / Math.tan((SIM_FIELD_OF_VIEW * Math.PI) / 360);
  return { fx: f, fy: f, cx: width / 2, cy: height / 2 };
}

/**
 * Where the camera truly is at `phase` (0..2 pi) of its loop: it looks left
 * and right, nods a little, and sways sideways and forward as a person does.
 * The loop closes, so phase 0 is the pose the tracker starts from.
 */
export function truePose(phase) {
  const degrees = Math.PI / 180;
  const R = multiply(rotationY(11 * degrees * Math.sin(phase)), rotationX(4 * degrees * Math.sin(2 * phase)));
  const C = [0.25 * Math.sin(phase), -0.05 * Math.sin(2 * phase), 0.09 * (1 - Math.cos(phase))];
  return { R, C };
}

/** Project world point `p` into the image of camera (R, C). Returns [u, v, depth]. */
export function project(k, R, C, p) {
  const dx = p[0] - C[0];
  const dy = p[1] - C[1];
  const dz = p[2] - C[2];
  const x = R[0] * dx + R[3] * dy + R[6] * dz;
  const y = R[1] * dx + R[4] * dy + R[7] * dz;
  const z = R[2] * dx + R[5] * dy + R[8] * dz;
  return [(k.fx * x) / z + k.cx, (k.fy * y) / z + k.cy, z];
}

/** Tags in view of camera (R, C), farthest first: `{ u, v, z, tag }`. */
export function visibleTags(room, k, R, C, width = SIM.width, height = SIM.height) {
  const margin = SIM.tagPx;
  const seen = [];
  for (const tag of room) {
    const [u, v, z] = project(k, R, C, tag.p);
    if (z < 0.3) continue;
    if (u < -margin || v < -margin || u > width + margin || v > height + margin) continue;
    seen.push({ u, v, z, tag });
  }
  seen.sort((a, b) => b.z - a.z);
  return seen;
}

/** Median distance of the tags the camera sees from its start pose. */
export function typicalDistance(room, k) {
  const start = truePose(0);
  const depths = visibleTags(room, k, start.R, start.C).map((s) => s.z).sort((a, b) => a - b);
  return depths[depths.length >> 1];
}

/**
 * Draws the camera frames the engine is given: greyscale tags on a grey
 * background with a little sensor noise, as RGBA.
 */
export class FrameRenderer {
  constructor(room, k, width = SIM.width, height = SIM.height, seed = 99) {
    this.room = room;
    this.k = k;
    this.width = width;
    this.height = height;
    this.grey = new Float32Array(width * height);
    this.random = mulberry32(seed);
    // Noise is drawn once and replayed from a random offset each frame.
    this.noise = new Float32Array(1 << 16);
    for (let i = 0; i < this.noise.length; i++) this.noise[i] = (this.random() - 0.5) * 3;
  }

  /** Returns a new Uint8ClampedArray (RGBA) for the camera at (R, C). */
  render(R, C) {
    const { width, height, grey } = this;
    const n = SIM.tagCells;
    const size = SIM.tagPx;
    const cell = size / n;
    grey.fill(SIM.background);

    for (const { u, v, tag } of visibleTags(this.room, this.k, R, C, width, height)) {
      const left = u - size / 2;
      const top = v - size / 2;
      const x0 = Math.max(0, Math.ceil(left));
      const x1 = Math.min(width - 1, Math.floor(left + size));
      const y0 = Math.max(0, Math.ceil(top));
      const y1 = Math.min(height - 1, Math.floor(top + size));
      const t = tag.cells;
      for (let y = y0; y <= y1; y++) {
        const fy = Math.max(0, Math.min(n - 1, (y - top) / cell - 0.5));
        const iy = Math.min(n - 2, Math.floor(fy));
        const ay = fy - iy;
        for (let x = x0; x <= x1; x++) {
          const fx = Math.max(0, Math.min(n - 1, (x - left) / cell - 0.5));
          const ix = Math.min(n - 2, Math.floor(fx));
          const ax = fx - ix;
          // Bilinear sample of the tag's texture.
          grey[y * width + x] =
            (1 - ay) * ((1 - ax) * t[iy * n + ix] + ax * t[iy * n + ix + 1]) +
            ay * ((1 - ax) * t[(iy + 1) * n + ix] + ax * t[(iy + 1) * n + ix + 1]);
        }
      }
    }

    const out = new Uint8ClampedArray(width * height * 4);
    const noise = this.noise;
    let j = Math.floor(this.random() * noise.length);
    for (let i = 0, o = 0; i < grey.length; i++, o += 4) {
      const value = grey[i] + noise[j];
      j = (j + 1) & 0xffff;
      out[o] = value;
      out[o + 1] = value;
      out[o + 2] = value;
      out[o + 3] = 255;
    }
    return out;
  }
}

/**
 * The simulation the landing page runs: render a frame at a point of the
 * camera path, hand it to the tracker, report what the tracker made of it.
 *
 * `Tracker` is the engine's `Tracker6DoFHandle` class.
 */
export function createSimulation(Tracker) {
  const k = intrinsics();
  const room = makeRoom();
  const renderer = new FrameRenderer(room, k);
  const distance = typicalDistance(room, k);
  let tracker = null;

  return {
    /**
     * Advance to `phase`. With `restart`, the tracker starts afresh, taking
     * this frame as the origin. Returns `{ pose, points, ms }`; `pose` is
     * null while the tracker has nothing to report.
     */
    step(phase, restart) {
      if (restart || !tracker) {
        if (tracker) tracker.free();
        tracker = new Tracker(SIM.width, SIM.height);
        tracker.set_field_of_view(SIM_FIELD_OF_VIEW);
        // One camera cannot measure distance. Tell the engine how far away
        // the scene typically is, so that its positions come out in metres.
        tracker.set_scale(distance);
        // Show the estimate as measured. Smoothing is for steadying a real
        // camera's noise; here it would only make the cube trail the truth.
        tracker.set_smoothing(0);
      }
      const { R, C } = truePose(phase);
      const frame = renderer.render(R, C);
      const began = performance.now();
      const pose = tracker.process_frame(frame, SIM.width, SIM.height);
      const ms = performance.now() - began;
      return {
        pose: pose ? { rotation: Array.from(pose.rotation), translation: Array.from(pose.translation) } : null,
        points: tracker.tracked_points(),
        ms,
      };
    },
  };
}
