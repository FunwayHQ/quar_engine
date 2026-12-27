---
title: Checking a phone's gyroscope against its own camera, in the browser
heading: The gyroscope, checked against the picture
summary: A browser hands a page the phone's turn rates, but not which axis each number is about, nor how late its camera frames come. How QUAR's engine weighs every way of reading the gyroscope against what the camera sees, and what went wrong before it did.
description: How QUAR Engine comes to trust a phone's gyroscope in the browser: 28 ways of reading its rates weighed against the camera's matches, and why never against an orientation.
published: 2026-12-20
checked: 2026-12-20
---

QUAR's makers wrote this note, about the engine as it stands on the day shown above. Where it gives a figure, the figure comes from a simulated room with a known answer or from a recording made on an iPhone and replayed on a laptop, as it says; the code and the tests it names are in the [repository](https://github.com/FunwayHQ/quar_engine).

## Why a camera needs a gyroscope

One camera cannot always tell a turn from a step to the side. A phone that slides past a flat wall, or past a scene that is far away, sees much the same picture move as a phone that turns: every point slides across the view together. Over a floor that fills the picture the camera alone gets it badly wrong. In the simulated floor session, tracked by the camera only, the orientation ends up to 22 degrees off and the position nowhere near; with the gyroscope the same path is tracked to 0.3 degrees and 3% of the distance. On the recordings from an iPhone, the camera alone ends 5 to 21 degrees from the gyroscope over a floor, round a shelf and past a desk.

A gyroscope measures the turn directly, so whatever of the picture's motion is not the turn has to be travel. The trouble is getting it from the browser in a form that can be trusted.

## What the browser hands over

A page hears the gyroscope through the `devicemotion` event: `rotationRate`, three numbers called `alpha`, `beta` and `gamma`, in degrees a second, as the [W3C's specification](https://www.w3.org/TR/orientation-event/) has it. Two things about them cannot be taken on trust.

- **Which axis each number is about.** The specification's draft of 18 November 2026 makes `alpha` the rate about the phone's X axis, `beta` about Y and `gamma` about Z, and Safari on the iPhone gives them that way. QUAR was first written expecting `alpha` to be the turn about Z, and found on the iPhone that it is not. A page that converts the numbers itself bakes one guess in.
- **When.** The event carries the time it was delivered, and a camera frame carries the time it was taken, but the two do not line up: on the iPhone recordings a frame shows the motion of about 40 milliseconds earlier, by the gyroscope's clock (the engine finds 27 to 42). Compare a frame with the wrong stretch of readings and a turn seems to start late, or to have finished early.

So the page converts nothing. It hands the rates over exactly as the browser gives them, with the time and the screen's angle (`push_rotation_rate`), and gives each camera frame with the time it was taken (`process_frame_at`, from `requestVideoFrameCallback`). The engine works out the rest.

## Every way of reading it, weighed

The engine keeps 28 ways of reading the gyroscope: two axis orders, and fourteen delays for each, from 20 milliseconds early to 150 late. For each, it keeps a record of how far the phone has turned since the tracker's keyframe, the frame it measures motion from.

Each frame, the tracker matches points between the keyframe and the picture now, and its own fit decides which matches to believe. Each way of reading the gyroscope is then asked a plain question about those matches: does its turn explain them, either alone or with a direction of travel fitted to it? With the turn given, the travel needs only two matches to fix, so the question is quick to answer.

A reading is put to use once it has explained 90% of the matches over ten frames' worth of turning, has failed in at most 15% of the frames, and the other axis order is clearly worse. It is dropped again if it falls under 85% or fails more often than that. The delay chosen is the one that costs least, with a preference for the usual 40 milliseconds that fades as evidence comes in, since the picture only says much about the delay while the turn speeds up or slows down. The evidence itself fades too, so the delay keeps settling, and a gyroscope that stops agreeing is dropped.

`gyro_status()` says where it stands: none, checking, used or rejected. `gyro_waiting_for()` says why it is still checking: the phone has hardly turned, so every reading says the same; readings have come more than 100 milliseconds apart, which leaves holes in the record; fewer than 20 matches; or frames without their time.

## Never against an orientation

Until 12 December 2026 the gyroscope was held to something else: the camera's own account of how far it had turned. That looks reasonable and is wrong. It is exactly where the camera is wrong that the gyroscope is needed. A camera sliding past a desk read its travel as a turn, the gyroscope rightly said there was no turn, and the gyroscope was rejected: on that recording it was said to account for 1% of the camera's turning. Tracking by the camera alone then leapt 20 to 73 pixels for eight frames.

The fix was to check the gyroscope against the evidence, the matches, rather than against another estimate that can share the very mistake. The witnesses that check needed were taken out of the code, and a test holds it: `sliding_past_a_wall_does_not_turn_the_gyroscope_away`.

## Coming into use without a jump

By the time a reading is trusted, the camera has been tracking by itself for a while, and its orientation may be off. If it differs from the gyroscope's record by more than half a degree, the orientation is replaced, and the position is moved with it, so that the typical point straight ahead is seen where it was. The turn taken back was travel, so the position has to take it up. Replacing the orientation alone made everything placed so far step across the picture: 19.8 pixels in simulation, 7.7 on a recording past a desk.

## What it does once in use

- **A witness to the turn.** Whatever the picture's motion shows beyond the gyroscope's turn is travel. While the travel is small the pose is a mixture of the two explanations, turned and turned-and-travelled, so that nothing steps as one gives way to the other.
- **The rotation held to it.** While the phone travels, the rotation the picture gives is held to the gyroscope's within 0.03 degrees. Held loosely, at 0.15, the orientation wandered up to 4.6 degrees from the gyroscope's own record over a recording; now it stays within 0.2.
- **Leading the picture through a brisk turn.** The tracker follows points from frame to frame by optical flow, which loses half of them once the picture moves 18 to 20 pixels a frame. Where the gyroscope's turn moves the picture 25 pixels or more, each point is looked for where the turn takes it, not where it was. In a simulated hall, a door stood on the floor, walked through and looked back at in a half turn of two and a half seconds was 2.1 to 24.8 pixels off at worst at thirty frames a second (10.0 to 26.4 before), and 2.2 to 19.6 at twenty and fifteen (79.6 to 113.4 before).
- **When there is no picture.** With nothing to see, the orientation follows the gyroscope alone. A gyroscope that is contradicted changes nothing at all: tracking is then the same, to the last bit, as tracking by the camera only, and a test holds that too.

## Remembered for next time

Weighing takes a few seconds of turning. A page can hand the engine what it found last time (`set_gyro_reading`, before the first reading), and the gyroscope is then in use from the first frame. It stays on trial: a wrong one is dropped within half a second, and the right one found. QUAR's AR session keeps the reading on the device for the next visit.

## Where it falls short

- **Readings that come too seldom.** A page busy on the main thread is handed fewer sensor readings: on a Samsung Galaxy A51, with the tracker on the page, five or six a second with gaps of up to 380 milliseconds, and the gyroscope never left "checking". QUAR's session therefore runs the tracker in a worker on Chromium's browsers; on the A51 the readings then came 60 a second, and the gyroscope was in use there for the first time.
- **No bias is allowed for here.** iOS and Android hand over rates with their bias taken out (0.05 degrees a second measured on the iPhone). A browser that handed out raw, biased rates would show as a slow drift while standing still. (Since version 0.7.2, of 27 December 2026, once the world is in metres a solver works the camera and both motion sensors out together, and finds what the gyroscope reads too much. The check in this note comes before it, as described.)
- **One phone's worth of evidence.** The delay and the axis order have been found on recordings from one iPhone, and the A51 once; most of the figures above are from simulated rooms.

## Sources

- [Device Orientation and Motion](https://www.w3.org/TR/orientation-event/), the W3C's specification, in its draft of 18 November 2026: `rotationRate`, its three getters and its unit.
- In QUAR's repository: the gyroscope's code, [`src/tracker/gyro.rs`](https://github.com/FunwayHQ/quar_engine/blob/main/src/tracker/gyro.rs), and how the tracker uses it, [`src/tracker/tracker_6dof/keyframe.rs`](https://github.com/FunwayHQ/quar_engine/blob/main/src/tracker/tracker_6dof/keyframe.rs); the simulated sessions, [`tests/tracker_ground_truth.rs`](https://github.com/FunwayHQ/quar_engine/blob/main/tests/tracker_ground_truth.rs) and [`tests/door_ground_truth.rs`](https://github.com/FunwayHQ/quar_engine/blob/main/tests/door_ground_truth.rs); and the [changelog](https://github.com/FunwayHQ/quar_engine/blob/main/CHANGELOG.md).
- [How QUAR is built](../architecture/), where the gyroscope's place in a frame's work is drawn.
