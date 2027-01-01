/** A page's own made-up room in place of the painted one: who draws, and when. */

import { furnishMadeUpRoom, roomPainter } from '../../session/preview/furnished';
import type { MadeUpRoomPainter } from '../../session/preview/furnished';
import { RoomPainter } from '../../session/preview/painter';

jest.mock('../../session/preview/painter', () => ({
  RoomPainter: jest.fn().mockImplementation((context?: unknown) => ({ painted: true, context })),
}));

const brought = { canvas: {}, dispose: jest.fn() } as unknown as MadeUpRoomPainter;
const context = { drawingBufferWidth: 2 } as unknown as WebGL2RenderingContext;

afterEach(() => {
  furnishMadeUpRoom(null);
  jest.clearAllMocks();
});

describe('the made-up room, furnished', () => {
  it('is the painted one unless a page brings another', () => {
    expect(roomPainter(context)).toMatchObject({ painted: true, context });
    expect(RoomPainter).toHaveBeenCalledTimes(1);
  });

  it('is the page\'s own, asked for with each start, on the context that will draw it', () => {
    const source = jest.fn(() => brought);
    furnishMadeUpRoom(source);
    expect(roomPainter()).toBe(brought);
    expect(roomPainter(context)).toBe(brought);
    expect(source.mock.calls).toEqual([[undefined], [context]]);
    expect(RoomPainter).not.toHaveBeenCalled();
    furnishMadeUpRoom(null);
    expect(roomPainter()).toMatchObject({ painted: true });
  });

  it('is the painted one where the page has none ready, and where its own fails', () => {
    furnishMadeUpRoom(() => null);
    expect(roomPainter()).toMatchObject({ painted: true });
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    furnishMadeUpRoom(() => { throw new Error('no graphics'); });
    expect(roomPainter(context)).toMatchObject({ painted: true, context });
    expect(warned).toHaveBeenCalledTimes(1);
    warned.mockRestore();
  });
});
