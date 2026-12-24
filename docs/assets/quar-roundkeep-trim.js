/**
 * Roundkeep: what is kept of a splat. A round column stands on the surface:
 * inside it is the thing, outside the room it was taken in. `trim` is that
 * column: `{ at: [x, z], round, from, to }`, in metres, `round` across half of it.
 */

import { OPACITY, SPLAT } from './quar-roundkeep-windows.js?v=93153c3524';

/** The colours of the two ways it is moved, on the view and on the sliders. */
export const ALONG = { x: '#ff9a8a', z: '#8ac0ff' };
/** What an opacity is before it is squeezed between 0 and 1. */
const unsqueezed = (o) => Math.log(o / (1 - o));
/** As good as nothing: the file leaves such splats out. */
const GONE = -20;

/** Whether a place lies in the column. */
export const insideOf = ({ at, round, from, to }) => (x, y, z) => Math.hypot(x - at[0], z - at[1]) <= round && y >= from && y <= to;

/**
 * The splats with those outside the column made as faint as `faint` (0 to 1),
 * or as good as gone; one much larger than the column's edge allows goes as
 * well. `{ data, kept }`: how many stay.
 */
export function trimmed({ data, n }, trim, faint) {
  const inside = insideOf(trim);
  const out = new Float32Array(data);
  let kept = 0;
  for (let i = 0; i < n; i += 1) {
    const b = i * SPLAT;
    const [x, y, z] = [data[b], data[b + 1], data[b + 2]];
    const wide = Math.exp(Math.max(data[b + 3], data[b + 4], data[b + 5]));
    if (inside(x, y, z) && Math.hypot(x - trim.at[0], z - trim.at[1]) + wide <= trim.round * 1.12) {
      kept += 1;
      continue;
    }
    const opaque = 1 / (1 + Math.exp(-data[b + OPACITY]));
    out[b + OPACITY] = faint ? unsqueezed(Math.max(1e-6, faint * opaque)) : GONE;
  }
  return { data: out, kept };
}

/** The column drawn over the view with `pen`, as `camera` (`Orbit.camera`) sees it. */
export function drawColumn(pen, camera, trim) {
  const { width } = pen.canvas;
  const { R, t, f, cx, cy } = camera;
  const spot = (point) => {
    const [x, y, z] = [0, 1, 2].map((r) => R[r * 3] * point[0] + R[r * 3 + 1] * point[1] + R[r * 3 + 2] * point[2] + t[r]);
    return z > 0.02 ? [cx + (f * x) / z, cy + (f * y) / z] : null;
  };
  const { at, round, from, to } = trim;
  const ring = (y) => Array.from({ length: 73 }, (_, i) => spot([at[0] + round * Math.cos((i * Math.PI) / 36), y, at[1] + round * Math.sin((i * Math.PI) / 36)]));
  const line = (points) => {
    let on = false;
    pen.beginPath();
    for (const point of points) {
      if (point) pen[on ? 'lineTo' : 'moveTo'](...point);
      on = Boolean(point);
    }
    pen.stroke();
  };
  const low = ring(from);
  const high = ring(to);
  pen.lineWidth = width / 320;
  pen.lineCap = 'round';
  pen.strokeStyle = 'rgba(205, 178, 245, 0.35)';
  for (let i = 0; i < 72; i += 9) line([low[i], high[i]]);
  pen.strokeStyle = 'rgba(205, 178, 245, 0.7)';
  line(high);
  pen.strokeStyle = '#cdb2f5';
  pen.lineWidth = width / 200;
  line(low);
  // Which way the two sliders move it: a line through its middle each, in the
  // slider's own colour, with its letter at the end that is more.
  pen.font = `700 ${Math.round(width / 26)}px system-ui, sans-serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  for (const [name, x, z] of [['x', 1, 0], ['z', 0, 1]]) {
    const [less, more] = [-1.35, 1.35].map((k) => spot([at[0] + k * round * x, from, at[1] + k * round * z]));
    if (!less || !more) continue;
    pen.strokeStyle = ALONG[name];
    pen.fillStyle = ALONG[name];
    pen.lineWidth = width / 320;
    line([less, more]);
    pen.fillText(name.toUpperCase(), more[0] + (more[0] - less[0]) * 0.07, more[1] + (more[1] - less[1]) * 0.07);
  }
}
