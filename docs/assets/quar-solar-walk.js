/**
 * The solar system on your street: what the walk is, with no Three.js and
 * nothing of the page, so that Node can run it.
 *
 * The Sun and the eight planets at one scale for sizes and distances alike,
 * as the walks laid out along real streets have them: the Sun where it is
 * put down, each planet along one bearing at its mean distance from the Sun,
 * Neptune at the end of a walk of about 300 m, 1 km or 3 km. At 1 km the Sun
 * is a ball 31 cm across, and the Earth a grain 2.8 mm across 33 m from it.
 *
 * Light leaves the Sun when it is put down and travels at its own speed at
 * the same scale (6.7 cm a second on the walk of 1 km): a person walking
 * gets to the Earth well before it. Each planet reached is stamped in a
 * passport kept on the device (`Passport`).
 *
 * The figures are NASA's and JPL's: mean diameters, and mean distances from
 * the Sun (the semi-major axes of JPL's mean elements for J2000), so that
 * Neptune sits at 30.07 times the Earth's distance.
 */

/** Kilometres in an astronomical unit, the Earth's mean distance from the Sun. */
export const AU_KM = 149_597_870.7;
/** The speed of light, kilometres a second. */
export const LIGHT_KM_S = 299_792.458;
/** Seconds light takes to cross one astronomical unit (8 min 19 s). */
export const LIGHT_S_PER_AU = AU_KM / LIGHT_KM_S;
/** Neptune's mean distance from the Sun, in astronomical units: the end of the walk. */
export const NEPTUNE_AU = 30.06992276;

/** The walks to choose from: how far Neptune is from the Sun, in metres. */
export const WALKS = [
  { id: 'short', metres: 300, name: 'About 300 m', words: 'about 300 m' },
  { id: 'km', metres: 1000, name: '1 km', words: '1 km' },
  { id: 'long', metres: 3000, name: '3 km', words: '3 km' },
];
export const WALK_BY_ID = Object.fromEntries(WALKS.map((walk) => [walk.id, walk]));

/** How near a planet a person must come to have reached it, in metres, at least and at most. */
export const REACH = { least: 1, most: 5 };

/**
 * The Sun and the planets, from the Sun out. `au` is the mean distance from
 * the Sun; `tilt` the axial tilt in degrees (what the rings and the moons
 * near a planet lie along); `day` and `year` in words; `moons` the larger
 * ones, each its mean diameter, the radius of its orbit and how long one
 * orbit takes (`backwards` where it goes round against its planet's turn).
 */
export const BODIES = [
  {
    id: 'sun', name: 'The Sun', called: 'the Sun', diameterKm: 1_392_700, au: 0, tilt: 7.25, colour: '#ffc24a',
    day: 'About 25 days at its middle, 34 near its poles',
    year: null,
    fact: 'It holds 99.86% of all the mass in the solar system. A million Earths would fit inside it.',
    moons: [],
  },
  {
    id: 'mercury', name: 'Mercury', called: 'Mercury', diameterKm: 4_879, au: 0.38709927, tilt: 0.03, colour: '#b9aea2',
    day: '176 Earth days, sunrise to sunrise', year: '88 Earth days',
    fact: 'From one sunrise to the next takes two of its years. Its days reach 430 °C, its nights fall to −180 °C.',
    moons: [],
  },
  {
    id: 'venus', name: 'Venus', called: 'Venus', diameterKm: 12_104, au: 0.72333566, tilt: 177.4, colour: '#e8cf91',
    day: '117 Earth days, sunrise to sunrise', year: '225 Earth days',
    fact: 'It turns backwards, so the Sun rises in the west, and so slowly that a day is longer than half its year. Its thick air keeps it at 465 °C, hotter than Mercury.',
    moons: [],
  },
  {
    id: 'earth', name: 'Earth', called: 'the Earth', diameterKm: 12_742, au: 1.00000261, tilt: 23.44, colour: '#5aa6ff',
    day: '24 hours', year: '365¼ days',
    fact: 'Sunlight takes 8 minutes 19 seconds to get here. The Moon, a little over a quarter as wide as the Earth, goes round it 30 Earth widths away.',
    moons: [
      // The Moon goes round near the plane of the Earth's orbit, not its equator.
      { id: 'moon', name: 'the Moon', diameterKm: 3_474.8, orbitKm: 384_400, days: 27.32, level: true },
    ],
  },
  {
    id: 'mars', name: 'Mars', called: 'Mars', diameterKm: 6_779, au: 1.52371034, tilt: 25.19, colour: '#e07a4a',
    day: '24 hours 40 minutes', year: '687 Earth days',
    fact: 'Olympus Mons, a volcano two and a half times as high as Everest, stands on it. Its two moons, Phobos and Deimos, are only 22 and 12 km across.',
    moons: [
      { id: 'phobos', name: 'Phobos', diameterKm: 22.5, orbitKm: 9_376, days: 0.3189 },
      { id: 'deimos', name: 'Deimos', diameterKm: 12.4, orbitKm: 23_463, days: 1.2624 },
    ],
  },
  {
    id: 'jupiter', name: 'Jupiter', called: 'Jupiter', diameterKm: 139_820, au: 5.202887, tilt: 3.13, colour: '#e3b98a',
    day: '9 hours 56 minutes', year: '11.9 Earth years',
    fact: 'It is two and a half times as massive as all the other planets together. The Great Red Spot is a storm wider than the Earth.',
    moons: [
      { id: 'io', name: 'Io', diameterKm: 3_643.2, orbitKm: 421_700, days: 1.769 },
      { id: 'europa', name: 'Europa', diameterKm: 3_121.6, orbitKm: 671_034, days: 3.551 },
      { id: 'ganymede', name: 'Ganymede', diameterKm: 5_268.2, orbitKm: 1_070_412, days: 7.155 },
      { id: 'callisto', name: 'Callisto', diameterKm: 4_820.6, orbitKm: 1_882_709, days: 16.689 },
    ],
  },
  {
    id: 'saturn', name: 'Saturn', called: 'Saturn', diameterKm: 116_460, au: 9.53667594, tilt: 26.73, colour: '#ead49a',
    day: '10 hours 34 minutes', year: '29.5 Earth years',
    fact: 'Its rings span 270,000 km, yet are mostly about ten metres thick. The planet itself is less dense than water.',
    moons: [
      { id: 'tethys', name: 'Tethys', diameterKm: 1_062.2, orbitKm: 294_619, days: 1.888 },
      { id: 'dione', name: 'Dione', diameterKm: 1_122.8, orbitKm: 377_396, days: 2.737 },
      { id: 'rhea', name: 'Rhea', diameterKm: 1_527.6, orbitKm: 527_108, days: 4.518 },
      { id: 'titan', name: 'Titan', diameterKm: 5_149.5, orbitKm: 1_221_870, days: 15.945 },
    ],
    // The main rings, by distance from Saturn's middle (km): C, B, then the
    // Cassini Division, then A.
    rings: { inner: 74_658, outer: 136_775, bands: [[74_658, 92_000, 0.18], [92_000, 117_580, 0.85], [117_580, 122_170, 0.06], [122_170, 136_775, 0.55]] },
  },
  {
    id: 'uranus', name: 'Uranus', called: 'Uranus', diameterKm: 50_724, au: 19.18916464, tilt: 97.77, colour: '#9fe0e8',
    day: '17 hours 14 minutes', year: '84 Earth years',
    fact: 'It rolls round the Sun on its side, tipped 98 degrees: each pole has 42 years of daylight, then 42 years of night.',
    moons: [
      { id: 'miranda', name: 'Miranda', diameterKm: 471.6, orbitKm: 129_390, days: 1.413 },
      { id: 'ariel', name: 'Ariel', diameterKm: 1_157.8, orbitKm: 191_020, days: 2.52 },
      { id: 'umbriel', name: 'Umbriel', diameterKm: 1_169.4, orbitKm: 266_000, days: 4.144 },
      { id: 'titania', name: 'Titania', diameterKm: 1_576.8, orbitKm: 435_910, days: 8.706 },
      { id: 'oberon', name: 'Oberon', diameterKm: 1_522.8, orbitKm: 583_520, days: 13.463 },
    ],
  },
  {
    id: 'neptune', name: 'Neptune', called: 'Neptune', diameterKm: 49_244, au: NEPTUNE_AU, tilt: 28.32, colour: '#4f7dff',
    day: '16 hours 6 minutes', year: '165 Earth years',
    fact: 'Its winds are the fastest in the solar system, over 2,000 km an hour. It was found by mathematics in 1846, and has gone round the Sun only once since.',
    moons: [
      // Triton goes round backwards, on an orbit tipped well away from Neptune's middle.
      { id: 'triton', name: 'Triton', diameterKm: 2_706.8, orbitKm: 354_759, days: 5.877, backwards: true, tipped: 23 },
    ],
  },
];
export const BODY_BY_ID = Object.fromEntries(BODIES.map((body) => [body.id, body]));
/** The planets alone, from Mercury out. */
export const PLANETS = BODIES.slice(1);

/** How fast the moons go round, against their real pace: an hour a second. */
export const MOONS_FASTER = 3600;

/** A walk's measures: the model's metres for anything in kilometres or astronomical units. */
export class WalkScale {
  constructor(walk = WALK_BY_ID.km) {
    this.walk = typeof walk === 'string' ? (WALK_BY_ID[walk] ?? WALK_BY_ID.km) : walk;
    /** Metres of the walk for one astronomical unit. */
    this.metresPerAu = this.walk.metres / NEPTUNE_AU;
    /** Metres of the walk for one kilometre of space. */
    this.metresPerKm = this.metresPerAu / AU_KM;
    /** How fast light goes at this scale, in metres a second. */
    this.lightSpeed = this.metresPerAu / LIGHT_S_PER_AU;
  }

  /** How wide a body is on the walk, in metres. */
  size(body) {
    return body.diameterKm * this.metresPerKm;
  }

  /** How far a body is from the Sun on the walk, in metres. */
  distance(body) {
    return body.au * this.metresPerAu;
  }

  /** How long light takes from the Sun to a body, in seconds (the same at every scale). */
  lightTime(body) {
    return body.au * LIGHT_S_PER_AU;
  }

  /** How near a planet a person must come to have reached it: half the gap to its nearer neighbour, within `REACH`. */
  reach(index) {
    const here = this.distance(BODIES[index]);
    const gaps = [];
    if (index > 0) gaps.push(here - this.distance(BODIES[index - 1]));
    if (index < BODIES.length - 1) gaps.push(this.distance(BODIES[index + 1]) - here);
    return Math.min(REACH.most, Math.max(REACH.least, Math.min(...gaps) / 2));
  }
}

/** A length in metres in words: 0.3 mm, 2.8 mm, 3.1 cm, 31 cm, 1.2 m, 33 m, 1 km. */
export function lengthWords(metres) {
  if (!Number.isFinite(metres)) return '';
  if (metres < 0.001) return `${(metres * 1000).toFixed(2)} mm`;
  if (metres < 0.01) return `${(metres * 1000).toFixed(1)} mm`;
  if (metres < 0.1) return `${(metres * 100).toFixed(1)} cm`;
  if (metres < 1) return `${Math.round(metres * 100)} cm`;
  if (metres < 10) return `${metres.toFixed(1)} m`;
  if (metres < 999.5) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0).replace(/\.0$/, '')} km`;
}

/** A time in seconds in words: 3 min 13 s, 1 h 19 min. */
export function timeWords(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  const m = Math.round(s / 60);
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** A distance in space in words: 57.9 million km, 1.43 billion km. */
export function spaceWords(km) {
  if (km >= 1e9) return `${(km / 1e9).toFixed(2)} billion km`;
  if (km >= 1e6) return `${(km / 1e6).toFixed(1)} million km`;
  return `${Math.round(km).toLocaleString('en-GB')} km`;
}

/** The facts about a body, in words, for its card. */
export function factsOf(body) {
  const rows = [['Across', `${Math.round(body.diameterKm).toLocaleString('en-GB')} km`]];
  if (body.id === 'sun') rows[0][1] += ', 109 times the Earth';
  rows.push([body.id === 'sun' ? 'Turns once in' : 'A day', body.day]);
  if (body.year) rows.push(['A year', body.year]);
  if (body.au > 0) {
    rows.push(['From the Sun', `${spaceWords(body.au * AU_KM)}, ${body.au < 10 ? body.au.toFixed(2) : body.au.toFixed(1)} times the Earth's distance`]);
    rows.push(['Sunlight takes', timeWords(body.au * LIGHT_S_PER_AU)]);
  }
  return rows;
}

/** A day as the device has it: 2026-12-21. */
export function dayOf(when = new Date()) {
  return `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
}

/**
 * One walk: the Sun put down, the planets reached on the way, and the light
 * that left the Sun. The page hands it the time and how far the camera is
 * from each body (in metres along the ground); it says what happened
 * (`take()`).
 *
 * Events: `reached` `{ body, index, beat, lightIn }` (`beat` where the
 * person got there before the light, `lightIn` the seconds it still needs),
 * `light` `{ body, index, after }` (the light has reached a body; `after`
 * whether the person was there first), `sent` (light sent again), `done`
 * (Neptune reached).
 */
export class Walk {
  constructor(walk = 'km') {
    this.scale = new WalkScale(walk);
    this.started = null;
    this.lightFrom = null;
    this.reached = [];
    this.reachedAt = {};
    this.lit = [];
    this.events = [];
  }

  /** The Sun put down at `now` (milliseconds): the light leaves it then. */
  start(now) {
    this.started = now;
    this.lightFrom = now;
    this.reached = [0];
    this.reachedAt = { sun: now };
    this.lit = [0];
    this.events = [];
  }

  /** Light sent from the Sun again, at `now`. */
  sendLight(now) {
    if (this.started === null) return;
    this.lightFrom = now;
    this.lit = [0];
    this.events.push({ type: 'sent' });
  }

  get placed() {
    return this.started !== null;
  }

  /** How far the light has gone from the Sun at `now`, in metres of the walk. */
  lightOut(now) {
    if (this.lightFrom === null) return 0;
    return Math.max(0, (now - this.lightFrom) / 1000) * this.scale.lightSpeed;
  }

  /** The planet farthest out that has been reached (0 for the Sun). */
  get farthest() {
    return Math.max(0, ...this.reached);
  }

  /** The next planet to walk to: the first beyond the farthest reached, or null once Neptune is. */
  get next() {
    const index = this.farthest + 1;
    return index < BODIES.length ? index : null;
  }

  /**
   * A step: `distances[i]` is how far the camera is from body `i` along the
   * ground, in metres (null where not known).
   */
  step(now, distances) {
    if (this.started === null) return;
    const out = this.lightOut(now);
    for (let i = 1; i < BODIES.length; i += 1) {
      const body = BODIES[i];
      if (!this.lit.includes(i) && out >= this.scale.distance(body)) {
        this.lit.push(i);
        this.events.push({ type: 'light', body: body.id, index: i, after: this.reached.includes(i) });
      }
    }
    for (let i = 1; i < BODIES.length; i += 1) {
      if (this.reached.includes(i)) continue;
      const far = distances?.[i];
      if (far === null || far === undefined || !(far <= this.scale.reach(i))) continue;
      const body = BODIES[i];
      this.reached.push(i);
      this.reachedAt[body.id] = now;
      const lightIn = (this.scale.distance(body) - out) / this.scale.lightSpeed;
      this.events.push({ type: 'reached', body: body.id, index: i, beat: !this.lit.includes(i), lightIn: Math.max(0, lightIn) });
      if (i === BODIES.length - 1) this.events.push({ type: 'done' });
    }
  }

  /** What happened since the last call. */
  take() {
    const events = this.events;
    this.events = [];
    return events;
  }

  state(now) {
    return {
      walk: this.scale.walk.id,
      placed: this.placed,
      reached: this.reached.map((i) => BODIES[i].id),
      next: this.next === null ? null : BODIES[this.next].id,
      lit: this.lit.map((i) => BODIES[i].id),
      lightOut: this.lightOut(now),
    };
  }
}

const PASSPORT_KEY = 'quar-solar-passport';

/**
 * The passport: each planet reached stamped with the day, kept on the
 * device (`localStorage`), with how many times and on which walks; and how
 * many walks have been begun.
 */
export class Passport {
  constructor(storage = null) {
    this.storage = storage;
    this.stamps = {};
    this.walks = 0;
    this.read();
  }

  read() {
    if (!this.storage) return;
    try {
      const kept = JSON.parse(this.storage.getItem(PASSPORT_KEY) || 'null');
      if (!kept || typeof kept !== 'object') return;
      if (kept.stamps && typeof kept.stamps === 'object') {
        for (const body of PLANETS) {
          const entry = kept.stamps[body.id];
          if (!entry || typeof entry.first !== 'string') continue;
          const times = Math.floor(Number(entry.times));
          this.stamps[body.id] = {
            first: entry.first,
            last: typeof entry.last === 'string' ? entry.last : entry.first,
            times: times > 0 ? times : 1,
            walks: Array.isArray(entry.walks) ? entry.walks.filter((w) => w in WALK_BY_ID) : [],
          };
        }
      }
      const walks = Math.floor(Number(kept.walks));
      this.walks = walks > 0 ? walks : 0;
    } catch {
      this.stamps = {};
      this.walks = 0;
    }
  }

  write() {
    if (!this.storage) return;
    try {
      this.storage.setItem(PASSPORT_KEY, JSON.stringify({ version: 1, stamps: this.stamps, walks: this.walks }));
    } catch {
      // A full or refused store: the passport lasts this visit.
    }
  }

  /** A walk begun (the Sun put down). */
  noteWalk() {
    this.walks += 1;
    this.write();
  }

  /** `id` reached on a walk of `walk`: whether it is its first stamp, and how many planets are stamped. */
  stamp(id, walk, when = new Date()) {
    if (!PLANETS.some((body) => body.id === id)) return { first: false, stamped: this.stamped };
    const before = this.stamps[id];
    const day = dayOf(when);
    const entry = before ? { ...before, walks: [...before.walks] } : { first: day, last: day, times: 0, walks: [] };
    entry.times += 1;
    entry.last = day;
    if (walk in WALK_BY_ID && !entry.walks.includes(walk)) entry.walks.push(walk);
    this.stamps[id] = entry;
    this.write();
    return { first: !before, stamped: this.stamped };
  }

  get stamped() {
    return Object.keys(this.stamps).length;
  }

  /** Every planet, from Mercury out, with its stamp or null. */
  entries() {
    return PLANETS.map((body) => ({ body, stamp: this.stamps[body.id] ?? null }));
  }
}
