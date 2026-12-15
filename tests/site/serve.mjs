// A static file server for the tests: node serve.mjs <folder> <port>
// (Plain Node, so that the tests need nothing but Node and a browser.)
// The tests of the QUAR skill's starter pages serve a folder of their own
// with `serveFolder`.
//
// From the command line it serves the folder as a commit would carry it:
// files git ignores are not served. GitHub Pages publishes docs/ as
// committed, and MediaPipe's WebAssembly, left out by a `*.wasm` rule on
// 2026-12-15, was missing from the live site while every test passed on the
// copy in the working folder.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/**
 * The files under `root` that git ignores: a commit leaves them out, so the
 * published site has no such files. Null where `root` is not in a git
 * checkout (or git is not installed).
 */
export function ignoredByGit(root) {
  try {
    const listed = execFileSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', '.'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return new Set(listed.split('\0').filter(Boolean).map((name) => path.join(root, name)));
  } catch {
    return null;
  }
}

/**
 * Serve `folder` on `port` (0: any port that is free); resolves to the server
 * once it listens. With `asCommitted`, files that git ignores are not served.
 */
export function serveFolder(folder, port, { asCommitted = false } = {}) {
  const root = path.resolve(folder);
  const ignored = asCommitted ? ignoredByGit(root) : null;
  for (const file of ignored ?? []) {
    console.error(`Not served: ${path.relative(root, file)} is in the folder, but git ignores it, so a commit leaves it out.`);
  }
  const server = createServer(async (request, response) => {
    try {
      let pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      const file = path.join(root, pathname);
      if (file !== root && !file.startsWith(root + path.sep)) throw new Error('outside the served folder');
      if (ignored?.has(file)) throw new Error('ignored by git');
      const data = await readFile(file);
      response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
      response.end(data);
    } catch (err) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  serveFolder(process.argv[2], Number(process.argv[3]), { asCommitted: true });
}
