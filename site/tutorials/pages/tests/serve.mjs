// A small web server for the tests: the folder given, on the port
// given, as any server of static files would serve it.
//   node serve.mjs .. 8123
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// [types]
// What each kind of file is. WebAssembly must say so, or the browser
// will not compile it as it downloads.
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.spz': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
};
// [/types]

const root = path.resolve(process.argv[2] ?? '..');
const port = Number(process.argv[3] ?? 8123);

createServer(async (request, response) => {
  const address = new URL(request.url, 'http://localhost');
  let name = decodeURIComponent(address.pathname);
  if (name.endsWith('/')) name += 'index.html';
  const file = path.join(root, name);
  try {
    if (!file.startsWith(root + path.sep)) throw new Error('outside');
    const data = await readFile(file);
    const type = TYPES[path.extname(file)]
      ?? 'application/octet-stream';
    response.writeHead(200, { 'content-type': type });
    response.end(data);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain' });
    response.end('Not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving ${root} at http://127.0.0.1:${port}/`);
});
