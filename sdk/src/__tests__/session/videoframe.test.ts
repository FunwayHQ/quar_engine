/**
 * The camera's own frames read in the worker: made small, turned the right
 * way up, and which way that is told from the page's small picture of the
 * same frame.
 */

import {
  TURNS,
  chooseTurn,
  greyToRgba,
  likeness,
  pictureFor,
  planesOf,
  sameTurn,
  shrinkGrey,
  turnNoted,
  turned,
  type Grey,
  type Turn,
} from '../../session/engine/videoframe';
import { FakeFrame, scene, unturned } from './cameraFrames';

const name = (turn: Turn) => `${turn.rotation}${turn.flip ? ' mirrored' : ''}`;

describe('turned', () => {
  // 0 1 2
  // 3 4 5
  const picture: Grey = { grey: Uint8Array.from([0, 1, 2, 3, 4, 5]), width: 3, height: 2 };
  const cases: Array<[Turn, number[], number, number]> = [
    [{ rotation: 0, flip: false }, [0, 1, 2, 3, 4, 5], 3, 2],
    [{ rotation: 0, flip: true }, [2, 1, 0, 5, 4, 3], 3, 2],
    [{ rotation: 90, flip: false }, [3, 0, 4, 1, 5, 2], 2, 3],
    [{ rotation: 90, flip: true }, [0, 3, 1, 4, 2, 5], 2, 3],
    [{ rotation: 180, flip: false }, [5, 4, 3, 2, 1, 0], 3, 2],
    [{ rotation: 270, flip: false }, [2, 5, 1, 4, 0, 3], 2, 3],
    [{ rotation: 270, flip: true }, [5, 2, 4, 1, 3, 0], 2, 3],
  ];
  it.each(cases)('turns a picture clockwise, then mirrors it (%j)', (turn, grey, width, height) => {
    const out = turned(picture, turn);
    expect(Array.from(out.grey)).toEqual(grey);
    expect([out.width, out.height]).toEqual([width, height]);
  });

  it.each(TURNS.map((turn) => [name(turn), turn] as const))('undoes what a camera stored turned %s', (_, turn) => {
    const shown = scene(7, 4);
    const back = turned(unturned(shown, turn), turn);
    expect(Array.from(back.grey)).toEqual(Array.from(shown.grey));
    expect([back.width, back.height]).toEqual([7, 4]);
  });
});

describe('shrinkGrey', () => {
  it('averages each box of samples, reading rows by their stride from an offset', () => {
    // Two rows of four, then padding to a stride of six, after two bytes of something else.
    const data = Uint8Array.from([9, 9, 10, 20, 30, 40, 0, 0, 50, 60, 70, 81, 0, 0]);
    expect(Array.from(shrinkGrey(data, 2, 6, 4, 2, 2, 1))).toEqual([35, 55]);
    expect(Array.from(shrinkGrey(data, 2, 6, 4, 2, 4, 2))).toEqual([10, 20, 30, 40, 50, 60, 70, 81]);
  });

  it('makes grey from colour by the engine\'s own formula', () => {
    const red = Uint8Array.from([200, 0, 0, 255]);
    const blueFirst = Uint8Array.from([0, 0, 200, 255]); // BGRA: red in the third byte
    expect(shrinkGrey(red, 0, 4, 1, 1, 1, 1, [0, 1, 2])[0]).toBe((77 * 200) >> 8);
    expect(shrinkGrey(blueFirst, 0, 4, 1, 1, 1, 1, [2, 1, 0])[0]).toBe((77 * 200) >> 8);
  });

  it('makes a picture larger by repeating samples', () => {
    expect(Array.from(shrinkGrey(Uint8Array.from([1, 2]), 0, 2, 2, 1, 4, 1))).toEqual([1, 1, 2, 2]);
  });
});

describe('planesOf and pictureFor', () => {
  it('reads RGB frames to the very grey the engine would make of them', async () => {
    const shown = scene(16, 9);
    const planes = await planesOf(new FakeFrame(shown, 'BGRA'));
    const picture = pictureFor(planes, { rotation: 0, flip: false }, 16, 9, false);
    expect(Array.from(picture.grey)).toEqual(Array.from(shown.grey));
    const rgba = greyToRgba(picture);
    expect(Array.from(rgba.slice(0, 8))).toEqual([shown.grey[0], shown.grey[0], shown.grey[0], 255, shown.grey[1], shown.grey[1], shown.grey[1], 255]);
  });

  it('stretches studio-range luma to the full range', async () => {
    const shown = scene(16, 9);
    const planes = await planesOf(new FakeFrame(shown, 'NV12', 0, false, { studio: true }));
    const picture = pictureFor(planes, { rotation: 0, flip: false }, 16, 9, true);
    for (let i = 0; i < shown.grey.length; i += 1) expect(Math.abs(picture.grey[i] - shown.grey[i])).toBeLessThanOrEqual(1);
  });

  it('refuses a format it cannot read', async () => {
    await expect(planesOf(new FakeFrame(scene(4, 4), 'NV21'))).rejects.toThrow('NV21');
  });

  it('reads into the buffer it is given, where that is large enough', async () => {
    const scratch = new Uint8Array(16 * 9 * 4);
    const planes = await planesOf(new FakeFrame(scene(16, 9), 'RGBA'), scratch);
    expect(planes.data).toBe(scratch);
    expect((await planesOf(new FakeFrame(scene(16, 9), 'RGBA'), new Uint8Array(4))).data.length).toBe(16 * 9 * 4);
  });
});

describe('chooseTurn', () => {
  const shown = scene(64, 36);
  // The page's small picture of the frame, made small its own way (every
  // other pixel), as a browser's scaling is not the worker's.
  const thumbnail: Grey = { grey: new Uint8Array(32 * 18), width: 32, height: 18 };
  for (let y = 0; y < 18; y += 1) for (let x = 0; x < 32; x += 1) thumbnail.grey[y * 32 + x] = shown.grey[2 * y * 64 + 2 * x];

  it.each(TURNS.map((turn) => [name(turn), turn] as const))('tells a frame stored turned %s, whatever the frame says of itself', async (_, turn) => {
    // The frame says nothing of how it is turned: the picture tells.
    const planes = await planesOf(new FakeFrame(unturned(shown, turn), 'NV12'));
    const found = chooseTurn(planes, thumbnail);
    expect(found.turn && sameTurn(found.turn, turn)).toBe(true);
    expect(found.likeness).toBeGreaterThan(0.9);
    expect(found.next).toBeLessThan(0.2);
    const picture = pictureFor(planes, turn, 64, 36, found.studio);
    expect(likeness(picture.grey, shown.grey)).toBeGreaterThan(0.99);
  });

  it('does not tell from a picture with nothing in it', async () => {
    const plain: Grey = { grey: new Uint8Array(32 * 18).fill(90), width: 32, height: 18 };
    const planes = await planesOf(new FakeFrame(shown, 'RGBA'));
    expect(chooseTurn(planes, plain).turn).toBeNull();
  });

  it('does not tell from a picture of something else', async () => {
    const other = scene(64, 36, 99);
    const planes = await planesOf(new FakeFrame(other, 'RGBA'));
    expect(chooseTurn(planes, thumbnail).turn).toBeNull();
  });

  it('takes luma for studio range from the frame\'s own word, or else from the page\'s picture', async () => {
    const studio = await planesOf(new FakeFrame(shown, 'NV12', 0, false, { studio: true }));
    const full = await planesOf(new FakeFrame(shown, 'NV12'));
    expect(chooseTurn(studio, thumbnail).studio).toBe(true);
    expect(chooseTurn(full, thumbnail).studio).toBe(false);
    // What the frame says is taken over what the picture says.
    const saysFull = await planesOf(new FakeFrame(shown, 'NV12', 0, false, { studio: true, fullRange: true }));
    expect(chooseTurn(saysFull, thumbnail).studio).toBe(false);
    // RGB has no studio range.
    expect(chooseTurn(await planesOf(new FakeFrame(shown, 'RGBA')), thumbnail).studio).toBe(false);
  });
});

describe('turnNoted', () => {
  it('reads what a frame says of its turn, to the nearest quarter, or nothing', () => {
    expect(turnNoted({})).toEqual({ rotation: 0, flip: false });
    expect(turnNoted({ rotation: 90, flip: true })).toEqual({ rotation: 90, flip: true });
    expect(turnNoted({ rotation: -90 })).toEqual({ rotation: 270, flip: false });
    expect(turnNoted({ rotation: 450 })).toEqual({ rotation: 90, flip: false });
  });
});
