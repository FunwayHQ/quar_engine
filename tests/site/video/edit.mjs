/**
 * The two cuts, shot by shot: when each shot is on, which clip it shows from
 * where (`in`, seconds into the clip), the words over it and its tag. The
 * compositor draws the words, tags, phones and the end card from this; the
 * render places the clips under them from it. 96 beats a minute in 4/4: a bar
 * is 2.5 s, and every cut falls on a bar line.
 *
 * To put a phone's screen recording in place of a shot: trim it to the shot's
 * length (or longer), save it as 30 frames a second, and point the shot's
 * `clip` at its file (an absolute path, or a name in shots/). A phone held
 * upright fills the drawn phone if it is 9 by 20 (1080 by 2400, say); another
 * shape is scaled to cover the screen and cropped in the middle. The
 * vertical cut takes the middle 1080 by 1920 of a 1080 by 2400 clip, or `y`
 * pixels from its top. Then `node tests/site/video/render.mjs`.
 *
 * The vertical cut's shots before a simulated camera are the `-hd` clips:
 * filmed at 1080 by 2400 (`shots-camera.mjs --hd`), which the screencast can
 * only do slowed down (see `screencast` in lib.mjs); the wide cut's are filmed
 * in real time at the size its drawn phone shows them.
 *
 * To add a shot of the made-up room: give `SHOTS` in shots-room.mjs a function
 * for it (open the page with `openRoom`, aim the view, press the page's own
 * buttons, then `film` 5.5 s), and run `node tests/site/video/shots-room.mjs
 * <name>`: it writes shots/<name>.mp4 at 1080 by 2400 and its note, which
 * serve both cuts. Then give it a place below. Each cut is as long as its
 * music, so a new shot takes the bars of another: put it in another's place,
 * or shorten a long one by a bar and move every shot and every line of words
 * after it along by 2.5 s up to the next long one. `checkCut` (at the end of
 * this file) says what is wrong if the shots no longer tile the cut on bar
 * lines, words overlap or fall between beats, or a shot has the wrong number
 * of clips for its layout. Then `node tests/site/video/render.mjs wide
 * vertical` and `node tests/site/video/sheet.mjs wide vertical`.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const BAR = 2.5;
/** When each of the walk's pictures is taken in Roundkeep's video, as its music has it (music/roundkeep.js): seconds of the cut. */
export const CLICKS = [...Array.from({ length: 16 }, (_, k) => 4.25 + 0.25 * k), ...Array.from({ length: 12 }, (_, k) => 8.125 + 0.125 * k)];
const BAR_SECONDS = BAR;

/**
 * Where Icewell's strike shot begins in its clip, so that the strike lands
 * on 10 s, the downbeat where the music crashes: shots-room.mjs notes in
 * shots/ice-strike.json when the fish was struck (`struckAt`, seconds into
 * the clip). 0.77 until it has been filmed (what its stills gave).
 */
function strikeIn() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  try {
    const { struckAt } = JSON.parse(fs.readFileSync(path.join(out, 'shots', 'ice-strike.json'), 'utf8'));
    if (Number.isFinite(struckAt)) return Math.max(0, Math.round((struckAt - 2.5) * 30) / 30);
  } catch {
    // Not filmed yet.
  }
  return 0.77;
}

/**
 * Where Feltway's putt shot begins in its clip, so that the ball drops into
 * the cup on 10 s, the downbeat where the music plunks and the bells ring:
 * shots-room.mjs notes in shots/golf-putt.json when the ball went in
 * (`holedAt`, seconds into the clip; the shot starts at 4 s). 0 until it has
 * been filmed (let go at 4.63 s, in the cup about 1.37 s later).
 */
function puttIn() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  try {
    const { holedAt } = JSON.parse(fs.readFileSync(path.join(out, 'shots', 'golf-putt.json'), 'utf8'));
    if (Number.isFinite(holedAt)) return Math.max(0, Math.round((holedAt - 6) * 30) / 30);
  } catch {
    // Not filmed yet.
  }
  return 0;
}

/**
 * Where the kite's shots begin in their clips (shots-camera.mjs notes in
 * shots/kite-flight-hd.json and kite-delta-hd.json when the kite was
 * launched and when it snagged, seconds into the clip): the diamond
 * launched on the third beat (1 s), snagged in the trees on the downbeat at
 * 10 s, and the delta launched on bar 8's third beat (15 s). Until filmed,
 * what the choreography aims at.
 */
function kiteIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const read = (name) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
    } catch {
      return {};
    }
  };
  const at = (seconds) => Math.max(0, Math.round(seconds * 30) / 30);
  const flight = read('kite-flight-hd');
  const delta = read('kite-delta-hd');
  return {
    launch: Number.isFinite(flight.launchedAt) ? at(flight.launchedAt - 1) : 0.2,
    snag: Number.isFinite(flight.snaggedAt) ? at(flight.snaggedAt - 2) : 8.2,
    delta: Number.isFinite(delta.launchedAt) ? at(delta.launchedAt - 1) : 0.05,
  };
}
const KITE = kiteIns();

/**
 * Where the bees' shots begin in their clips (shots-room.mjs notes in
 * shots/bees-life.json when the forager passed nearest the camera, and in
 * shots/bees-queen.json when the card said she was found): the forager
 * past the camera on 6.2 s, where the music's buzz flies by, two seconds
 * into the shot from 4 s; the queen found on 10 s, the downbeat of the
 * page's chime, two seconds into the shot from 8 s.
 */
function beesIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const read = (name) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
    } catch {
      return {};
    }
  };
  const at = (seconds) => Math.max(0, Math.round(seconds * 30) / 30);
  const life = read('bees-life');
  const queen = read('bees-queen');
  return {
    life: Number.isFinite(life.passedAt) ? at(life.passedAt - 2.2) : 0.5,
    queen: Number.isFinite(queen.foundAt) ? at(queen.foundAt - 2) : 0,
  };
}
const BEES = beesIns();

/**
 * Where Hoverlea's shots begin, by when things happened in them (their
 * notes): the quadcopter upside down on 10 s, into the wall on 14 s, both
 * two seconds into their shots, and the helicopter's motor cut at 17.3 s.
 */
function hoverleaIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const at = (name, mark, wanted) => {
    try {
      const { marks } = JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
      return Math.max(0, Math.round((marks[mark] - wanted) * 30) / 30) || 0;
    } catch {
      return 0;
    }
  };
  return { flip: at('fly-flip', 'flip', 2), wall: at('fly-wall', 'crash', 2), cut: at('fly-cut', 'cut', 1.3) };
}
const HOVERLEA = hoverleaIns();

/**
 * Where Mogsworth's shots begin, by when things happened in them (their
 * notes): the cup over the edge on 10 s and the feather caught on 14 s,
 * both two seconds into their shots.
 */
function mogsworthIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const at = (name, mark) => {
    try {
      const { marks } = JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
      return Math.max(0, Math.round((marks[mark] - 2) * 30) / 30) || 0;
    } catch {
      return 0;
    }
  };
  return { cup: at('cat-cup', 'knocked'), feather: at('cat-feather', 'pounced') };
}
const MOGSWORTH = mogsworthIns();

/** Where Quaylight's bridge begins to rise in its shot, so that it does on the downbeat two seconds into it. */
function quayIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  try {
    const { marks } = JSON.parse(fs.readFileSync(path.join(out, 'shots', 'quay-bridge.json'), 'utf8'));
    return { bridge: Math.max(0, Math.round((marks.rises - 2) * 30) / 30) || 0 };
  } catch {
    return { bridge: 0 };
  }
}
const QUAYLIGHT = quayIns();

/**
 * Where Gyrolane's shots begin, by when things happened in them (their
 * notes): Quar at the top of the loop on 10 s, over its own road on 13 s,
 * upside down in the corkscrew on 15 s, off the tower on 16.75 s, and
 * Grumble going over on 18.5 s.
 */
function gyrolaneIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const at = (name, mark, wanted) => {
    try {
      const { marks } = JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
      return Math.max(0, Math.round((marks[mark] - wanted) * 30) / 30) || 0;
    } catch {
      return 0;
    }
  };
  return { loop: at('gyro-loop', 'top', 2), cross: at('gyro-cross', 'over', 1), roll: at('gyro-roll', 'upside', 1), tower: at('gyro-tower', 'lip', 0.75), fall: at('gyro-fall', 'fell', 0.38) };
}
const GYROLANE = gyrolaneIns();

/** Where Highglass's shots begin, by their notes: the dart in the Ring on 12.5 s, the fare paid on 21.9 s. */
function highglassIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const at = (name, mark, wanted) => {
    try {
      const { marks } = JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
      return Math.max(0, Math.round((marks[mark] - wanted) * 30) / 30) || 0;
    } catch {
      return 0;
    }
  };
  return { ring: at('high-ring', 'through', 2.5), sticks: at('high-sticks', 'paid', 1.9) };
}
const HIGHGLASS = highglassIns();

/**
 * Where TestoRace's shots begin, by their notes: green, the first old car
 * giving way, and Quarter Ton with its wheels up, each on the third beat of
 * its bar (0.9375 s in).
 */
function testoIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const at = (name, mark) => {
    try {
      const { marks } = JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
      return Math.max(0, Math.round((marks[mark] - 0.9375) * 30) / 30) || 0;
    } catch {
      return 0;
    }
  };
  return { lights: at('testo-lights', 'go'), crush: at('testo-crush', 'crush'), flip: at('testo-flip', 'upside') };
}
const TESTORACE = testoIns();

/**
 * Where Bangerdome's shots begin, by their notes: each one's moment lies `on`
 * seconds into its place in the cut, on the beat that the music has for it.
 */
function bangerIns() {
  const out = process.env.QUAR_VIDEO_OUT || path.join(os.tmpdir(), 'quar-video');
  const at = (name, mark, on) => {
    try {
      const { marks } = JSON.parse(fs.readFileSync(path.join(out, 'shots', `${name}.json`), 'utf8'));
      return Math.max(0, Math.round((marks[mark] - on) * 30) / 30) || 0;
    } catch {
      return 0;
    }
  };
  return {
    ram: at('banger-ram', 'bang0', 0.375), out: at('banger-out', 'out3', 0.375), lights: at('banger-lights', 'go', 1.5),
    rocket: at('banger-rocket', 'burst0', 0.75), glove: at('banger-glove', 'burst4', 0.75), pickles: at('banger-pickles', 'burst1', 0.75),
    crane: at('banger-crane', 'grabbed2', 0.375), edge: at('banger-edge', 'thud', 0.75), tower: at('banger-tower', 'fallen2', 1.125),
    replay: at('banger-replay', 'again', 1.5),
  };
}
const BANGER = bangerIns();

/** The tags: said in a corner while what is shown was rendered, not filmed. */
const ROOM = 'Made-up room';
const OVER_PHOTO = 'Drawn over a photograph';
const DRAWN = 'Drawn, not filmed';
const SCANNED = 'Scanned by the demo';
const FASTER = 'Made-up room, sped up';
const CAMERA = 'Simulated camera';
const PARK = "A park's panorama";
const LANDSCAPE = "A landscape's panorama";
const HAND = 'Drawn hand';
const HEAD = 'Drawn head';
const SKETCH = 'A teaching sketch';
const SIMULATED = 'Simulated room';

/**
 * The night sky's dither: Gaussian noise of this strength on its clip (see
 * render.mjs). Its glow round the Moon is a dark gradient of a few levels,
 * which the web's 8 bits of 4:2:0 otherwise draw in rings.
 *
 * (The sky's shots were once cropped 4% about the middle, to hide a pale
 * stepped strip of the park's daylight down the right edge: the sky module
 * keeps the sky it has seen all round, and a view turned into sky it had never
 * seen showed daylight at that edge until its next look. shots-camera.mjs now
 * looks over the turn's path before filming it, and the strip is gone from
 * every frame used, so the shots are shown whole. It comes back late in each
 * clip, where the sky seen first has faded from the module's map: from frame
 * 152 of the wide cut's clip, which that shot no longer reaches (it ends at
 * frame 87), and from frame 145 of the vertical cut's, which uses frames 5 to
 * 79.)
 */
const SKY_DITHER = 4;

export const CUTS = {
  wide: {
    name: 'wide',
    size: [1920, 1080],
    seconds: 60,
    music: 'quar-theme-60s.wav',
    shots: [
      { start: 0, end: 5, layout: 'phone', clips: [{ clip: 'portal', in: 0.1 }], tag: ROOM, what: 'The door to the sea swings open in the made-up room; a slow push towards the doorway' },
      { start: 5, end: 10, layout: 'phones', clips: [{ clip: 'phones-left', in: 0.25 }, { clip: 'phones-right', in: 0.25 }], tag: ROOM, what: 'The same page (the toy ship) in two phones', labels: ["iPhone: QUAR's own engine", "Android: the browser's own AR"] },
      { start: 10, end: 12.5, layout: 'phone', clips: [{ clip: 'hit', in: 0.35 }], tag: ROOM, what: 'Hit testing: surfaces outlined as they are found, the ring landing on the table' },
      { start: 12.5, end: 15, layout: 'phone', clips: [{ clip: 'railway', in: 0.25 }], tag: ROOM, what: 'The toy railway on the table, its trains running' },
      { start: 15, end: 17.5, layout: 'phone', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 17.5, end: 20, layout: 'phone', clips: [{ clip: 'wall', in: 0.25 }], tag: ROOM, what: 'A picture hung on a wall' },
      { start: 20, end: 22.5, layout: 'phone', clips: [{ clip: 'armchair', in: 0.3 }], tag: ROOM, what: 'The armchair on the floor, pinched from 55% of its real size to its real size, where the pinch catches' },
      { start: 22.5, end: 25, layout: 'phone', clips: [{ clip: 'qr', in: 0.5 }], tag: CAMERA, what: "The QR anchor's tower standing on a code" },
      { start: 25, end: 27.5, layout: 'phone', clips: [{ clip: 'target', in: 0.5 }], tag: CAMERA, what: "The image target's frame laid on a picture" },
      { start: 27.5, end: 30, layout: 'phone', clips: [{ clip: 'bottle', in: 0.5 }], tag: CAMERA, what: "A band round a bottle's label" },
      // One bar since the armchair joined: from the day sky through the change to night, the Moon at the end.
      { start: 30, end: 32.5, layout: 'phone', clips: [{ clip: 'sky', in: 0.4, dither: SKY_DITHER }], tag: PARK, what: "The park's sky turned to night, with the Moon" },
      { start: 32.5, end: 35, layout: 'phone', clips: [{ clip: 'watch', in: 0.5 }], tag: HAND, what: 'A watch on a drawn hand' },
      { start: 35, end: 37.5, layout: 'phone', clips: [{ clip: 'glasses', in: 0.5 }], tag: HEAD, what: 'Glasses on the drawn head' },
      { start: 37.5, end: 42.5, layout: 'phone', clips: [{ clip: 'heart', in: 0 }], tag: SKETCH, what: 'The heart beating, then cut open' },
      { start: 42.5, end: 45, layout: 'phone', clips: [{ clip: 'lungs', in: 0.1 }], tag: SKETCH, what: 'The lungs through years of smoking' },
      { start: 45, end: 55, layout: 'engine', clips: [{ clip: 'engine', in: 0 }], tag: SIMULATED, what: "The landing page's live engine: the real tracker on its simulated room" },
      { start: 55, end: 60, layout: 'card', clips: [], tag: null, what: 'End card: the logo, its brackets closing in on the music\'s arrival' },
    ],
    words: [
      { start: 0, end: 5, text: 'AR in the browser.' },
      { start: 5, end: 10, text: 'No app. One page for iPhone and Android.' },
      { start: 10, end: 15, text: 'Floors, tables and walls, found as you move.' },
      { start: 15, end: 22.5, text: 'What you place stays put.' },
      { start: 22.5, end: 30, text: 'QR codes and pictures too.' },
      { start: 30, end: 37.5, text: 'Faces, hands and the sky, as modules.' },
      { start: 37.5, end: 45, text: 'For teaching, too: a heart that beats, and lungs through years of smoking.' },
      { start: 45, end: 47.5, text: 'Three.js or A-Frame.' },
      { start: 47.5, end: 52.5, text: 'The engine is about 300 KB and runs on the phone.' },
      { start: 52.5, end: 55, text: 'Open source, MIT.' },
    ],
    card: { start: 55 },
  },

  vertical: {
    name: 'vertical',
    size: [1080, 1920],
    seconds: 30,
    music: 'quar-theme-30s.wav',
    shots: [
      { start: 0, end: 5, layout: 'full', clips: [{ clip: 'portal', in: 0.1 }], tag: ROOM, what: 'The door to the sea swings open in the made-up room' },
      { start: 5, end: 7.5, layout: 'full', clips: [{ clip: 'railway', in: 0.25 }], tag: ROOM, what: 'The toy railway on the table, its trains running' },
      { start: 7.5, end: 10, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 10, end: 12.5, layout: 'full', clips: [{ clip: 'qr-hd', in: 0.5 }], tag: CAMERA, what: "The QR anchor's tower standing on a code" },
      { start: 12.5, end: 15, layout: 'full', clips: [{ clip: 'sky-hd', in: 0.15, dither: SKY_DITHER }], tag: PARK, what: "The park's sky turned to night, with the Moon" },
      { start: 15, end: 17.5, layout: 'full', clips: [{ clip: 'watch-hd', in: 0.5 }], tag: HAND, what: 'A watch on a drawn hand' },
      // The heart stands low in its picture: the crop's foot, so that it stands above the words.
      { start: 17.5, end: 20, layout: 'full', clips: [{ clip: 'heart', in: 0, y: 480 }], tag: SKETCH, what: 'The heart beating' },
      { start: 20, end: 25, layout: 'engine', clips: [{ clip: 'engine', in: 0 }], tag: SIMULATED, what: "The landing page's live engine" },
      { start: 25, end: 30, layout: 'card', clips: [], tag: null, what: 'End card' },
    ],
    words: [
      { start: 0, end: 2.5, text: 'AR in the browser.' },
      { start: 2.5, end: 5, text: 'No app. One page for iPhone and Android.' },
      { start: 5, end: 10, text: 'Floors, tables and walls, found as you move.' },
      { start: 10, end: 12.5, text: 'QR codes and pictures too.' },
      { start: 12.5, end: 17.5, text: 'Faces, hands and the sky, as modules.' },
      { start: 17.5, end: 20, text: 'For teaching, too.' },
      { start: 20, end: 21.25, text: 'Three.js or A-Frame.' },
      { start: 21.25, end: 23.75, text: 'About 300 KB, runs on the phone.' },
      { start: 23.75, end: 25, text: 'Open source, MIT.' },
    ],
    card: { start: 25 },
  },

  /**
   * Glasswell's own video (2026-12-18, the user's choices: upright, 30 s,
   * a new theme of its own, the game first and QUAR last). Its music is
   * Glasswell's theme (music/glasswell.js, `music/render.mjs --theme
   * glasswell`), 120 beats a minute: a bar is 2 s, and its cuts fall on
   * those bars. A layer clears on the downbeat of bar 6 (10 s), where the
   * music crashes; the end card comes on the arrival, bar 13 (24 s).
   */
  glasswell: {
    name: 'glasswell',
    file: 'glasswell',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'glasswell-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'glass-place', in: 0 }], tag: ROOM, what: 'Glasswell put down on the table: the square, then the glass well, its first piece falling' },
      { start: 4, end: 8, layout: 'full', clips: [{ clip: 'glass-play', in: 0 }], tag: ROOM, what: 'A finger slides the piece, a tap turns it, two fingers twist it' },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'glass-clear', in: 0 }], tag: ROOM, what: 'A long bar swiped down into its gap: the layer lights and clears on the downbeat' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'glass-round', in: 0 }], tag: ROOM, what: 'Walking round the table: the well stays where it was put' },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'glass-close', in: 0 }], tag: ROOM, what: 'Close to the glass: the piece and the ghost of where it will land' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: 'End card: the logo, its brackets closing in on the arrival' },
    ],
    words: [
      { start: 0, end: 4, text: 'Glasswell: a game on your table.' },
      { start: 4, end: 8, text: 'Slide and turn the pieces with a finger.' },
      { start: 8, end: 12, text: 'Fill a layer, and it clears.' },
      { start: 12, end: 16, text: 'Walk round it: the well stays put.' },
      { start: 16, end: 20, text: 'Written in React, on QUAR Engine.' },
      { start: 20, end: 22, text: 'AR in the browser. No app.' },
      { start: 22, end: 24, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Play it in your browser' },
        { kind: 'address', text: 'engine.quar.pro' },
        { kind: 'plugin', text: 'Open source, MIT. A tutorial builds a game like it in React.' },
      ],
    },
  },

  /**
   * Skidway's own video (2026-12-19; made as Glasswell's was: upright, 30 s,
   * a theme of its own, the game first and QUAR last). Its music is
   * Skidway's theme (music/skidway.js, `music/render.mjs --theme skidway`),
   * 120 beats a minute: a bar is 2 s. The gantry's lights come on at 4, 5
   * and 6 s with the music's beeps, green at 7 s; the drift lets go into a
   * boost on the downbeat of bar 6 (10 s), where the music crashes; the end
   * card comes on the arrival, bar 13 (24 s).
   */
  skidway: {
    name: 'skidway',
    file: 'skidway',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'skidway-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'kart-place', in: 0.2 }], tag: ROOM, what: 'The outline on the floor, the track put down on it, and down to the grid' },
      { start: 4, end: 8, layout: 'full', clips: [{ clip: 'kart-lights', in: 0 }], tag: ROOM, what: "Low behind the grid: the gantry's lights at 4, 5 and 6 s, green at 7 s, the karts away" },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'kart-drift', in: 0 }], tag: ROOM, what: 'Following your kart into a bend: a drift, its sparks, and a boost on the downbeat at 10 s' },
      // Cropped from the foot of the phone's picture, the transmitter in view, the words at the top.
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'kart-sticks', in: 0.3, y: 480 }], wordsAt: 'top', tag: ROOM, what: "Two thumbs on the transmitter's sticks; the kart answers" },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'kart-round', in: 0.3 }], tag: ROOM, what: 'Walking round the track as the race runs: it stays where it was put' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: 'End card: the logo, its brackets closing in on the arrival' },
    ],
    words: [
      { start: 0, end: 4, text: 'Skidway: a kart race on your floor.' },
      { start: 4, end: 8, text: 'Three rivals. Three laps.' },
      { start: 8, end: 12, text: 'Drift through the bends, then boost.' },
      { start: 12, end: 16, text: 'Two sticks, like a radio-controlled car.' },
      { start: 16, end: 20, text: 'Walk round it: the track stays put.' },
      { start: 20, end: 22, text: 'AR in the browser. No app.' },
      { start: 22, end: 24, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Race it in your browser' },
        { kind: 'address', text: 'engine.quar.pro' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * Icewell's own video (2026-12-20; made as Skidway's was: upright, 30 s,
   * a theme of its own, the game first and QUAR last). Its music is
   * Icewell's theme (music/icewell.js, `music/render.mjs --theme icewell`),
   * 96 beats a minute: a bar is 2.5 s. The hole is cut on the second beat
   * (0.625 s) where the ice cracks and sings; the jig goes in on the second
   * beat of bar 3 (5.625 s) with the plop; the strike lands on the downbeat
   * of bar 5 (10 s), where the music crashes and the beat comes in (the
   * strike shot's `in` is put there from ice-strike.json: `strikeIn`); the
   * fish lands on bar 8's third beat (18.75 s) with the game's chimes; the
   * end card comes on the arrival, bar 11 (25 s), with the demo's own
   * address (the user: "In the end of the video we want a full Demo url").
   */
  icewell: {
    name: 'icewell',
    file: 'icewell',
    size: [1080, 1920],
    seconds: 30,
    bar: 2.5,
    music: 'icewell-theme-30s.wav',
    shots: [
      { start: 0, end: 5, layout: 'full', clips: [{ clip: 'ice-cut', in: 0 }], tag: ROOM, what: 'The outline on the floor, the hole cut on the second beat, and leaning over it to look into the lake' },
      { start: 5, end: 7.5, layout: 'full', clips: [{ clip: 'ice-drop', in: 0 }], tag: ROOM, what: 'A swipe down: the jig goes into the water on the second beat' },
      { start: 7.5, end: 12.5, layout: 'full', clips: [{ clip: 'ice-strike', in: strikeIn() }], tag: ROOM, what: 'A fish comes to the jig and nibbles; the float goes under, and a tap strikes on the downbeat at 10 s' },
      // Cropped from the foot of the phone's picture, the reel's dial in view, the words at the top.
      { start: 12.5, end: 17.5, layout: 'full', clips: [{ clip: 'ice-reel', in: 0.2, y: 480 }], wordsAt: 'top', tag: ROOM, what: "A finger winds the reel's dial round while the fish pulls; the tension meter swings" },
      { start: 17.5, end: 20, layout: 'full', clips: [{ clip: 'ice-landed', in: 0.4 }], wordsAt: 'top', tag: ROOM, what: 'The fish lifted out onto the ice beside the hole, and its card: new to the log' },
      { start: 20, end: 22.5, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22.5, end: 25, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 25, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 5, text: 'Icewell: fishing through the ice.' },
      { start: 5, end: 10, text: 'Drop the line, and wait for a bite.' },
      { start: 10, end: 12.5, text: 'Strike when the float goes under.' },
      { start: 12.5, end: 17.5, text: 'Wind the reel. Ease off, or the line snaps.' },
      { start: 17.5, end: 20, text: 'Twelve kinds of fish to find.' },
      { start: 20, end: 22.5, text: 'AR in the browser. No app.' },
      { start: 22.5, end: 25, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 25,
      lines: [
        { kind: 'start', text: 'Go fishing in your browser' },
        { kind: 'address', text: 'engine.quar.pro/icewell.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * Feltway's own video (2026-12-20; made as Icewell's was: upright, 30 s,
   * a theme of its own, the game first and QUAR last, and the card ending on
   * the demo's own address). Its music is Feltway's theme
   * (music/feltway.js, `music/render.mjs --theme feltway`), 120 beats a
   * minute: a bar is 2 s. The Loop is put down on the third beat (1 s) with
   * a pop; a finger presses the ball at 5.9 s and pulls back while the slide
   * whistle rises, and lets go at about 8.67 s with the putter's tock; the
   * ball runs round the loop and drops into the cup on the downbeat of bar 6
   * (10 s), where the bells for a hole in one ring and the beat comes in
   * (the putt shot's `in` is put there from golf-putt.json: `puttIn`); Next
   * hole is pressed at 12.6 s and the Hilltop rises; the Windmill is putted
   * at 16.5 s while the eye walks round it; the end card comes on the
   * arrival, bar 13 (24 s), with the game's fanfare.
   */
  feltway: {
    name: 'feltway',
    file: 'feltway',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'feltway-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'golf-place', in: 0 }], wordsAt: 'top', tag: ROOM, what: 'The outline on the floor, the Loop put down on the third beat and rising out of the floor, the view coming down behind its tee' },
      // Cropped from the foot of the phone's picture (the finger's pull, then the card), the words at the top.
      { start: 4, end: 12, layout: 'full', clips: [{ clip: 'golf-putt', in: puttIn(), y: 480 }], wordsAt: 'top', tag: ROOM, what: 'A finger presses the ball and pulls back, and lets go; round the loop and into the cup on the downbeat at 10 s: a hole in one' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'golf-next', in: 0, y: 480 }], wordsAt: 'top', tag: ROOM, what: 'Next hole pressed: the Loop sinks into the floor and the Hilltop rises where it stood' },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'golf-round', in: 0 }], wordsAt: 'top', tag: ROOM, what: 'The Windmill, walked round while a putt goes through its door' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Feltway: mini golf on your floor.' },
      { start: 4, end: 8.5, text: 'Pull back from the ball, and let go.' },
      { start: 8.5, end: 12, text: 'Round the loop, and in!' },
      { start: 12, end: 16, text: 'Nine holes, one at a time.' },
      { start: 16, end: 20, text: 'Walk round it: it stays put.' },
      { start: 20, end: 22, text: 'AR in the browser. No app.' },
      { start: 22, end: 24, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Play a round in your browser' },
        { kind: 'address', text: 'engine.quar.pro/golf-demo.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * The kite's own video (2026-12-21; made as Feltway's was: upright, 30 s,
   * a theme of its own, the kite first and QUAR last, and the card ending on
   * the demo's own address). Filmed in the park's panorama, the only sky the
   * tests have (the made-up room has none), so every kite shot is tagged so.
   * Its music is the kite's theme (music/kite.js, `music/render.mjs --theme
   * kite`), 120 beats a minute: a bar is 2 s. Launch is pressed on the third
   * beat (1 s) with the kite's rush; the phone twisted left at about 4.5 s
   * and right at about 6.3 s, the flute gliding with each swoop; the kite
   * turned down at 8.4 s and snagged in the trees on the downbeat of bar 6
   * (10 s), where the twigs crack and the beat comes in (the second shot's
   * `in` is put there from kite-flight-hd.json: `kiteIns`); its card at
   * 12.2 s with the page's chime; the delta launched at 15 s and lifted by a
   * gust at 17.5 s; the end card on the arrival, bar 13 (24 s), with the
   * page's chime for a record.
   */
  kite: {
    name: 'kite',
    file: 'kite',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'kite-theme-30s.wav',
    shots: [
      // Cropped low in the phone's picture (its buttons and the twist; the snag's from its foot, for the card), the words at the top.
      { start: 0, end: 8, layout: 'full', clips: [{ clip: 'kite-flight-hd', in: KITE.launch, y: 360 }], wordsAt: 'top', tag: PARK, what: 'Launch pressed on the third beat; the diamond climbing into the sky over the park; the phone twisted left and the kite swooping left, then right' },
      { start: 8, end: 14, layout: 'full', clips: [{ clip: 'kite-flight-hd', in: KITE.snag, y: 480 }], wordsAt: 'top', tag: PARK, what: 'The kite turned down into the trees, snagged on the downbeat at 10 s, and its card' },
      { start: 14, end: 20, layout: 'full', clips: [{ clip: 'kite-delta-hd', in: KITE.delta, y: 360 }], wordsAt: 'top', tag: PARK, what: 'The delta chosen and launched on the third beat; a gust lifts it, and a twist sweeps it across' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Fly a kite in the real sky.' },
      { start: 4, end: 8, text: 'Twist the phone to steer it.' },
      { start: 8, end: 12, text: 'Real trees catch it.' },
      { start: 12, end: 16, text: 'How long can you keep it up?' },
      { start: 16, end: 20, text: 'Three kites. Gusts. A shifting wind.' },
      { start: 20, end: 22, text: 'AR in the browser. No app.' },
      { start: 22, end: 24, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Fly a kite in your browser' },
        { kind: 'address', text: 'engine.quar.pro/kite-demo.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * The bees' own video (2026-12-21; made as the kite's was: upright, 30 s,
   * a theme of its own, the bees first and QUAR last, and the card ending on
   * the demo's own address). Filmed in the made-up room. Its music is the
   * bees' theme (music/bees.js, `music/render.mjs --theme bees`), 120 beats
   * a minute: a bar is 2 s. The wall opened on the third beat (1 s), with
   * plaster crunching and the colony's hum swelling in; a forager out past
   * the camera at 6.2 s with her buzz (`BEES.life`); the search begun at
   * 8 s with the woodblock ticking, the queen tapped and found on the
   * downbeat of bar 6 (10 s), where the page's chime rings and the beat
   * comes in (`BEES.queen`); a drone tapped at 12.5 s with the page's tick
   * and his deeper buzz; foragers out past the camera from 16.3 to 18.7 s;
   * the end card on the arrival, bar 13 (24 s).
   */
  bees: {
    name: 'bees',
    file: 'bees',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'bees-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'bees-open', in: 0 }], tag: ROOM, what: 'The outline of a hole on the wall, opened on the third beat: the comb and the colony behind the plaster; the view comes in close' },
      { start: 4, end: 8, layout: 'full', clips: [{ clip: 'bees-life', in: BEES.life, y: 120 }], tag: ROOM, what: 'Into the hole: the front comb, its cells and the bees on it; a forager flies out past the camera' },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'bees-queen', in: BEES.queen, y: 360 }], wordsAt: 'top', tag: ROOM, what: 'Find the queen: the view looks over the brood to her, a finger taps her on the downbeat at 10 s, and she is shown close up' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'bees-drone', in: 0, y: 360 }], wordsAt: 'top', tag: ROOM, what: 'A drone tapped on the second beat, and shown close up, turning' },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'bees-out', in: 2.5, y: 120 }], tag: ROOM, what: 'Foragers flying out of the hole past the camera, one after another' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Bees in your wall.' },
      { start: 4, end: 8, text: 'A wild colony behind the plaster.' },
      { start: 8, end: 10, text: 'Can you find the queen?' },
      { start: 10, end: 12, text: 'There she is.' },
      { start: 12, end: 16, text: 'Tap any bee for a close-up.' },
      { start: 16, end: 20, text: 'Foragers fly out past you.' },
      { start: 20, end: 22, text: 'AR in the browser. No app.' },
      { start: 22, end: 24, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Open a wall in your browser' },
        { kind: 'address', text: 'engine.quar.pro/bee-hive.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * Brookboard's own video (2026-12-22; made as the bees' was: upright, 30 s,
   * a theme of its own, the game first and QUAR last, and the card ending on
   * the demo's own address). Its music is Brookboard's theme
   * (music/brookboard.js, `music/render.mjs --theme brookboard`), 120 beats a
   * minute: a bar is 2 s. The board is put down at 1 s; two chutes are set at
   * 4.5 and 5.2 s and the tap opened at 5.93 s, so that the glass is full to
   * its mark on the downbeat of bar 6 (10 s), 4.07 s of water later; the
   * bucket tips at 13.57 s and the gate opens on bar 8 (14 s); blue and
   * yellow make green from 16 s; the end card on the arrival, bar 13 (24 s),
   * with the game's tune for three stars. The game keeps the shots' faked
   * clock to a frame, so nothing is read back from them.
   */
  brookboard: {
    name: 'brookboard',
    file: 'brookboard',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'brookboard-theme-30s.wav',
    shots: [
      // Cropped from the top of the phone's picture, so that the board and its taps stand clear below the words.
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'brook-place', in: 0, y: 0 }], wordsAt: 'top', tag: ROOM, what: 'The outline on the table, the board put down on the third beat, the view coming in' },
      { start: 4, end: 12, layout: 'full', clips: [{ clip: 'brook-play', in: 0, y: 0 }], wordsAt: 'top', tag: ROOM, what: 'A finger sets two chutes, the tap is opened, and the glass is full to its mark on the downbeat at 10 s' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'brook-gate', in: 0, y: 0 }], wordsAt: 'top', tag: ROOM, what: 'Level 9: the bucket tips, the wheel turns, and the gate opens on the downbeat at 14 s' },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'brook-green', in: 0, y: 0 }], wordsAt: 'top', tag: ROOM, what: 'Level 10, close: blue and yellow run together through the gate and make green in the glass' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Brookboard: a water puzzle on your table.' },
      { start: 4, end: 8, text: 'Set the chutes. Open the tap.' },
      { start: 8, end: 12, text: 'Fill the glass to its mark.' },
      { start: 12, end: 16, text: 'Buckets tip, wheels open gates.' },
      { start: 16, end: 20, text: 'Blue and yellow make green.' },
      { start: 20, end: 22, text: 'AR in the browser. No app.' },
      { start: 22, end: 24, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Ten levels, in your browser' },
        { kind: 'address', text: 'engine.quar.pro/brookboard.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * Hoverlea's own video (2026-12-22; made as Brookboard's was: upright, 30 s,
   * a theme of its own, the flying first and QUAR last, and the card ending on
   * the demo's own address). Its music is Hoverlea's theme (music/hoverlea.js,
   * `music/render.mjs --theme hoverlea`), 120 beats a minute: a bar is 2 s.
   * The pad is put down at 1 s and the motors spun up at 1.9; the quadcopter
   * is upside down on the downbeat of bar 6 (10 s) and into the wall on bar 8
   * (14 s), where the band stops with it; the helicopter's motor is cut at
   * 17.3 s and it is down at about 18.9; the end card on bar 13 (24 s). The
   * aircraft fly by their own physics, so the shots note when each happened
   * and `hoverleaIns` lines them up.
   */
  hoverlea: {
    name: 'hoverlea',
    file: 'hoverlea',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'hoverlea-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'fly-place', in: 0 }], wordsAt: 'top', tag: ROOM, what: 'The footprint on the floor, the pad put down on the third beat, the 5-inch quadcopter lifting off' },
      { start: 4, end: 8, layout: 'full', clips: [{ clip: 'fly-sticks', in: 0, y: 480 }], wordsAt: 'top', tag: ROOM, what: "Show me: the palm quadcopter flies its square and the page's sticks move as it does (the foot of the phone's picture)" },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'fly-flip', in: HOVERLEA.flip }], wordsAt: 'top', tag: ROOM, what: 'A flip with no help, upside down on the downbeat at 10 s' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'fly-wall', in: HOVERLEA.wall }], wordsAt: 'top', tag: ROOM, what: 'Into the wall on the downbeat at 14 s, bits of propeller on the floor' },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'fly-cut', in: HOVERLEA.cut }], wordsAt: 'top', tag: ROOM, what: "The 450 helicopter's motor cut at 17.3 s: down on what its rotor has left" },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'rocket', in: 0.2 }], tag: ROOM, what: 'The rocket lifting off the floor' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Hoverlea: a flying school in your room.' },
      { start: 4, end: 8, text: 'Two sticks. It shows you first.' },
      { start: 8, end: 12, text: 'Real physics, 500 times a second.' },
      { start: 12, end: 16, text: 'Crash all you like.' },
      { start: 16, end: 20, text: 'Motor out? Land it anyway.' },
      { start: 20, end: 22, text: 'AR in the browser. No app.' },
      { start: 22, end: 24, text: 'One page for iPhone and Android.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Helicopters and quadcopters, in your browser' },
        { kind: 'address', text: 'engine.quar.pro/hoverlea.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * Quaylight's own video (2026-12-22; made as Mogsworth's was: upright,
   * 30 s, a theme of its own, the city first and QUAR last, and the card
   * ending on the demo's own address). Its music is Quaylight's waltz
   * (music/quaylight.js, `music/render.mjs --theme quaylight`), 180 beats a
   * minute in three: a bar of it is a second, and the shots lie on every
   * second one. The city is put down at 1 s; the bridge's leaves begin to rise
   * on 10 s, where the band comes in (the shot notes when, and `quayIns` lines
   * it up); the end card is on 24 s.
   */
  quaylight: {
    name: 'quaylight',
    file: 'quaylight',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'quaylight-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'quay-place', in: 0 }], tag: ROOM, what: 'The outline squared up with the table, the city put down at 1 s' },
      { start: 4, end: 6, layout: 'full', clips: [{ clip: 'quay-life', in: 0.2 }], wordsAt: 'top', tag: ROOM, what: 'Low along the Grand Canal: a rowing boat, the houses mirrored' },
      { start: 6, end: 8, layout: 'full', clips: [{ clip: 'quay-flood', in: 0.2 }], tag: ROOM, what: 'High water over the great square, four times as fast as it comes' },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'quay-bridge', in: QUAYLIGHT.bridge }], tag: ROOM, what: "The Palace Bridge's bell, and its leaves rising from the downbeat at 10 s" },
      { start: 12, end: 14, layout: 'full', clips: [{ clip: 'quay-ship', in: 0.2 }], tag: ROOM, what: 'The white ship between the raised leaves' },
      { start: 14, end: 18, layout: 'full', clips: [{ clip: 'quay-helm', in: 0.1, y: 480 }], wordsAt: 'top', tag: ROOM, what: "A launch under two thumbs (the foot of the phone's picture)" },
      { start: 18, end: 22, layout: 'full', clips: [{ clip: 'quay-night', in: 0 }], tag: ROOM, what: 'Sunset into night: the lamps, the windows and their light on the water' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Quaylight: a canal city on your table.' },
      { start: 4, end: 6, text: 'Boats, people, and water that mirrors it all.' },
      { start: 6, end: 8, text: 'Let the high water in.' },
      { start: 8, end: 12, text: 'Ring, and the bridge rises.' },
      { start: 12, end: 14, text: 'Here comes the ship.' },
      { start: 14, end: 18, text: 'Take the helm of any boat.' },
      { start: 18, end: 22, text: 'Turn day into night.' },
      { start: 22, end: 24, text: 'AR in the browser. No app.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'A canal city, in your browser' },
        { kind: 'address', text: 'engine.quar.pro/quaylight.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * The Red Mill's own video (2026-12-22; made as Quaylight's was: upright,
   * 30 s, a theme of its own, and the card ending on the demo's own address).
   * Its music is a hora with the mill's engine in it (music/moara.js,
   * `music/render.mjs --theme moara`), 120 beats a minute: a bar is 2 s. The
   * mill is put down at 1 s, slid back to 1902 from 4.4 to 7.3 s, its front
   * opens on 10 s, where the band comes in, its tower is tapped at 16.4 s, and
   * it stands at its real size at 22.75 s; the end card is on 24 s. Every one
   * of those is at a time of its own in its shot, so nothing is read back.
   */
  moara: {
    name: 'moara',
    file: 'moara-rosie',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'moara-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'mill-place', in: 0 }], tag: ROOM, what: 'The outline on the table, the ruin of today put down at 1 s, and down to its walls' },
      { start: 4, end: 8, layout: 'full', clips: [{ clip: 'mill-slide', in: 0, y: 480 }], wordsAt: 'top', tag: ROOM, what: "A thumb on the page's slider, from today back to 1902 (the foot of the phone's picture)" },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'mill-open', in: 0 }], tag: ROOM, what: 'The front opens on the downbeat at 10 s' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'mill-floors', in: 0 }], tag: ROOM, what: 'From the steam engine up past the stones, the bins and the reels, all turning' },
      { start: 16, end: 18, layout: 'full', clips: [{ clip: 'mill-tap', in: 0, y: 480 }], wordsAt: 'top', tag: ROOM, what: "The tower tapped, and its card (the foot of the phone's picture)" },
      { start: 18, end: 22, layout: 'full', clips: [{ clip: 'mill-evening', in: 0, y: 480 }], wordsAt: 'top', tag: ROOM, what: 'A thumb on the hour: the sun goes, the lamps are lit' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'mill-real', in: 0 }], wordsAt: 'top', tag: ROOM, what: 'Its lines at its real size, 32 m off, and the mill standing in them at 22.75 s' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Moara Roșie, Chișinău: a ruin today.' },
      { start: 4, end: 8, text: 'Slide back to 1902.' },
      { start: 8, end: 12, text: 'Open its front.' },
      { start: 12, end: 16, text: 'Steam turns every floor.' },
      { start: 16, end: 18, text: 'Tap it for its story.' },
      { start: 18, end: 22, text: 'Let evening come.' },
      { start: 22, end: 24, text: 'In Chișinău, lay it over the real one.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'The Red Mill, in your browser' },
        { kind: 'address', text: 'engine.quar.pro/moara-rosie.html' },
        { kind: 'plugin', text: 'In Romanian, Russian and English. No app.' },
      ],
    },
  },

  /**
   * Mogsworth's own video (2026-12-22; made as Hoverlea's was: upright, 30 s,
   * a theme of its own, the cat first and QUAR last, and the card ending on
   * the demo's own address). Its music is Mogsworth's theme
   * (music/mogsworth.js, `music/render.mjs --theme mogsworth`), 120 beats a
   * minute, swung, with his own voice in it: a bar is 2 s. He is let in at
   * 1 s and says so at 3.2; stroked from 4 s, his purr under the band; the
   * cup goes over the edge on the downbeat of bar 6 (10 s) and he lands on
   * the feather on bar 8 (14 s) (`mogsworthIns`); it lands on the floor at
   * 19 s, the band drops out at 20 and he strolls off; the end card on bar 13 (24 s), and he meows at 25.5. The coats
   * change from shot to shot.
   */
  mogsworth: {
    name: 'mogsworth',
    file: 'mogsworth',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'mogsworth-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'cat-in', in: 0 }], tag: ROOM, what: 'The ring on the floor, Mogsworth let in on the third beat, looking round, and looking at you as he trills' },
      { start: 4, end: 8, layout: 'full', clips: [{ clip: 'cat-stroke', in: 0 }], tag: ROOM, what: 'The ginger one stroked with a fingertip, his eyes shut, purring' },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'cat-cup', in: MOGSWORTH.cup }], tag: ROOM, what: 'On the table: the cup pushed over the edge on the downbeat at 10 s, and a look at you' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'cat-feather', in: MOGSWORTH.feather }], tag: ROOM, what: 'The black and white one stalks the feather and lands on it on the downbeat at 14 s' },
      { start: 16, end: 18, layout: 'full', clips: [{ clip: 'cat-bowl', in: 0.2 }], tag: ROOM, what: 'The Siamese at his bowl' },
      { start: 18, end: 22, layout: 'full', clips: [{ clip: 'cat-floor', in: 0 }], tag: ROOM, what: 'On the floor beside a tray that is too full, looking at you; it lands at 19 s, the band drops out at 20, and he strolls off' },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'portal', in: 0.6 }], tag: ROOM, what: 'The door to the sea, open' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Mogsworth: a cat in your room.' },
      { start: 4, end: 8, text: 'Stroke him, and he purrs.' },
      { start: 8, end: 12, text: 'He will knock your cup off.' },
      { start: 12, end: 16, text: 'Wave the feather. He pounces.' },
      { start: 16, end: 18, text: 'Feed him.' },
      { start: 18, end: 20, text: 'Clean his tray.' },
      { start: 20, end: 22, text: 'This mouse will live with us now.' },
      { start: 22, end: 24, text: 'AR in the browser. No app.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Let him in, in your browser' },
        { kind: 'address', text: 'engine.quar.pro/mogsworth.html' },
        { kind: 'plugin', text: 'Open source, MIT. Written with Three.js on QUAR Engine.' },
      ],
    },
  },

  /**
   * Gyrolane's own video (2026-12-22; made as the Red Mill's was: upright,
   * 30 s, a theme of its own, the end card on the demo's address). Its
   * music is a robot funk with the robots' own voices in it
   * (music/gyrolane.js, `music/render.mjs --theme gyrolane`), 120 beats a
   * minute: a bar is 2 s. The track is put down on 1 s, the lights come on
   * 4, 5 and 6 s and green on 7; the four tracks' stunts and a fall come
   * where the music has them, by the shots' notes (`gyrolaneIns`).
   */
  gyrolane: {
    name: 'gyrolane',
    file: 'gyrolane',
    size: [1080, 1920],
    seconds: 30,
    bar: 2,
    music: 'gyrolane-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'gyro-place', in: 0 }], tag: ROOM, what: 'The outline on the floor, Big Loop put down at 1 s, and down to Quar at the line' },
      { start: 4, end: 8, layout: 'full', clips: [{ clip: 'gyro-lights', in: 0 }], tag: ROOM, what: 'The four balancing on the grid; the lights at 4, 5 and 6 s, green at 7 s, and away' },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'gyro-loop', in: GYROLANE.loop }], tag: ROOM, what: 'Right round the loop, over the top on the downbeat at 10 s' },
      { start: 12, end: 14, layout: 'full', clips: [{ clip: 'gyro-cross', in: GYROLANE.cross }], tag: ROOM, what: 'Crossover: Quar over its own road at 13 s, Tock under it' },
      { start: 14, end: 16, layout: 'full', clips: [{ clip: 'gyro-roll', in: GYROLANE.roll }], tag: ROOM, what: 'Corkscrew, seen from its end: upside down at 15 s' },
      { start: 16, end: 18, layout: 'full', clips: [{ clip: 'gyro-tower', in: GYROLANE.tower }], tag: ROOM, what: 'Off the top of the tower at 16.75 s and down over the town' },
      { start: 18, end: 20, layout: 'full', clips: [{ clip: 'gyro-fall', in: GYROLANE.fall }], tag: ROOM, what: 'Grumble goes over at 18.5 s, tumbles, and gets up' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'gyro-sticks', in: 0.1, y: 480 }], wordsAt: 'top', tag: ROOM, what: "Two thumbs on the sticks (the foot of the phone's picture)" },
      { start: 22, end: 24, layout: 'full', clips: [{ clip: 'gyro-round', in: 0.6 }], tag: ROOM, what: 'Walking round the track as they race: it stays where it was put' },
      { start: 24, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 4, text: 'Gyrolane: a robot race on your floor.' },
      { start: 4, end: 8, text: 'Four robots. One wheel each.' },
      { start: 8, end: 12, text: 'Right round the loop.' },
      { start: 12, end: 14, text: 'Over your own road.' },
      { start: 14, end: 16, text: 'Through the corkscrew.' },
      { start: 16, end: 18, text: 'Off the tower.' },
      { start: 18, end: 20, text: 'They really balance. Mostly.' },
      { start: 20, end: 22, text: 'Two sticks and a jump.' },
      { start: 22, end: 24, text: 'AR in the browser. No app.' },
    ],
    card: {
      start: 24,
      lines: [
        { kind: 'start', text: 'Race them in your browser' },
        { kind: 'address', text: 'engine.quar.pro/gyrolane.html' },
        { kind: 'plugin', text: 'Open source, MIT. Four tracks, no app.' },
      ],
    },
  },

  /**
   * Highglass's own video (2026-12-22; made as Gyrolane's was: upright, 30 s,
   * a theme of its own, the end card on the demo's address). Its music is a
   * night drive (music/highglass.js, `music/render.mjs --theme highglass`),
   * 96 beats a minute: a bar is 2.5 s. The city is put down on 1.25 s, night
   * falls onto the downbeat at 10 s, the dart goes through the Ring on 12.5 s
   * and the fare is paid on 21.9 s (`highglassIns`).
   */
  highglass: {
    name: 'highglass',
    file: 'highglass',
    size: [1080, 1920],
    seconds: 30,
    bar: 2.5,
    music: 'highglass-theme-30s.wav',
    shots: [
      { start: 0, end: 5, layout: 'full', clips: [{ clip: 'high-place', in: 0 }], tag: ROOM, what: 'The outline on the table, the city put down at 1.25 s, and down to its front' },
      { start: 5, end: 7.5, layout: 'full', clips: [{ clip: 'high-cars', in: 0.1 }], tag: ROOM, what: 'Beside the lanes of the front street: cars go by' },
      { start: 7.5, end: 10, layout: 'full', clips: [{ clip: 'high-dusk', in: 0 }], tag: ROOM, what: 'Afternoon into night: windows and signs come on' },
      { start: 10, end: 15, layout: 'full', clips: [{ clip: 'high-ring', in: HIGHGLASS.ring }], tag: ROOM, what: 'A dart flown up the avenue, through the Ring on the downbeat at 12.5 s, and on between the towers' },
      { start: 15, end: 17.5, layout: 'full', clips: [{ clip: 'high-open', in: 0.1 }], tag: ROOM, what: "Tidewell's glass clears from the street up" },
      { start: 17.5, end: 20, layout: 'full', clips: [{ clip: 'high-rain', in: 0 }], tag: ROOM, what: 'Rain at night, the signs mirrored in the street' },
      { start: 20, end: 22.5, layout: 'full', clips: [{ clip: 'high-sticks', in: HIGHGLASS.sticks, y: 480 }], wordsAt: 'top', tag: ROOM, what: "Two thumbs on the sticks (the foot of the phone's picture): down on the pad, and paid at 21.9 s" },
      { start: 22.5, end: 25, layout: 'full', clips: [{ clip: 'high-round', in: 0.1 }], tag: ROOM, what: 'Walking round it, fog between the towers: it stays where it was put' },
      { start: 25, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 5, text: 'Highglass: a city on your table.' },
      { start: 5, end: 7.5, text: 'Two hundred flying cars.' },
      { start: 7.5, end: 10, text: 'Day into neon night.' },
      { start: 10, end: 12.5, text: 'Take any of them.' },
      { start: 12.5, end: 15, text: 'Fly it through the Ring.' },
      { start: 15, end: 17.5, text: 'Look inside a tower.' },
      { start: 17.5, end: 20, text: 'Let it rain.' },
      { start: 20, end: 22.5, text: 'Two sticks, and a fare to earn.' },
      { start: 22.5, end: 25, text: 'AR in the browser. No app.' },
    ],
    card: {
      start: 25,
      lines: [
        { kind: 'start', text: 'Fly it in your browser' },
        { kind: 'address', text: 'engine.quar.pro/highglass.html' },
        { kind: 'plugin', text: 'Open source, MIT. Built on your phone, no app.' },
      ],
    },
  },

  /**
   * TestoRace's own video (2026-12-23; made as Highglass's was: upright, 30 s,
   * a theme of its own, the end card on the demo's address), begun by the four
   * trucks in photographed landscapes, turning as the view goes round them
   * (shots-nature.mjs; the user's choice). Its music is a stomp
   * (music/testorace.js, `music/render.mjs --theme testorace`), 128 beats a
   * minute: a bar is 1.875 s. The arena is put down on 8.44 s, green comes on
   * 12.19 s, the old cars give way on 14.06 s, the wheels are up on 15.94 s
   * (`testoIns`), and the floodlights come on at 17.34 s.
   */
  testorace: {
    name: 'testorace',
    file: 'testorace',
    size: [1080, 1920],
    seconds: 30,
    bar: 1.875,
    music: 'testorace-theme-30s.wav',
    shots: [
      { start: 0, end: 1.875, layout: 'full', clips: [{ clip: 'nat-quar', in: 0.3 }], tag: LANDSCAPE, what: 'Quarter Ton in a desert' },
      { start: 1.875, end: 3.75, layout: 'full', clips: [{ clip: 'nat-dill', in: 0.3 }], tag: LANDSCAPE, what: 'Big Dill in an alpine field' },
      { start: 3.75, end: 5.625, layout: 'full', clips: [{ clip: 'nat-granny', in: 0.3 }], tag: LANDSCAPE, what: 'Granny Smash on a beach' },
      { start: 5.625, end: 7.5, layout: 'full', clips: [{ clip: 'nat-kettle', in: 0.3 }], tag: LANDSCAPE, what: 'Kettle Black in the snow, steaming' },
      { start: 7.5, end: 11.25, layout: 'full', clips: [{ clip: 'testo-place', in: 1 / 30 }], tag: ROOM, what: 'The outline on the table, the arena put down at 8.44 s, and after the pack round the bend' },
      { start: 11.25, end: 13.125, layout: 'full', clips: [{ clip: 'testo-lights', in: TESTORACE.lights }], tag: ROOM, what: 'The four at the line: red, green at 12.19 s, and away past the phone' },
      { start: 13.125, end: 15, layout: 'full', clips: [{ clip: 'testo-crush', in: TESTORACE.crush }], tag: ROOM, what: 'Off the ramp and down on a row of old cars at 14.06 s' },
      { start: 15, end: 16.875, layout: 'full', clips: [{ clip: 'testo-flip', in: TESTORACE.flip }], tag: ROOM, what: 'Crossfire: a backflip above the crossing, wheels up at 15.94 s' },
      { start: 16.875, end: 18.75, layout: 'full', clips: [{ clip: 'testo-night', in: 0 }], tag: ROOM, what: 'Cold Crush: the floodlights come on at 17.34 s' },
      { start: 18.75, end: 20.625, layout: 'full', clips: [{ clip: 'testo-sticks', in: 0.2, y: 480 }], wordsAt: 'top', tag: ROOM, what: "Two thumbs on the sticks (the foot of the phone's picture), Stunt and Nitro beside them" },
      { start: 20.625, end: 24.375, layout: 'full', clips: [{ clip: 'nat-open', in: 1 / 30 }], tag: LANDSCAPE, what: 'Quarter Ton in a quarry at sunset, its doors, bonnet and back opening one after the other from 21.09 s' },
      { start: 24.375, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 1.875, text: 'Quarter Ton.' },
      { start: 1.875, end: 3.75, text: 'Big Dill.' },
      { start: 3.75, end: 5.625, text: 'Granny Smash.' },
      { start: 5.625, end: 7.5, text: 'Kettle Black.' },
      { start: 7.5, end: 11.25, text: 'TestoRace: their arena, on your table.' },
      { start: 11.25, end: 13.125, text: 'Four tracks.' },
      { start: 13.125, end: 15, text: 'Crush the old cars.' },
      { start: 15, end: 16.875, text: 'Turn a backflip.' },
      { start: 16.875, end: 18.75, text: 'Race by floodlight.' },
      { start: 18.75, end: 20.625, text: 'Two sticks, stunts and nitro.' },
      { start: 20.625, end: 22.5, text: 'Or park one at its real size.' },
      { start: 22.5, end: 24.375, text: 'And open it up.' },
    ],
    card: {
      start: 24.375,
      lines: [
        { kind: 'start', text: 'Race them in your browser' },
        { kind: 'address', text: 'engine.quar.pro/testorace.html' },
        { kind: 'plugin', text: 'Open source, MIT. Four trucks, no app.' },
      ],
    },
  },
  /**
   * Bangerdome's own video (2026-12-23; made as TestoRace's was: upright, 30
   * s, a theme of its own, the end card on the demo's address). Its music is a
   * wrecking circus (music/bangerdome.js, `music/render.mjs --theme
   * bangerdome`), 160 beats a minute: a bar is 1.5 s. Two meet head-on on
   * 0.375 s, the dome is put down on 3.75 s, green comes on 7.5 s, then a bar
   * for each weapon and each arena, its moment on the music's (`bangerIns`),
   * and the last knock-out slowly, its hit on 24 s.
   */
  bangerdome: {
    name: 'bangerdome',
    file: 'bangerdome',
    size: [1080, 1920],
    seconds: 30,
    bar: 1.5,
    music: 'bangerdome-theme-30s.wav',
    shots: [
      { start: 0, end: 1.5, layout: 'full', clips: [{ clip: 'banger-ram', in: BANGER.ram }], tag: ROOM, what: 'Quarter Ton and Tippy Tow head-on at 0.375 s' },
      { start: 1.5, end: 3, layout: 'full', clips: [{ clip: 'banger-out', in: BANGER.out }], tag: ROOM, what: 'A rocket, and Kettle Black goes up at 1.875 s' },
      { start: 3, end: 6, layout: 'full', clips: [{ clip: 'banger-place', in: 0.25 }], tag: ROOM, what: 'The outline on the table, the dome put down at 3.75 s, and in over its side' },
      { start: 6, end: 9, layout: 'full', clips: [{ clip: 'banger-lights', in: BANGER.lights }], tag: ROOM, what: 'Eight round the fountain: green at 7.5 s, and all to the middle' },
      { start: 9, end: 10.5, layout: 'full', clips: [{ clip: 'banger-rocket', in: BANGER.rocket }], tag: ROOM, what: 'A rocket hits Granny Smash at 9.75 s' },
      { start: 10.5, end: 12, layout: 'full', clips: [{ clip: 'banger-glove', in: BANGER.glove }], tag: ROOM, what: "Duke of Dent's glove hits Third Wheel at 11.25 s" },
      { start: 12, end: 13.5, layout: 'full', clips: [{ clip: 'banger-pickles', in: BANGER.pickles }], tag: ROOM, what: "Big Dill's three pickles, the first at 12.75 s" },
      { start: 13.5, end: 15, layout: 'full', clips: [{ clip: 'banger-crane', in: BANGER.crane }], tag: ROOM, what: 'The Heap: the magnet takes Granny Smash up at 13.875 s' },
      { start: 15, end: 16.5, layout: 'full', clips: [{ clip: 'banger-edge', in: BANGER.edge }], tag: ROOM, what: 'Top Deck: off the upper level, down at 15.75 s' },
      { start: 16.5, end: 18, layout: 'full', clips: [{ clip: 'banger-tower', in: BANGER.tower }], tag: ROOM, what: 'Toppleton: the clock tower is down at 17.625 s' },
      { start: 18, end: 19.5, layout: 'full', clips: [{ clip: 'banger-lava', in: 0.4 }], tag: ROOM, what: 'Mount Grumble by night, its lava up' },
      { start: 19.5, end: 22.5, layout: 'full', clips: [{ clip: 'banger-sticks', in: 0, y: 480 }], wordsAt: 'top', tag: ROOM, what: "Two thumbs on the sticks, a finger on the rocket and on the bounce (the foot of the phone's picture)" },
      { start: 22.5, end: 25.5, layout: 'full', clips: [{ clip: 'banger-replay', in: BANGER.replay }], tag: ROOM, what: 'The last knock-out again on the big screen, slowly, its hit at 24 s' },
      { start: 25.5, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 1.5, text: 'Eight cars.' },
      { start: 1.5, end: 3, text: 'No manners.' },
      { start: 3, end: 6, text: 'Bangerdome, on your table.' },
      { start: 6, end: 9, text: 'Derby: the last one running wins.' },
      { start: 9, end: 10.5, text: 'Battle: with rockets.' },
      { start: 10.5, end: 12, text: 'With a boxing glove.' },
      { start: 12, end: 13.5, text: 'With pickles.' },
      { start: 13.5, end: 15, text: 'Mind the crane.' },
      { start: 15, end: 16.5, text: 'Mind the edge.' },
      { start: 16.5, end: 18, text: 'Mind the clock tower.' },
      { start: 18, end: 19.5, text: 'Mind the lava.' },
      { start: 19.5, end: 22.5, text: 'Two sticks, and buttons for mischief.' },
      { start: 22.5, end: 25.5, text: 'And the last hit again, slowly.' },
    ],
    card: {
      start: 25.5,
      lines: [
        { kind: 'start', text: 'Wreck it in your browser' },
        { kind: 'address', text: 'engine.quar.pro/bangerdome.html' },
        { kind: 'plugin', text: 'Open source, MIT. Nine cars, no app.' },
      ],
    },
  },
  /**
   * Lacelight's own video (2026-12-24; upright, 30 s, a theme of its own, the
   * end card on the demo's address). Its shoes are drawn over photographs of
   * people's feet (CC0) and on floors made for it (shots-feet.mjs), and the
   * corner says which. Its music is a shop window at night (music/lacelight.js,
   * `music/render.mjs --theme lacelight`), 120 beats a minute: a bar is 2 s, and
   * every change in the shots falls on a beat.
   */
  lacelight: {
    name: 'lacelight',
    file: 'lacelight',
    size: [1080, 1920],
    seconds: 30,
    // (A beat: four of its cuts are one long.)
    bar: 0.5,
    music: 'lacelight-theme-30s.wav',
    shots: [
      { start: 0, end: 4, layout: 'full', clips: [{ clip: 'lace-swap', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'White sneakers under a painted 31; at 2 s a line of light goes over them, and they are the violet runners' },
      { start: 4, end: 6, layout: 'full', clips: [{ clip: 'lace-boots', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'A canvas shoe from its side; the light at 4.5 s: chestnut boots under the jeans' },
      { start: 6, end: 8, layout: 'full', clips: [{ clip: 'lace-colours', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'High-tops on purple paving, other colours on each beat' },
      { start: 8, end: 12, layout: 'full', clips: [{ clip: 'lace-rockets', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'Feet hung out over a street: the rocket shoes light at 8 s, their other colours at 10 s' },
      { start: 12, end: 16, layout: 'full', clips: [{ clip: 'lace-walk', in: 0 }], wordsAt: 'top', tag: DRAWN, what: 'Each pair walks two steps by itself, one on every beat, each leaving its own mark' },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'lace-stand', in: 0 }], wordsAt: 'top', tag: DRAWN, what: 'The turning stand, another pair on it each second' },
      { start: 20, end: 22, layout: 'full', clips: [{ clip: 'lace-page', in: 0 }], wordsAt: 'none', tag: null, what: "The demo's own start screen; a tap on its button at 21 s" },
      { start: 22, end: 22.5, layout: 'full', clips: [{ clip: 'lace-cut-1', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'Runners by a yellow line' },
      { start: 22.5, end: 23, layout: 'full', clips: [{ clip: 'lace-cut-2', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'High-tops before the wall' },
      { start: 23, end: 23.5, layout: 'full', clips: [{ clip: 'lace-cut-3', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'Boots on the paving' },
      { start: 23.5, end: 24, layout: 'full', clips: [{ clip: 'lace-cut-4', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'Rocket shoes over the street' },
      { start: 24, end: 26, layout: 'full', clips: [{ clip: 'lace-back', in: 0 }], wordsAt: 'top', tag: OVER_PHOTO, what: 'The 31 again; at 24.5 s the light goes back up, and the white sneakers were there all along' },
      { start: 26, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 2, text: 'Your shoes.' },
      { start: 2, end: 4, text: 'Now these.' },
      { start: 4, end: 6, text: 'Or boots.' },
      { start: 6, end: 8, text: 'In four colours.' },
      { start: 8, end: 12, text: 'Or a pair no shop sells.' },
      { start: 12, end: 16, text: 'Every step leaves a mark.' },
      { start: 16, end: 20, text: 'See the pair beside you.' },
      { start: 22, end: 24, text: 'Four pairs. Sixteen looks.' },
      { start: 24, end: 26, text: 'And keep your own on.' },
    ],
    card: {
      start: 26,
      lines: [
        { kind: 'start', text: 'Try them on in your browser' },
        { kind: 'address', text: 'engine.quar.pro/lacelight.html' },
        { kind: 'plugin', text: 'Open source, MIT. Your camera, no app.' },
      ],
    },
  },
  /**
   * Roundkeep's own video (2026-12-24; made as the others were: upright, 30 s,
   * a theme of its own, the demo first and QUAR last). Its theme is a music
   * box with a camera's shutter (music/roundkeep.js, `music/render.mjs --theme
   * roundkeep`), 120 beats a minute: a bar is 2 s. A toy truck on a table, and
   * at 1 s its scan from the same side; then how it was made, by the page
   * itself (shots-scan.mjs): the ring, the walk with a picture on every eighth
   * and then on every sixteenth (`CLICKS`), the training, the trimming; the scan
   * turning, stood in a room, on its shelf.
   */
  roundkeep: {
    name: 'roundkeep',
    file: 'roundkeep',
    size: [1080, 1920],
    seconds: 30,
    bar: 1,
    music: 'roundkeep-theme-30s.wav',
    shots: [
      { start: 0, end: 1, layout: 'full', clips: [{ clip: 'scan-truck', in: 0 }], wordsAt: 'top', tag: ROOM, what: 'A toy truck on a table, the camera going round it' },
      { start: 1, end: 2, layout: 'full', clips: [{ clip: 'scan-hook', in: 0 }], wordsAt: 'top', tag: SCANNED, what: 'From the same side, on the same way round: its scan' },
      { start: 2, end: 4, layout: 'full', clips: [{ clip: 'scan-ring', in: 0, y: 480 }], wordsAt: 'top', tag: ROOM, what: 'The ring drawn in to the truck, and put down at 3.5 s' },
      { start: 4, end: 10, layout: 'full', clips: [{ clip: 'scan-walk', in: 0, y: 480 }], wordsAt: 'top', tag: FASTER, what: 'Round it at three heights: a picture on every eighth, then on every sixteenth, the globe filling' },
      { start: 10, end: 14, layout: 'full', clips: [{ clip: 'scan-grow', in: 0, y: 480 }], wordsAt: 'top', tag: FASTER, what: 'The splat grows out of a fog, 3,000 steps in 4 s' },
      { start: 14, end: 16, layout: 'full', clips: [{ clip: 'scan-trim', in: 0, y: 480 }], wordsAt: 'top', tag: null, what: 'The ring closes round the truck, and the room is gone at 15.5 s' },
      { start: 16, end: 20, layout: 'full', clips: [{ clip: 'scan-table', in: 0, y: 480 }], wordsAt: 'top', tag: null, what: 'The scan turns on its table' },
      { start: 20, end: 24, layout: 'full', clips: [{ clip: 'scan-stand', in: 0 }], wordsAt: 'top', tag: ROOM, what: 'It is put down on a floor at 20.5 s, and walked round' },
      { start: 24, end: 26, layout: 'full', clips: [{ clip: 'scan-shelf', in: 0 }], wordsAt: 'none', tag: null, what: "The demo's own start screen with its shelf" },
      { start: 26, end: 30, layout: 'card', clips: [], tag: null, what: "End card: the logo, its brackets closing in on the arrival, and the demo's address" },
    ],
    words: [
      { start: 0, end: 1, text: 'A toy truck.' },
      { start: 1, end: 2, text: 'And its scan.' },
      { start: 2, end: 4, text: 'Put a ring round it.' },
      { start: 4, end: 6, text: 'Walk round it.' },
      { start: 6, end: 8, text: 'It takes the pictures itself.' },
      { start: 8, end: 10, text: 'High and low.' },
      { start: 10, end: 12, text: 'Your phone makes the splat.' },
      { start: 12, end: 14, text: 'Nothing is uploaded.' },
      { start: 14, end: 16, text: 'Trim it.' },
      { start: 16, end: 18, text: 'Turn it. Film it.' },
      { start: 18, end: 20, text: 'Save it as .spz or .ply.' },
      { start: 20, end: 24, text: 'Stand it in your room.' },
    ],
    card: {
      start: 26,
      lines: [
        { kind: 'start', text: 'Scan a thing in your browser' },
        { kind: 'address', text: 'engine.quar.pro/roundkeep.html' },
        { kind: 'plugin', text: 'Open source, MIT. Needs WebGPU, no app.' },
      ],
    },
  },
};

/** Where the footage goes, in each cut's pixels. Integers, so that ffmpeg places them exactly. */
export const GEOMETRY = {
  wide: {
    // One phone: a 9 by 20 screen 405 by 900, in a body 13 px round it.
    phone: { screens: [{ x: 1118, y: 90, w: 405, h: 900 }], bezel: 13, radius: 64 },
    // Two phones side by side, smaller, with a label under each.
    phones: { screens: [{ x: 931, y: 112, w: 342, h: 760 }, { x: 1367, y: 112, w: 342, h: 760 }], bezel: 11, radius: 56 },
    // The landing page's live view, as the page shows it, without a phone.
    engine: { screens: [{ x: 880, y: 0, w: 900, h: 0 }] },
  },
  vertical: {
    full: { screens: [{ x: 0, y: 0, w: 1080, h: 1920 }] },
    engine: { screens: [{ x: 40, y: 300, w: 1000, h: 0 }] },
  },
};
GEOMETRY.glasswell = GEOMETRY.vertical;
GEOMETRY.skidway = GEOMETRY.vertical;
GEOMETRY.icewell = GEOMETRY.vertical;
GEOMETRY.feltway = GEOMETRY.vertical;
GEOMETRY.kite = GEOMETRY.vertical;
GEOMETRY.bees = GEOMETRY.vertical;
GEOMETRY.brookboard = GEOMETRY.vertical;
GEOMETRY.hoverlea = GEOMETRY.vertical;
GEOMETRY.mogsworth = GEOMETRY.vertical;
GEOMETRY.quaylight = GEOMETRY.vertical;
GEOMETRY.moara = GEOMETRY.vertical;
GEOMETRY.gyrolane = GEOMETRY.vertical;
GEOMETRY.highglass = GEOMETRY.vertical;
GEOMETRY.testorace = GEOMETRY.vertical;
GEOMETRY.bangerdome = GEOMETRY.vertical;
GEOMETRY.lacelight = GEOMETRY.vertical;
GEOMETRY.roundkeep = GEOMETRY.vertical;

/** The shots of a cut with their placements worked out (the engine's height from its clip's shape). */
export function placements(cut, clipSize) {
  const geometry = GEOMETRY[cut.name];
  const out = [];
  for (const shot of cut.shots) {
    if (shot.layout === 'card') continue;
    shot.clips.forEach((use, i) => {
      const screen = { ...geometry[shot.layout].screens[i] };
      const size = clipSize(use.clip);
      if (shot.layout === 'engine') {
        screen.h = Math.round((screen.w * size.height) / size.width / 2) * 2;
        screen.y = cut.size[0] > cut.size[1] ? Math.round((cut.size[1] - screen.h) / 2) : screen.y;
      }
      out.push({ ...use, start: shot.start, end: shot.end, layout: shot.layout, screen, size });
    });
  }
  return out;
}

/** The clips each layout shows. */
const CLIPS_FOR = { phone: 1, phones: 2, engine: 1, full: 1, card: 0 };

/**
 * Throws, saying what is wrong, unless the cut's shots tile it from 0 to its
 * length on bar lines, its words lie within it on beat lines (a quarter of a
 * bar) without overlapping, and each shot has as many clips as its layout
 * shows. Run on every cut when this file is loaded.
 */
export function checkCut(cut) {
  const on = (t, step) => Math.abs(t / step - Math.round(t / step)) < 1e-6;
  const BAR = cut.bar ?? BAR_SECONDS;
  const where = (s) => `${cut.name} cut, ${s.start} to ${s.end} s`;
  let at = 0;
  for (const shot of cut.shots) {
    if (Math.abs(shot.start - at) > 1e-6) throw new Error(`${where(shot)}: begins at ${shot.start} s, where the shot before ends at ${at} s`);
    if (!(shot.end > shot.start)) throw new Error(`${where(shot)}: ends before it begins`);
    if (!on(shot.start, BAR) || !on(shot.end, BAR)) throw new Error(`${where(shot)}: a shot begins and ends on a bar line (every ${BAR} s)`);
    if (!(shot.layout in CLIPS_FOR)) throw new Error(`${where(shot)}: no layout called ${shot.layout}`);
    if ((shot.clips || []).length !== CLIPS_FOR[shot.layout]) throw new Error(`${where(shot)}: the ${shot.layout} layout shows ${CLIPS_FOR[shot.layout]} clip(s), and the shot has ${(shot.clips || []).length}`);
    at = shot.end;
  }
  if (Math.abs(at - cut.seconds) > 1e-6) throw new Error(`${cut.name} cut: its shots end at ${at} s, and the cut (its music) at ${cut.seconds} s`);
  let said = 0;
  for (const line of cut.words) {
    if (line.start < said - 1e-6) throw new Error(`${where(line)}: "${line.text}" begins before the words before it end (${said} s)`);
    if (!(line.end > line.start) || line.end > cut.card.start + 1e-6) throw new Error(`${where(line)}: "${line.text}" must end after it begins and before the end card (${cut.card.start} s)`);
    if (!on(line.start, BAR / 4) || !on(line.end, BAR / 4)) throw new Error(`${where(line)}: "${line.text}" begins and ends on a beat (every ${BAR / 4} s)`);
    said = line.end;
  }
}

for (const cut of Object.values(CUTS)) checkCut(cut);
