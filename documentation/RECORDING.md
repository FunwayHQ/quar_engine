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
- A recording lasts 8 seconds unless you set it longer (up to 30) with
  **Length**, above the Record button, and makes a file of about 5 MB for each second.
- The file contains the camera pictures. Look at what is in view before you
  record, and before you send the file to anyone.

## Making a recording

1. Open <https://engine.quar.pro/record.html> on the phone.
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
5. Tap **Record 8 seconds** (or as many as you set). Tracking restarts at
   that moment (the cube jumps back in front of you) and the bar counts down.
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

For the surfaces the engine finds (floors, table tops, walls), three more
are worth having. Each wants a step or so of travel: a surface is found
only while the phone moves past it.

- **A floor with a table on it.** Look down at both and step sideways.
- **A wall with things on it** (pictures, shelves, a door). Face it and step
  sideways.
- **A corner of a room**, where two walls and the floor meet, swept in one
  go without turning right away from what you began with.

For distances in metres, which the engine measures with the accelerometer,
one more:

- **A code of known size, swayed past.** Print
  <https://engine.quar.pro/assets/quar-measuring-sheet.svg> at actual size
  (100%, not "fit to page"), and check that the line at its foot is 10 cm
  long; if it is not, measure the code (from the outer edge of one black
  corner square to the outer edge of the other) and note that. Lay it flat
  or fix it to a wall, set **Length** to 20 seconds, and
  come near enough for the hint to say the code is about 100 pixels across
  (40 to 60 cm away). Then record while swaying the phone side to side, a
  hand's width or two, for about ten seconds, and step back and forth for
  the rest. The code says how far away things really are, which is what the
  accelerometer's answer is checked against.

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
or `--csv frames.csv` for the engine's own account of every frame (how it
explained the frame, how many mapped points the pose rests on, and in the
last two columns how many followed points it put back on their map points
or parted from them).

To measure the same of what a page puts down, hung on the engine's anchors
all over the picture as the recording runs, with the tracker's corrections
eased (as pages have them) and without:

```bash
node tools/replay.mjs recording.zip --held
```

A session's figures swing with the frame it starts at: judge a change over
several starts (`--from 6` leaves out the first six frames), never one.

To see which floors, table tops and walls the engine finds in its map:

```bash
node tools/replay.mjs recording.zip --surfaces
```

This lists the surfaces (level or upright, on how many points, how wide,
from which frame on, and those that did not last) and says how often the
middle of the picture, where the demos draw their ring, landed on a surface,
on a level patch of points that is no surface yet, or on a floor or wall
continued past what is mapped of it. With `QUAR_SURFACE_FRAMES=1` in front
of the command it says so frame by frame. (`--floor` is the older name for
this report.)

To see when the engine put its world in metres, and by how much:

```bash
node tools/replay.mjs recording.zip --metres on
```

A recording made from 2026-12-14 on (format version 4) notes that the
accelerometer's readings went to the engine, and they are given to it again
in the replay unless `--metres off`. With `QUAR_METRES=1` in front of the
command it lists what they made of the size of a unit, second by second.

To check those metres against a QR code of known size in view (the sheet
above has one 14 cm wide):

```bash
node tools/replay.mjs recording.zip --code-size 14
```

The engine's own QR reader finds the code in every frame, and its size says
how far the camera was from it. The code is placed in the engine's world by
the poses of the replay, and the report gives two measures of a true metre
there, once the world is in metres: the code's width against its true width,
and the camera's distance to it by the engine against the distance its size
gives. Near 1 is right; 0.93 would mean the engine's metres come out 7%
short. The frames before the world was put in metres are measured apart, in
the engine's own units. With `QUAR_CODE_FRAMES=1` in front of the command it
lists every frame.

A recording made from 2026-12-13 on (format version 3) also says which
readings of the orientation sensor the engine had been given before each
frame, and what it then took to be up. The replay follows that to the letter
and reports whether "up" and the number of surfaces come out as they did on
the phone. Older recordings have the readings but not that account, so
their surfaces are close to what the phone would have found, not certain to
be the same.

A recording made from 2027-01-01 on also says in which order the readings of
the two sensors were given. One made before may replay a little away from the
poses the phone showed, where the page was busy and missed readings and
pictures: the report then says that it DIFFERS, though the engine is the same.

To find the camera's field of view from a "turning in place" recording:

```bash
node tools/replay.mjs recording.zip --fov-search
```

To see what the engine itself makes of the lens, as a session does since 0.7.2:

```bash
node tools/replay.mjs recording.zip --find-lens
```

A recording is an ordinary zip: `session.json` plus the frames as `.pgm`
images, which most image viewers open.

Do not commit recordings to the repository: they contain pictures of wherever
they were made.
