/**
 * Roundkeep: the shelf of scans, and the work in hand, kept on this device in
 * the browser's own store (IndexedDB). Nothing of it is sent anywhere.
 *
 * - `scans`: what is known of each (`{ id, name, when, splats, pictures, size,
 *   metres, bytes, picture }`), `picture` a small JPEG's bytes; `files`: each one's
 *   .spz, read only when it is wanted.
 * - `work`: the pictures of the walk being taken, put by one after another; the
 *   last whole walk; and the splat made of it as it stood last. A call, a page
 *   that is closed or graphics that go cost no second walk.
 *
 * Bytes are kept as they are, not as Blobs: some versions of Safari lost those.
 */

const NAME = 'quar-roundkeep';
const STORES = ['scans', 'files', 'work'];

function opened() {
  return new Promise((done, no) => {
    const asked = indexedDB.open(NAME, 1);
    asked.onupgradeneeded = () => {
      for (const store of STORES) asked.result.createObjectStore(store);
    };
    asked.onsuccess = () => done(asked.result);
    asked.onerror = () => no(asked.error);
    asked.onblocked = () => no(new Error('another tab holds the store'));
  });
}

/** `act` on some of the stores in one go: all of it is kept, or none. Resolves to what its request gave. */
async function within(stores, how, act) {
  const db = await opened();
  try {
    return await new Promise((done, no) => {
      const all = db.transaction(stores, how);
      const asked = act(...stores.map((name) => all.objectStore(name)));
      all.oncomplete = () => done(asked?.result);
      all.onerror = () => no(all.error);
      all.onabort = () => no(all.error ?? new Error('there is no room for it'));
    });
  } finally {
    db.close();
  }
}

/** The pictures of the walk being taken, by name. */
const WALKED = IDBKeyRange.bound('walk/', 'walk/~');
const jpeg = (bytes, name) => new File([bytes], name, { type: 'image/jpeg' });

// ------------------------------------------------------------------- the scans

/** What is known of every scan, the newest first. */
export async function scans() {
  const all = await within(['scans'], 'readonly', (store) => store.getAll());
  return all.sort((a, b) => b.when - a.when);
}

export const scanCalled = (id) => within(['scans'], 'readonly', (store) => store.get(id));

/** A scan's .spz file, as bytes. */
export async function fileOf(id) {
  const bytes = await within(['files'], 'readonly', (store) => store.get(id));
  if (!bytes) throw new Error('it is not on this device any more');
  return new Uint8Array(bytes);
}

/** Put on the shelf, or in the place of what stood there under its `id`. */
export async function keepScan(scan, file = null) {
  await within(['scans', 'files'], 'readwrite', (all, files) => {
    if (file) files.put(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), scan.id);
    return all.put(scan, scan.id);
  });
}

export const removeScan = (id) => within(['scans', 'files'], 'readwrite', (all, files) => {
  files.delete(id);
  return all.delete(id);
});

/**
 * Asks the browser not to clear them by itself. True where it says so; Safari
 * may otherwise clear a page's store after a week in which it was not used.
 */
export async function keptForGood() {
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------- the work

/** One more picture of the walk being taken, and what is known of them all. The first one takes the place of what an earlier walk left. */
export async function putBy(file, set, first) {
  const bytes = await file.arrayBuffer();
  await within(['work'], 'readwrite', (work) => {
    if (first) work.delete(WALKED);
    work.put(bytes, `walk/${file.name}`);
    return work.put({ when: Date.now(), set }, 'walk');
  });
}

/** A walk that was cut off: `{ when, set, files }`, or null. */
export async function walkLeft() {
  const walk = await within(['work'], 'readonly', (work) => work.get('walk'));
  if (!walk) return null;
  const files = await Promise.all(walk.set.cameras.frames.map(async ({ file_path: name }) => {
    const bytes = await within(['work'], 'readonly', (work) => work.get(`walk/${name}`));
    return bytes ? jpeg(bytes, name) : null;
  }));
  return files.every(Boolean) ? { ...walk, files } : null;
}

/** The pictures of a whole walk, until those of another are kept: a splat made of the ones before goes with them. */
export async function keepWalk({ files, set }) {
  const pictures = await Promise.all(files.map(async (file) => ({ name: file.name, bytes: await file.arrayBuffer() })));
  await within(['work'], 'readwrite', (work) => {
    work.delete('splat');
    work.delete(WALKED);
    work.delete('walk');
    return work.put({ when: Date.now(), pictures, set }, 'pictures');
  });
}

/** `{ when, set, files }`, or null. */
export async function lastWalk() {
  const kept = await within(['work'], 'readonly', (work) => work.get('pictures'));
  if (!kept) return null;
  const { when, set, pictures } = kept;
  return { when, set, files: pictures.map(({ name, bytes }) => jpeg(bytes, name)) };
}

/** The splat as it stands: `{ iter, state, recon, steps, trim, scan }`, `scan` the id of the one it was put on the shelf as. */
export const keepWork = (splat) => within(['work'], 'readwrite', (work) => work.put({ when: Date.now(), ...splat }, 'splat'));
export const lastWork = () => within(['work'], 'readonly', (work) => work.get('splat'));

/** Nothing in hand any more: the pictures and the splat made of them are let go of. */
export const clearWork = () => within(['work'], 'readwrite', (work) => work.clear());
