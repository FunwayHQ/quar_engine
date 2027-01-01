/**
 * The part of the panorama that can be seen from the room's window, as
 * work/view.webp.
 *
 *   node tools/made-up-room/view.mjs
 */
import fs from 'node:fs';
import { launch, SITE } from '../../tests/site/video/lib.mjs';
import path from 'node:path';
import { ROOM, serveRoom } from './serve.mjs';
const b = await launch(), c = await b.newContext(); await serveRoom(c); const p = await c.newPage(); p.on('pageerror', (e) => console.log(e.message));
await p.goto(`${SITE}/__room/index.html`);
const data = await p.evaluate(async () => {
  const image = new Image(); image.src = '/__room/assets/view.jpg'; await image.decode();
  // The sphere stands turned by -3.2 about the vertical; the middle of the window's side is -X. Three's sphere: u = phi / 2 pi, x = -cos phi, z = sin phi.
  const turn = 3.2, at = (azimuth) => { const x = -Math.cos(azimuth), z = -Math.sin(azimuth); const lx = Math.cos(turn) * x + Math.sin(turn) * z, lz = -Math.sin(turn) * x + Math.cos(turn) * z; return ((Math.atan2(lz, -lx) / (2 * Math.PI)) % 1 + 1) % 1; };
  const u0 = at(-Math.PI / 2), u1 = at(Math.PI / 2), w = 2560, h = Math.round(w * 75 / 180), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.filter = 'blur(0.6px)';
  const W = image.width, H = image.height, top = H * (90 - 50) / 180, high = H * 75 / 180; const ahead = ((at(0.01) - at(0) + 1.5) % 1) - 0.5;
  // u runs one way with the azimuth: find which, and draw in two pieces where it passes the seam.
  const from = ahead > 0 ? u0 : u1; for (const off of [0, -1]) g.drawImage(image, 0, top, W, high, ((off - from) * 2 * w) , 0, 2 * w, h); for (const off of [1]) g.drawImage(image, 0, top, W, high, ((off - from) * 2 * w), 0, 2 * w, h);
  return { url: cv.toDataURL('image/webp', 0.72).split(',')[1], u0, u1, ahead, w, h };
});
fs.writeFileSync(path.join(ROOM, 'view.webp'), Buffer.from(data.url, 'base64')); console.log(data.u0, data.u1, 'u per azimuth', data.ahead, data.w, data.h, (data.url.length * 0.75 / 1024) | 0, 'K'); await b.close(); process.exit(0);
