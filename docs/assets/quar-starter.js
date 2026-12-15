/**
 * The QUAR starter: a zip put together in the browser from this site's own
 * files, so that what a reader downloads is always what the tutorials run.
 * What goes in it is listed by scripts/build-site.py (quar-starter-files.js):
 * the tutorials' finished pages as a reader writes them, QUAR, Three.js and
 * A-Frame. This file fetches what is not written there, and packs it all.
 *
 * On a page with a `#starter-btn` button (and `#starter-status` beside it),
 * the button downloads quar-starter.zip.
 */

import { STARTER_FILES } from './quar-starter-files.js?v=6993bc1a61';

/** The folder the zip unpacks into. */
export const STARTER_FOLDER = 'quar-starter';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The CRC-32 a zip keeps of each file. */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** `bytes` deflated, where the browser can (CompressionStream); else null. */
async function deflate(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null; // a browser without raw deflate: the file is stored as it is
  }
}

/**
 * A zip of `entries` ({ name, bytes }), each deflated where that makes it
 * smaller, with its date and its UTF-8 name, and read and write rights for
 * its owner (and read for others) where it is unpacked.
 */
export async function zip(entries, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, bytes } of entries) {
    const path = encoder.encode(name);
    const crc = crc32(bytes);
    const packed = await deflate(bytes);
    const deflated = packed !== null && packed.length < bytes.length;
    const data = deflated ? packed : bytes;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // needs version 2.0 to unpack
    local.setUint16(6, 0x0800, true); // the name is UTF-8
    local.setUint16(8, deflated ? 8 : 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, day, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, path.length, true);
    parts.push(new Uint8Array(local.buffer), path, data);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 0x0314, true); // made on Unix, version 2.0: the rights below count
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, deflated ? 8 : 0, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, day, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, bytes.length, true);
    entry.setUint16(28, path.length, true);
    entry.setUint32(38, 0o100644 << 16 >>> 0, true); // a plain file, rw-r--r--
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), path);
    offset += 30 + path.length + data.length;
  }
  const size = central.reduce((total, part) => total + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

/** Where the starter's files came from, in words, for SOURCE.txt. */
function sourceText(date) {
  const site = new URL('../', import.meta.url).href;
  const build = new URL(import.meta.url).searchParams.get('v') || 'unknown';
  return [
    `These files were put together on ${date.toISOString().slice(0, 10)} from ${site}`,
    `(the site's build ${build}): QUAR as the tutorials there use it.`,
    '',
    'To bring them up to date, download the starter again and copy its quar/',
    'and vendor/ folders over these.',
    '',
  ].join('\n');
}

/**
 * The starter as a zip. `onProgress(done, all)` is told as the files come.
 * Throws if a file cannot be fetched.
 */
export async function makeStarter({ onProgress = () => {}, date = new Date() } = {}) {
  const encoder = new TextEncoder();
  const files = [...STARTER_FILES, { path: 'quar/SOURCE.txt', text: sourceText(date) }];
  let done = 0;
  const entries = await Promise.all(files.map(async (file) => {
    let bytes;
    if (typeof file.text === 'string') {
      bytes = encoder.encode(file.text);
    } else {
      const response = await fetch(new URL(file.url, import.meta.url));
      if (!response.ok) throw new Error(`${file.path} did not come (${response.status})`);
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    done += 1;
    onProgress(done, files.length);
    return { name: `${STARTER_FOLDER}/${file.path}`, bytes };
  }));
  return zip(entries, date);
}

function megabytes(bytes) {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** The download button, where the page has one. */
function wireButton() {
  const button = document.getElementById('starter-btn');
  const status = document.getElementById('starter-status');
  if (!button) return;
  button.disabled = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    if (status) status.textContent = 'Putting the starter together.';
    try {
      const blob = await makeStarter({
        onProgress: (done, all) => {
          if (status) status.textContent = `Putting the starter together: ${done} of ${all} files.`;
        },
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${STARTER_FOLDER}.zip`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      if (status) status.textContent = `Downloaded ${STARTER_FOLDER}.zip (${megabytes(blob.size)}). Unpack it and read README.txt.`;
    } catch (err) {
      if (status) status.textContent = `The starter could not be put together: ${err.message}. Check the connection, then try again.`;
    } finally {
      button.disabled = false;
    }
  });
}

wireButton();
