/**
 * Asking an iPhone for its motion sensors: once granted, for good; refused
 * (a start that was not in a tap), asked for again with the next. And their
 * events, 60 a second, heard only while somebody wants them.
 */
import { currentMotionWatcher, watchMotion, watchOrientation } from '../../session/engine/sensors';

const kinds = ['DeviceMotionEvent', 'DeviceOrientationEvent'] as const;
let answer: () => Promise<string>;
const asked = jest.fn(() => answer());

beforeAll(() => {
  for (const kind of kinds) (window as unknown as Record<string, unknown>)[kind] = Object.assign(class extends Event {}, { requestPermission: asked });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterAll(() => jest.restoreAllMocks());

const turn = () => window.dispatchEvent(Object.assign(new Event('devicemotion'), { rotationRate: { alpha: 1, beta: 2, gamma: 3 } }));
const tilt = () => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 1, beta: 2, gamma: 3 }));

it('asks again after a refusal, not after a yes, and listens only while a tracker is fed', async () => {
  const rates = jest.fn();
  const tilts = jest.fn();
  const motionSink = { push_rotation_rate: rates };
  const tiltSink = { push_orientation: tilts };

  // A start outside a tap: iOS refuses to ask.
  answer = () => Promise.reject(new DOMException('Requesting device motion access requires a user gesture', 'NotAllowedError'));
  const [motion, orientation] = await Promise.all([watchMotion(), watchOrientation()]);
  motion.feed(motionSink);
  orientation.feed(tiltSink);
  turn();
  tilt();
  expect(rates).not.toHaveBeenCalled();
  // One question for both sensors, of both kinds.
  expect(asked).toHaveBeenCalledTimes(2);

  // From a tap, and yes.
  answer = () => Promise.resolve('granted');
  const again = await Promise.all([watchMotion(), watchOrientation()]);
  expect(again).toEqual([motion, orientation]);
  expect(asked).toHaveBeenCalledTimes(4);
  turn();
  tilt();
  expect([rates.mock.calls.length, tilts.mock.calls.length]).toEqual([1, 1]);
  await watchMotion();
  turn();
  // Heard once, however often it was asked for.
  expect(rates).toHaveBeenCalledTimes(2);
  expect(asked).toHaveBeenCalledTimes(4);

  // The session over: nobody listens, until the next one.
  const removed = jest.spyOn(window, 'removeEventListener');
  motion.unfeed(motionSink);
  orientation.unfeed(tiltSink);
  expect(removed.mock.calls.map(([type]) => type)).toEqual(['devicemotion', 'deviceorientation']);
  const { readings } = motion;
  turn();
  expect(currentMotionWatcher()?.readings).toBe(readings);
  motion.feed(motionSink);
  turn();
  expect(rates).toHaveBeenCalledTimes(3);
});
