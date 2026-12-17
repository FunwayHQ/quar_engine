/**
 * The site tests' simulated cameras, for filming: `cameraShowing` (a QR code
 * or a picture on a desk, or a picture round a bottle), `cameraInAPark` (the
 * park's panorama as a phone's back camera sees it), `cameraShowingAHand`
 * (the generic WebXR hands, drawn) and `cameraShowingAFace` (MediaPipe's
 * mean face, drawn).
 *
 * They are not exported by tests/site/site.spec.mjs, which registers tests
 * when imported, so their source is read from it here, with the constants
 * they use, and made into a module of their own: the video's shots stay in
 * step with what the tests check, and the spec is never edited.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SPEC = path.join(repo, 'tests', 'site', 'site.spec.mjs');

/** A top-level declaration of the spec, by name: from its first line to the line that closes it. */
function declaration(lines, name) {
  const start = lines.findIndex((line) => new RegExp(`^(async function|function|const) ${name}\\b`).test(line));
  if (start < 0) throw new Error(`${name} is not in ${SPEC}`);
  // A one-line constant.
  if (/;\s*$/.test(lines[start]) && !/[{(]\s*$/.test(lines[start])) return lines[start];
  for (let end = start + 1; end < lines.length; end += 1) {
    if (/^(\}|\}\)\(\);|\};)\s*$/.test(lines[end])) return lines.slice(start, end + 1).join('\n');
  }
  throw new Error(`${name} does not end in ${SPEC}`);
}

const NAMES = ['MEAN_FACE', 'GENERIC_HANDS', 'PARK', 'cameraShowingAFace', 'cameraShowingAHand', 'cameraShowing', 'cameraInAPark'];

const lines = fs.readFileSync(SPEC, 'utf8').split('\n');
const source = [
  "import fs from 'node:fs';",
  "import path from 'node:path';",
  `const repo = ${JSON.stringify(repo)};`,
  ...NAMES.map((name) => declaration(lines, name)),
  `export { ${NAMES.join(', ')} };`,
].join('\n\n');

const fakes = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

export const { cameraShowingAFace, cameraShowingAHand, cameraShowing, cameraInAPark, GENERIC_HANDS, MEAN_FACE } = fakes;

/**
 * A label round a bottle, as a phone held upright sees it: the tests'
 * `cameraShowing` with { round } (each column of the frame shows the line
 * down the bottle seen there, worked out as the tests work it out), on a
 * frame 720 by 1280 instead of 1280 by 720, with the same lens (70 degrees
 * along the longer side). Where the tests draw the label on a plain card with
 * three blocks beside it, this draws a green glass bottle under it, standing
 * on an oak desk before a wall; the whole view sways as the tests' picture
 * does.
 */
export async function cameraShowingABottle(page, picture, { round, still = false, slow = 1 }) {
  await page.addInitScript(({ picture, round, still, slow }) => {
    const W = 720;
    const H = 1280;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const image = new Image();
    image.src = picture;
    let columns = null;
    const columnsRound = () => {
      const focal = 640 / Math.tan((35 * Math.PI) / 180);
      const { radius, width: printed, distance } = round;
      const arc = printed / radius;
      const height = (printed * image.naturalHeight) / image.naturalWidth;
      const seenAt = (a) => (focal * radius * Math.sin(a)) / (distance - radius * Math.cos(a));
      const edge = Math.acos(radius / distance);
      const out = [];
      for (let x = Math.ceil(seenAt(-edge)); x <= Math.floor(seenAt(edge)); x += 1) {
        let [low, high] = [-edge, edge];
        for (let k = 0; k < 40; k += 1) {
          const middle = (low + high) / 2;
          if (seenAt(middle) < x) low = middle;
          else high = middle;
        }
        const a = (low + high) / 2;
        const near = distance - radius * Math.cos(a);
        const step = (focal * radius * (distance * Math.cos(a) - radius)) / (near * near);
        out.push({
          x,
          tall: (focal * height) / near,
          label: Math.abs(a) <= arc / 2,
          u: (a / arc + 0.5) * image.naturalWidth,
          du: Math.max(0.5, image.naturalWidth / arc / step),
        });
      }
      return out;
    };
    // A room's wall, and the oak desk the bottle stands on, drawn once: the
    // tests' camera shows the bottle on a plain card with three blocks on it.
    const room = document.createElement('canvas');
    room.width = W + 200;
    room.height = H + 200;
    let backdropFor = null;
    const backdrop = (bottomY) => {
      if (backdropFor === bottomY) return;
      backdropFor = bottomY;
      const r = room.getContext('2d');
      const edge = 100 + H / 2 + bottomY - 26;
      const wall = r.createLinearGradient(0, 0, 0, edge);
      wall.addColorStop(0, '#cfc6ba');
      wall.addColorStop(1, '#bdb2a4');
      r.fillStyle = wall;
      r.fillRect(0, 0, room.width, edge);
      let seed = 11;
      const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      // A frame on the wall behind, out of focus, and the wall's own texture.
      r.fillStyle = 'rgba(120, 104, 92, 0.35)';
      r.fillRect(70, 150, 210, 270);
      r.fillStyle = 'rgba(214, 205, 192, 0.9)';
      r.fillRect(88, 168, 174, 234);
      r.fillStyle = 'rgba(126, 150, 170, 0.55)';
      r.fillRect(104, 184, 142, 202);
      for (let i = 0; i < 9000; i += 1) {
        r.fillStyle = random() < 0.5 ? `rgba(255,255,255,${0.05 + random() * 0.08})` : `rgba(90,76,62,${0.05 + random() * 0.08})`;
        r.fillRect(random() * room.width, random() * edge, 2, 2);
      }
      const desk = r.createLinearGradient(0, edge, 0, room.height);
      desk.addColorStop(0, '#8a5f3b');
      desk.addColorStop(1, '#b48455');
      r.fillStyle = desk;
      r.fillRect(0, edge, room.width, room.height - edge);
      for (let i = 0; i < 140; i += 1) {
        const y = edge + (room.height - edge) * random() ** 1.6;
        r.strokeStyle = random() < 0.7 ? `rgba(80,48,24,${0.1 + random() * 0.2})` : `rgba(220,176,124,${0.1 + random() * 0.15})`;
        r.lineWidth = 0.6 + random() * 2.2;
        r.beginPath();
        r.moveTo(0, y);
        for (let x = 0; x <= room.width; x += 30) r.lineTo(x, y + 3 * Math.sin(x * 0.01 + i));
        r.stroke();
      }
      for (let i = 0; i < 9000; i += 1) {
        r.fillStyle = random() < 0.5 ? `rgba(236,200,150,${0.1 + random() * 0.2})` : `rgba(60,34,16,${0.1 + random() * 0.25})`;
        r.fillRect(random() * room.width, edge + random() * (room.height - edge), 2, 2);
      }
      r.fillStyle = 'rgba(40, 24, 12, 0.45)';
      r.fillRect(0, edge, room.width, 3);
    };
    const draw = (time) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const sway = still ? 0 : 1;
      const dx = sway * 12 * Math.sin(time / (700 * slow));
      const dy = sway * 6 * Math.cos(time / (900 * slow));
      if (!(image.complete && image.naturalWidth)) {
        ctx.fillStyle = '#c9c2b6';
        ctx.fillRect(0, 0, W, H);
        requestAnimationFrame(draw);
        return;
      }
      columns ??= columnsRound();
      const tallest = Math.max(...columns.map((c) => c.tall));
      const left = columns[0].x;
      const right = columns[columns.length - 1].x + 1;
      const bottomY = tallest / 2 + 150;
      backdrop(bottomY);
      ctx.drawImage(room, -100 + dx, -100 + dy);
      ctx.translate(W / 2 + dx, H / 2 + dy);
      if (!window.hideTarget) {
        // Its shadow on the desk.
        const shadow = ctx.createRadialGradient(0, bottomY, 4, 0, bottomY, (right - left) * 0.75);
        shadow.addColorStop(0, 'rgba(30, 16, 6, 0.55)');
        shadow.addColorStop(1, 'rgba(30, 16, 6, 0)');
        ctx.fillStyle = shadow;
        ctx.beginPath();
        ctx.ellipse(0, bottomY, (right - left) * 0.75, 22, 0, 0, Math.PI * 2);
        ctx.fill();
        // The bottle: green glass, round shoulders, a neck and a gold cap.
        const glass = ctx.createLinearGradient(left, 0, right, 0);
        glass.addColorStop(0, '#0d1f14');
        glass.addColorStop(0.28, '#2c5a3b');
        glass.addColorStop(0.5, '#244c32');
        glass.addColorStop(1, '#0b1a11');
        ctx.fillStyle = glass;
        const top = -tallest / 2 - 40;
        const neck = (right - left) * 0.17;
        ctx.beginPath();
        ctx.moveTo(left, bottomY - 8);
        ctx.lineTo(left, top);
        ctx.bezierCurveTo(left, top - 90, -neck, top - 70, -neck, top - 140);
        ctx.lineTo(-neck, top - 250);
        ctx.lineTo(neck, top - 250);
        ctx.lineTo(neck, top - 140);
        ctx.bezierCurveTo(neck, top - 70, right, top - 90, right, top);
        ctx.lineTo(right, bottomY - 8);
        ctx.quadraticCurveTo(right, bottomY, right - 10, bottomY);
        ctx.lineTo(left + 10, bottomY);
        ctx.quadraticCurveTo(left, bottomY, left, bottomY - 8);
        ctx.fill();
        // Light from the window on its glass.
        const shine = ctx.createLinearGradient(left + (right - left) * 0.18, 0, left + (right - left) * 0.3, 0);
        shine.addColorStop(0, 'rgba(255,255,255,0)');
        shine.addColorStop(0.5, 'rgba(235,255,240,0.38)');
        shine.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = shine;
        ctx.fillRect(left + (right - left) * 0.18, top - 60, (right - left) * 0.12, bottomY - top + 40);
        ctx.fillRect(-neck * 0.7, top - 245, neck * 0.5, 110);
        const cap = ctx.createLinearGradient(-neck - 6, 0, neck + 6, 0);
        cap.addColorStop(0, '#7a5a1c');
        cap.addColorStop(0.35, '#e8c76a');
        cap.addColorStop(1, '#6e5016');
        ctx.fillStyle = cap;
        ctx.fillRect(-neck - 6, top - 306, 2 * neck + 12, 60);
        // The label, each column as the camera sees the line down the bottle there.
        for (const { x, tall, label, u, du } of columns) {
          if (label) ctx.drawImage(image, u - du / 2, 0, du, image.naturalHeight, x, -tall / 2, 1, tall);
        }
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    const stream = canvas.captureStream(30);
    navigator.mediaDevices.getUserMedia = async () => stream;
  }, { picture, round, still, slow });
}

/**
 * A phone held over a desk, its camera looking down at a slant at something
 * printed that lies there (a QR code, a photograph), gliding a little from
 * side to side as a hand does. Drawn as a camera of known lens sees it: the
 * desk is a plane, and each row of the frame shows one line across it, at the
 * distance that row's line of sight meets it (the camera neither turns nor
 * rolls, so rows stay rows). The tests' own fake camera shows a picture flat
 * to the camera, and a tower standing up from it would be seen end on.
 *
 * picture: the address of what lies on the desk; printed: its width in metres
 * as drawn (the code's quiet zone included); height: the camera above the
 * desk (m); pitch: how far it looks down (degrees); sway: the glide, [across,
 * along] in metres, over `period` seconds. The frame is 720 by 1280 unless
 * `frame` says otherwise, 70 degrees along its longer side, as the tests'
 * cameras are.
 */
export async function cameraOverADesk(page, { picture, printed, height = 0.24, pitch = 58, sway = [0.05, 0.02], period = 7, card = 0.012, frame = [720, 1280] }) {
  await page.addInitScript(({ picture, printed, height, pitch, sway, period, card, frame }) => {
    const [W, H] = frame;
    const focal = H / 2 / Math.tan((35 * Math.PI) / 180);
    const theta = (pitch * Math.PI) / 180;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // The desk: 1.6 m square about what lies on it, 1500 px a metre, oak.
    const DESK = 1.6;
    const PPM = 1500;
    const desk = document.createElement('canvas');
    desk.width = desk.height = Math.round(DESK * PPM);
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const d = desk.getContext('2d');
    const at = (metres) => (metres + DESK / 2) * PPM;
    d.fillStyle = '#a97b52';
    d.fillRect(0, 0, desk.width, desk.height);
    // Its grain, running across the view, and the speckle of wood.
    for (let i = 0; i < 520; i += 1) {
      const y0 = random() * desk.height;
      const amplitude = 3 + random() * 14;
      const frequency = 0.0015 + random() * 0.004;
      const phase = random() * 6.28;
      d.beginPath();
      for (let x = 0; x <= desk.width; x += 24) {
        const y = y0 + amplitude * Math.sin(x * frequency + phase) + 4 * Math.sin(x * 0.013 + phase * 3);
        if (x === 0) d.moveTo(x, y);
        else d.lineTo(x, y);
      }
      const dark = random() < 0.7;
      d.strokeStyle = dark ? `rgba(84, 50, 26, ${0.08 + random() * 0.22})` : `rgba(214, 170, 120, ${0.08 + random() * 0.18})`;
      d.lineWidth = 0.8 + random() * 3.5;
      d.stroke();
    }
    for (let i = 0; i < 60000; i += 1) {
      const light = random() < 0.5;
      d.fillStyle = light ? `rgba(236, 200, 150, ${0.1 + random() * 0.25})` : `rgba(60, 34, 16, ${0.1 + random() * 0.3})`;
      const size = 1 + random() * 2.6;
      d.fillRect(random() * desk.width, random() * desk.height, size, size);
    }
    // A few things on it, flat: a sticky note, a pencil, a coin, a ring left by a cup.
    const thing = (x, y, turn, draw) => {
      d.save();
      d.translate(at(x), at(y));
      d.rotate(turn);
      d.shadowColor = 'rgba(40, 22, 8, 0.35)';
      d.shadowBlur = 0.006 * PPM;
      d.shadowOffsetY = 0.002 * PPM;
      draw();
      d.restore();
    };
    thing(-0.2, -0.17, 0.2, () => {
      d.fillStyle = '#f3d75e';
      d.fillRect(-0.038 * PPM, -0.038 * PPM, 0.076 * PPM, 0.076 * PPM);
    });
    thing(0.19, 0.03, -0.5, () => {
      d.fillStyle = '#e9b329';
      d.fillRect(-0.085 * PPM, -0.0036 * PPM, 0.15 * PPM, 0.0072 * PPM);
      d.fillStyle = '#e6c9a0';
      d.beginPath();
      d.moveTo(0.065 * PPM, -0.0036 * PPM);
      d.lineTo(0.085 * PPM, 0);
      d.lineTo(0.065 * PPM, 0.0036 * PPM);
      d.fill();
      d.fillStyle = '#d98a9a';
      d.fillRect(-0.095 * PPM, -0.0036 * PPM, 0.01 * PPM, 0.0072 * PPM);
    });
    thing(-0.15, 0.12, 0, () => {
      const g = d.createRadialGradient(-6, -6, 2, 0, 0, 0.0115 * PPM);
      g.addColorStop(0, '#f1e3b8');
      g.addColorStop(1, '#b8954f');
      d.fillStyle = g;
      d.beginPath();
      d.arc(0, 0, 0.0115 * PPM, 0, Math.PI * 2);
      d.fill();
    });
    d.strokeStyle = 'rgba(92, 52, 24, 0.3)';
    d.lineWidth = 0.004 * PPM;
    d.beginPath();
    d.arc(at(0.24), at(-0.2), 0.04 * PPM, 0.3, 5.6);
    d.stroke();

    // What is printed lies on a sheet of paper, drawn sharp from its own picture.
    const image = new Image();
    image.src = picture;
    let printedHigh = null;
    let sheet = null;
    image.onload = () => {
      const aspect = image.naturalHeight / image.naturalWidth;
      const tall = printed * aspect;
      sheet = { x0: -printed / 2 - card, x1: printed / 2 + card, z0: -tall / 2 - card, z1: tall / 2 + card };
      d.save();
      d.shadowColor = 'rgba(40, 22, 8, 0.4)';
      d.shadowBlur = 0.008 * PPM;
      d.shadowOffsetY = 0.003 * PPM;
      d.fillStyle = '#f7f5f0';
      d.fillRect(at(sheet.x0), at(sheet.z0), (sheet.x1 - sheet.x0) * PPM, (sheet.z1 - sheet.z0) * PPM);
      d.restore();
      // At 6000 px a metre, so that it is sharp as near as the camera comes.
      const scale = 6000;
      printedHigh = document.createElement('canvas');
      printedHigh.width = Math.round((sheet.x1 - sheet.x0) * scale);
      printedHigh.height = Math.round((sheet.z1 - sheet.z0) * scale);
      const p = printedHigh.getContext('2d');
      p.fillStyle = '#f7f5f0';
      p.fillRect(0, 0, printedHigh.width, printedHigh.height);
      p.imageSmoothingQuality = 'high';
      p.drawImage(image, card * scale, card * scale, printed * scale, tall * scale);
    };

    const draw = (time) => {
      const s = (time / 1000) * ((2 * Math.PI) / period);
      const cx = sway[0] * Math.sin(s);
      const cz = height / Math.tan(theta) + sway[1] * Math.sin(2 * s + 0.6);
      ctx.fillStyle = '#6f5a49';
      ctx.fillRect(0, 0, W, H);
      for (let y = 0; y < H; y += 1) {
        const dy = y + 0.5 - H / 2;
        const rayY = -Math.cos(theta) * dy - Math.sin(theta) * focal;
        if (rayY >= -1e-6) continue;
        const t = height / -rayY;
        const z = cz + t * (Math.sin(theta) * dy - Math.cos(theta) * focal);
        const below = height / (Math.cos(theta) * (dy + 0.5) + Math.sin(theta) * focal);
        const zNext = cz + below * (Math.sin(theta) * (dy + 0.5) - Math.cos(theta) * focal);
        const rowDepth = Math.max(Math.abs(zNext - z) * 2, 0.2 / PPM);
        const xLeft = cx - t * (W / 2);
        const xRight = cx + t * (W / 2);
        // The desk.
        const v = at(z) - (rowDepth * PPM) / 2;
        if (v >= 0 && v < desk.height - 1) {
          const u0 = Math.max(0, at(xLeft));
          const u1 = Math.min(desk.width, at(xRight));
          if (u1 > u0) {
            const sx0 = W / 2 + (u0 / PPM - DESK / 2 - cx) / t;
            const sx1 = W / 2 + (u1 / PPM - DESK / 2 - cx) / t;
            ctx.drawImage(desk, u0, v, u1 - u0, Math.max(0.5, rowDepth * PPM), sx0, y, sx1 - sx0, 1);
          }
        }
        // What is printed, from its own sharper picture.
        if (printedHigh && !window.hideTarget && z >= sheet.z0 && z < sheet.z1) {
          const scale = printedHigh.width / (sheet.x1 - sheet.x0);
          const x0 = Math.max(sheet.x0, xLeft);
          const x1 = Math.min(sheet.x1, xRight);
          if (x1 > x0) {
            const sv = (z - sheet.z0) * scale;
            ctx.drawImage(printedHigh, (x0 - sheet.x0) * scale, Math.max(0, sv - (rowDepth * scale) / 2), (x1 - x0) * scale, Math.max(0.5, rowDepth * scale),
              W / 2 + (x0 - cx) / t, y, (x1 - x0) / t, 1);
          }
        }
      }
      // Light falls off a little towards the far edge, as on a real desk.
      const shade = ctx.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, 'rgba(30, 18, 10, 0.28)');
      shade.addColorStop(0.45, 'rgba(30, 18, 10, 0)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, W, H);
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    window.deskCam = { width: W, height: H, focal, pitch, heightAboveDesk: height };
    const stream = canvas.captureStream(30);
    navigator.mediaDevices.getUserMedia = async () => stream;
  }, { picture, printed, height, pitch, sway, period, card, frame });
}
