# Recording a tracking session

A recording captures a few seconds of exactly what the engine was given on
your phone: every camera frame (in black and white, at the size the engine
works on), the readings of the motion sensors, and the poses the engine
answered with. Replayed on a computer it reproduces the session bit for bit,
so a tracking problem can be studied, and a fix checked, without the phone.

## Before you start

- Use the phone's normal browser (Safari on iPhone, Chrome on Android), up
  to date.
- Hold the phone upright (portrait) unless the problem only shows sideways.
- Ordinary room light. Point the camera at things with detail: a desk with
  objects on it, a bookshelf, a patterned floor. A blank wall gives the
  tracker nothing to hold on to (unless a blank wall is the problem you want
  to show).
- Each recording is a file of about 40 MB.
- The file contains the camera pictures. Look at what is in view before you
  record, and before you send the file to anyone.

## Making a recording

1. Open <https://funwayhq.github.io/quar_engine/record.html> on the phone.
2. Tap **Start camera**. Allow the camera. On an iPhone, also allow
   "Motion & Orientation Access" when asked; without it the recording has no
   sensor readings.
3. Wait for the bar at the top to show points being tracked. Tap **More** and
   check that "Motion sensors" says "Recording them". "Gyroscope" says
   "Checking" until you have moved the phone a little, then "In use". (On
   later visits it says "In use" at once: the page remembers how this
   phone's gyroscope is read, and the recording notes that it did.) Tap
   **More** again to close the panel.
4. Get into position for the movement you want to record.
5. Tap **Record 8 seconds**. Tracking restarts at that moment (the cube jumps
   back in front of you) and the bar counts down.
6. Make the movement. Keep going until the countdown ends.
7. The page packs the file, which takes a few seconds. Then tap
   **Share recording** (and choose AirDrop, Mail, a messenger...) or
   **Save recording** (it goes to the Downloads folder in the Files app).
8. Tap **Record again** for the next one.

## What makes a recording useful

Record one kind of movement per file, and note which is which (the file name
is the time it was made, so recording them in a fixed order is enough).

- **Holding still.** Stand, point at the scene, and hold the phone as still
  as you comfortably can for the whole 8 seconds.
- **Turning in place.** Without stepping, sweep the phone left and right
  (about a quarter turn in total, a couple of seconds each way), then up and
  down. This is the recording that reveals the camera's field of view and
  how the motion sensors line up with the camera.
- **Moving sideways.** Keep the phone pointing the same way and step about
  half a metre to the side, then back.
- **The situation that went wrong.** Whatever you were doing when the
  tracking misbehaved, done again.

Smooth, unhurried movement is best. Very fast movement blurs the picture and
tells us little.

## Getting the file to a computer

- iPhone to Mac: **Share recording** then AirDrop. The file arrives in the
  Mac's Downloads folder.
- Or **Save recording**, then send the file from the Files app (iPhone) or
  the Downloads app (Android) however you like.

## Replaying a recording

In a clone of this repository:

```bash
node tools/replay.mjs ~/Downloads/quar-recording-20261211-181500.zip
```

It reports whether the replay matches the poses recorded on the phone (it
must, with the same engine build), how steady the pose is, whether the engine
used the gyroscope, and how the camera's turning compares with the
gyroscope's.

To measure what you saw on the phone, how far a virtual object slides against
the picture:

```bash
node tools/replay.mjs recording.zip --slide
```

This follows points of the picture through the recording by their appearance
alone, pins a virtual object to each, and reports how far the engine's poses
let the objects shift against the picture from frame to frame and how far
they end up from their points. Points on things that move by themselves (the
feet of whoever holds the phone, a curtain) are left out, and the report says
how many. Add `--gyro off` to see the same without the gyroscope,
`--gyro-reading none` to have the engine work out how the gyroscope is read
from scratch where the page had remembered it (or `--gyro-reading webkit:38`
to start from a reading of your choice), `--smoothing 0.3` to try smoothing,
or `--csv frames.csv` for the engine's own account of every frame.

To see whether the engine's map shows a floor or a table top, as the
hit-testing and rocket demos look for one:

```bash
node tools/replay.mjs recording.zip --floor
```

This reports the level surfaces found among the mapped points (how far below
the starting position, on how many points) and how often the middle of the
picture, where the demos draw their ring, landed on one. With
`QUAR_FLOOR_FRAMES=1` in front of the command it lists those frames.

To find the camera's field of view from a "turning in place" recording:

```bash
node tools/replay.mjs recording.zip --fov-search
```

A recording is an ordinary zip: `session.json` plus the frames as `.pgm`
images, which most image viewers open.

Do not commit recordings to the repository: they contain pictures of wherever
they were made.
