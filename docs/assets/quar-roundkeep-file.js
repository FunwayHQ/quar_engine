/**
 * Roundkeep: the files a scan is saved as. An .spz is what is kept and what most
 * is made for (Niantic's format, about 15 bytes a splat); a .ply is what older
 * tools read, five to seven times as large, and is written from the .spz.
 *
 * `spzFrom` hands the trainer's .ply to Spark, which writes the .spz.
 */

/** An .spz of a .ply's bytes, with the first of the spherical harmonics, as trained. */
export async function spzFrom(ply) {
  const { transcodeSpz } = await import('@sparkjsdev/spark');
  const { fileBytes } = await transcodeSpz({ inputs: [{ fileBytes: ply, pathOrUrl: 'scan.ply' }], maxSh: 1, version: 2 });
  return new Uint8Array(fileBytes);
}

const SPZ_MAGIC = 0x5053474e;
/** Coefficients of the spherical harmonics beyond the first, by their degree. */
const BANDS = [0, 3, 8, 15];

/** The .ply of an .spz (version 2, as `spzFrom` writes them): the usual fields of a Gaussian splat, in the same axes. */
export async function plyFrom(spz) {
  const stream = new Blob([spz]).stream().pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const head = new DataView(bytes.buffer);
  if (head.getUint32(0, true) !== SPZ_MAGIC || head.getUint32(4, true) !== 2) throw new Error('this .spz is of another version');
  const n = head.getUint32(8, true);
  const each = BANDS[head.getUint8(12)];
  const whole = 1 << head.getUint8(13);
  // Field after field: all the places, all the opacities, and so on.
  let next = 16;
  const field = (size) => {
    const part = bytes.subarray(next, next + n * size);
    next += n * size;
    return part;
  };
  const [places, opacities, colours, sizes, turns, light] = [9, 1, 3, 3, 3, 3 * each].map(field);
  const names = [
    'x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2',
    ...Array.from({ length: 3 * each }, (_, i) => `f_rest_${i}`),
    'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3',
  ];
  const text = `ply\nformat binary_little_endian 1.0\nelement vertex ${n}\n${names.map((name) => `property float ${name}\n`).join('')}end_header\n`;
  const out = new Float32Array(n * names.length);
  for (let i = 0, o = 0; i < n; i += 1) {
    for (let k = 0; k < 3; k += 1) {
      const b = i * 9 + k * 3;
      // Twenty-four bits, the highest of them the sign.
      out[o + k] = (((places[b] | (places[b + 1] << 8) | (places[b + 2] << 16)) << 8) >> 8) / whole;
      out[o + 6 + k] = (colours[i * 3 + k] / 255 - 0.5) / 0.15;
    }
    o += 9;
    // One coefficient after another for red, then green, then blue.
    for (let c = 0; c < 3; c += 1) for (let k = 0; k < each; k += 1) out[o++] = (light[i * 3 * each + k * 3 + c] - 128) / 128;
    const opaque = Math.min(0.9999, Math.max(0.0001, opacities[i] / 255));
    out[o++] = Math.log(opaque / (1 - opaque));
    for (let k = 0; k < 3; k += 1) out[o++] = sizes[i * 3 + k] / 16 - 10;
    const [x, y, z] = [0, 1, 2].map((k) => turns[i * 3 + k] / 127.5 - 1);
    out[o++] = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
    out[o++] = x;
    out[o++] = y;
    out[o++] = z;
  }
  return new Blob([text, out], { type: 'application/octet-stream' });
}

/** A file's name from a scan's: letters without their marks, digits and dashes. */
export function fileName(name, kind) {
  const plain = name.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${plain || 'scan'}.${kind}`;
}

/** Handed to the browser to be saved. */
export function save(blob, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
