/**
 * The tutorials' zips, put together in the browser from this site's own
 * files, so that what a reader downloads is always what the tutorials run:
 * the QUAR starter (QUAR, Three.js, A-Frame and most finished pages); faces
 * and hands (their two pages, the face and hands modules, MediaPipe and its
 * models, Three.js); the sky (its page, QUAR, the sky module, MediaPipe and
 * the sky model, Three.js); shoes (their page, QUAR, the shoes module,
 * Google's Objectron, Three.js); the splat (its page, QUAR, World Labs' Spark,
 * the splat, Three.js); the React project and the game's (their sources,
 * and QUAR's npm package as a folder); and QUAR's skill for AI assistants (its folder, to
 * upload to the Claude app or ChatGPT). What goes in each is listed by
 * scripts/build-site.py (quar-starter-files.js), the finished pages as a
 * reader writes them. This file fetches what is not written there, and
 * packs it all.
 *
 * On a page with a `#starter-btn` button (and `#starter-status` beside it),
 * the button downloads quar-starter.zip; `#faces-and-hands-btn` (and
 * `#faces-and-hands-status`), quar-faces-and-hands.zip; `#sky-btn` (and
 * `#sky-status`), quar-sky.zip; `#shoes-btn` (and `#shoes-status`),
 * quar-shoes.zip; `#splat-btn` (and `#splat-status`),
 * quar-splat.zip; `#react-btn` (and `#react-status`), quar-sticky-notes.zip,
 * the React tutorial's Vite project with QUAR's npm package as a folder;
 * `#game-btn` (and `#game-status`), quar-table-game.zip, the game
 * tutorial's, laid out the same way; `#skill-btn` (and `#skill-status`), ar-pages.zip, the skill.
 */

/**
 * The zips, by name: the folder each unpacks into, what it holds, and its
 * own SOURCE and README files (`files` names its list in
 * quar-starter-files.js, which holds every finished page as text and is only
 * fetched once a zip is asked for). They are laid out alike, and a file two of
 * them hold is the same file, so any can be unpacked over another; these
 * two files are named apart for that. The React project is a folder of its
 * own.
 */
export const DOWNLOADS = {
  starter: {
    folder: 'quar-starter',
    files: 'STARTER_FILES',
    source: 'quar/SOURCE.txt',
    readme: 'README.txt',
    what: 'QUAR as the tutorials there use it',
    again: 'download the starter again and copy its quar/\nand vendor/ folders over these.',
  },
  'faces-and-hands': {
    folder: 'quar-faces-and-hands',
    files: 'FACES_AND_HANDS_FILES',
    source: 'quar/SOURCE-faces-and-hands.txt',
    readme: 'README-faces-and-hands.txt',
    what: "QUAR's faces and hands as the tutorials there\nuse them, with MediaPipe and its models",
    again: 'download the zip again and copy its quar/,\nvendor/ and models/ folders over these.',
  },
  sky: {
    folder: 'quar-sky',
    files: 'SKY_FILES',
    source: 'quar/SOURCE-sky.txt',
    readme: 'README-sky.txt',
    what: "QUAR's sky as the tutorial there uses it, with\nQUAR's AR session and engine, MediaPipe and the\nsky model",
    again: 'download the zip again and copy its quar/,\nvendor/ and models/ folders over these.',
  },
  shoes: {
    folder: 'quar-shoes',
    files: 'SHOES_FILES',
    source: 'quar/SOURCE-shoes.txt',
    readme: 'README-shoes.txt',
    what: "QUAR's shoes as the tutorial there uses them, with\nQUAR's AR session and engine and Google's Objectron",
    again: 'download the zip again and copy its quar/ and\nvendor/ folders over these.',
  },
  splat: {
    folder: 'quar-splat',
    files: 'SPLAT_FILES',
    source: 'quar/SOURCE-splat.txt',
    readme: 'README-splat.txt',
    what: "QUAR's AR session and engine as the tutorial on\nsplats uses them, with World Labs' Spark and the\ntutorial's splat",
    again: 'download the zip again and copy its quar/ and\nvendor/ folders over these.',
  },
  // A Vite project of its own, not laid out as the others.
  react: {
    folder: 'quar-sticky-notes',
    files: 'REACT_FILES',
    source: 'SOURCE.txt',
    readme: 'README.md',
    what: "the React tutorial's project, with QUAR's npm\npackage (quar-engine) as a folder, quar-engine/",
    again: 'download the zip again, copy its quar-engine/\nfolder over this one and run npm install; or,\nonce QUAR is on npm, install it from there.',
  },
  // The game tutorial's Vite project, laid out as the React one.
  game: {
    folder: 'quar-table-game',
    files: 'GAME_FILES',
    source: 'SOURCE.txt',
    readme: 'README.md',
    what: "the game tutorial's project, with QUAR's npm\npackage (quar-engine) as a folder, quar-engine/",
    again: 'download the zip again, copy its quar-engine/\nfolder over this one and run npm install; or,\nonce QUAR is on npm, install it from there.',
  },
  // A skill, uploaded whole (its folder at the zip's root): the person
  // does not unpack it.
  skill: {
    folder: 'ar-pages',
    files: 'SKILL_FILES',
    source: 'SOURCE.txt',
    readme: 'SKILL.md',
    what: "QUAR's skill for AI assistants, ar-pages, as the\nplugin in QUAR's repository has it",
    again: 'download it again from the tutorial "Build AR\npages with Claude" and upload it in its place.',
    done: 'Upload it as it is, without unpacking it: in the Claude app, Customize, then Skills.',
  },
};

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

/** Where a zip's files came from, in words, for its SOURCE file. */
function sourceText(download, date) {
  const site = new URL('../', import.meta.url).href;
  const build = new URL(import.meta.url).searchParams.get('v') || 'unknown';
  return [
    `These files were put together on ${date.toISOString().slice(0, 10)} from ${site}`,
    `(the site's build ${build}): ${download.what}.`,
    '',
    `To bring them up to date, ${download.again}`,
    '',
  ].join('\n');
}

/**
 * A zip (`name`: 'starter' unless given, 'faces-and-hands', 'sky',
 * 'splat', 'react', 'game' or 'skill').
 * `onProgress(done, all)` is told as the files come. Throws if a file
 * cannot be fetched.
 */
export async function makeStarter({ name = 'starter', onProgress = () => {}, date = new Date() } = {}) {
  const download = DOWNLOADS[name];
  const lists = await import('./quar-starter-files.js?v=fd5d345ab8');
  const encoder = new TextEncoder();
  const files = [...lists[download.files], { path: download.source, text: sourceText(download, date) }];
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
    return { name: `${download.folder}/${file.path}`, bytes };
  }));
  return zip(entries, date);
}

function megabytes(bytes) {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** The button that downloads zip `name`, where the page has one (`#<name>-btn`, and `#<name>-status` beside it). */
function wireButton(name) {
  const { folder, readme, done } = DOWNLOADS[name];
  const button = document.getElementById(`${name}-btn`);
  const status = document.getElementById(`${name}-status`);
  if (!button) return;
  button.disabled = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    if (status) status.textContent = `Putting ${folder}.zip together.`;
    try {
      const blob = await makeStarter({
        name,
        onProgress: (done, all) => {
          if (status) status.textContent = `Putting ${folder}.zip together: ${done} of ${all} files.`;
        },
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${folder}.zip`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      if (status) status.textContent = `Downloaded ${folder}.zip (${megabytes(blob.size)}). ${done ?? `Unpack it and read ${readme}.`}`;
    } catch (err) {
      if (status) status.textContent = `${folder}.zip could not be put together: ${err.message}. Check the connection, then try again.`;
    } finally {
      button.disabled = false;
    }
  });
}

for (const name of Object.keys(DOWNLOADS)) wireButton(name);
