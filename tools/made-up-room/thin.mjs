/**
 * What pack.mjs gathered, thinned, sorted by material and written as the one
 * file that docs/assets/quar-made-up-room.js reads: 'ROOM', the length of its
 * list as 32 bits, the list (JSON), and what the list points into. A corner is
 * 20 bytes: place (quarter millimetres), normal, place in the picture, and its
 * light, or its place in the flat's light map. Light is written as
 * log2(1 + 8 L) / log2(513). Needs meshoptimizer (README.md).
 *
 *   node tools/made-up-room/thin.mjs [out.bin]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { MeshoptSimplifier as S } from 'meshoptimizer';
import { ROOM } from './serve.mjs';

await S.ready; S.useExperimentalFeatures = true;
const out = process.argv[2] || fileURLToPath(new URL('../../docs/assets/models/made_up_room-1.bin', import.meta.url)), got = JSON.parse(fs.readFileSync(path.join(ROOM, 'got.json'), 'utf8'));
const un = (T, s) => { const b = Buffer.from(s, 'base64'); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const CODE = (L) => Math.log2(1 + 8 * Math.max(0, L)) / Math.log2(1 + 8 * 64), ERROR = Number(process.env.ERROR ?? 0.0012), METRES = 1 / 4000, LIGHT = Number(process.env.LIGHT ?? 0.6);
const batches = new Map(); let before = 0, after = 0, tris = 0; const by = {};
for (const m of got.meshes) {
  const P = un(Float32Array, m.position), N = un(Float32Array, m.normal), U = un(Float32Array, m.uv), L = m.light ? un(Float32Array, m.light) : null, U1 = m.uv1 ? un(Float32Array, m.uv1) : null; let I = un(Uint32Array, m.index);
  const n = P.length / 3; before += n;
  if (n > 40 && !m.plane) {
    const textured = m.look.picture >= 0, a = new Float32Array(n * 8);
    for (let i = 0; i < n; i += 1) { for (let k = 0; k < 3; k += 1) { a[8 * i + k] = N[3 * i + k]; a[8 * i + 5 + k] = L ? CODE(L[3 * i + k]) : 0; } a[8 * i + 3] = textured ? U[2 * i] : 0; a[8 * i + 4] = textured ? U[2 * i + 1] : 0; }
    const soil = /dirt|ground/.test(m.name), leaves = /leaves|plant$/.test(m.name);
    const [list] = S.simplifyWithAttributes(I, P, 3, a, 8, [0.01, 0.01, 0.01, 0.1, 0.1, LIGHT, LIGHT, LIGHT].map((w) => w * (leaves || soil ? 0.3 : 1)), null, 0, leaves ? ERROR * 3 : soil ? ERROR * 8 : ERROR, ['ErrorAbsolute']);
    I = list;
  }
  const used = new Map(); for (const i of I) if (!used.has(i)) used.set(i, used.size);
  after += used.size; tris += I.length / 3; by[m.name || 'made here'] = (by[m.name || 'made here'] ?? 0) + used.size;
  const key = JSON.stringify([m.look, m.plane]); if (!batches.has(key)) batches.set(key, []);
  const pieces = batches.get(key); let one = pieces.at(-1);
  if (!one || one.v.length + used.size > 16000) pieces.push(one = { look: m.look, plane: m.plane, v: [], i: [] });
  const from = one.v.length; for (const i of used.keys()) one.v.push([P[3 * i], P[3 * i + 1], P[3 * i + 2], N[3 * i], N[3 * i + 1], N[3 * i + 2], U[2 * i], U[2 * i + 1], ...(U1 ? [U1[2 * i], U1[2 * i + 1], 0] : L ? [CODE(L[3 * i]), CODE(L[3 * i + 1]), CODE(L[3 * i + 2])] : [1, 1, 1])]);
  if (used.size > 16000) throw new Error(`${m.name}: ${used.size} corners in one piece`);
  for (const i of I) one.i.push(from + used.get(i));
}
const parts = [], head = { metres: METRES, pictures: [], planes: {}, shine: null, batches: [] }; let at = 0;
const put = (b) => { const r = [at, b.length]; parts.push(b); at += b.length; const pad = (4 - at % 4) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; } return r; };
for (const one of [...batches.values()].flat()) {
  const n = one.v.length, b = Buffer.alloc(n * 20), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const v of one.v) for (const k of [0, 1]) { lo[k] = Math.min(lo[k], v[6 + k]); hi[k] = Math.max(hi[k], v[6 + k]); } const span = [0, 1].map((k) => Math.max(1e-6, hi[k] - lo[k]));
  one.v.forEach((v, i) => { const o = i * 20; for (const k of [0, 1, 2]) { b.writeInt16LE(Math.round(v[k] / METRES), o + 2 * k); b.writeInt8(Math.round(127 * Math.max(-1, Math.min(1, v[3 + k]))), o + 8 + k); } for (const k of [0, 1]) b.writeUInt16LE(Math.round(65535 * (v[6 + k] - lo[k]) / span[k]), o + 12 + 2 * k); if (one.plane) { b.writeUInt16LE(Math.round(65535 * v[8]), o + 16); b.writeUInt16LE(Math.round(65535 * v[9]), o + 18); } else for (const k of [0, 1, 2]) b.writeUInt8(Math.round(255 * Math.max(0, Math.min(1, v[8 + k]))), o + 16 + k); });
  head.batches.push({ ...one.look, plane: one.plane, n, count: one.i.length, uv: [...lo, ...span].map((v) => +v.toFixed(6)), corners: put(b), order: put(Buffer.from(Uint16Array.from(one.i).buffer)) });
}
const shapes = at;
for (const q of got.pictures) head.pictures.push({ boost: +q.boost.toFixed(4), wrap: q.wrap, at: put(Buffer.from(q.data, 'base64')) });
for (const [name, q] of Object.entries(got.planes)) head.planes[name] = put(Buffer.from(q.data, 'base64'));
head.shine = { size: got.shine.size, faces: got.shine.faces.map((f) => put(Buffer.from(f, 'base64'))) };
head.view = put(fs.readFileSync(path.join(ROOM, 'view.webp')));
const json = Buffer.from(JSON.stringify(head)), long = Buffer.alloc(8); long.write('ROOM'); long.writeUInt32LE(json.length, 4); const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]); long.writeUInt32LE(padded.length, 4);
const file = Buffer.concat([long, padded, ...parts]); fs.writeFileSync(out, file);
console.log(`corners ${before} -> ${after}, triangles ${tris}, batches ${head.batches.length}; shapes ${(shapes / 1e6).toFixed(2)} MB, whole ${(file.length / 1e6).toFixed(2)} MB, gzipped ${(zlib.gzipSync(file).length / 1e6).toFixed(2)} MB`);
console.log(Object.entries(by).sort((a, z) => z[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${v}`).join(', '));
