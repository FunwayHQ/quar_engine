/**
 * Lacelight's shoes on people's feet, for its video: drawn over photographs
 * (`worn.js`), not filmed by a phone, and said so in the cut's corner.
 *
 *   node tests/site/video/shots-feet.mjs [shot ...] [--stills] [--now]
 *
 * The photographs are from Unsplash's early days, CC0, as Wikimedia Commons
 * keeps them (https://commons.wikimedia.org/wiki/File:<name>_(Unsplash).jpg;
 * the one of the purple paving without "_(Unsplash)"). They are not in the
 * repository: put each one, at its full size, in
 * $QUAR_VIDEO_OUT/feet/<name>.jpg. The floors the shoes walk and stand on are
 * Poly Haven's asphalt_02 and herringbone_parquet, CC0 too: their 4k pictures
 * in $QUAR_VIDEO_OUT/floors, as <name>-diff.jpg, -nor.jpg (nor_gl) and -rough.jpg.
 */
import fs from 'node:fs';
import path from 'node:path';
import { HERE, OUT, SHOTS, SITE, FPS, PHONE, checkDisk, encoder, launch, phonePage, waitForQuiet } from './lib.mjs';

const [WIDE, HIGH] = [1080, 1920];
/** A photograph's points, read off a piece of it that began at `x, y` and was made `scale` times smaller. */
const from = (x, y, scale) => (points) => points.map((p) => [...p.slice(0, -2), x + p.at(-2) * scale, y + p.at(-1) * scale]);

const asphalt = from(1800, 1900, 1.5), other = from(-271, 1900, 1.9066), line = from(1500, 1300, 2.3), wall = from(1500, 1000, 2.3), paving = from(1100, 700, 2.7), street = from(1300, 900, 1.3);

/**
 * The photographs. `fov` how much of the world its height shows, degrees.
 * `ground`: how high the camera stood, how far down it looked and how it was
 * tilted, all about; without it the feet hang in the air. For each shoe `at`
 * about where it is (on the ground x, z, the way it points and how far its
 * heel is lifted; in the air x, y, z and three turns), and `points` of it:
 * where on the shoe in metres, and where in the photograph.
 */
export const PHOTOS = {
  /** White sneakers under a painted 31. */
  asphalt: {
    photo: 'White_sneakers_on_asphalt', fov: 28.9, ground: [1.5, 82, 0], light: 0.85,
    shoes: {
      left: { size: [1.16, 1.05, 1.06], at: [-0.1, -0.1, 180], points: asphalt([[0, 0.03, 0.15, 238, 78], [0.052, 0.02, 0.05, 80, 370], [-0.05, 0.02, 0.06, 381, 300], [-0.03, 0.03, -0.1, 348, 800]]) },
      right: { size: [1.16, 1.05, 1.06], at: [0.1, -0.1, 180], points: other([[0, 0.03, 0.15, 1830, 57], [0.05, 0.02, 0.06, 1713, 225], [-0.052, 0.02, 0.05, 1948, 240], [0.03, 0.03, -0.1, 1740, 610]]) },
    },
    legs: [
      asphalt([[-900, 1100], [-600, 966], [-200, 900], [0, 838], [70, 790], [118, 748], [140, 718], [165, 690], [200, 668], [250, 656], [295, 663], [322, 688], [333, 730], [340, 800], [350, 850], [420, 905], [480, 966], [480, 1100]]),
      other([[1762, 850], [1764, 700], [1771, 650], [1762, 590], [1775, 562], [1800, 543], [1850, 530], [1890, 540], [1912, 562], [1925, 580], [1990, 640], [2060, 700], [2200, 712], [2400, 850]]),
    ],
    mends: [[2392, 2687, 100, 150, 240, 0], [3012, 2605, 60, 130, -190, 0], [3447, 2701, 120, 120, 280, 0], [3456, 2481, 60, 80, 220, 0]],
    labels: [[2160, 2827, 92, 62, 0, -534, -8], [3271, 2825, 88, 62, -53, -533, 8]],
  },
  /** The same feet on either side of a yellow line. */
  line: {
    photo: 'Nadine_Shaabana_2017', fov: 29, ground: [1.5, 82, 0], light: 0.85,
    shoes: {
      left: { size: 1.05, at: [-0.2, -0.1, 180], points: line([[0, 0.03, 0.15, 160, 87], [0.052, 0.02, 0.05, 60, 300], [-0.05, 0.02, 0.06, 263, 240], [-0.03, 0.03, -0.1, 253, 580]]) },
      right: { size: 1.05, at: [0.2, -0.1, 180], points: line([[0, 0.03, 0.15, 805, 73], [0.05, 0.02, 0.06, 700, 220], [-0.052, 0.02, 0.05, 905, 220], [0.03, 0.03, -0.1, 730, 600]]) },
    },
    legs: [
      line([[-420, 1100], [-404, 937], [-314, 743], [0, 622], [60, 585], [108, 540], [125, 510], [150, 494], [185, 487], [225, 494], [243, 525], [250, 585], [262, 625], [330, 685], [400, 760], [440, 830], [480, 890], [480, 1100]]),
      line([[640, 1100], [645, 937], [690, 820], [725, 680], [735, 610], [736, 565], [750, 525], [775, 497], [812, 488], [850, 498], [872, 525], [905, 560], [960, 610], [1010, 660], [1180, 800], [1331, 937], [1331, 1100]]),
    ],
    mends: [[2178, 2105, 110, 230, 46, 460], [3100, 2082, 110, 170, -115, 506], [3581, 2220, 110, 120, 240, 0], [2100, 2285, 75, 65, 150, 120], [2095, 2160, 60, 70, 150, 180]],
  },
  /** One sneaker from its side, a sunlit wall behind it. */
  wall: {
    photo: 'Simple_Sneakers', fov: 19.4, ground: [0.45, 11, 0], loose: [0.2, 5, 1], light: 0.8, sunAt: [0.5, 0.9, 0.5],
    shoes: {
      left: { at: [0, -1.55, -90], points: wall([[0, 0.03, 0.15, 72, 725], [0, 0.0, 0.1, 200, 792], [0, 0.03, -0.147, 876, 735], [0.02, 0.0, -0.11, 800, 782]]) },
      right: { at: [0, -1.68, -90], points: wall([[0, 0.03, 0.15, 84, 636]]) },
    },
    legs: [wall([[490, -600], [488, 60], [500, 180], [522, 258], [508, 268], [489, 415], [505, 442], [512, 475], [560, 497], [640, 517], [720, 528], [800, 530], [868, 521], [889, 500], [894, 430], [900, 330], [895, 315], [905, 200], [914, 0], [914, -600]])],
    mends: [[2362, 2070, 200, 160, -500, 0], [1760, 2440, 170, 130, -260, 0], [3000, 2790, 420, 60, 0, 130], [2260, 2230, 170, 110, -560, -20], [2500, 2010, 130, 110, -640, 0], [1880, 2370, 130, 80, -300, -30], [1690, 2590, 110, 130, -190, 0]],
  },
  /** Joggers on purple paving, one heel lifted. */
  paving: {
    photo: 'Sneakers_and_sweatpants_on_purple_background', fov: 20, ground: [0.6, 22, 0], light: 0.9, sunAt: [0.7, 1, 0.1],
    shoes: {
      left: { size: [1.12, 1.2, 1.06], at: [0.05, -1.4, -60], points: paving([[0, 0.03, 0.15, 352, 592], [0.03, 0, 0.1, 440, 650], [0, 0.03, -0.147, 906, 545], [0.03, 0, -0.11, 870, 597]]) },
      right: { size: [1.12, 1.2, 1.06], at: [-0.12, -1.6, -60, 12], points: paving([[0, 0.03, 0.15, 76, 460], [0.03, 0, 0.1, 150, 508], [0, 0.03, -0.147, 663, 235], [0.03, 0, -0.1, 590, 330]]) },
    },
    legs: [
      paving([[283, -400], [283, 5], [316, 40], [328, 110], [352, 151], [440, 149], [520, 121], [573, 92], [560, 50], [545, 0], [545, -400]]),
      paving([[690, -400], [690, 0], [668, 60], [656, 130], [668, 200], [662, 262], [700, 285], [780, 318], [860, 322], [878, 300], [880, 240], [935, 220], [960, 130], [980, 0], [980, -400]]),
    ],
    mends: [[2855, 1537, 280, 210, -1215, -675], [1950, 1090, 140, 170, -365, -216]],
  },
  /** Feet hung out high over a street. */
  street: {
    photo: 'Feet_dangling_from_a_building', fov: 52, light: 0.85,
    shoes: {
      left: { at: [-0.1, -0.23, -0.9, 180, -90, 0], points: street([[0, 0.03, 0.15, 225, 488], [-0.05, 0.02, 0.06, 342, 640], [0.05, 0.02, 0.05, 140, 640], [0, 0.03, -0.147, 255, 1110], [-0.032, 0, -0.1, 345, 960]]) },
      right: { at: [0.1, 0, -0.9, 180, -90, 0], points: street([[0, 0.03, 0.15, 838, 76], [0.05, 0.02, 0.06, 655, 270], [-0.05, 0.02, 0.06, 890, 210], [0, 0.03, -0.147, 590, 716], [0.03, 0, -0.1, 522, 590]]) },
    },
    legs: [
      street([[-1000, 1300], [-1000, 800], [-300, 700], [0, 706], [100, 708], [170, 722], [225, 752], [262, 800], [280, 860], [275, 930], [240, 1000], [190, 1055], [115, 1078], [125, 1140], [130, 1300]]),
      street([[605, 560], [618, 510], [645, 465], [665, 440], [700, 420], [760, 414], [830, 430], [900, 480], [1000, 515], [1300, 560], [1800, 800], [1800, 1300], [815, 1300], [820, 980], [760, 880], [690, 740], [645, 705], [610, 640]]),
    ],
    mends: [],
  },
};

/**
 * The shots over the photographs. `views`: the picture's piece at the start
 * and at the end, in its pixels (x, y, how wide). `wears`: from when on which
 * pair, in which of its colours; null for the shoes that were there. `wipes`:
 * a line of light that changes one for the other: when, how long, and from
 * where to where in the photograph, down or across it.
 */
const OVER = {
  'lace-swap': { on: 'asphalt', seconds: 4.4, views: [[1600, -384, 2100], [1650, -230, 1990]], wears: [[0, null], [2, 'runner', 0]], wipes: [{ at: 1.86, lasts: 0.42, down: [1960, 3380] }] },
  'lace-colours': { on: 'paving', seconds: 2.4, views: [[1500, 0, 1690], [1530, 90, 1600]], wears: [[0, 'hightop', 0], [0.5, 'hightop', 3], [1, 'hightop', 1], [1.5, 'hightop', 2]] },
  'lace-boots': { on: 'wall', seconds: 2.4, views: [[1590, 0, 2001], [1640, 260, 1850]], wears: [[0, null], [0.5, 'boots', 0]], wipes: [{ at: 0.42, lasts: 0.3, across: [1600, 3600] }] },
  'lace-rockets': { on: 'street', seconds: 4.4, views: [[1230, 0, 1440], [1330, 260, 1240]], wears: [[0, 'rocket', 0], [2, 'rocket', 3]], lit: 0.12, shakes: 2.2 },
  // A beat each.
  'lace-cut-1': { on: 'line', seconds: 0.7, views: [[1290, 860, 1420], [1310, 900, 1380]], wears: [[0, 'runner', 3]] },
  'lace-cut-2': { on: 'wall', seconds: 0.7, views: [[1620, 200, 1880], [1640, 260, 1840]], wears: [[0, 'hightop', 3]] },
  'lace-cut-3': { on: 'paving', seconds: 0.7, views: [[1530, 90, 1600], [1550, 130, 1560]], wears: [[0, 'boots', 3]] },
  'lace-cut-4': { on: 'street', seconds: 0.7, views: [[1330, 300, 1240], [1350, 340, 1200]], wears: [[0, 'rocket', 1]] },
  'lace-back': { on: 'asphalt', seconds: 2.4, views: [[1640, -260, 2010], [1600, -384, 2100]], wears: [[0, 'runner', 1], [0.5, null]], wipes: [{ at: 0.5, lasts: 0.42, down: [3380, 1960] }] },
};

/** The shots on a floor of our own: nobody in the shoes, which walk; and the pair on its stand. */
const FLOOR = {
  'lace-walk': { walk: true, seconds: 4.4, wears: [[0, 'runner', 0], [1, 'hightop', 0], [2, 'boots', 1], [3, 'rocket', 0]] },
  'lace-stand': { stand: true, seconds: 4.4, wears: [[0, 'runner', 0], [1, 'hightop', 3], [2, 'boots', 3], [3, 'rocket', 1]] },
};

async function stage(browser) {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') console.log(`  said: ${message.text()}`); });
  const types = { js: 'text/javascript', jpg: 'image/jpeg', html: 'text/html', png: 'image/png' };
  await page.route('**/__feet/**', (route) => {
    const name = new URL(route.request().url()).pathname.split('/__feet/')[1];
    const kind = name.split('.').pop();
    const body = kind === 'html'
      ? '<!doctype html><link rel="stylesheet" href="/assets/quar.css"><script type="importmap">{"imports":{"three":"/assets/vendor/three.module.min.js"}}</script><canvas id="view"></canvas>'
      : fs.readFileSync(kind === 'js' ? path.join(HERE, name) : path.join(OUT, name));
    return route.fulfill({ contentType: types[kind], body });
  });
  await page.goto(`${SITE}/__feet/page.html`);
  await page.evaluate(async ([wide, high]) => {
    const THREE = await import('three');
    const { prepareRenderer } = await import('/assets/quar-room.js');
    const { Feet, gait, floorOf } = await import('/__feet/worn.js');
    const { StepMarks } = await import('/assets/quar-lacelight-steps.js');
    const { ShoeStand } = await import('/assets/quar-lacelight-stand.js');
    const kinds = ['runner', 'hightop', 'boots', 'rocket'];
    const drawings = Object.fromEntries(await Promise.all(kinds.map(async (kind) => [kind, await import(`/assets/quar-lacelight-${kind}.js`)])));
    await document.fonts.load('600 40px "Atkinson Hyperlegible Next"', 'QUAR');
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setSize(wide, high, false);
    const worn = new Map();
    const shoeOf = (kind, side) => {
      const key = `${kind} ${side}`;
      if (!worn.has(key)) worn.set(key, drawings[kind].draw(THREE, { side }));
      return worn.get(key);
    };
    const pictures = new Map();
    Object.assign(window, { THREE, renderer, drawings, shoeOf });
    window.open = async (one) => {
      const image = new Image();
      image.src = `/__feet/feet/${one.photo}.jpg`;
      await image.decode();
      const scene = new THREE.Scene();
      prepareRenderer(THREE, renderer, scene)();
      scene.environmentIntensity *= one.light ?? 1;
      const feet = new Feet(THREE, renderer, scene, one, image);
      const sun = new THREE.DirectionalLight(one.sunColour ?? 0xfff4e6, one.sun ?? 2);
      sun.castShadow = true;
      sun.shadow.mapSize.set(4096, 4096);
      Object.assign(sun.shadow, { normalBias: 0.0009, radius: one.soft ?? 5 });
      Object.assign(sun.shadow.camera, { left: -0.6, right: 0.6, top: 0.6, bottom: -0.6, near: 0.05, far: 4 });
      const middle = feet.feet.left.position.clone().add(feet.feet.right.visible ? feet.feet.right.position : feet.feet.left.position).multiplyScalar(0.5);
      sun.position.fromArray(one.sunAt ?? [0.4, 1.1, 0.25]).add(middle);
      sun.target.position.copy(middle);
      scene.add(sun, sun.target);
      if (one.ground) {
        const shade = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: one.shade ?? 0.4 }));
        shade.position.copy(middle).setY(0);
        shade.receiveShadow = true;
        scene.add(shade);
      }
      feet.wear = (kind, way = 0) => {
        for (const side of ['left', 'right']) {
          const shoe = shoeOf(kind, side);
          feet.feet[side].clear();
          // (A shoe's own origin is under its heel; a foot's here under its middle.)
          shoe.root.position.set(0, one.ground ? shoe.hover ?? 0 : 0, -0.1475);
          feet.feet[side].add(shoe.root);
          shoe.wear?.(drawings[kind].WAYS[way]);
        }
      };
      pictures.set(one.photo, feet);
      return feet.fitted;
    };
    window.look = async (one, { kind, way = 0, view, size = [540, 960], grid = null }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: size[0], height: size[1] });
      const g = canvas.getContext('2d');
      const feet = pictures.get(one.photo);
      if (kind) feet.wear(kind, way);
      for (const side of ['left', 'right']) if (kind) shoeOf(kind, side).tick(0.4, 1);
      renderer.setSize(size[0], size[1], false);
      renderer.shadowMap.needsUpdate = true;
      feet.draw(g, view, { shoes: Boolean(kind) });
      if (grid) { g.strokeStyle = 'rgba(255,255,255,.5)'; for (let k = 1; k < 10; k += 1) { g.beginPath(); g.moveTo((k * size[0]) / 10, 0); g.lineTo((k * size[0]) / 10, size[1]); g.moveTo(0, (k * size[1]) / 10); g.lineTo(size[0], (k * size[1]) / 10); g.stroke(); } }
      return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
    };

    // ------------------------------------------------------------ in motion
    const out = Object.assign(document.createElement('canvas'), { width: wide, height: high });
    const g = out.getContext('2d');
    const under = Object.assign(document.createElement('canvas'), { width: wide, height: high });
    const u = under.getContext('2d');
    const mix = (a, b, t) => a + (b - a) * t;
    const wornAt = (wears, t) => wears.filter(([from]) => t >= from - 1e-6).at(-1);
    const lightOf = (kind, way) => { const look = drawings[kind].WAYS[way]; return [look.accent ?? look.glow ?? look.metal, look.hot ?? '#ffffff']; };
    let seed = 7;
    Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

    window.over = async (one, photo) => {
      renderer.setSize(wide, high, false);
      await window.open(photo);
      const feet = pictures.get(photo.photo);
      let shown = null;
      return (t) => {
        const s = t / one.seconds, e = s * s * (3 - 2 * s) * 0.5 + s * 0.5;
        const view = one.views[0].map((v, k) => mix(v, one.views[1][k], e));
        const shake = (one.shakes ?? 0) * (view[2] / wide);
        view[0] += shake * (Math.sin(t * 71) + Math.sin(t * 43 + 1)) * 0.5;
        view[1] += shake * (Math.sin(t * 59 + 2) + Math.sin(t * 37)) * 0.5;
        /** The photograph with what is on the feet at a time, mirrored above its top edge where the view goes higher. */
        const show = (into, [, kind, way]) => {
          if (kind) {
            const key = `${kind} ${way}`;
            if (key !== shown) { feet.wear(kind, way); shown = key; }
            const power = one.lit === undefined ? 1 : Math.min(1, 0.05 + t / one.lit);
            for (const side of ['left', 'right']) shoeOf(kind, side).tick(t, power);
            renderer.shadowMap.needsUpdate = true;
          }
          feet.draw(into, view, { shoes: Boolean(kind) });
          const above = (-view[1] * wide) / view[2];
          if (above <= 0) return;
          into.save();
          into.setTransform(1, 0, 0, -1, 0, 2 * above);
          into.drawImage(into.canvas, 0, above, wide, above, 0, above, wide, above);
          into.restore();
        };
        const wipe = (one.wipes ?? []).find((w) => t >= w.at && t < w.at + w.lasts);
        const next = (w) => one.wears.find(([from]) => from >= w.at) ?? one.wears.at(-1);
        const done = (one.wipes ?? []).filter((w) => t >= w.at + w.lasts).at(-1);
        if (!wipe) { show(g, done ? next(done) : wornAt(one.wears, t)); return out; }
        // What was on them, and what will be as far as the light has come.
        show(g, wornAt(one.wears, wipe.at - 0.001));
        show(u, next(wipe));
        const p = (t - wipe.at) / wipe.lasts, ease = p * p * (3 - 2 * p);
        const scale = wide / view[2], tall = Boolean(wipe.down), [a, b] = wipe.down ?? wipe.across;
        const at = (mix(a, b, ease) - (tall ? view[1] : view[0])) * scale;
        const [from, to] = b > a ? [0, at] : [at, tall ? high : wide];
        if (to > from) { if (tall) g.drawImage(under, 0, from, wide, to - from, 0, from, wide, to - from); else g.drawImage(under, from, 0, to - from, high, from, 0, to - from, high); }
        g.save();
        g.globalCompositeOperation = 'lighter';
        const strength = Math.sin(Math.PI * Math.min(1, p * 1.02)) ** 0.4;
        for (const [reach, colour, alpha] of [[150, '150, 80, 255', 0.5], [34, '205, 160, 255', 0.7], [5, '255, 255, 255', 1]]) {
          const band = tall ? g.createLinearGradient(0, at - reach, 0, at + reach * 0.35) : g.createLinearGradient(at - reach, 0, at + reach * 0.35, 0);
          band.addColorStop(0, `rgba(${colour}, 0)`);
          band.addColorStop(0.74, `rgba(${colour}, ${alpha * strength})`);
          band.addColorStop(1, `rgba(${colour}, 0)`);
          g.fillStyle = band;
          if (tall) g.fillRect(0, at - reach, wide, reach * 1.35); else g.fillRect(at - reach, 0, reach * 1.35, high);
        }
        g.restore();
        return out;
      };
    };

    window.onFloor = async (one) => {
      renderer.setSize(wide, high, false);
      const scene = new THREE.Scene();
      prepareRenderer(THREE, renderer, scene)();
      const camera = new THREE.PerspectiveCamera(30, wide / high, 0.05, 40);
      const sun = new THREE.DirectionalLight(0xffffff, 1);
      sun.castShadow = true;
      sun.shadow.mapSize.set(4096, 4096);
      Object.assign(sun.shadow, { normalBias: 0.0009, radius: 6 });
      Object.assign(sun.shadow.camera, { left: -0.9, right: 0.9, top: 0.9, bottom: -0.9, near: 0.05, far: 6 });
      scene.add(sun, sun.target);
      let after;
      if (one.walk) {
        // At dusk, on dark asphalt, so that the light of the prints is seen.
        scene.background = new THREE.Color(0x07060d);
        scene.fog = new THREE.Fog(0x07060d, 2, 5);
        scene.environmentIntensity *= 0.42;
        scene.add(await floorOf(THREE, renderer, 'asphalt_02', { across: 1.6, shine: 0.62, tint: 0x9a94a8, bumps: 1.3 }));
        sun.color.set(0xd9d4ff);
        sun.intensity = 1.7;
        const back = new THREE.DirectionalLight(0x8a5cff, 0.8);
        scene.add(back, back.target);
        const marks = new StepMarks(THREE);
        scene.add(marks.root);
        const feet = { left: new THREE.Group(), right: new THREE.Group() };
        scene.add(feet.left, feet.right);
        let shown = null, landed = -1;
        after = (t) => {
          const [, kind, way] = wornAt(one.wears, t + 0.12);
          const key = `${kind} ${way}`;
          if (key !== shown) {
            for (const side of ['left', 'right']) { const shoe = shoeOf(kind, side); feet[side].clear(); shoe.root.position.set(0, shoe.hover ?? 0, -0.1475); shoe.wear?.(drawings[kind].WAYS[way]); feet[side].add(shoe.root); }
            shown = key;
          }
          const walked = (t / 0.5) * 0.62;
          for (const side of ['left', 'right']) {
            const { y, z, up } = gait(side, t);
            const x = side === 'left' ? 0.072 : -0.072;
            feet[side].position.set(x, y, z);
            feet[side].rotation.set(-up, side === 'left' ? 0.07 : -0.07, 0, 'YXZ');
            shoeOf(kind, side).tick(t, 1);
          }
          // Each beat a foot comes down.
          for (let n = landed + 1; n * 0.5 <= t + 1e-6; n += 1) {
            landed = n;
            const side = n % 2 ? 'right' : 'left';
            const [, k, w] = wornAt(one.wears, n * 0.5 + 0.02);
            const [glow, hot] = lightOf(k, w);
            marks.land({ position: new THREE.Vector3(side === 'left' ? 0.072 : -0.072, 0, n * 0.62), toe: new THREE.Vector3(side === 'left' ? 0.07 : -0.07, 0, 1), side, kind: k, glow, hot, hard: 0.9 }, n * 0.5);
          }
          marks.update(t, high);
          const s = t / one.seconds;
          const round = mix(0.12, -0.12, s), off = mix(1.62, 1.52, s), tall = mix(0.98, 1.16, s);
          camera.position.set(Math.sin(round) * off, tall, walked - 0.3 + Math.cos(round) * off);
          camera.lookAt(0, 0, walked - 0.62);
          sun.position.set(0.7, 1.9, walked + 0.9);
          sun.target.position.set(0, 0, walked);
          back.position.set(-1, 0.7, walked - 1.6);
          back.target.position.set(0, 0, walked);
        };
        // The steps before the first picture, for a trail behind.
        for (let n = -4; n < 0; n += 1) {
          const side = n % 2 ? 'right' : 'left', [glow, hot] = lightOf('runner', 0);
          marks.land({ position: new THREE.Vector3(side === 'left' ? 0.072 : -0.072, 0, n * 0.62), toe: new THREE.Vector3(side === 'left' ? 0.07 : -0.07, 0, 1), side, kind: 'runner', glow, hot, hard: 0.9 }, n * 0.5);
        }
      } else {
        scene.background = new THREE.Color(0xcdb79c);
        scene.environmentIntensity *= 0.95;
        const floor = await floorOf(THREE, renderer, 'herringbone_parquet', { across: 1.3, shine: 0.75, tint: 0xe8dccf });
        floor.rotation.y = 0.5;
        scene.add(floor);
        sun.color.set(0xffe6c6);
        sun.intensity = 2.6;
        sun.position.set(1.1, 1.5, -0.7);
        const stand = new ShoeStand(THREE, { shoes: (id, side) => shoeOf(id, side) });
        stand.root.visible = true;
        scene.add(stand.root);
        let shown = null;
        after = (t) => {
          const [, kind, way] = wornAt(one.wears, t);
          const key = `${kind} ${way}`;
          if (key !== shown) { for (const side of ['left', 'right']) shoeOf(kind, side).wear?.(drawings[kind].WAYS[way]); stand.show(kind, lightOf(kind, way)[0]); shown = key; }
          for (const side of ['left', 'right']) shoeOf(kind, side).tick(t, 1);
          stand.turned = -0.75 + t * 0.62;
          stand.update(0);
          const s = t / one.seconds, round = mix(-0.25, 0.2, s), off = mix(1.32, 1.27, s);
          camera.position.set(Math.sin(round) * off, mix(0.72, 0.56, s), Math.cos(round) * off);
          camera.lookAt(0, 0.085, 0);
        };
      }
      return (t) => {
        after(t);
        renderer.shadowMap.needsUpdate = true;
        renderer.render(scene, camera);
        g.drawImage(renderer.domElement, 0, 0);
        return out;
      };
    };
    /** The demo's start screen as it is, a slow push towards it, and a touch on its button. */
    window.onPage = async (one) => {
      const image = new Image();
      image.src = `/__feet/feet/page.png?${Math.random()}`;
      await image.decode();
      return (t) => {
        const s = t / one.seconds, near = mix(1, 1.05, s), [x, y] = one.button;
        const press = Math.max(0, 1 - Math.abs(t - one.tap - 0.06) / 0.12);
        g.setTransform(near, 0, 0, near, (1 - near) * x, (1 - near) * (y - 150));
        g.fillStyle = '#130c22';
        g.fillRect(-100, -100, wide + 200, high + 200);
        g.drawImage(image, 0, -150);
        const come = Math.min(1, Math.max(0, (t - one.tap + 0.45) / 0.35)), gone = Math.min(1, Math.max(0, (t - one.tap - 0.1) / 0.5));
        if (come > 0) {
          const [cx, cy] = [x + (1 - come) ** 2 * 130, y - 150 + (1 - come) ** 2 * 260];
          g.fillStyle = `rgba(255, 255, 255, ${0.34 * come * (1 - gone)})`;
          g.beginPath(); g.arc(cx, cy, 58 - press * 12, 0, Math.PI * 2); g.fill();
          if (t > one.tap) { g.strokeStyle = `rgba(200, 160, 255, ${0.9 * (1 - gone)})`; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, 60 + gone * 190, 0, Math.PI * 2); g.stroke(); }
        }
        g.setTransform(1, 0, 0, 1, 0, 0);
        return out;
      };
    };
    window.shot = async (one, photo) => { const draw = one.tap ? await window.onPage(one) : photo ? await window.over(one, photo) : await window.onFloor(one); window.draw = (t) => draw(t).toDataURL('image/jpeg', 0.96).split(',')[1]; };
  }, [WIDE, HIGH]);
  return page;
}

const args = process.argv.slice(2);
const stills = args.includes('--stills');
const names = args.filter((arg) => !arg.startsWith('--'));
const all = { ...OVER, ...FLOOR, 'lace-page': { tap: 1, seconds: 2.4 } };
if (!args.includes('--now')) await waitForQuiet('drawing the shoes');
const browser = await launch();
try {
  const page = await stage(browser);
  for (const name of names.length ? names : Object.keys(all)) {
    const one = all[name];
    if (!one) throw new Error(`no shot called ${name}`);
    if (one.tap) {
      const { context, page: demo } = await phonePage(browser);
      await demo.goto(`${SITE}/lacelight.html`);
      const button = demo.locator('#start-btn:not([disabled])');
      await button.waitFor({ timeout: 90_000 });
      const box = await button.boundingBox();
      one.button = [(box.x + box.width / 2) * PHONE.dpr, (box.y + box.height / 2) * PHONE.dpr];
      await demo.screenshot({ path: path.join(OUT, 'feet', 'page.png') });
      await context.close();
    }
    await page.evaluate(([one, photo]) => window.shot(one, photo), [one, one.on ? PHOTOS[one.on] : null]);
    const picture = async (t) => Buffer.from(await page.evaluate((t) => window.draw(t), t), 'base64');
    if (stills) {
      const folder = path.join(OUT, 'stills');
      fs.mkdirSync(folder, { recursive: true });
      // (Every frame up to each still is drawn: what is thrown up and walks goes on from the one before.)
      const wanted = [0.1, 0.35, 0.62, 0.95].map((s) => Math.round(s * one.seconds * FPS));
      for (let k = 0, n = 0; k <= wanted.at(-1); k += 1) {
        if (k !== wanted[n] && !one.walk) continue;
        const still = await picture(k / FPS);
        if (k === wanted[n]) { fs.writeFileSync(path.join(folder, `${name}-${n}.jpg`), still); n += 1; }
      }
      console.log(`  ${name}: four stills`);
      continue;
    }
    checkDisk();
    fs.mkdirSync(SHOTS, { recursive: true });
    const [clip, frames] = [path.join(SHOTS, `${name}.mp4`), Math.round(one.seconds * FPS)];
    const file = encoder(clip);
    for (let k = 0; k < frames; k += 1) await file.write(await picture(k / FPS));
    await file.end();
    fs.writeFileSync(path.join(SHOTS, `${name}.json`), JSON.stringify({ name, clip, frames, fps: FPS, seconds: one.seconds, filmed: new Date().toISOString() }, null, 2));
    console.log(`  ${name}: ${frames} frames`);
  }
} finally {
  await browser.close();
}
