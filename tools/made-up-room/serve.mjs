/**
 * The room, served to a page beside the site: everything under `/__room/`.
 * Its code from here, Three.js from the site's own copy, the CC0 textures and
 * models and the baked light from work/ (or $ROOM_WORK), which is not in git.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO } from '../../tests/site/video/lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOM = process.env.ROOM_WORK || path.join(HERE, 'work');
const VENDOR = path.join(REPO, 'docs', 'assets', 'vendor');
const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.gltf': 'model/gltf+json', '.jpg': 'image/jpeg', '.bin': 'application/octet-stream' };

export async function serveRoom(context) {
  await context.route('**/__room/**', async (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__room\//, ''));
    if (name === '' || name === 'index.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>room</title><style>body{margin:0;background:#000}canvas{display:block;width:100vw;height:100vh}</style><canvas id="c"></canvas>' });
    if (name === 'three.js') return route.fulfill({ contentType: TYPES['.js'], body: fs.readFileSync(path.join(VENDOR, 'three.module.min.js')) });
    if (name === 'GLTFLoader.js') return route.fulfill({ contentType: TYPES['.js'], body: fs.readFileSync(path.join(VENDOR, 'GLTFLoader.min.js'), 'utf8').replace('from"three"', 'from"/__room/three.js"') });
    const file = name === 'room.js' ? path.join(HERE, name) : path.join(ROOM, path.normalize(name).replace(/^(\.\.\/)+/, ''));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: `not here: ${name}` });
    return route.fulfill({ contentType: TYPES[path.extname(file)] ?? 'application/octet-stream', body: fs.readFileSync(file) });
  });
}
