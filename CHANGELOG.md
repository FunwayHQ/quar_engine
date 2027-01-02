# Changelog

All notable changes to QUAR Engine are documented in this file.

## [Unreleased]

### Fixed

- **A recording from the record page replays as it was** (2027-01-01). The file did not say in
  which order the engine had been told the readings of the motion sensor and of the orientation
  sensor, and `tools/replay.mjs` gave all those of the motion sensor first. Where a busy page
  hears of few readings and misses pictures, that order changes the poses: two recordings of a
  simulated walk replayed up to 0.005 and 0.23 away from what the page had shown, and the report
  took them for another engine's. Each orientation reading now says which motion reading came before it
  (`motionSeq`), and the replay keeps to that; recordings made before go by the readings' times,
  which are often the same for both. Tracking itself is unchanged. Found and tested with a made-up
  camera; not yet tried with a new recording from a phone.

### Documentation

- **Printed pictures work on a phone** (2027-01-02): the limits, the README, the landing page, the picture
  tutorial, `llms.txt` and the skill said that image targets had never been tried on one. The image
  target demo works on an iPhone and on a Galaxy A51, by their user's word; nothing was measured.

## [0.7.8] - 2027-01-01

### Added

- **Speleorex AR** (2027-01-01), a new demo: sixteen animals of Movile Cave in Romania and its
  bacteria, from the game Speleorex, on a table or the floor. One at a time, about 40 cm across, walking or
  swimming in its own ring; rings on its body, and buttons, tell what a part is for; **True
  size** shrinks it to what it is, beside a ruler (some are then too small to see); **Who eats
  whom** stands what it eats and what eats it round it, a tap away; **Lights down** leaves the
  phone the only lamp. Every length and fact is from a paper or an article named on the page;
  for nine of the seventeen no published length was found, and the page says so. Tested in a
  made-up room, on the engine, in an emulated phone's own AR and on an emulated headset; seen
  working on an iPhone, and first in the landing page's list since; not yet tried on a headset.
- **A gauge of real sizes** (2027-01-01; `SizeGauge` in the SDK). On the engine a world has no
  size until the phone has been slid to and fro, and what was put down sooner changed its size
  under the person's eyes. The gauge, a ruler that fills and a phone that slides over it, shows
  how far the measure has come, and `holdOn` says whether a page had better wait, for 15
  seconds at most. The demos now show it over their hint and take the first thing only once
  sizes are known. On a simulated phone slid 20 cm each way, that was after 3 to 5 seconds.
  Roundkeep shows it too, while its ring is fitted to the thing: the ring can be put down once
  sizes are known, so that it is as large from the start as it says. Not yet tried on a phone in
  this form.
- **A furnished made-up room** (2027-01-01). On a computer ("Try it in a made-up room") and in
  VR on a headset with no AR, the demos stand in a furnished flat in late afternoon light
  instead of the painted room. It is one file of 4.4 MB, fetched on the start screen only where
  it is shown; the painted room stands in where it does not come, or where it would draw too
  slowly. `furnishMadeUpRoom` in the SDK lets any page bring a room of its own. Tested in
  Chromium, in WebKit and on an emulated headset; nobody has seen it on a real one yet.

### Changed

- **Coaching says how far to slide the phone** (2027-01-01): "from shoulder to shoulder and
  back", no longer "a hand's width each way". In a made-up room, a slide of 10 cm from end to
  end took from 1.2 to 3 times as long to give a size as one of 30 cm, longest when moved
  slowly, and one of 5 cm moved slowly gave none.
- **Along plain walls the engine follows fainter corners too** (2027-01-01). A corner had to stand
  out by 25 grey levels of 256. On two public corridor walks (TUM-VI, corridors 1 and 4, on which
  this was developed), cut to what an upright phone sees, a few did for seconds at a time, and
  in a quarter to a third of the pictures the engine had to begin anew with what it followed. Now,
  below 30 followed points, corners of 10 grey levels are taken as well, once the world is in
  metres, each counting a ninth of a clear one. There each second's way came out 16% less astray and
  its turn 5%. On walks kept apart for judging it is no proven gain: typical error 1% less over 48
  starts on longer walks and 2% less over 96 in rooms, both within chance. A picture took 17% more
  of the processor's time on one walk in a room and no more on a longer one. Tried on a
  phone once, on the day it came out: a thing put down, a plain wall, and back ("ok").

### Fixed

- **Where the engine begins in the middle of a walk, the world has its right size more
  often** (2026-12-31). Three things could leave the camera and the sensors at odds for the
  rest of a walk. The engine finds out by itself which way round an accelerometer counts,
  and had taken in the readings before that upside down. It threw away what it knew when its
  idea of how late the pictures come moved, though it had found that already. And it could
  take the phone for one that cannot be, its camera 17 cm ahead of its sensors, and stay with
  it. Of 50 starts on two public walks (TUM-VI, rooms 1 and 3, on which this was developed),
  without the phone's word on how it is held, four had a world 1.7 to 2.6 times too large;
  those four are within 13% now. Three starts came out further off than before, 39 are the
  same. On walks kept apart for judging it is no proven gain: of 96 starts in other rooms 74
  are the same, 8 better and 3 worse; of 18 on longer walks 17 are the same and one is worse.
  Not looked for by itself on a phone yet.

## [0.7.7] - 2026-12-31

### Fixed

- **A place seen again no longer changes the size of the world** (2026-12-31). The engine's
  map is in parts, and where the camera comes back to an older one the two are put together.
  If the older one seemed larger, everything mapped since was made larger with it, up to 1.4
  times, although both were in metres. At 57 such places on two public walks (TUM-VI, rooms
  1 and 3, on which this was developed) it was the older part that was out: by 11%, the
  camera's own way by 5%. Now each keeps its size. Of 136 things put down on those walks,
  half were more than 7.6% nearer or further than they should be 20 seconds later; now half
  are more than 4.5%. The camera's own way is no more exact for it: on walks kept apart for
  judging, in eight other rooms, it came out neither better nor worse.
- **A tap beside a wall lands on what stands there** (2026-12-31). A wall is carried on a
  little past what is mapped of it, so that a picture can be hung between two others. A tap
  on a cupboard or a plant at its end landed on that wall too, behind it. Now it lands as far
  off as the points seen all round the finger are, where they agree. On the same two walks 408
  taps past the edge of a wall were out by 18% in the middle and by 94% in one of ten; it is 13
  and 76%. A tap on a bare wall over a sofa stays on the wall. Such a hit has the kind
  `points`, and may now be upright.
- **A page that stands still no longer loses its bearings** (2026-12-31). A page that loads
  a model on a tap can stand still for most of a second while the phone moves on. An iPhone
  then hands over all the motion readings of that time at once, stamped with one moment,
  and the engine took a turn of most of a second for one of a few milliseconds. Now they
  are spread over the time they come from, and the engine follows the phone's way through
  it. Where the readings are lost, as on Android, the phone's own word on how it is held
  says how far it turned. On two public walks (TUM-VI, rooms 1 and 3, on which this was
  developed), with a standstill of 0.7 s added as the first thing is put down, half of
  those things were later seen more than 42 degrees from their place; now half are within
  1 degree, as without a standstill. Where the readings are lost it helps less: how far the
  phone was carried meanwhile stays unknown.
- **A phone turned on its side keeps its world** (2026-12-31). Turned between portrait and
  landscape, the phone began a new world, and what had been put down was gone. Now it stays
  where it is, the map and the metres with it. The world begins afresh (`onReset`) only where
  the camera's pictures come in another shape altogether. A page that drives the engine by
  itself keeps its tracker as well when the frames come turned: `frames_turned()`
  (`framesTurned` in the SDK) says by how much. In a simulated room, over seven turns, the
  camera was as near its true place as with a phone that is never turned.
- **A quick turn on a busy page no longer leaves the camera askew** (2026-12-31). Where the
  phone turns faster than its pictures can be followed, the gyroscope carries the camera,
  and on a page that draws ten pictures a second it is not known exactly when each was
  taken: at 200 degrees a second that is several degrees. In Chromium, in a made-up room, a
  phone turned on its side came out of it leaning by up to 11 degrees, and did not find what
  it had mapped before. With the readings stopping for a moment as well, it was 76 degrees
  at worst in simulation. Now the turn is taken once more between the calm moments before
  and after it, where the time does not matter, or from the phone's own word on how it is
  held. Over sixty such gaps in the readings the camera had ended more than 5 degrees askew
  in 25; now in none.
- The turned phone was tried on an iPhone, by eye, on the day of the release: a marker put
  on a wall, and one on the floor, stayed on its spot. The other four have not been checked
  on a phone yet. The engine is 2 KB larger, 297.6 KB gzipped.

## [0.7.6] - 2026-12-30

### Fixed

- **The floor is found though the phone was held nearly still at first** (2026-12-30). How
  flat and how wide a surface has to be is told in shares of how far away the scene is, and
  that was taken to be what was assumed as the map began. Where the first map was lost while
  the phone hardly moved, the next could be drawn many times smaller, and with a measure that
  much too long no floor was ever found. Now the map is believed where it says that
  everything is far nearer. On an iPhone's recording in which no floor came, begun at 41
  moments, one is found in 40; it was in 29. How soon the world comes into metres, and how
  well what is put down stays, are as they were. Not checked live on a phone yet.

### Added
- **The landing page says which version is out**, since when, and links what changed. The
  build takes it from this file's newest release (`released()` in `scripts/build-site.py`),
  and stops where `Cargo.toml` or `sdk/package.json` is of another version. The page's
  structured data carries it too.

## [0.7.5] - 2026-12-30

### Fixed

- **What is put down stays in its place as one walks round it** (2026-12-30). When a thing
  is put on the floor, the engine knows how far off that floor is to a few percent, and
  learns it better in the seconds after. The mapped points of the floor were put right
  then and the thing was not: it slid over the floor as one went round it. Now it goes
  with the mapped points around it until they are well placed. In 32 simulated walks half
  way round a thing 2 m away it was more than 10 cm off in three, at worst 14 cm; now in
  none, at worst 7 cm. In a second simulated room, with a worse accelerometer, over 18
  walks: typically 5.5 cm at most, where it was 11.6, and at worst 16, where it was 52.
  On two public walks (TUM-VI, on which this was developed) things put down stand as they
  did or a little better. The engine is 2.3 KB larger, 295.4 KB gzipped. Not checked on a
  phone yet.

### Added

- A page on [what happens to 8th Wall projects on 28 February
  2027](https://engine.quar.pro/compare/8th-wall-hosting-ends.html): what works until
  when, how an owner asks 8th Wall for the files, and what becomes of printed codes.
  From 8th Wall's own pages, dated and sourced (2026-12-29).

## [0.7.4] - 2026-12-29

### Fixed

- **What is put down in the first second stays where it was put** (2026-12-29). When the
  world comes into metres, the walk so far is laid out anew (since 0.7.3), and a thing
  put down before the tracker had a map that lasts went with it by the wrong measure: it
  glided away, down through the floor, in the worst case 36 times as far off as it was.
  Now it is as far off as the map has it. Found by pages in a simulated phone, in one of
  which it happened in most of the tries: there the thing is now 6 to 15 mm from its
  place, where it was over 30 cm. On two public walks round a room, tapped at 742 times
  in the first four seconds of a beginning, it had happened to 23 things, 17 of which
  stood more than twice as far off as they should; now two do (TUM-VI, on which this was
  developed). Not checked on a phone yet.
- **The camera no longer falls after a fast turn** (2026-12-29). An iPhone gives its
  accelerometer's readings the other way round than the standard has them, and the
  engine finds out which it is. Where tracking began again it could take back what it
  had found, and the camera then went up or down by half a metre and more within half a
  second. What gravity has settled now stays settled. Begun at 644 moments of two public
  walks round a room, two run off, where five did (TUM-VI, on which this was developed).
  Not checked on a phone yet.

## [0.7.3] - 2026-12-29

By recordings, public walks and simulation: not tried on a phone yet.

### Changed

- **Sizes come in metres sooner, and nearer the truth** (2026-12-28). The engine
  has two ways of telling how long a metre is, and waited for them to agree; held
  in a hand the older one is typically 10 to 40% long, and sure of it. Now the
  solver's word is enough once it has said the same for 0.7 seconds. Begun at 71
  moments of an iPhone's recordings, the world is in metres after 7.7 seconds
  typically, where it was 11.1, and within 25 seconds in 63 of them, where it was
  52; the first size is 5% off typically and 15 in the worst tenth, where it was 7
  and 21. Held close over a printed code, mostly almost still, it comes into metres in
  19 of 41 beginnings, where it was 15, with lengths typically 4% off; but two of
  the 17 measured are 40% off, where it was one of 13.
- **The gyroscope is believed sooner on a walk** (2026-12-28). Gravity, as the
  accelerometer feels it, is asked as well as the picture: it goes on pointing
  down only if the gyroscope's axes are read rightly. Begun in mid-walk at 30
  moments of public walks down two corridors and through a hall, the gyroscope is
  in use after 1.2 seconds in the worst tenth, where it was 10.6.
- **Long walks drift less** (2026-12-28). At the end of those 30 walks, 1.6 to 7.4
  minutes long, the camera is typically 1.9 m from its true place, where it was
  2.5 (TUM-VI, on which this was developed).
- **On the walks kept aside** (2026-12-28; the same 42 beginnings as for 0.7.2): round
  a room the camera is typically 16 cm from its true place, counted from where it
  began, where it was 29, and 26 cm in the worst tenth, where it was 39. On the
  longer walks it is 7.5 m, where it was 9.0, and 10.2 in the worst tenth, where it was
  14.6; but compared walk by walk the longer ones are a draw, and part of that gain is
  one walk that had gone very wrong before. (Apple's ARKit: 2.9 and 4.5 m.) The world
  is in metres after 4.1 and 4.9 seconds, where it was 5.3 and 11.9. Lengths are
  typically 2% off in rooms, where it was 3, and 11% on the longer walks, mostly too
  short, where it was 9. One beginning of the 24 in rooms has a world 2.9 times too
  large, and two of the 18 on the longer walks leap by over 2 m, where none did
  either; after one of the two leaps the camera is clearly nearer its true place.
- **The engine is 6.6 KB smaller**, 292.2 KB gzipped (2026-12-28), and takes about 2%
  more of the processor's time for each picture (the beginnings of three recordings of
  an iPhone, 450 pictures each, in Node on a computer, either engine first in turn).

### Fixed

- **No size is told by a tracker that has only just begun** (2026-12-28). Where the
  tracker loses its way in its first seconds, both ways of measuring begin anew, and
  the one that knew nothing yet was taken to agree. Of 644 beginnings of two public
  recordings of walks round a room (322 moments, each with the readings as they are
  and as a phone would give them) eight had a world over 1.65 times too large or too
  small at first, one of them ten times. Now none has, all but one come into metres
  within 20 seconds, where eight did not, and typically after 4.5, where it was 5.2.
  What is left: in 5 of them (7 before) the camera runs off for a second or more
  while the phone turns so fast that nothing can be followed.
- **A thing left some metres away is where it was on the way back** (2026-12-28).
  A place was found again only near where it was expected. Now what was mapped
  more than 15 seconds ago is looked for in the whole picture, a dozen points of
  every second of the walk are kept for that, and a place is believed no further
  off than the walk can have drifted. Of 16 replays of an iPhone's walks some
  metres off and back, two had left the sheet 23 and 34 cm from its place; those
  are 1.0 and 1.6 cm from it now.
- **The first seconds of a walk are where they were** (2026-12-28). What came before
  the sensors were believed was guessed; it is now counted back by them, once it
  is known which way is down and what they read too much.

## [0.7.2] - 2026-12-27

### Changed

- **The camera and the motion sensors are worked out together** (2026-12-27).
  Until now the engine followed the picture, asked the gyroscope whether it
  agreed, and measured the world's size with the accelerometer beside that. Now
  the last twelve places of the walk are kept, with what was seen from each and
  what the two sensors said in between, and at every picture all of it is made
  to agree. This leads the camera once the world is in metres, and leans on the
  map of what has been seen. On eight stretches of 50 seconds of two public walks
  round a room with a known path (TUM-VI, on which this was developed) the camera
  strays 9 cm typically over five seconds and 12 over twenty, where it was 18 and
  34; in the worst tenth 22 and 29, where it was 70 and 82.
  On public walks kept aside from this work: on eight round a room, each begun at
  three moments, the camera is typically 29 cm from its true place,
  counted from where it began, where it was 44, and in the worst tenth 39 cm, where
  it was 70. On six longer ones the typical error is 9.0 m, hardly less than the
  9.8 of 0.7.1; in the worst tenth it is 14.6 m, where it was 29. Apple's ARKit was
  2.9 and 4.5 m off on those. Of the 42 beginnings all came into metres, where four
  did not; none has a size over 1.5 times wrong, where six had; none leaps by over
  two metres, where twelve did. Lengths are typically 3% off in rooms and 9% on the
  longer walks, both as before.
  Tried on one iPhone, by its user, for a few minutes: "Roundkeep behaves
  better"; the distance check read a code of 14.5 cm as 14.9, 15.2 and once 22.8
  (the wrong beginning under Fixed).
  No Android phone has been tried.
- **The engine finds the phone's lens** (2026-12-27). No browser says how wide a
  phone's camera sees, so a page guessed 70 degrees; told a lens 3% wrong, things
  just put down slipped twice as far. The picture and the gyroscope agree on a
  turn with the right lens only. In a session the lens is found in the first
  seconds, the page's camera follows, and it is remembered on the device. A page
  that gives `fieldOfView`, or has set one with `setCameraFieldOfView`, keeps it.
  In a simulated room, told 60 to 80 degrees where the camera's is 70, it comes to
  within 0.7 degrees and a sixth of what the page was wrong by.

### Added

- `set_finding_the_lens(within)` and `lens_doubt()` on the engine's tracker,
  `findTheLens` and `lensDoubt` on `Tracker6DoF`, `lensMayBeOff()` beside
  `cameraFieldOfView()`. A page that asks for the lens has to draw through the
  tracker's field of view as it is after each frame.
- `tools/replay.mjs --find-lens`: what the engine makes of a recording's lens.

### Fixed

- **A hand before part of the picture no longer changes the world's size**
  (2026-12-27, seen on an iPhone: the distance check read a code of 14.5 cm as
  81). With the phone held still and a hand moving before it the engine was unsure
  of its size by half, and put it "right" by six times all the same. Known less well
  than to a tenth the size is now left as it is, and where the solver has a word
  on it too, both have to say the same. In the same recording the size now stays
  as it is, 12 to 17% short. (With 0.7.1 the code goes from 13.5 to 34 cm in it.)
  While a hand covers most of the picture the camera's place may still be far
  off, there by up to 2.2 m for four seconds.
- **No size is made up from a phone that hardly moves** (2026-12-27, seen on an
  iPhone: with the phone held over it, a code of 14.5 cm read 20.8). The trembling
  of the hand was taken for a measure, and where the solver had no word on it the
  filter's own number was counted as its agreement. Now the first metre takes two
  that agree, each by its own reckoning. Begun at 41 moments of six recordings of
  that code, lengths come out typically 5% off, where it was 24%, and at worst 42%,
  where it was 2.3 times; but the world comes into metres within 20 seconds in 15
  of them only, where it was 35. The phone has to be slid side to side, by a hand's
  width each way, and the pages say so.
- **A wrong beginning does not last** (2026-12-27, seen on an iPhone: after a few
  short walks the distance check read a code of 14.5 cm as 22.8, and distances to
  it 12% short). What the solver makes of its first second it does not let go of;
  now and then it takes the accelerometer to sit 6 cm from where it sits, and its
  metre stays too short. Until the world is in metres, and while the phone stays
  about one place, it now begins again where it takes the phone for one there
  hardly is, or says quite another size than the accelerometer's own filter; the
  way walked is kept.
  Replayed from 16 moments of four walks on that phone, most of them some metres
  off and back, all come into metres, and at the end the sheet with the code is
  typically 6 mm from where it was. In 2 of the 16 it is 23 and 34 cm off: a place
  is found again only near where it is expected. (With 0.7.1 it was over 10 cm off
  in 7.) On a walk nothing changes by it.
- **Roundkeep's ring is no longer thrown by the page itself** (2026-12-27, seen on
  an iPhone: "It's better but in the end still a jump"). Roundkeep keeps an eye on
  the thing, and moves the ring where the tracker has taken one place for another.
  Lowered from above a figure to its face, it took the figure's head for its foot
  and moved a ring that was right by 38 cm. It now asks the ground round the ring
  first. On the recording of that walk nothing is moved.
- **What is placed is not lost for a moment when the page stands still**
  (2026-12-26). Since 0.7.1 the engine finds its place again after such a
  pause, but began to look only in the second picture after it: until then
  what was placed counted as not located, for a tenth of a second on a page
  that keeps up, for a second and more on one that draws one or two pictures a
  second. (Tests of the site on GitHub's machines, which draw that few, came
  upon it.) It now looks in the first picture. In a simulated room at ten
  pictures a second with pauses, what is placed counted as lost in 6 pictures
  of 100, and does in none now; at four a second, in 10 and in 3. After a hand
  has covered the lens on a walk, what is placed is in its place from the
  first picture, where it came in 128 px away and glided home. Not yet tried
  on a phone.

## [0.7.1] - 2026-12-26

### Fixed

- **A small swing shows the floor**, from wherever it begins (2026-12-26). A
  point's place was measured from where the phone was when it was first seen.
  Swung a hand's breadth to and fro from the middle of the swing, neither end
  was far enough from there, and no surface was ever found. Points whose place
  is not yet well known are now measured from the far end of the swing too. In
  simulation, 10 cm either way: the floor within 1.4 s in 8 swings of 8, where
  in 4 of them it was not found in ten seconds. Not yet tried on a phone.
- **A page that stood still finds its place again** (2026-12-26). A page that
  loads a model on a tap stands still for a moment, and the phone moves on. The
  engine followed the picture across that gap, and the view could stay up to 5
  degrees and 33 cm off for good. It now looks for its place in the map after
  such a gap: at most 0.2 degrees and 2.4 cm off in 24 simulated cases of a
  third of a second to a second. Not yet tried on a phone.
- **What is placed no longer moves along with the phone after a quick swing**
  (2026-12-25, reported from Roundkeep on an iPhone: "the ring/sphere is moved
  as I move"). When a swing smears the picture close to a thing, the map drops
  out of view for a moment, and what was mapped next came out at about half
  its size. 0.7.0 put that right about the camera, and carried what had been
  put down before along with it. The size is now put right along the walk,
  from where it slipped, and new points wait for a way long enough to place
  them by. On the recording of that walk a ring put down more than 8 seconds
  before is typically 20 px from its place, where it was 56. On walks round a
  room it is as it was. Not yet seen live on a phone.
- **A phone's motion readings are put where they were taken**
  (2026-12-26). An iPhone measures its motion sixty times a second without a
  gap, but stamps each reading when the page is told of it: on the same
  recording one in ten was 12 ms late or more, the latest 42, and a quick
  swing was summed up wrongly by it. The engine now finds each reading's own
  moment, to about a millisecond. On that recording a ring put down more than
  8 seconds before is typically 11 px from its place, where it was 20 without
  this. A page goes on handing over the event's own `timeStamp`. Not yet seen
  live on a phone.

### Removed

- **The sky module, for now** (2026-12-25): `quar-sky.js` with its model, the
  sky demo, the kite in the real sky, the sky's tutorial and its download, and
  the A-Frame components `quar-sky`, `quar-sky-layer` and `quar-sky-mask`.
  Their pages are no longer on the site.
- **The watch on the wrist, for now** (2026-12-25), and with it the measuring
  of the forearm in the hands module: `Hand.forearm`, the place `'forearm'`
  and `whenLost` of `attach`, `keptHand()`, the option `forearm` of
  `Hands.create` and `FOREARM_RADII`. `HandOccluder` hides an average forearm,
  straight on from the wrist.

### Changed

- **The hands demo opens on the flame**, with the sparks and the points beside
  it.
- **The hands tutorial** puts a small moon round the light on the fingertip,
  which goes behind the finger, where it had a band round the wrist.

## [0.7.0] - 2026-12-25

### Tried on a phone

- **The room planner works on an iPhone** (2026-12-18, the user's word:
  "works well"), on the QUAR engine. Not yet tried on Android. Its page,
  the landing page, the README and `llms.txt` say so.
- **Sticky notes on walls works on an iPhone** too (2026-12-18, the
  user's word: "works fine"), on the QUAR engine. Not yet tried on
  Android; the React tutorial's page not yet on either phone.

- **Duskjar works on an iPhone** (2026-12-22, the user's word: "works
  fine"), the fireflies caught with a real hand. Not yet tried on Android or
  a headset.
- **Brookboard works on an iPhone** (2026-12-22, the user's word: "3 levels
  on iPhone work fine"), after the fix below for its water standing still.
  Not yet tried on Android.
- **Hoverlea works on an iPhone** (2026-12-22, the user's word: "works fine
  on iPhone although the sensitivity is too much"). Its sticks are gentler
  since (below). Not yet tried on Android, with a real transmitter or on a
  headset.
- **Quaylight works on an iPhone** (2026-12-22, the user's word: "working good
  so far"). What was tried in it was not said. Not yet tried on Android or a
  headset.
- **Moara Roșie works on an iPhone, on a table** (2026-12-23, the user's word:
  "works fine, except the sack on a rope goes through the ceiling/floor": put
  right, below). Not yet tried at the mill, on Android or on a headset.

### Tried on a headset

- **The hoop works on a Meta Quest 3** (2026-12-19, the user's word: "it
  works fine on Quest 3"), the first demo seen on a real headset, as
  published with the panel in the view (`308c20f`). The trigger hung the
  hoop where the controller pointed at a wall and threw balls along the
  controller's ray, the panel was pressed, and the sounds were heard. The
  browser was not said. The hoop's page, the landing page, its questions,
  `llms.txt`, the READMEs and the skill say so; every other demo has been
  tried only on IWER's emulated Meta Quest 3.

### Fixed

- **The world keeps its size as you walk: the accelerometer holds it all the
  time** (2026-12-25, the user's words: "Fix the size slip"). One camera sees
  how far it went only as a share of how far away things are, so the size
  slipped a little at each part newly mapped, and the place with it; until now
  the accelerometer was used to find the size once, by comparing stretches of
  two seconds. A filter now carries the phone's way, its speed, which way down
  is and how large a unit is from frame to frame, told by the accelerometer
  and by what the map says (`src/tracker/metres.rs`). Judged on public
  recordings of walks round a room whose true path is known (TUM-VI, Schubert
  et al., 2018, CC BY 4.0: a rig in a hand; two rooms to choose the numbers on,
  four held back), on the held-back ones: the camera comes typically 16 cm
  away from its true path in five seconds, where it came 49; lengths come out
  typically 4% short, where they came 20% (and one in ten 63%) short even
  where each walk was given the size that fitted it best; and the world is in
  metres in every walk, within 2 to 17 seconds, where it never was. On replays
  of two iPhone recordings with a printed code of known size in view,
  distances come out 2 to 7% long. In simulation, carried along a wall while
  it looks up and down it, the world keeps its size within 5%, where it had
  become 28% too small.
  Long, brisk walks through a building are no better: checked, and only
  checked, on three walks recorded with an iPhone 6s (ADVIO), the camera was
  1, 5 and 16 m from the truth after 21, 70 and 136 m, as before or a little
  worse. Nothing of this has been tried live on a phone.
  What a page may notice: metres come sooner; where the size is put right on
  the way, only what is in view changes, and what is placed glides there,
  without `onRescale`; "measured again" is now rare. The frame report has
  `reckoned`, `metres_doubt` and `metres_slipped`, and no longer
  `metres_stretch`, `metres_agreement` and `metres_lag`. The engine is 293 KB
  gzipped (296 before), and takes 0.2 to 1 ms more a frame in Node on a laptop.

- **What stands on a table drifts less when one walks all the way round it**
  (2026-12-25, the user's words: "The ring still can drift especially when you
  move behind the object and go 360"). After a round the engine looks for what
  it saw at the beginning, all of it together, and where it knows it again
  takes out the drift of the walk, that of its size too. In drawn walks round a
  toy truck, from the second round on, the thing's foot was typically 0.8 cm
  from its place, where it was 1.4 cm, on a cloth of equal squares, and 0.7 for
  1.0 on one with leaves. It takes a view from about the same height as before,
  and a pattern that is not all alike: in eight of twelve shorter walks, once
  and a quarter round on equal squares, the beginning was not known again in
  time, and nothing changed. Not yet tried on a phone. The engine is 296 KB
  gzipped (291 before).

- **A sound too soft to hear stops nothing** (2026-12-23): a landing with no
  force in it asked for a sound of no loudness, which a browser refuses with an
  error, and the page stopped. Found in TestoRace before it was published; put
  right where the demos make their sounds (`quar-kart.js`, `quar-sound.js`), so
  Skidway and Gyrolane have it too.
- **Highglass's trees threw no shadow while its streets were wet**
  (2026-12-23, found while the two cities' drawing was made one). The streets'
  mirror took the turn to draw the shadows, and the trees do not stand in the
  mirror. They have their shadows in the rain now as in the sun.
- **The mill's sack went through the boards of its floors** (Moara Roșie,
  2026-12-23, seen by the user on an iPhone). Each floor has a trap now, with
  a kerb, its two leaves folded back and the joist under it cut, and the
  belts have holes of their own through the three floors they cross.
- **Quaylight's sails flickered** (2026-12-23, seen by the user on a phone).
  The cloth moves in the wind and its shadow does not, and the shadows are
  drawn twelve times a second while the ship sails on: a sail lay in its own
  shadow by turns. It looks for its shade off its cloth now, and where the
  ship was when the shadows were drawn. On this Mac, of the sails' points up
  to 67 in 100 changed from one frame to the next, now 2.4 at most (six hours
  of the day, from three sides).
- **The AR session, looked through line by line** (2026-12-23, the start of
  a review of the whole project). Each of these has a test that fails on the
  code before it, unless it says otherwise.
  - **Ended or closed while it was starting, a session went on by itself.**
    `end()` now stops it as soon as the browser has granted it, and
    `start()` rejects; closing the AR view before it has opened no longer
    starts the engine in its place; a second `start()` gives the first
    one's promise; a start that fails lets the camera go.
  - **A camera taken away left a frozen picture.** The page is told
    (`onError`), a video the browser paused is played on when the page is
    back, and the tracking reads 'lost' after two seconds without a frame.
  - **A phone's tap on something placed counted twice on the browser's own
    AR**, once as the page's press and once as the browser's select: a car's
    door opened and closed again. Where the page is shown over the view, the
    press is the page's alone.
  - **Things kept between visits on a Quest were forgotten in another
    room**, and one moved while it was being kept could lose its place.
  - **On a slow phone, a thing put down in the frame that changed the
    world's size** went to the wrong place, and kept the wrong size.
  - A refused motion sensor is asked for again at the next tap; the sensors
    are listened to only while a tracker wants them; lines of sight asked
    for before the phone was turned on its side are asked for afresh; a
    recording's pieces are let go once the video is made; the panel in a
    headset's view shows whether a switch is on.
- **The optional modules, the same way** (2026-12-23).
  - **The lighting demo lit its ball from the wrong side**: a lamp on the
    right of the picture lit the left (and so did the SDK's
    `LightingManager`). It also looked afresh less than twice a second
    where it says ten times.
  - A face session ended while the camera was being asked for left the
    camera on; it tells the page when the camera is taken away; `close()`,
    new, lets the model and its memory go; and where neither the graphics
    chip nor the processor runs the model, the next start says why instead
    of waiting for good.
  - **The hands model takes at most two thirds of the page's time** (it took
    all of it on a slow phone, whose motion sensors then went unheard); a
    model that fails for good lets go of what was on the hands.
  - The sky's first look, which sets the model up, no longer makes the
    second wait three times as long; a material shared by two things drawn
    through the sky no longer fails to compile.
  - **The location module stops asking where the phone is when the session
    is refused or fails**; says so where the phone gives only a rough
    location; goes on waiting where the first fix is slow; and hears no
    compass against a pose that is lost.
  - In React, a canvas replaced by another in the same moment took the new
    one's session with it, and what stood in a `<Held>` that was taken off
    the page stayed held (the site's test holds that one).
  - A failed load of the engine (the network gone for a moment) is tried
    again at the next start instead of failing for good.
  - The SDK's README says what has been tried on which phone as it stands
    today, and that the four modules are not in the npm package.

- The arrow on the ground that points the way (the solar system on your
  street, the treasure hunt, the notes left at a place) no longer shows its
  far sides through its near ones: it was drawn with the depth test off to
  stand over everything, and now keeps a depth of its own, in front of
  everything else.
- **The engine, the same way** (2026-12-23).
  - **A frame costs less than half of what it did**: following the points from
    frame to frame reads whole rows of the picture where it read single
    pixels, and the suppression of weaker corners looks only at the corners
    near by. In Node on a laptop the landing page's room takes typically
    5.5 ms a frame where it took 13.3, its first frame 7 where it took 37 to
    50, and every pose is the same to the last digit.
  - **A sheet of QR codes is read whole.** The patterns of codes side by side
    make right angles as good as each code's own: of four codes two by two one
    or two were read, of six none to two. Now all are, up to eight.
  - **A bare wall is no longer taken for a QR code.** The camera's noise on it
    made finder patterns of a sort, and fifty of sixty such pictures were
    handed out as a code that could not be read; the QR anchor could stand its
    tower there. A code that cannot be read is reported only where its timing
    patterns are plainly seen, and the QR anchor, its tutorial and the
    README's examples place things only on codes that read.
  - After a hole in the gyroscope's readings (a page held up for a moment) the
    gyroscope is back in use within a few frames, where it could be out of use
    until the next keyframe; readings by a clock that starts again are heard.
  - A frame of another size, or with fewer bytes than its size asks for, is let
    pass or tracked afresh, where it stopped the tracker for good; a tracker
    for pictures of no size says that the video has none yet; and a lens that
    cannot be is refused (`set_intrinsics` of the QR and picture detectors now
    says whether it was taken).
  - Points followed while a part of the map was moved keep their first
    sighting in step with it. The first estimate of the light is the
    picture's own, not mixed with a guess made without looking.
  - The WebAssembly no longer holds the paths of the machine it was built on
    (`scripts/build-engine.sh`), and CI finds out an engine changed in `src/`
    and not built again for the site.
- **The demos, the same way** (2026-12-23).
  - **What a demo places is made and compiled on its start screen** in some
    twenty more demos (Skidway, the car, the door to the sea, the railway, the
    heart and the lungs in all their views, the rocket, the model, the signposts,
    hit testing, the walls, the faces and hands and more): the press that puts
    it down no longer holds the page up.
  - **Shadows are drawn again only when something that casts one has moved**, in
    the car, the door, the model, Feltway and Tumbleline, where a still scene
    drew its shadow map in every frame; in Quaylight twelve times a second, and
    its water's mirror only while water is in view.
  - **Pictures painted by the page outlive the graphics they were drawn on.** A
    phone may take a page's graphics away while it is in the background, and
    asphalt, felt, labels and signs then came back black.
  - **Sounds rest while the page is out of sight**, once the AR view has ended,
    and when a thing is taken up: engines, the wind and hums went on as they
    last were.
  - **Keys that drive** leave the browser its shortcuts (Cmd+R reeled in
    Icewell), and a key let go is heard whatever has happened since: one that
    was not drove the kart off by itself once the track was put down again.
  - **"Full detail" stays chosen.** On a phone the page found slow, it was
    undone at the next visit. The lighter drawing of Waxglow, Quickgleam, the
    bees and Stillmere now also draws fewer pixels, which is what costs there.
  - **The camera taken away** (a call, another app) brings the start screen back
    with the reason on the demos that drive the engine themselves, and a phone
    turned while it records keeps what was recorded.
  - Demos that keep something on the device start where the browser keeps
    nothing (site data blocked): reading the store throws there.
  - The car: a press on it took 10 ms to find which part it met, now 0.3 (a
    line is tried only against the triangles near it).
  - Skidway and Gyrolane keep a best lap as it is driven, though the race is
    left before its end. Feltway's Move after a hole goes on to the next one, and
    a round counts only with all nine holes played. Tumbleline replays the last
    fall, not the one before with it. Quaylight's lamps are as bright at night
    as they are drawn (the dusk was laid over them as well). Icewell says "too
    soon" of a strike before the float goes under. Mogsworth asked for something
    in the middle of a leap lands first. Quaylight's boats, the bees' leaps and
    the kite's flutter as they should be.
  - The solar system stands along the street again where the browser begins its
    AR world afresh, the walk going on; Venus and Uranus turn the way they do.
  - A model of your own: a file name with a "%" in it is read, a picture named on
    another server is never asked for, and of two files chosen quickly the later
    is shown; so with splats, and in the splat tutorial.
  - The room planner's outline and plan follow the piece chosen in the
    catalogue; a treasure hunt opened by a link goes on where it was left; what
    was sized by a guess grows into its real size in six more demos; no more
    than thirty notes are kept at a place.
  - **How long a recording lasts is set beside the button that records**
    (2026-12-23, after two recordings of 8 seconds that were to be 20). It was
    under "More".
- **A visitor who comes back downloads only what has changed** (2026-12-23).
  Every file's version tag is now its own (a hash of the file and of what it
  brings in), where one tag stood for all: any change to one demo had every
  visitor fetch the engine, Three.js and the session again. The lists of the
  tutorials' downloads (0.5 MB) are fetched only when a zip is asked for, and
  the starter no longer carries the two React projects' sources, which have
  zips of their own.
- **React's licences travel with the pages written in React** (2026-12-23):
  `docs/assets/vendor/LICENSE-react.txt`, written by the build.
- **The sky demo's storm flashes less** (2026-12-23). A bolt could flash four
  times within a second, and WCAG 2.3.1 allows three, for people whom flashing
  light can give a fit. Now it flashes once or twice, the second time weaker;
  where less motion is asked for the clouds light up slowly and faintly
  instead; and the start screen says that the storm flashes.
- **`serve-https.py` hands out the site alone** (2026-12-23). It served the
  whole checkout to the local network, the key of its certificate and the git
  history with it.
- **A picture is looked for in no more than a third of the time** on the
  engine, in the image target and painting demos and the picture tutorial: a
  slow phone's page was held up in every frame until it was found.
- **The README's Quick Start keeps the picture's shape** (2026-12-23). It drew
  every camera picture into 640 by 480, which squashes a phone held upright
  and gives a wrong lens. Its table of demos and its limits say what has been
  tried on a phone as the demos' own pages do.
- **Quickgleam's metal reflects the real room where the tracker runs in a
  worker** (2026-12-22; Chromium's browsers on the QUAR engine). It looked at
  the camera's frame only in the frames in which a tracked pose came, and in a
  worker those are others than the ones in which a new camera frame does: it
  never saw one, and kept reflecting its made-up room. Its engine test holds
  it now. On an iPhone and on the browser's own AR it did see them.
- Glasswell's test drags further in the made-up room (2026-12-22): a cell can
  be 70 px long as seen, the drag was 60, and on GitHub's slower machine the
  eye once ended near enough for the piece not to move.
- **A finger's drag over a demo is the page's again** (2026-12-22). In
  Chromium the browser took a drag on the view for a scroll after two moves
  and cancelled it, so on such a phone nothing could be pulled back, drawn,
  poured, swiped or stroked on any demo that listens for it itself (mini
  golf, the dominoes, the hoop, Glasswell, Icewell, Duskjar, Stillmere,
  Slowpour, Waxglow, Quickgleam, Brookboard, Mogsworth), nor on the
  tutorials' mini golf and table game. The view now has `touch-action: none`
  once the start screen has gone; cards inside it still scroll. The demos'
  tests drag with the mouse, which is never cancelled: a finger is drawn now
  too, as the browser hears one. Not tried on an Android phone
  (`documentation/PHONE-CHECKS.md`, check 55).
- **Mogsworth's elbow came through his back, and a dotted line ran round
  his shoulders** (2026-12-22, seen by the user on a phone: "We have
  z-fighting?"). Washing, his paw stopped 10 cm short of his mouth, beside
  his shoulder, and the leg folded so flat that its elbow rose 16 cm; now
  his toes reach his mouth, the elbow hangs below, and a forepaw going up or
  coming down far swings forward on its way. The line was the background:
  his fur was drawn a piece at a time, and the soft tips of one piece's
  hairs kept the next piece's skin from being drawn under them. All of his
  skin is drawn first now.
- **Stillmere's raindrops splash on a slow phone too** (2026-12-22): a splash
  lasts a fifth of a second from when its drop landed, so a page drawing
  fewer than five frames a second never showed one. It is counted from the
  first frame that draws it now.
- **The car's hint is short enough for a small phone** (2026-12-22): held
  upright on a screen under 620 px high it could run to four lines and sit on
  the turn buttons.
- **The site tests run to their end on GitHub again** (2026-12-22). They had
  outgrown the hour allowed them, and every run from the evening of
  2026-12-18 to the 22nd was cut off before its end. They now run in twelve
  parts, each on a machine of its own, one test at a time. In eight parts,
  two tests at a time, 23 of 444 failed there on time alone; checks now wait
  longer on GitHub's machines, which have no graphics chip.
  The headset tests hold their trigger for three frames of the page at
  least: let go sooner, a pull went unseen there once.
- **Icewell's headset test struck with a trigger too short to be seen**
  (2026-12-20): the test held the emulated trigger for 60 ms, and IWER
  reads its buttons once a frame; on a busy machine the press fell between
  two frames, the fish swam off, and the test waited for its strike until
  it timed out (once in three runs on its own). The trigger is now held for
  two of the game's frames: six runs of six passed.
- **What the comparison with 8th Wall says of QUAR's size** (2026-12-20):
  the AR session is about 140 KB gzipped (it said 85) and the engine about
  320 KB (it said 300).
- **What the skill says of Safari's gyroscope** (2026-12-20,
  `references/engine.md`): it said WebKit names the axes "in another
  order than the standard". The W3C's draft of 18 November 2026 makes
  `alpha` the rate about X, `beta` about Y and `gamma` about Z, as Safari
  gives them; it now says browsers have not all named them in one order.

- **Icewell no longer stands still as the hole is cut** (2026-12-20,
  after the user, on a phone: "When placing the hole it freezes"). The tap
  made the soft room the ice reflects, and the first frame with the hole
  compiled about 25 programs and drew the shadow map for the first time:
  on this Mac's graphics chip in headless Chromium the tap took 59 to 369
  ms and that frame 217 to 583 ms. Now the start screen does it before
  Start is enabled (about 0.3 s more there): the soft room is made, and
  `Icewell.warmUp(renderer, scene, camera)` compiles every material of the
  ice, the lake and the rod with the ice's own sky and sun among the
  scene's lights, the lake's also as the other drawing has them (copies
  kept, so that their programs last: a slow phone's switch to the lighter
  drawing, a few seconds after the cut, compiled 11 more), and draws them
  once out of sight; again after a lost context is given back. The sounds
  are woken by the Start tap (a browser's first audio took a third of a
  second to wake inside the cut's tap). The tap now takes 3 to 9 ms and no
  frame after it is longer than 34 ms, with no program compiled. Not yet
  tried on a phone.

- **Large splats are drawn lighter on a phone** (2026-12-19, after two
  splats of 788,946 and 850,939 splats, a statue and a corner of an
  office lounge, were drawn 13 times a second on an iPhone 13 Pro; the
  user's choice, "Level-of-detail at 500k", in the demo and the tutorial).
  In the splat demo and the tutorial "A splat of your own":
  - The renderer draws at most 1.5 device pixels to each of the page's (2
    before; `prepareSession` takes `pixelRatio`), and Spark draws each
    splat out to √5 of its spread (`maxStdDev`; √8 unless told), where it
    is 8% as opaque as at its middle: three eighths of the pixels each
    splat covered are left out, and no difference can be seen.
  - On a phone (a screen without a mouse), a splat of more than 250,000
    splats is drawn lighter: once it has loaded, Spark makes a version of
    it in a worker in which neighbouring small splats are merged into
    larger ones (`createLodSplats`), drawing every splat meanwhile, and
    then draws no more than 250,000 (`lodSplatCount`), none under 2
    pixels across (`lodRenderScale`). Spark's own default on an iPhone is
    1.5 million, so these splats were never drawn lighter before. It was
    500,000 at first; on the iPhone 13 Pro the statue was then drawn 20
    or 21 times a second (17 in full), and 37 to 41 at 250,000, which the
    user chose (2026-12-20). Close up, 250,000 is coarser: a woven fabric
    blotchy, fine carving soft.
  - **That number is fitted to each phone** (2026-12-20, the user's
    choice, aiming at about 36 frames a second): while the splat is placed
    and drawn lighter, the demo counts its frames a second at a time (the
    slowest twentieth left out) and draws fewer splats after two slow
    seconds, in proportion to how slow, or 8% more while frames come
    faster than 40 a second with the splat in view and drawn up to its
    budget; between 100,000 and 1.5 million, kept on the device
    (`quar-splat-budget`) for the next visit (`SplatBudget` in
    `quar-splat.js`). Where fewer splats make nothing faster (an iPhone
    saving its battery holds 30 frames a second), the number is put back.
    `?budget=` holds it. The tutorial's page does the same more simply.
    On phones modelled by the iPhone 13 Pro's figures, the 13 Pro keeps
    250,000 at 39 frames a second, one twice as quick draws about 500,000,
    one twice as slow about 128,000; on this Mac at the 13 Pro's size the
    statue settled at 212,000 and 36 frames a second. Not tried on a
    phone.
  - The demo's "Full detail" switch under More draws every splat again,
    and the choice is kept on the device (`quar-splat-detail`;
    `?detail=full` or `?detail=lite` in the address); More says how many
    of its splats are drawn. A computer draws every splat unless told.

  On this Mac's Intel UHD 630, at an iPhone 13 Pro's screen size with the
  splat filling the view, a frame of the two took 63 to 71 ms before, 40
  to 41 ms with the first change and 25 to 30 ms with both; at half the
  view, 36 to 39 before and 21 to 22 after. Close up, a woven fabric
  sparkles a little as the view moves. Their lighter versions took 3.5 to
  5.6 s to make once the file had been read. Making it while the file is
  read (`lod: true`) kept the splat off the screen 2.7 s longer, and Spark's
  `'quality'` version took 54 s. Leaving out the faintest or smallest
  splats instead streaked the fabric, and less colour detail (`maxSh`)
  changed nothing. `tests/site/splat/draw-cost.mjs` measures it
  (`--light --fill --up y-down --scale 3`). On the iPhone 13 Pro the
  statue was then drawn 20 to 21 times a second, 17 with Full detail (13
  before): far less gained than on this Mac. To find where the phone's
  time goes, the demo hears `?pixels=` (device pixels to the page's),
  `?reach=` (how far out each splat is drawn) and `?budget=` (how many
  splats a splat drawn lighter keeps), and says what is in use under More
  ("Drawn at").
- **The car is parked at once** (2026-12-19, asked for after "When the car
  is placed, sometimes it takes quite a moment", and again 2026-12-23). The
  first "Park it here" stood the page still while the car was first drawn:
  the soft room its paint reflects was made, its shaders compiled, its
  185,316 triangles uploaded and its shadow drawn. At first words said so
  meanwhile ("Parking the car…"); now all of it is done on the start screen,
  and the press compiles nothing.
- **Distances no longer come out long when the phone turns as it is
  swayed** (2026-12-19). The accelerometer sits a few centimetres from the
  camera, and a phone turned as it moves swings it about the camera: its
  readings hold that swing, the tracker's positions do not, and the measure
  of metres put the difference down to the tracker's errors. Turned to keep
  a sheet on the table in view while it swayed, as on the iPhone when the
  tape read an A4 sheet 33.0 cm, a simulated phone measured 10 to 11% long.
  The engine now finds where the accelerometer sits, from how its readings
  and the tracker's turning go together over every stretch it compares,
  and works each stretch out with the swing taken out; the accelerometer is
  held within a few millimetres of the camera along the line of sight (a
  phone is thin), which is what tells a lever from a change of scale when
  the camera travels only by turning about a pivot. In simulation the
  tape now reads 0.992 of the truth (1.101 before). On the iPhone
  recordings the accelerometer is found 2.4 to 7.3 cm to one side of the
  camera, the same side each time, and round the shelf the first measure
  and the stretch after it now agree within 1.6% (6% apart before).
  `metres_lever()` says where it was found, and `tools/replay.mjs` prints
  it. Not yet tried on a phone.

  Fitting floors and table tops exactly level, the other half of this
  round, was tried and left out: the recordings' maps really do slope by
  5 to 9 degrees along the view, and a surface made level stood off its
  own points (in one recording the middle of the picture landed on a
  surface in 2 frames where it had in 76).
- **The distance check measures again the moment distances change.** On
  the engine in a worker the news that the world was put in metres comes
  between frames, and until the next frame the page reported the last
  measure, of sightings it had just set aside, as if in metres. Found by
  its site test.
- **Glasswell: a drag slides the piece along the side it runs along as
  seen** (2026-12-18, found while filming the game's video). A drag chose
  the side along which it covered the most cells, and a side seen end on
  looks short: from a step to the right of the well, looking well down on
  it, a drag to the right slid the piece away from the phone. It now
  chooses the side whose direction as seen lies nearest the drag's, and
  moves a cell for each cell's length it passes along it. The site test
  holds it from there.
- **Glasswell's site test, on a busy machine.** Its swipe and its drag that
  starts off the well each get a fresh piece high in the well: with several
  tests at once, the steps before them took as long as a piece takes to
  land, a landed piece scored nothing for its drop, and the next piece came
  in where the last had been.

### Made

- **The hoop's sounds, rendered to listen to** (2026-12-19;
  `tests/site/video/music/hoop-sounds.mjs`): every sound of the hoop
  demo, played in order by its own `HoopSounds` in an offline audio
  context, as the user heard them before choosing them ("Good as they
  are"), written to `$QUAR_VIDEO_OUT/music/hoop-sounds.wav` with each
  sound's peak and level. It was a scratch script until the user asked
  for every music script to be kept in the repository; QUAR's and
  Glasswell's themes were there already.
- **A game in full view no longer stands still where the tracking is unsure**
  (2026-12-22, from the user's iPhone: "Brookboard level 2 bug: I tap open
  but it doesn't flow"). Over a dim, plain cloth the engine had lost its map
  and was not sure where the board stood; the game waited for it, in full
  view and without a word. The game now waits only where its thing is not
  ahead of the phone (`waitsFor` in `quar-demo.js`), and so do Slowpour,
  Waxglow, Quickgleam, Stillmere, Icewell, Feltway, Tumbleline, Duskjar,
  the bees, and Skidway, whose race stopped with
  "Waiting" while its track was in full view. Brookboard's readout also fits an
  iPhone's width ("2/10", "Glass").
- **Brookboard's video** (2026-12-22; not on the site, and no video file in
  the repository): upright, 30 seconds, with a theme of its own, the game
  first and QUAR's door to the sea and rocket last, then a card with the
  demo's address. `sh tests/site/video/make.sh brookboard` makes it again.
- **Skidway's video** (2026-12-19; not on the site, and no video file in
  the repository): upright, 30 s, the race first and QUAR at the end, as
  Glasswell's, with a theme of its own (`music/skidway.js`: C major, 120 a
  minute, the start lights' beeps on the beat, an engine's rev, a fanfare
  as the karts arrive). Five shots of the race in the made-up room,
  filmed from the page itself: the track put down, the lights going out,
  a drift through the long left sweep whose violet boost lands on the
  downbeat at 10 s, two thumbs on the transmitter's sticks (touches made
  where the drawn fingertips are, the right one steering as a calm driver
  would), and a walk round the track while the race runs; then the door
  to the sea and the rocket, then a card. A shot may put its words at the
  top of the picture (`wordsAt: 'top'`), the veil turned with them.
  `sh tests/site/video/make.sh skidway` makes it again.
- **Glasswell's video** (2026-12-18; not on the site, and no video file in
  the repository): upright, 30 s, the game first and QUAR at the end, with
  a theme of its own (marimba and glass, 120 a minute). Five shots of the
  game in the made-up room, filmed from the page itself with fingertips
  drawn where its touches land, then the door to the sea and the rocket,
  then a card. `sh tests/site/video/make.sh glasswell` makes it again.

### Added

- **Roundkeep's dome can be drawn out for a tall thing** (2026-12-25, the
  user's words: "can we make the sphere deformable, so that we could manipulate
  it a bit? I want to make it higher for my scene to scan"). Its height is a
  slider beside the ring's width, or two fingers moved apart up and down; while
  one walks, both are under **Shape**. The phone to follow, the globe and the
  first trimming go by that shape, and a phone held to the upper half of a tall
  thing takes its pictures, where it asked to keep the thing in the picture
  before. Seen in the made-up room only, not yet on a phone.
- **Roundkeep, a thing scanned into a splat** (2026-12-24; `roundkeep.html`,
  `quar-roundkeep-*.js`; the user's words: "Can we train on a phone?", then
  "a fully polished splat scanner as a demo"). Walk round a thing and the
  phone takes the pictures by itself, trains a Gaussian splat of them on its
  own graphics chip, and keeps it. Nothing is sent anywhere.
  - The surface is found first, a stool's seat as well as a floor; a ring of
    any size round the thing's foot; a globe that shows from where it has been
    seen, all round, from high up and from low down, and where to go next
    (the user's words: "a spherical picture indicator, to encourage up and
    down scanning too"), and a phone of glass in the room to follow, always at
    the next place to hold one's own ("phone positions guides for a walk
    around"). A ring put on too high a level, a part of the thing itself, finds
    the right one from the first pictures and glides there. A picture is taken
    only while the phone is held still. Where the tracker takes one place for
    another, the ring is put back by the thing itself.
  - Splat.js (MIT, Stratum1 GmbH), hosted with the site and loaded only here
    (`npm run vendor:splat-js`), lines the cameras up and trains, 3,000 to
    15,000 steps, every ten of them shown. It begins from the points the
    pictures were lined up by and from depths measured between them, which
    gives detail early.
  - The lens it finds while lining the pictures up is remembered for this
    device: the next walk, and every other demo, goes by the phone's own
    field of view in place of the 70 degrees assumed. In a made-up room a
    lens two or three degrees off made a walk all the way round drift more:
    after one round 3.0 cm in place of 2.0 on one cloth, 2.9 in place of 2.6
    on another.
  - Trimmed with a ring that is tapped or slid into place, sharpened from the
    pictures at their full size, saved as `.spz` or `.ply`.
  - A shelf of scans on the phone; a walk or a training that was cut off is
    gone on with. A video of one whole turn. An example made without a camera.
  - `splat-demo.html?scan=` stands a scan from the shelf in the room.
- **Bangerdome, eight cars in a dome** (2026-12-23; `bangerdome.html`,
  `quar-bangerdome*.js`; the user's words: "a game like twisted metal", "Or
  maybe destruction derby like game", "Or both? :)", "8 cars at a time. One
  player and 7 with some basic AI"). A dome of lamps on a table or a floor,
  with some six hundred little viewers and a big screen.
  - **Derby** (no weapons, the last one running), **battle** (a minute and a
    half, the most knock-outs) and a **cup** of four bouts.
  - Nine vehicles, eight at a time: TestoRace's four trucks, a grand old
    saloon, a tow truck, a fire engine, a tractor and a van on three wheels,
    each with a trick of its own. To pick up: rockets, mines, a gun,
    fireworks, oil, a boxing glove on a spring, a magnet, nitro, a spanner.
  - Four arenas that break: a scrapyard with a crane that picks cars up, three
    levels of a car park's roof, a toy town whose clock tower falls, a volcano
    whose lava rises.
  - Damage to be seen, day or night, and each bout's best knock-out again in
    slow motion, near by on the big screen.
  - Two sticks and up to three buttons; keys; a headset's controllers.

- **TestoRace's video** (2026-12-23; not on the site, and no video file in the
  repository): upright, 30 s, the four trucks turning in photographed
  landscapes, the race, and one opened up at its real size, with a theme of
  its own (`music/testorace.js`: a heavy stomp, 128 a minute, G).
  `sh tests/site/video/make.sh testorace` makes it again, once the five
  panoramas (Poly Haven, CC0) named in `shots-nature.mjs` are fetched.
- **TestoRace, monster trucks** (2026-12-23; `testorace.html`,
  `quar-testorace*.js`; the user's words: "the Monster Truck Racing game in AR
  with 4 monster trucks, and 4 tracks. Will be called TestoRace", "the arena
  should be filled with chibi-viewers"). An arena on a table or a floor with
  some seven hundred little viewers, and four tracks: Dustbowl (dirt, a jump
  over a row of old cars), Crossfire (a figure of eight that everyone jumps
  over), Mudslinger (a horseshoe through deep mud) and Cold Crush (snow and
  ice round a frozen pond).
  - Four trucks of its own, in chrome that reflects the room: Quarter Ton
    (QUAR's pickup), Big Dill (a pickle maker's van), Granny Smash (a saloon
    with her knitting in her hair) and Kettle Black (a hot rod on the boil).
    Each is a weight on four springs: it leans, bounces and tumbles by itself.
  - Two sticks, **Stunt** held for wheelies and flips, **Nitro** for speed;
    points for stunts and crushed cars; parts that come off and are put back;
    five laps against three rivals, by day or under the floodlights.
  - **The garage** (`testorace-garage.html`, `quar-testorace-garage.js`,
    `quar-testorace-inside.js`; the user: "Can we make a separate mode where
    the user can place these trucks in real size onto the floor?"): the same
    four at their real size, about 5.5 m long, with doors, bonnets and backs
    that open, cabins, engines that start and rev, lights and horns.
  - What the car's page did to put a car down and open it is shared now
    (`quar-standing.js`, `quar-parked.js`); its outline is drawn at the size
    chosen before, where it was drawn at full size.
  - Not tried on a phone or a headset (`documentation/PHONE-CHECKS.md`, checks
    63 and 64).

- **The feet module is named beside the others** (2026-12-24): in what works on
  the landing page, in the README and on the architecture page, which still
  counted four optional modules.
- **A test of the beating heart counts by the frames' own times** (2026-12-24):
  on GitHub's machines, which draw it without a graphics chip, it once counted
  a beat too few. The page was right.
- **Lacelight's pairs come with a line of light** (2026-12-24;
  `quar-lacelight-reveal.js`; the user's words: "when the shoes appear on the
  foot, can we make it with some effect like on a video?"). It runs over the
  foot from the toe to the heel, the person's own shoe ahead of it and the new
  one behind it; for another pair or colour too, and back when the shoes are
  taken off. Not seen on a phone.
- **Lacelight: steps that leave a mark, and the pair beside you** (2026-12-24;
  `quar-lacelight-steps.js`, `quar-lacelight-stand.js`; the user's choices:
  "Steps with an effect", "Try them beside you"). A foot that comes down leaves
  a print of light in the pair's own sole and colours, and a sound made in code;
  "Beside you" puts the pair on a turning plinth on the floor, at its real size
  once distances are in metres, turned by a finger and moved by a tap. The
  shadow under the shoes, which was not drawn once the floor was found,
  is there now. Not seen on a phone.
- **A tutorial on shoes** (2026-12-24; "A slipper over your shoe"): a slipper
  made of a few shapes over the reader's own shoe, with a ring at each step.
  Its page and Google's Objectron come in a zip of their own.

- **Shoes to try on** (2026-12-23): an optional module,
  `quar-shoes.js`, finds the shoes on a person's feet with Google's Objectron,
  hosted with the site and run beside the page in a worker, sets them on the
  engine's floor, and hides what a leg or trousers lie over. On it a page,
  Lacelight, with four pairs made in code, each in four colourings, first on
  the site without a link to it (`unlisted: yes` in a demo's source, new, which
  also asks search engines to leave a page out), then in its lists. Tried on an
  iPhone on the same day, where the new shoe went missing over the front of a
  dark one, and its heel was drawn over a hand and as a strip beside the
  trousers; tried again once those were put right, it lay whole under the
  trousers, but with "Trousers over" off half of a boot's front was cut away.
  The leg now comes out of each shoe's own opening, the way it was seen to go,
  and hides nothing ahead of it: not yet seen on a phone.

- **Highglass, a city of glass towers** (2026-12-22; `highglass.html`,
  `quar-highglass.js`, `quar-highglass-plan.js`, `-life.js`, `-build.js`,
  `-paint.js`, `-sounds.js`; the user's words: "the futuristic city with glass
  skyscrapers and flying cars"). 26 towers up to 65 cm tall, a hotel in the
  shape of a ring over the avenue and two skybridges, on a table or the floor,
  1 m across, with some 200 flying cars in eleven lanes between them, six
  couriers, a monorail and an airship.
  - **Your room in the glass**: what the camera has seen of it, painted onto a
    map of every direction as the phone turns (Quickgleam's), kept on the
    device. Behind every window is a room worked out from where it is looked
    into (interior mapping), with people, desks, plants or fish by the
    tower's use.
  - **Fly a taxi**: any car, with two sticks, the keyboard, a Quest's
    thumbsticks or a held pinch in VR; the right stick sends it the way it is
    pushed as seen. It lands itself over a pad. People wave from the rooftops
    and wish for things on the way (in a hurry, carrying a cake, through the
    Ring, a look from above); a fare, a tip and up to three stars; a shift of
    three minutes, the best kept.
  - **Look inside**: a tapped tower's glass clears from the street up onto its
    floors, lifts, people, an aquarium, a farm, a library, a car park.
  - **Day into neon night**, rain that wets the streets until they mirror the
    signs, and fog that lies between the towers.
  - Everything is made in code, made ready and compiled on the start screen
    with the page alive. Its site tests, six and one in VR, cover the rules in
    the page, the made-up room, seven phone sizes, the engine there, and IWER
    as a phone and a headset. They found two landing pads too low for a car to
    stand on, one shader compiled after the start, and the engine's glass
    never seeing the room. Not tried on a phone or a headset
    (`documentation/PHONE-CHECKS.md`, check 59).
- **Highglass's video** (2026-12-22; not on the site, and no video file in the
  repository): upright, 30 s, with a theme of its own (`music/highglass.js`: a
  night drive, 96 a minute, D minor to D major).
  `sh tests/site/video/make.sh highglass` makes it again.
- **Gyrolane, robots on one wheel** (2026-12-22; `gyrolane.html`,
  `quar-gyrolane.js`, `quar-gyrolane-race.js`, `quar-gyrolane-robots.js`,
  `quar-gyrolane-sounds.js`; the user's words: "the mono wheel robots racing
  game like skidway but with mono wheel robots. The headliner robot should be
  branded with Quar logo and colors", then "a commercial vid as well as 4
  different tracks please"). A race on the floor, on one of four stunt tracks
  about 2 m long: Big Loop (a jump over parked karts and a loop), Crossover (a
  figure of eight that jumps over its own road), Corkscrew (a duck pond and a
  whole turn about the track's own axis) and Tower (a spiral 40 cm up and a
  leap over a little town).
  - **They balance.** Each robot is a weight on a wheel: it leans to speed up,
    to brake and to turn, a flywheel helps it, and past 54 degrees it goes
    over, tumbles as a rigid body, and gets up where it lies or is set back.
    Too slow over a jump or a loop and it falls out of it. Gravity is a
    quarter of the Earth's, so that it can be followed.
  - Yours is Quar, violet and white with the logo's two bars for eyes, against
    Grumble (heavy), Biscuit (light, tries every somersault) and Tock (sly);
    two sticks and a Jump button, the keyboard, or a Quest's thumbsticks; a
    somersault landed gives a boost; a magnet, a spring and a pulse to pick
    up; four laps, the best lap and its ghost kept for each track.
  - Everything is made in code but QUAR's logo, and compiled on the start
    screen: putting a track down takes 1 to 3 ms on this Mac and compiles
    nothing. Its site tests, eight and one in VR, cover the rules on all four
    tracks in Node's way in the page, the made-up room, the engine there, and
    IWER as a phone and a headset. Not tried on a phone or a headset
    (`documentation/PHONE-CHECKS.md`, check 58).
- **Gyrolane's video** (2026-12-22; not on the site, and no video file in the
  repository): upright, 30 s, with a theme of its own (`music/gyrolane.js`: a
  robot funk, 120 a minute, C minor to C major, a lead that talks through a
  mouth's formants, and the four robots' own words).
  `sh tests/site/video/make.sh gyrolane` makes it again.
- **An immersive VR mode, for headsets whose browser has VR and no AR**
  (2026-12-21; the user asked whether the demos work on Apple Vision Pro,
  whose Safari offers `immersive-vr` but not `immersive-ar`, then chose a
  VR mode; their choices: the made-up room drawn all round, every demo on
  the session, offered by itself, and Vision Pro only, a Quest keeping
  its AR). A fourth back end, `'vr'` (`session/vr/VRBackend.ts`): an
  `immersive-vr` session (asking for `local-floor` only, as optional),
  drawn by Three.js's own XR manager for each eye, with the desktop
  preview's room (`RoomPainter`, now able to draw into the renderer's
  own context and framebuffer, `clearShared`, `drawView`) painted behind
  it for each view at its real scale: the floor 1.5 m below where the
  session began, the table, the walls. Surfaces are found as in the
  preview, as they come into view, and hit tests land on them; things
  held simply stay. `can`: surfaces, anchors and `worldSpace`; no light,
  camera picture, photos, video, DOM overlay, meshes, room setup or
  keeping. **Chosen by itself** on 'auto' where the browser is WebKit's
  (`webKitAgent`), has no `immersive-ar` and has `immersive-vr`
  (`vrInsteadOfAR`), unless the page needs the camera's picture (the QR
  anchor, the image target, the distance check, the painting run on the
  engine there); `prefer: 'vr'` (`?tracking=vr`) asks for it anywhere,
  the made-up room on the page where there is no VR view; a VR start that
  fails runs the made-up room on the page. `ARSession.supportsVR()`.
  **Looked at and pinched**: visionOS's look-and-pinch comes as a
  'transient-pointer' input source while the fingers meet; it aims where
  the person looks (`ARPointer.transient`, never drawn as a ray), is
  offered to the panel and to `Gestures` as a controller's trigger is,
  and a pinch that nothing takes is `onSelect`. With a controller (a
  Quest asked for VR) it is a controller's ray as on the headset's AR.
  Coaching speaks of looking (`state.gaze`, "Look at the floor or a
  table."), and the demos' hints, through `forHeadset`'s `GAZE_WORDS`,
  of looking and pinching ("Pinch it and move your hand to move it");
  the start button says **Start in VR**, "More" says "A made-up room, in
  VR", and the photo and video row why there are none. Skidway drives
  your kart towards where you look while a pinch is held, a quick pinch
  using the pick-up; Icewell lets down, strikes and reels with pinches,
  reeling while one is held. The kite asks for the camera's picture only
  where it does not run in VR (`runsInVR`). Tried only on an emulated
  headset (IWER, with a look-and-pinch of the tests' own: IWER has
  none), never on a Vision Pro. Site tests: the describe block "in VR,
  aimed by looking and pinching"; Jest: `vr.test.ts`, coaching's look
  words. `documentation/headset.md`, step 10; phone check 47.

- **Bees in your wall** (2026-12-21; the user's words: "the wild bees
  hive on a wall, with all the 3 bee types that is possible to see
  inside: the queen, the worker bee, the male bee", then "I want bees to
  bzzzz sound as well"; their choices: inside the wall, a close-up of a
  bee tapped, finding the queen, life in the comb, bees out into the
  room, and no tutorial; `bee-hive.html`, `quar-bees.js` (the drawing and
  the sounds, 83 KB, 24 KB gzipped), `quar-bees-life.js` (the colony's
  rules, no Three.js, 68 KB, 20 KB gzipped)). On the AR session, a hole
  is opened where the ring lands on a wall (upright surfaces only),
  plumb, at its real size (40 by 52 cm) where sizes are known and by how
  far the wall looks until then, growing into its real size once they
  are. **Behind it, drawn only through the hole by the stencil buffer**
  (the hole's own shape, flat on the wall's face, marks it), the cavity
  between two studs, the plaster's broken edge and laths, and three wild
  combs hanging side by side with their cells: brood in the middle
  (eggs, larvae of each age, capped cells, bees emerging), pollen of
  several colours round it, nectar and capped honey above, and bigger
  drone cells at the edges. **The colony** (`Colony`, seeded): the queen
  walking the brood and laying, with eight workers in a ring round her;
  about 400 workers who nurse, build, fan, store, follow dances and
  dance (the waggle dance's angle and length, read out as how far and
  which way from the sun the food is); 26 drones; chains of bees
  hanging between the combs; foragers who fly out through the hole past
  the person into the room and come home with pollen on their legs,
  drawn twice, cut at the wall's face. Each kind at its true size (the
  queen 20 mm, a worker 13, a drone 16) with its own shape (the queen's
  long abdomen and short wings, the drone's blunt body and eyes that
  meet). **A tap** on a bee (along the line of sight through it, the
  queen counted a little nearer) shows her card (what tells her kind
  apart, what she is doing now, five facts) and a large close-up of her,
  turning, in the upper middle of the view; on a cell, what is in it.
  **Find the queen**: a clock, a hint at 20 s, an amber ring round her
  at 40 s, each other bee tapped counted, the best time kept as
  `quar-bees-best`. **Sounds** (`BeeSounds`, Web Audio, made as they
  play, from the first tap; a switch under "More"): the colony's hum
  louder with the wall open and nearer, each forager's buzz placed where
  she flies, a drone's deeper one, the queen's piping now and then, and
  chimes. The page's frames are judged 0.6 to 3.6 s after opening, and
  a typical one over 45 ms draws it lighter (235 bees, the cells flat;
  `quar-bees-detail`, `?detail=full|lite`, a switch under "More"); every
  part is made and its program compiled on the start screen, so that
  opening the wall compiles nothing (0.4 ms for the press). On
  a headset a trigger opens the wall where a controller points, then
  chooses a bee along its ray. `window.quarDemo.beesNow()` for the
  tests. Not tried on a phone or a headset, and the page says so. Site
  tests (the describe block "bees in your wall"): the rules in the page,
  the made-up room (opened at the ring, a worker, a drone, the queen and
  a cell tapped, the close-up above the card, the queen found with both
  hints, foragers in the room, held while walking, the sound and the
  lighter drawing, Move, the best kept), seven phone sizes with axe, the
  engine, IWER as a phone and as a headset.
- **Moara Roșie, the Red Mill of Chișinău** (2026-12-22; the user's words: "I
  want to put this into the plan as a location based ar", "The Moara Rosie
  should have an overlap of the current one with this reconstruction", "It
  should also be possible to place it onto the table if you're too far"). A
  demo (`moara-rosie.html`): a steam mill in Chișinău, a ruin today, rebuilt
  as it stood about 1902 and modelled again as it stands now, both measured
  from photographs, OpenStreetMap and an aerial picture (none of them in the
  project). At the mill its lines are laid over the real walls by the
  location module, then put right by aiming at three points of it (worked out
  from the lines of sight: 20 to 35 cm out typically in simulation, aimed a
  fifth to half a degree off) or dragged with the fingers, and today is the
  real building; anywhere else, or far from it, it stands on a table at 1:40.
  A slider goes from today to 1902, another from day into evening by the
  sun's own way over Chișinău, with lamps behind the windows. The front opens
  onto a boiler, a steam engine, belts, three pairs of stones, two roller
  mills, sifting reels and a sack hoist, all turning (an invention, and the
  page says so). A tap opens one of fourteen cards. In Romanian, Russian and
  English, changed on the start screen or from the bar while the camera runs
  (the user: "We better put a language switch here"). Its stone, brick and lime wash are painted by the graphics chip
  while the start screen shows, and every program is compiled there at once.
  Not tried at the mill (`documentation/PHONE-CHECKS.md`, check 57). Since it was first published the same day, the evening dims the
  room and not the mill, whose lit windows it had halved, and the front opens
  from left to right as soon as it is asked, where nothing was seen for almost
  a second. Its marketing video (30 s, upright) is made by
  `tests/site/video/make.sh moara`, with a hora of its own in which the mill's
  engine keeps the time.
- **Quaylight, a canal city** (2026-12-22; in the user's words "a small Venice
  like city, built on water channels with this high end water like in koi
  pond", with "fancy high end moving bridges like in Saint Petersburg" and
  ships). A city of its own design, 1 m by 80 cm, on a table or the floor.
  Nothing is downloaded for it.
  - Eight canals, 275 houses (their fronts, windows and shutters worked out in
    the shader), a domed church, a bell tower with a clock that is right,
    markets, wells, washing lines and 151 lamps. On a table whose edge the
    browser knows it is squared up with the table and made as large as fits.
  - Its water is a sheet of small waves (250 by 200 cells): every boat, oar and
    bump sends its own, and they come back off the quays. The houses, boats and
    lamps are drawn a second time for its mirror, once for each eye of a
    headset.
  - Two bridges rise, each in two leaves: a tap raises one; a boat too tall
    rings for it; its bell rings, the barriers come down, people clear it, and
    up it goes. Both stand open from midnight to four.
  - The helm of any of ten boats (rowing boats, motor launches, barges, a water
    bus, a sailing ship) with two sticks, the keys or a headset's thumbsticks.
    Houses between you and your boat open like glass. Errands from quay to
    quay, for up to three stars, kept on the device.
  - Day into night on a slider or by itself (an hour in 18 seconds): the sun
    goes round, lamps and windows light, people go home, the tower strikes.
    High water: a siren, walkways laid out, then the low squares under water,
    and boats that ride higher under the arches.
  - Its sounds, the bell and an accordion's waltz of its own are made as they
    play. Not yet tried on Android or a headset.
- **Mogsworth, a cat in your room** (2026-12-22; the wish: a
  high end cat that stays in the room, eats, uses his tray and puts his paws
  on the furniture). Nothing of him is downloaded: his skin, fur, movements
  and voice are made in a worker as the page opens.
  - A cat of the demo's own, 25 cm at the shoulder, on 43 bones: one skin
    melted together from simple shapes, up to twenty layers of short fur
    combed along it (fewer from further off and on a slow phone), eyes with
    lids and pupils that widen at play, whiskers, and five coats (grey tabby,
    ginger, black, black and white, Siamese).
  - He lives by what he wants: food, sleep, play, company, washing,
    scratching and mischief. He goes round the floors, furniture and walls the
    tracking has found, puts his paws up on what is 26 to 56 cm high, jumps on
    to what is up to 1.15 m high, naps on a couch, and pushes a cup off a
    table, a tap at a time.
  - A bowl to fill and a tray to clean: too full, he will not use it, and
    goes on the floor. A feather to lead him with. He comes when called, if he
    feels like it.
  - Stroked on his head and back he shuts his eyes and purrs; his belly, or a
    rough hand, he minds. A real hand held in front of the camera strokes him
    (the hands module), or a finger, the mouse, or a headset's trigger.
  - What he wants, what is in his bowl and how well he knows you are kept on
    the phone; while you are away he gets hungry.
  - Seen washing on a phone in a short video (2026-12-22; which phone was
    not said), which showed two faults, both put right (under Fixed). Not
    tried on a headset (`documentation/PHONE-CHECKS.md`, check 54).
- **Hoverlea, a flying school for RC helicopters and quadcopters**
  (2026-12-22; the user's idea: "the rc ar simulator for training with rc
  helicopter and quadrocopter in AR with realistic physics and controls").
  Four aircraft at their real size: a palm quadcopter with its propellers in
  rings, a 5-inch quadcopter, a micro helicopter and a 450 helicopter.
  - Each is a rigid body flown by the forces on it 500 times a second: motors
    with a lag, a helicopter's rotor by blade elements and momentum with its
    speed as a flywheel, the tail's push, the ground's cushion, settling into
    its own wash, drag, wind and gusts, a battery that sags. Autorotation is
    not scripted: a 450 with its motor cut settles at 5.9 m/s with its rotor
    at 79%. Sizes and weights are typical of models of each size, not
    measured from any one.
  - Two sticks on the screen in any of the four modes, a game controller, a
    transmitter the browser reports as one (its sticks learned one by one),
    the keyboard, a headset's thumbsticks, or a pinch where a headset is
    aimed by looking.
  - Eight lessons for each aircraft, from up and down to landing without a
    motor, with three grades of help (levels itself and holds its height,
    levels itself, none) worth one to three stars; "Show me" flies the lesson
    and moves the sticks on the screen as it goes.
  - Wind, crashes that break blades, batteries, a motor that may fail, and
    the floors, walls, ceilings and furniture found by the tracking to hit.
  - **Gentler sticks** (the same day, after its first flight on an iPhone: "the
    sensitivity is too much"). A thumb had 39 pixels, about 6 mm, for the
    whole of a stick; it now has 78, twice as far as the knob drawn. A new
    setting, Gentle, is where everyone begins: it leans 8 degrees at most and
    turns 55 a second (Soft 16 and 100), and with its height held it climbs
    half as fast; until then the climb did not go by the setting. Set up
    calls it "Stick sensitivity". Soft kept from before gives way to Gentle.
    Its pilot passes every lesson on every aircraft at all four settings.
  - Tested by a pilot of its own that flies every lesson on every aircraft
    with the same sticks. Not tried with a real transmitter or on a headset
    (`documentation/PHONE-CHECKS.md`, check 53).
- **Brookboard, a water puzzle on your table** (2026-12-22; the user's
  choices: levels to solve, pieces that snap to a grid, water wheels and
  gates, splits and buckets, coloured water, sounds, and the name;
  `brookboard.html`, `quar-brookboard.js`, `quar-brookboard-game.js` (the
  rules, no Three.js)). A board of 7 by 7 cells stands on the table.
  Chutes lead the water into the next column, splitters halve it, buckets
  tip 20 ml at once, wheels open gates, long falls splash, and blue and
  yellow make green. The water is let go a millilitre at a time and drawn
  as drops melted together in a picture of its own. Ten levels, each held
  by the tests to be solvable with three stars, with the stars kept on
  the device. Everything is compiled on the start screen. Not tried on a
  phone or a headset, and the page says so.
- **Quickgleam, liquid metal over your table** (2026-12-22; the user's
  choices: floating over a dish on the table, touched with a finger on the
  screen, shapes, a magnet, dancing to sound, five metals, and reflecting
  their own room where possible; `quickgleam.html`, `quar-quickgleam.js`,
  `quar-quickgleam-metal.js` (the rules, no Three.js)). The metal is drawn
  for each pixel: a smooth union of its shape, its pieces and the strand
  being pulled. What the camera sees is painted, small, into a map of the
  directions round it, which the metal reflects; what has not been seen is
  guessed. Tapped it rings, pulled it stretches and snaps, sliced it parts
  and flows together, and a finger held still raises spikes. It dances to
  music made as it plays, or to the microphone, which is measured and
  never kept or sent. Everything is compiled on the start screen. Seen
  working on a phone (2026-12-22), and not tried on a headset.
- **Waxglow in a headset**: each eye now sees the wax from its own place;
  both had seen it from one, which flattened it. Slowpour and Waxglow have
  been seen working on a phone, and their pages no longer say otherwise.
- **Waxglow, a glowing wax lamp** (2026-12-22; the user's words: "Let's
  also make lava lamp"; their choices: on the table, about 40 cm tall, a
  glass column with a dome on a brass foot, touching the wax, colours, a
  heat control, dusk and music; the name Waxglow, for which a quick search
  found no app, game or lamp; a shape and a name of its own because the
  well-known lamp's shape is a registered trademark in the US;
  `waxglow.html`, `quar-waxglow.js` (the drawing and the music),
  `quar-waxglow-wax.js` (the rules, no Three.js)). The wax is a pool and
  up to twelve blobs, 330 ml in all: warmed near the floor, cooled near
  the top and hardly changed between (warmed and cooled alike all the
  way, blobs came to rest half way up), drawn out of the pool, pushed
  apart, melted together, parted and taken back. It is drawn for each
  pixel of the glass: the line of sight bends as it enters and steps
  through until it meets wax. The lighter drawing is fewer pixels (fewer
  steps saved nothing: most lines of sight are done in under 24). A
  finger or a headset's trigger held on the glass warms the wax there; a
  dimmer and a switch; six pairs of colours (`quar-waxglow-colour`); a
  dusk that darkens the camera's picture but for the lamp's surroundings;
  its light added to the table; and music made as it plays, a voice for
  each of the highest blobs by its height. Everything is compiled on the
  start screen. Not tried on a phone or a headset, and the page says so.
  Site tests: the describe block "Waxglow, a wax lamp".
- **Slowpour, liquids on your table** (2026-12-22; the user's words:
  "Can we make some demo with liquids in AR?"; their choices: a pouring
  bar, dragged then tipped by one finger, real liquids as in a science
  class, recipes to match, fizz and ice, spills on the table, sounds, the
  name Slowpour (a quick search found no game or app by it), and no
  tutorial; `slowpour.html`, `quar-slowpour.js` (the drawing and the
  sounds, 42 KB, 13 KB gzipped), `quar-slowpour-lab.js` (the rules, no
  Three.js, 33 KB, 11 KB gzipped)). Three glasses and six bottles (honey
  1.42, dish soap 1.06, water and sparkling water 1.00, vegetable oil
  0.92, rubbing alcohol 0.79 grams a millilitre) at their real size.
  **What stands in a glass is a stack of parcels of half a millilitre**,
  each with its share of every liquid: a denser one changes places with
  the lighter one under it, sooner the thinner they are, and liquids that
  mix share some of what they hold as they pass, more the harder they
  were poured. Only the stream, the splashes and the spills are drops. (A
  liquid wholly of particles was tried first in Node: about 9.5 ms a
  frame for 800 of them in one glass, too coarse for layers.) The table
  takes about 0.2 ms a frame in Node. A vessel's level is found for any
  tilt, so it runs over its lip when it should; what misses spreads as a
  puddle and, where the browser knows the table's edge, runs off it. Ice
  floats by its density (on water and barely on oil, not on alcohol);
  sparkling water gives off its gas and foams. Five cards to match,
  scored out of 100 height by height, the best kept as
  `quar-slowpour-best`. The same by buttons (choose a liquid, Pour, Stop)
  and with a headset's trigger. Everything is compiled on the start
  screen. Not tried on a phone or a headset, and the page says so. Site
  tests: the describe block "Slowpour, liquids on a table".
- **Stillmere, a koi pond** (2026-12-21; the user's words: "a high end
  koi pond on the floor in ar ... with the ripples under the tap point";
  their choices: sunk into the floor, koi that come to look and bolt if
  touched right over them, rain on a switch, water lilies, small life,
  sounds, the name Stillmere (a search found no game by it), and no
  tutorial; `stillmere.html`, `quar-koi.js` (the drawing and the sounds,
  120 KB, 32 KB gzipped), `quar-koi-pond.js` (the pond's rules, no
  Three.js, 42 KB, 12 KB gzipped)). On the AR session, a pond 1.42 by
  1.0 m is sunk where its outline lands on level ground, at its real
  size where sizes are known (on the engine by the phone held 1.4 m
  above the floor until metres are measured), and set on the floor the
  engine finds under it where it was put down on a floor taken to be
  there (`GuessedFloor`). **Drawn only through the opening by the
  stencil buffer**, as Icewell's hole is: a ring of coping stones and
  mortar round it, a wall and a bed of pebbles going down to 42 cm,
  boulders, weeds and an iris. **The water is a wave field worked out on
  the page** (`Ripples`: the wave equation on a grid of 1.25 cm cells,
  its edge the pond's own outline), drawn with its slopes bending what is
  seen through it, caustics on the bed and the koi, and the room's soft
  light reflected. **A tap** rings the water from under the finger in a
  train of rings (five pushes, fading) along the line of sight to it; a
  finger drawn through it leaves a wake; the rain rings it drop by drop
  and ticks on the lily pads. **Ten koi** of ten varieties (Kohaku,
  Taisho Sanke, Showa, Tancho, Yamabuki Ogon, Platinum Ogon, Asagi,
  Chagoi, Kujaku, Shusui), each its own length and boldness, cruise,
  rest and turn at the walls; a tap brings those within reach hurrying
  over to look where it was (`SWIM.come`, easing as they come near), and
  one right under the finger darts away and comes back to look. Eight
  lily pads that bob on the waves, two lilies and a bud, three water
  striders that skate off a finger, bubbles, pollen and a leaf drifting
  on a slow current. **Sounds** (`PondSounds`, Web Audio, made as they
  play, from the first tap; a switch under "More"): a garden's air with
  a bird far off now and then, water lapping, a finger's bloop, a koi's
  smack and rush, bubbles, rain with plinks on the water and ticks on
  the pads, and thunder far off as it begins. The frames are judged
  after sinking and a typical one over 45 ms draws it lighter
  (`quar-koi-detail`, `?detail=full|lite`, a switch under "More"); every
  part, and the outline, is made and its program compiled on the start
  screen, so that sinking it compiles nothing. On a headset the trigger
  sinks it where a controller points, then rings the water where its ray
  meets it. `window.quarDemo.stillmereNow()` for the tests. Not tried on
  a phone or a headset, and the page says so. Site tests (the describe
  block "Stillmere, a koi pond"): the rules in the page (rings from a
  tap, koi coming to look and arriving, one bolting and coming back, a
  stroke, the rain, the same pond from the same seed), the made-up room
  (sunk at the outline, the water drawn through the stencil, a click and
  a finger, the rain, held while walking, nothing compiled after the
  start, the sound and the lighter drawing, Move), seven phone sizes
  with axe, the engine, IWER as a phone and as a headset.
- **A kite in the real sky** (2026-12-21; the user's choices: steered by
  rolling the phone, snagged on real trees, gusts and a shifting wind,
  three kites to choose, records kept, sounds, and no tutorial;
  `kite-demo.html`, `quar-kite.js` (the drawing and the sounds, 38 KB,
  11 KB gzipped), `quar-kite-flight.js` (the rules, no Three.js, 24 KB,
  8 KB gzipped)). On the AR session with the sky module: the kite flies
  on a sphere round the hand, as far off as the line is long (18 m at
  launch, 10 to 70 m), on a simplified kinematic model of kite flight
  (Erhard and Strauch, 2013): it goes the way its nose points as fast as
  its glide times the wind along the line, and the wind pushes it back
  towards straight downwind as hard as the wind across it, so that left
  alone, nose up, a diamond climbs to about 62 degrees. The wind blows
  the way the phone faced at launch, about 4.5 m/s, stronger higher up,
  with a gustiness that wanders, a gust or a lull every ten to twenty
  seconds, and now and then a shift of up to 25 degrees; one seed, one
  day's wind. **Steered by twisting the phone like a steering wheel**
  about its line of sight (`rollOf`, `steeringOf`: nothing under 4
  degrees, full over at 35), or by the Left and Right buttons and the
  arrow keys; **Let out** climbs and **Reel in** pulls wind through it,
  which keeps it up in a lull. Without wind through it (a lull, flown
  over the head or out to the edge of the wind) it sinks; nose down, it
  dives. **Snagged on real things**: where the sky module finds no sky
  along the kite (under 0.3) for 0.6 s, once 2.4 s from the launch, it is
  caught (a tree, a roof or a post, as the model saw it), and it is drawn
  through the sky's mask, so that it goes behind them. **Three kites**
  (`KITES`): a diamond with a ribbon tail and bows (steady, flies in
  light wind), a delta with two streamers (quick, flies high, wants a
  firmer hand) and a box kite (pulls hard, flies lower, shrugs off
  gusts), drawn no smaller than 2.6 degrees across so that one can be
  followed at 70 m, its line a ribbon from the hand that sags as it
  slackens; an arrow at the edge of the view where it is out of sight.
  **Records** on the device (`quar-kite-records`): the longest flight and
  the highest climb, all told and for each kite, said on the card when
  beaten. **Sounds** made in the page as they play: the wind in the line
  and the sail's flutter by the wind through it, the reel's ticks, a
  launch, a gust, a snag, a fall and a chime for a record; a switch under
  **More**. In the made-up room (no sky) it flies through the ceiling and
  nothing catches it, and the start screen offers that room on a desktop
  though the page asks for the camera's picture (`wireSessionStart`'s
  new `preview`). Six site tests: the rules in the page, the made-up room
  (chosen and kept, launched, steered by keys and buttons, the line, the
  arrow, landed, the records after a reload), seven phone sizes with axe,
  the desktop's start screen, the engine in the park (`cameraInAPark`
  now twists the phone: `roll`; drawn through the mask, steered right by
  a twist of 20 degrees, snagged low in the trees), and the browser's AR
  with the camera's picture emulated.
- **The solar system on your street** (2026-12-21; the user's choices: the
  planets in a line down the street, true scale for sizes and distances
  alike with a marker to find each by, facts at each planet, moons and
  rings, light's pace, a passport of visits, and no tutorial;
  `solar-system.html`, `quar-solar.js` (the drawing, the pictures and the
  sounds, 48 KB, 14 KB gzipped), `quar-solar-walk.js` (the figures and
  the rules, no Three.js, 17 KB, 6 KB gzipped)). The Sun is put down
  where the ring lands on level ground, on a pedestal with a brass arrow
  at its foot, and the eight planets stand on posts 1.1 m high down the
  way the phone faced, at their mean distances from the Sun and their
  true sizes at one scale: **a walk of about 300 m, 1 km or 3 km to
  Neptune** (chosen before placing, kept on the device). At 1 km the Sun
  is 31 cm across, the Earth 2.8 mm across and 33 m from it, Jupiter 3.1
  cm and 173 m out. Each planet has a ring round it and a label to find
  it by, and its larger moons go round it at their true distances, an
  hour a second; an arrow on the ground points to the next with its
  distance, and a beam and a glow stand over it from 6 m off. **Reached**
  (within half the gap to its nearer neighbour, 1 to 5 m): its card (its
  picture, how large and how far it is here, something striking, and its
  figures: across, a day, a year, from the Sun, how long sunlight takes),
  a close-up 16 cm across beside its post with Saturn's rings at the
  same magnification and the moons as large as it makes them, drawn
  nearer than they go round (it says so), and **a stamp in the passport** with
  the day (`quar-solar-passport`: each planet's first and last day, how
  many visits and on which walks, and how many walks). A tap on the Sun
  or a planet shows its card too. **Light's pace**: light leaves the Sun
  when it is put down, a spark travelling down the line at the speed of
  light at the walk's scale (6.7 cm a second at 1 km: 8 min 19 s to the
  Earth, about 4 hours to Neptune), and each planet reached first says by
  how much the light was beaten; "Send the light" sends it again. **Where
  the planets stand**: within 12 m of the Sun by the tracking alone,
  beyond 60 m by the map (the location module: the line's bearing from
  the way the Sun faces, a straight street in metres east and north of
  where the Sun is on the map), mixed between; lined up afresh while the
  phone is within 25 m of the Sun. Without the GPS (indoors, refused)
  every planet stands by the tracking alone, and the page says so.
  **Sounds** made in the page as they play: a chord as the Sun goes down,
  a bell for each planet lower the further out, a stamp, a shimmer for
  the light, a triad for beating it, and a close at Neptune; a switch
  under **More**. Six site tests: the rules in the page, the made-up room
  (the Sun on the floor, every planet at its distance on the line,
  Mercury reached before the light and stamped, the light after, a tap on
  the Sun, Mars reached past Venus and the Earth with Jupiter's beacon,
  the passport, Move, a 3 km walk kept), seven phone sizes with axe, the
  engine with the GPS and the compass emulated, IWER as a phone at
  Edinburgh (the street's bearing within 1.5 degrees of the way the Sun
  faces) and as a headset.
- **Duskjar, catching fireflies** (2026-12-21; the user's choices: fireflies
  in the room ahead with the back camera, caught by pinching them, a jar
  put down to carry them to, dusk falling, kinds of fireflies kept in a
  log, a timed round, sounds, no tutorial, and the name, for which a search
  found no game; `duskjar.html`, `quar-fireflies.js` (the drawing and
  sounds, 41 KB, 12 KB gzipped), `quar-fireflies-game.js` (the rules, no
  Three.js, 27 KB, 8 KB gzipped)). A glass jar 13.5 cm tall, tied with
  twine, its cork beside it, is stood where the ring lands on a table or
  the floor, at its real size (on the engine only on level ground the
  engine has found, sized by the phone held 1.4 m above the floor until
  distances are measured). **Dusk falls** over the camera's picture in
  3.5 s (a veil drawn first, darkest at the edges, lifted round up to 20
  of the lights), and fireflies come out round the jar and drift within
  reach, 22 to 58 cm from the phone, kept in view. **Six kinds** of the
  game's own, each with its colour, wink and habit: Emberwink, Meadowglow,
  Dartlight (hangs, then darts), Frostspark (flashes twice), Rosequill
  (shy: flies from an open hand that comes near) and Goldheart (rare and
  large). **Caught with a hand**: the hands module (MediaPipe's hand
  model, on the back camera's frames) finds the hand reaching in, and
  thumb and forefinger brought within 2.4 cm (opened again past 4.2 cm)
  catch the firefly nearest them as the camera sees them, if near enough
  and at about their distance; carried, it follows the pinch; let go
  over the jar (just above its mouth, or over it as the camera sees it) it flies in,
  anywhere else it gets away, and a hand lost from view for 0.6 s lets it
  go. The hand hides the fireflies behind it (`HandOccluder`). Where no
  hand can be seen (the made-up room, the browser's AR without camera
  access), a finger or the mouse presses a firefly and drags it to the
  jar; on a headset a trigger held with the controller's ray on one
  catches it, and let go with the ray on the jar's mouth puts it in. The
  jar glows brighter and lights the surface under it as it fills, in the
  blended colours of what is in it. **The log** (`quar-duskjar-log`):
  each kind's count and the day the first was caught, dark until found.
  **A one-minute round**: the jar emptied, fireflies coming quicker, a
  clock over the controls, the best kept. **Let them go** empties the
  jar. **Sounds** made in the page as they play: crickets that come with
  the dusk, a pip at a catch, a chime rising with each one jarred, the
  jar's hum as it fills, a sparkle for a new kind, ticks in the last five
  seconds; a switch under **More**. It waits while the jar is out of
  view, the tracking is lost or the log is open. Seven site tests: the
  rules in the page, the made-up room (with the mouse and with a hand
  made in the page), seven phone sizes with axe, a drawn hand before the
  hand model on the engine, the engine, IWER as a phone and as a headset.
- **Tumbleline, a domino run on your floor** (2026-12-20; the user's
  choices: a path drawn with a finger, a finale, splits and stairs, a
  slow-motion replay, sounds, no tutorial, and the name, for which a search
  found no game; `domino-demo.html`, `quar-domino.js` (the drawing and
  sounds, 40 KB, 12 KB gzipped), `quar-domino-game.js` (the rules, no
  Three.js, 43 KB, 12 KB gzipped)). A finger dragged across the floor
  stands dominoes along the line as it goes, 4 cm apart (6.4 by 3.2 by
  1 cm, lacquered in the site's colours in bands of five, with pips), a
  turn sharper than 28 degrees between two eased, none nearer than 3 cm to
  another; a line begun within 8 cm of the end with the arrow carries the
  run on from there, and up to 500 stand. At the arrow: **Fork** (two
  branches of seven, 38 degrees out each way), **Stairs** (four steps of
  beech 1.5 cm each up onto a box, four dominoes along its top, and four
  down), and three finales: a **Bell** on a gallows rung by a paddle, a
  **Ball** (a marble on a block, knocked down its ramp to roll across the
  floor) and a **Flag** raised up its pole. **Undo** takes the last line
  or piece away, **Clear** everything. **Tip it over** pushes the first
  domino of every line; a tap (a click, a headset's short trigger pull)
  pushes the one it meets. **The fall is worked out in the page**, in
  steps of 1/240 s: each domino has one way to move, its turn about the
  front edge of its base, under gravity, slowed a little, pushing and
  pushed where it meets another or a step's edge. **Replay slowly** stands
  them up and plays the same pushes again at a quarter of the speed: the
  same fall to the last digit. **Stand them up** to change the run. Each
  domino clicks as it hits the next, louder as it falls faster; a tick
  climbs a scale as dominoes are stood; the bell, the ball's roll and the
  flag have their own; made in the page as they play, from the first tap,
  a switch under **More**. Placing: the run goes down where the first
  line begins, on level ground, at its real size (on the engine only on
  level ground the engine has found, sized by the phone held 1.4 m above
  the floor until distances are measured); it waits while the tracking has
  lost it. On a headset a trigger held while the controller sweeps the
  floor draws, and the panel has the buttons. A graphics context lost and
  given back (headless Chromium does so as a page starts) left the
  dominoes' faces black, their pictures blank: they are painted again from
  their painting functions when the context comes back. Six site tests:
  the rules in the page (a line, a bend, a corner, a fork, stairs, each
  finale, a push in the middle, undo, the same fall again, no more than
  500), the made-up room, seven phone sizes with axe, the engine, IWER as
  a phone and as a headset.
- **Places on a map, a fourth optional module** (2026-12-20,
  `docs/assets/quar-geo.js` and `quar-geo.d.ts`, built from
  `sdk/src/modules/geo/`; 65 KB, 19 KB gzipped; the user's choices: "Build
  it now", signposts to cities, notes left at a place and a treasure hunt,
  "An optional module", and a tutorial). `Geo` lays the AR session's world
  on the map from the phone's GPS (`watchPosition`) and compass (Chrome's
  `deviceorientationabsolute`, Safari's `webkitCompassHeading`), each GPS
  fix and compass reading paired with the pose the session tracked within
  250 ms of it. One fit (`Alignment`) of north, the world's origin on the
  map and, on the engine, the world's size (held to the session's own
  measure: metres 10%, the phone's height 20%, a guess 70%), each fix
  weighed by its accuracy; magnetic north put right to true north by the
  World Magnetic Model 2025 (`wmm.ts`, written into the module); a walk of
  some metres between fixes overrules a compass that plainly disagrees
  with it (`WALK_OVERRULES_DEG` 12). `place(thing, { latitude, longitude,
  above })` keeps a thing at a place on the ground the session has found,
  gliding as the fit gets better; `toPlace`, `toWorld`, `north`,
  `northTurn`, `distanceTo`, `bearingTo`, `directionTo`, `here`,
  `details`; `sunPosition`, `declination`, great circles. In the desktop
  preview it stands in for the GPS and the compass at a place given
  (`standIn`). A page that does not load it never asks for the location.
  The last fix is carried into a world begun afresh (its accuracy growing
  0.5 m a second, for 30 s): a phone held still is told where it is once,
  and the session levels its world after that.
  - Three demos: **Signposts to cities** (`signposts.html`: eight cities
    along their great circles with their distances, the Sun's board, a
    compass rose, a home board), **Leave a note here** (`notes-here.html`:
    notes kept on the device with their place, stood there again on
    another visit, an arrow to the nearest) and **A treasure hunt**
    (`treasure-hunt.html`: five chests in this room, a garden or a park,
    warmer and colder, shared by a link). Their shapes and sounds are in
    `docs/assets/quar-places.js`.
  - A tutorial, **Things at places on a map** (`site/tutorials/places.md`,
    page `places.html`, after the pictures): an arrow to north, pins
    dropped and kept by their place, stood again on another visit; in the
    starter, with `quar-geo.js`.
  - Tested: 22 unit tests (the World Magnetic Model against NOAA's own
    test values, great circles, the Sun, the compass on either browser,
    the fit with a compass that lies, a walk, a rescale, a world begun
    afresh, refused); in the site tests (the describe block "places on a map") the
    three demos and the tutorial in the made-up room, on IWER's phone and
    on the engine, with the GPS and the compass emulated (Playwright's
    geolocation, `deviceorientationabsolute` sent by the page): the boards
    within 1 degree of their great-circle bearings on IWER and 3 on the
    engine, a garden's chests within 1.5 degrees, notes stood again within
    0.1 m. Not yet tried on a phone or out of doors
    (`documentation/PHONE-CHECKS.md`, check 41).
  - Where it said QUAR had no AR tied to places on a map, the site now
    says what it has: the landing page's questions (a new one, "Can it put
    things at places on a map?") and its list of what works, the
    comparisons with AR.js and with 8th Wall (8th Wall's pages read again
    the same day: unchanged), the guide from 8th Wall, `llms.txt`, the
    READMEs, the architecture page and the skill.

- **QUAR Engine and AR.js, compared** (2026-12-20, `compare/ar-js.html`;
  the user's words: "I want to have a comparison with ar.js probably on a
  separate page"). A second comparison in the first one's mould, from
  AR.js's own pages as they read that day (its README, licence, releases,
  documentation and its pages on image tracking, markers, location-based
  AR and the project): AR.js finds printed markers, pictures and places on
  a map, QUAR follows the room with no marker; where each is ahead, what
  QUAR does not have, and where a page belongs. Linked from a new question
  on the landing page ("Is QUAR an alternative to AR.js?"), its footer and
  the README.
- **From 8th Wall to QUAR, part by part** (2026-12-20,
  `compare/from-8th-wall.html`). A guide for moving an 8th Wall page: one
  table that puts each part of a page (world tracking in A-Frame and in
  three.js, loading, placing, keeping a thing in place, starting again,
  metres, image targets, faces, the sky, hands, photos and video, the
  badge) beside what it becomes in QUAR, by the names 8th Wall's own
  documentation gives them; what has no counterpart yet; where to begin.
  Linked from the comparison with 8th Wall, the landing page's question
  and the README.
- **Notes on how QUAR works** (2026-12-20, `site/notes/<name>.md` built
  into `docs/notes/<name>.html` by `scripts/site_notes.py`, in the
  comparisons' reading layout, a `TechArticle` each, in the sitemap and
  `llms.txt` beside the architecture page; `site_found.technical_tags`,
  renamed from `architecture_tags`, serves both). The first, **The
  gyroscope, checked against the picture**: why a camera needs it, what
  the browser hands over, the 28 ways of reading it weighed against the
  matches, why never against an orientation (the mistake of 12 December),
  coming into use without a jump, what it does once used, remembered
  readings, and where it falls short. Linked from the architecture page.
  Site tests: each note dated in its structured data, every page
  elsewhere it links among its sources, every file of the repository it
  names in the checkout.
- **The README shows the demos** (2026-12-20): a six-second GIF at its top
  (`.github/quar-demos.gif`, 720 px wide, 5.0 MB, the user's choice to
  keep it in the repository), eight moments from the rocket, the door to
  the sea, Skidway, Feltway, Icewell and Glasswell as they run in their
  made-up room, said so beneath it. Its tests badge counts 675 Rust and
  931 SDK tests (it said 673 and 798). The landing page shows the same
  reel at the top of its Demos section, as a video of 0.3 MB
  (`docs/assets/quar-demos.mp4` and its poster, made from the GIF by
  `tests/site/video/landing-reel.sh`): fetched only once the section is in
  view, playing only while it is, with a button to pause it, and still
  until pressed where less motion is asked for. Its first view stays as
  light as it was (a site test holds that the reel is not fetched there).
- **How QUAR is built** (2026-12-20, `engine.quar.pro/architecture/`; the
  user's words: "a detailed technical architecture of Quar engine and Quar
  SDK and how the relate to each other", "the diagram for the website"). A
  page of the site with six drawings and their text: the layers (your page,
  the SDK and its session, the three back ends, the engine's four handles
  and the browser), the optional modules for faces, hands and the sky
  (where each one's frames come from, its model in MediaPipe, what it makes
  of it; asked for by the user once the first drawing showed them in one
  box: "I don't see face, hand and sky modules"), one frame through the 6DoF tracker, the two threads of
  the engine back end on Chromium, one world on every back end, and how it
  reaches a page. The drawings are SVG written into the page by
  `scripts/site_architecture.py` from `site/architecture.html`, coloured by
  `quar-tutorials.css` in the site's palette and fonts, and scroll sideways
  inside their own boxes on a phone, their smallest words at 12 px. Linked
  from the landing page (how a frame becomes a pose, and its foot) and from
  the foot of the reading pages; listed in the sitemap and `llms.txt`, its
  structured data a `TechArticle` dated by when it was checked against the
  code. The site tests check its drawings' layout (words inside their boxes,
  no box on another, nothing outside its drawing), its names for screen
  readers, axe at both widths and its links.
- **Feltway, mini golf on your floor** (2026-12-20, phase 16 round 2;
  the user's choices: one hole at a time, "Pull back and let go", a
  classic toy course, a scorecard kept on the device, the ball off real
  walls and furniture, sounds, a tutorial, and the name, for which a
  search found no game; `golf-demo.html`, `quar-golf.js` (the drawing and
  sounds, 62 KB, 18 KB gzipped), `quar-golf-game.js` (the rules, no
  Three.js, 46 KB, 13 KB gzipped)). Nine holes of the demo's own design,
  par 22, each 1.8 to 2.5 m long, laid on the floor where an outline lands
  and played in turn; the next rises where the last stood, or **Move**
  puts it elsewhere: First Putt, The Dogleg, Up the Ramp, The Gates (two
  gates that slide across), Over the Stream (a bridge, and water that costs
  a stroke), Bumpers (rubber posts), The Windmill (its sails turning across
  the way in), The Loop (steel, gone round only fast enough), The Hilltop.
  Green felt on painted boards, wooden rails, a ball and a cup of a real
  golf ball's and cup's size (42.7 and 108 mm), made in code. The ball is
  worked out in steps of 1/480 s: slowed by each surface, pulled down
  slopes (5/7 of gravity along them), off rails, blocks, posts and moving
  gates and sails, dropping off an edge, round the loop, into the cup only
  if it falls far enough over it (else it lips out). **Off the felt it
  rolls on the real floor** and off the walls the tracking has found (a
  wall that crosses the hole's own boards is left out) and a Quest's
  furniture; once it stops there, or in the stream, it is a stroke and
  played again from where it was putted. Six strokes and it is picked up.
  To putt, press the view and pull back, away from where the ball should
  go, then let go (full strength at 42% of the view's shorter side; with a
  mouse, a press within 80 px of the ball, elsewhere the made-up room
  turns); or **Aim left**, **Aim right** (2 degrees), **Softer**,
  **Harder** (4%) and **Putt**, which repeat when held, and the arrows and
  Space (WCAG 2.1's 2.5.1). A card after each hole (its words, the strokes
  against par, the best kept), and a scorecard kept on the device
  (`quar-golf-card`: each hole's best, the best round, the rounds played).
  Sounds made in the page as they play (the putter's tock, the ball
  rolling on felt, wood, steel or the floor, knocks, the cup's rattle, a
  lip out, a splash, the loop's whoosh, a tune for each score), from the
  first tap, a switch under **More**. On a headset a controller pointing
  at the course aims the ball at where it points, as hard as it takes to
  roll there, and the trigger putts; the panel has the rest. Six site
  tests: the rules in the page (every hole within par and one by a fan of
  trial putts, the gates, the stream, off the felt, a real wall, furniture,
  picked up, the scorecard), the made-up room, seven phone sizes with axe,
  the engine, IWER as a phone and as a headset.
  - **The tutorial "A hole of mini golf"** (`site/tutorials/golf.md`,
    page `golf.html`, after the door to the sea): one hole with a block
    across its middle to bank round, its felt a shape with the cup cut out,
    the cup seen only through its hole, its own light and shadow; a ball the
    page rolls itself (slowed, off the boxes by the nearest point, into the
    cup under 1.3 m/s); putted by pulling back from the ball
    (`session.lineOfSight`, `session.seenAt`, `takeEvent`) and by buttons
    that do the same. In the starter. Three site tests (the made-up room:
    a pull that comes back off the block, a hole in one banked off the
    rail, the buttons; the engine; IWER).
  Neither tried on a phone or a headset (`documentation/PHONE-CHECKS.md`,
  check 40).

- **Icewell, fishing through the ice** (2026-12-20, phase 16 round 1;
  the user's choices: an ice-fishing hole, "Swipe, strike, reel", a catch
  log, and the name; `icewell.html`, `quar-icewell.js` (the drawing and
  sounds, 117 KB, 32 KB gzipped), `quar-icewell-game.js` (the rules, no
  Three.js, 39 KB, 12 KB gzipped)). A sheet of ice laid on the floor where
  an outline lands, a hole 38 cm across cut through it 27 cm thick, and a
  lake 3.6 m deep under it, drawn only through the hole by the stencil
  buffer as the door to the sea is: its bed, stones and weeds, light coming
  down the hole, and fish going by. Let the jig down with a swipe, a tap or
  **Drop the line**, to one of three depths; lift it to make it hop; a fish
  comes to look, nibbles, and bites, and the float goes right under for
  under a second: tap to strike. Then wind the reel round with a finger
  (either way round), or hold **Hold to reel** or R, while a meter shows
  how hard the line pulls; held too hard for too long, it snaps, and a fish
  left slack shakes the hook. Twelve kinds of the game's own (Glintling to
  Lakewarden), each with its depths, its size and weight, how it fights
  (darting, steady, circling, running, diving, heavy) and how rare it is.
  A fish landed is lifted out onto the ice beside the hole, flapping,
  with a card that says its length and weight; the catch log keeps the
  longest and heaviest of each kind on the device (`quar-icewell-log`).
  Sounds made in the page as they play (the wind over the ice and the ice
  settling far off, the jig going in, the float pulled under, the strike,
  the reel's and the drag's clicks, the line snapping, the splash and the
  fish flopping on the ice, chimes for a kind new to the log), from the
  first tap, a switch under **More**. On a headset the trigger cuts the
  hole, drops, lifts and strikes, the grip or the right thumbstick turned
  round reels in, and the panel has the rest. Five site tests: the
  made-up room (cut, dropped by a click, a swipe and the button, a
  copperside struck in its bite, the reel wound with the mouse, landed and
  logged, the log, let go, a lakewarden snapping the line, the log kept
  after a reload), seven phone sizes in three states with axe, the engine,
  IWER as a phone and as a headset. Not tried on a phone or a headset
  (`documentation/PHONE-CHECKS.md`, check 39).

- **The headset's own room** (2026-12-19, phase 15 round 3; the user's
  choices: real things hide what is placed, room setup and what was found,
  kept between visits, and the hoop's balls off real furniture). On IWER's
  Meta Quest 3 only: nothing of it tried on a real headset.
  - The session asks every browser's AR for `mesh-detection`, and gives a
    Quest's furniture as boxes with labels and its room's own mesh
    (`session.meshes()`, `ARMesh`, `ARBox`; `can.meshes`).
  - `RoomOccluder` (`quar-room-occluder` in A-Frame, `<RoomOccluder />` in
    React) draws the room's mesh, else its furniture's boxes and its
    surfaces, into the depth only, first, each corner 4 cm further from the
    eye (`push`): a real wall, table or couch hides what stands behind it.
    On every demo on the session but the door to the sea and the painting
    (`prepareSession`'s `room`), the A-Frame scenes and the React demos.
    Nothing on a phone. In the site tests a box 40 cm across behind the
    office's wall is drawn not at all with it and whole without it, by the
    room's mesh and by the planes alone.
  - A headset with no room set up: `roomEmpty` (nothing reported 4 s in,
    `ROOM_EMPTY_AFTER_MS`), the coaching topic `room` ("This headset has no
    room set up: set it up, and its floor, tables and walls are known."),
    and `setUpRoom()` (a Quest's `initiateRoomCapture`, `can.roomSetup`).
    Every demo on the session shows "Set up the room" then
    (`wireRoomSetup` in `quar-demo.js`), on the panel in the view.
  - Hit testing outlines what the headset knows: each surface named where
    it lies (Wall, Floor, Table, Window, Door, Picture), each piece of
    furniture as a box with its name over it, and "Room" on the readout
    ("10 surfaces, 3 things, a mesh" in the emulated office), with the
    furniture and the mesh under More.
  - Kept between visits (`can.keep`: a Quest's persistent anchors, eight a
    site): `session.keep(object, name, data)`, `keptThings()`,
    `bringBack(object, name)`, `setKeptData`, `forget(name)`, the records in
    `localStorage` under the page's path (`keepAs`). Kept again where it is
    held again; at the limit, anchors no page wrote down are let go first.
    The hoop (its size), the car (its paint, lights and size) and each
    sticky note (its size; six at most) come back where they were left on
    the next visit, hidden until the headset finds them; Move, or taking a
    note down, forgets them.
  - The hoop's balls bounce off the room's furniture boxes (the table, a
    couch, shelves), and "More" names what they bounced off.

- **A car at its full size** (2026-12-19; `car-demo.html`, `quar-car.js`).
  A four-door grand saloon of the demo's own design (no maker's, no badge,
  no name), 5.19 m long, 1.94 m wide and 1.44 m high, parked on the floor
  at its real size where an outline of its footprint lands, its near end
  there and the car beyond it, turned 35 degrees from facing the phone so
  that its front and its near side are seen together. A tap on a door,
  the bonnet or the boot opens it on its hinges (a spring, 1.1 s), and a
  second closes it; so do six buttons laid out as the car is seen from
  above. Seven paints, the lights (lamps lit, and their light on the floor
  ahead and behind, added to the camera's picture without darkening it),
  and a full cabin: quilted leather seats, wood, a wheel, screens. Shrunk
  with a pinch or **Smaller** where there is no room for it (down to a
  twentieth), turned, dragged, and **Real size** puts it back; parked
  again after **Move** at the size chosen. Made in the page from simple
  shapes, nothing downloaded: 185,316 triangles in 90 meshes, none over
  16,384 vertices (the heart's rule, for the AMD chip), built in 0.2 to
  0.4 s in Node on a laptop; `quar-car.js` is 99 KB, 28 KB gzipped. On a
  headset a trigger on a door opens it (the page takes the press before
  the fingers' helper, which takes the rest of the car to drag it), and
  the panel has the buttons. Five site tests: the made-up room (placed,
  clicks on two doors and the bonnet, the boot's button, a drag from the
  nose opening nothing, paint, lights, a turn, shrunk, Move and Real
  size), seven phone sizes, the engine, IWER as a phone and as a headset.
  The processor draws it at about three frames a second at one pixel per
  pixel in headless Chromium. Not tried on a phone or a headset
  (`documentation/PHONE-CHECKS.md`, check 36).
- **Skidway: a figure of eight with a bridge, and a ghost of your best
  lap** (2026-12-19; `kart-demo.html`, `quar-kart.js`,
  `quar-kart-race.js`). A second track, about 1.7 by 1.1 m and 3.7 m
  round, crosses itself on a bridge 7.5 cm high (`TRACKS.eight`): the
  road climbs and comes down on cosine ramps, a kart climbing slows and
  one coming down speeds up, and karts, pads, gems and oil more than 3 cm
  apart in height never meet, so one going under the deck and one going
  over it pass. Its races are four laps. The track is chosen before it is
  placed, with two buttons above **Place the track**, each showing its own
  outline on the floor; the choice is kept on the device. Every lap you
  finish in a race is noted twenty times a second, and your best on each
  track becomes a ghost, a see-through kart that drives it again from the
  start of each of your laps in the next races and that nothing touches;
  it is kept on the device (`quar-kart-ghost`) and forgotten from
  **More**. The best lap and race are kept for each track; one kept
  before there were two is the circuit's. The circuit is as it was, to
  the last digit (its samples and two whole races compared in Node). A
  sixth site test: the eight chosen and placed, its size, karts over and
  under the bridge, a race of four laps, the ghost kept, shown and
  forgotten, the bests apart; the seven phone sizes now check the two
  tracks' buttons and Place as well. Not tried on a phone or a headset
  (`documentation/PHONE-CHECKS.md`, check 34).
- **Skidway, a kart race on your floor** (2026-12-19; `kart-demo.html`,
  `quar-kart.js`, `quar-kart-race.js`). A toy race track about 2.2 by
  1.4 m put down on the floor as the railway is, and four closed toy karts
  with no one to be seen inside, a game of its own design. You drive yours
  like a radio-controlled car, with two sticks on the screen (the left to
  go, brake and back; the right to steer as far as it is pushed), the
  keyboard at a desk, or a Quest's thumbsticks. Free driving first, then a
  race against three rivals over three laps: lights, boost pads, gems that
  give a turbo, a shield or oil, a drift whose sparks turn amber then
  violet and end in a boost, bumps, the place and the lap on the readout,
  a card at the end, and the best lap kept on the device. The race is a
  module of its own with no Three.js (Node runs a whole race); the karts,
  the track and the sounds are made in code. Five site tests: the made-up
  room (the keys and sticks, a race of three laps), seven phone sizes, the
  engine, IWER as a phone and as a headset. Not tried on a phone or a
  headset (`documentation/PHONE-CHECKS.md`, check 34).
- **Every demo that places things, on a headset** (2026-12-19, phase 15
  round 2). Each was run on IWER's emulated Meta Quest 3, and what a
  trigger alone could not do was put right.
  - **A trigger held on a thing drags it** (`Gestures`): where the
    controller's ray lands, its base kept where it was from where the ray
    first met the plane it stands on, until the trigger is let go. The
    ray takes it within a degree and a half of its box at its distance
    (`GRAB_MARGIN_DEG`), but not from inside the box: a controller held
    within a thing (a person standing in a virtual armchair beside them)
    points past it. The model, the splat and the room planner have it.
  - **A press goes to what its ray meets nearest** (`ARSession`): the
    takers of presses (`takePresses`: the panel, `Gestures`) are offered
    a press by how far along its ray each meets it, then the rest, the
    latest given first. Before, the latest given came first, and a press
    on the panel with a placed thing behind it could go to the thing.
  - **Coaching on a headset** (`can.worldSpace`): no advice to slow down
    (a head turns as fast as it likes, and the headset keeps up), and
    `detail`, `slowly`, `lookBack` and `surfaces` say what to look at or
    point a controller at (`HEADSET_COACHING_WORDS`). The demos' own hints
    are put in a headset's words too (`forHeadset` in `quar-demo.js`):
    "Point a controller at a wall.", "Hold a trigger on it to move it.
    Turn it and size it with the buttons.", "Pull a trigger to shoot along
    the controller."
  - **The toy ship's waves start where a controller points at the
    water** (`rippleWhereSeen(camera, ray)`), and **the room planner's
    trigger on a placed piece chooses it** (`chooseAlong`), putting down
    the piece chosen only where it meets none. A piece put down with the
    trigger is chosen, as one put down with Place is, so the controller
    can move it at once.
  - **Site tests** (the describe block "every demo on a headset", and one
    each for the model, the splat and the room planner): the AR cube put
    ahead from the panel and with the trigger; a picture hung on a wall
    with the trigger and taken down from the panel; the rocket's pad on
    the floor and its launch from the panel; the ship's tank on the table,
    waves where the controller points (within 5 mm) and from the panel;
    the railway on the table, stopped, started and whistled from the
    panel; the door stood on the floor, opened from the panel and walked
    through into the sea and out; the heart on the table, slowed, cut open
    and compared from the panel; the armchair and a splat dragged along
    the floor with the trigger held (within 3 cm of where the ray puts
    them), made larger and turned from the panel; a planner piece chosen
    with the trigger and dragged. Each held within 1 mm while the headset
    walks, gone when the AR view ends, the panel saying nothing of a
    phone. Not on any real headset (`documentation/headset.md`, step 8).

- **The page's controls in a headset's view** (2026-12-19, phase 15
  round 1). A headset's browser shows nothing of the page over its AR view,
  so until now only a demo's main action could be done there, with the
  trigger. `XRPanel` reads the controls a page marks (buttons, switches,
  radios and selects, sliders, readings and words) every 150 ms, draws them
  on a panel in the view, and hands each press back to the page's own
  control: a click when the trigger is let go over the same button, `input`
  as a slider is dragged and `change` when it is let go. A press on the
  panel is never `onSelect`. The panel stands 55 cm ahead of the eyes and a
  little below them, comes round after them once they have turned 40
  degrees away, and can be pinned in the room and folded. While the
  controller points at it, `hitTest()` keeps where it last aimed in the
  room, so the panel's Place places there, and the controller's ray stops
  on it. A-Frame has `quar-panel` and React `<Panel>`. Every demo on the
  session has one with its hint, readings and buttons, and the lungs' and
  heart's story and the model's and splat's turn and size buttons; so do
  the skill's two starter pages. The session gains `pointers()`,
  `takePresses()`, `metAlong()`, a number on each pointer (`id`) and
  `can.worldSpace`. Tried only on IWER's emulated Meta Quest 3: the site
  tests press hit testing's, the A-Frame scene's, Glasswell's and the
  lungs' controls on it, drag the lungs' story slider, pin, follow and
  fold it. Not on any real headset (`documentation/headset.md`, step 6).

- **Glasswell, a game of falling blocks on your table, and a tutorial for
  one** (2026-12-18, phase 14; the user named it). Written in React with
  React Three Fiber on `quar-engine/react` and built by Vite. Neither has
  been tried on a phone.
  - **The game** (`docs/glasswell.html`; `site/react/glasswell.tsx`, its
    rules in `glasswell-game.ts`, its sounds in `glasswell-sounds.ts`). A
    glass well, 4 cells by 4 and 8 tall, stands where its outline lands on
    a table top or the floor, one side towards the phone. It is at its real
    size where the session knows sizes: cells of 5 cm, so 20 cm square and
    40 cm tall. Before that it is sized as it would look from 75 cm.
    - Nine pieces of its own, of three and four cubes, come in above the
      rim and fall a layer at a time. They fall a sixth faster every four
      layers cleared (1.1 s a layer at first, never under 0.14).
    - A layer filled across is cleared, with a flash and a chime that rises
      with the layers cleared at once.
    - A ghost shows where the piece will land. The readout gives the score,
      the layers cleared and the next piece. The best score is kept on the
      device.
  - **Controls that go by the view.**
    - A drag slides the piece along the well's side nearest the drag as
      seen. From the far side of the table, a drag to the right slides it
      along the well's -x.
    - A tap, or two fingers twisted, turns it about up.
    - Buttons move it, turn it, tip it away and to the right as seen, pause
      the game and drop the piece.
    - A quick swipe down drops it.
    - With a mouse in the made-up room, only a drag that starts on the well
      moves the piece; elsewhere a drag still turns the view.
    - A headset's trigger puts the well down, then drops each piece.
  - **It waits** while the page is out of sight, and goes on only when
    asked. It also waits while the tracking has lost the well, and goes on
    by itself once the well is back.
  - **Sounds made in code** (Web Audio), from the first tap, with a switch
    under "More": glass tapped, a clink as a piece settles, a rush for a
    drop, chimes for a cleared layer, a phrase for a new pace and for the
    end.
  - **What React costs**, gzipped as the site sends it: React, React DOM
    and React Three Fiber 121 KB (393 KB unzipped), QUAR's React layer
    2 KB, and the game itself 12 KB. Every demo also loads Three.js
    (186 KB) and QUAR's session (117 KB), and the engine (315 KB) where it
    does the tracking.
- **The tutorial "A game on your table"** (`site/tutorials/game.md`,
  twenty-first in the order, after the React tutorial). It is a Vite
  project, `site/tutorials/projects/table-game/`: a well 3 cells by 3,
  with cells of 6 cm and six layers, and four flat pieces of one to three
  cubes. It covers:
  - the grid on a surface;
  - the rules apart from the drawing;
  - a loop on the frame's own time (`useARFrame`'s delta, counted up to
    half a second);
  - waiting while out of sight or while the tracking has lost the well;
  - controls that go by the view (`sidesAsSeen`): a drag, a tap to turn,
    a swipe down to drop;
  - sound made in code.

  Its project comes in a zip of its own ("Download the game's project",
  `quar-table-game.zip`), laid out as the React project's is, with QUAR's
  package as a folder in it.
- **Tests** (`tests/site`).
  - Glasswell in the made-up room:
    - put down on the table at its real size, facing the phone;
    - pieces falling, and a layer filled and cleared;
    - a drag, a tap, a twist and a swipe made as a touch screen's pointer
      events, and the tip buttons;
    - from the far side of the table, a drag going the other way in the
      well's axes;
    - the mouse moving the piece only from the well;
    - waiting when asked, out of sight and while the tracking is lost;
    - a game played out and begun again;
    - its buttons at seven phone sizes.
  - Glasswell on the engine, on IWER as a phone over the office's table,
    and on IWER as a headset.
  - The tutorial's page in the made-up room, on the engine and on IWER.
  - The tutorial's zip, type-checked and built by Vite as a reader would,
    then run.

- **The skill for AI assistants beyond Claude Code** (2026-12-18, phase 13
  round 2; the user's choices: Codex installs the plugin from this
  repository, and nothing is sent to OpenAI's directory). None of it has
  been tried in the Claude app, Codex or ChatGPT.
  - **get-quar.mjs through git.** Where `api.github.com` or
    `raw.githubusercontent.com` cannot be reached (the Claude app's sandbox
    lets through `github.com` but neither of those), the script fetches
    the same files from `github.com` alone, by a partial clone of the one
    commit (`--depth 1 --filter=blob:none`) with a sparse checkout of only
    the paths it copies, in a temporary folder it then removes. `--via
    git` goes that way from the start. Where neither way works it says
    both reasons and writes nothing. Against GitHub from this Mac it took
    2.7 s for `--page model`, the files byte for byte the checkout's. The
    plugin's manifest names `github.com` among the hosts it reaches.
  - **Where nothing can be fetched** (no network, no Node), SKILL.md now
    says to write the page all the same and point the person to the
    tutorials' starter download, which holds `quar/` and `vendor/` as the
    page expects them. It says what `${CLAUDE_SKILL_DIR}` means where no
    one fills it in, and gains the Agent Skills standard's `compatibility`
    line.
  - **Codex**: `plugins/quar/.codex-plugin/plugin.json` (the crate's
    version, the same description, `skills`, and an `interface` with the
    site's violet, three suggested prompts and the icon, copied to
    `plugins/quar/assets/icon.png`) and a marketplace,
    `.agents/plugins/marketplace.json`. Written to OpenAI's documentation
    of 2026-12-18 and checked against it by `tests/skill`; Codex itself was
    not run here.
  - **A zip of the skill** for the Claude app and ChatGPT, which take a
    skill with its folder at the zip's root: `ar-pages.zip`, put together
    in the browser from the plugin's own files (a sixth download of
    `quar-starter.js`), with QUAR's licence and a SOURCE file.
  - **Two tutorials**, last in the order: "Build AR pages with Claude"
    (Claude Code: the plugin, a request, the page tried in the made-up
    room and put online; the Claude app: the zip uploaded, and what comes
    back on which plan) and "Build AR pages with Codex and ChatGPT" (Codex
    from this repository and its network switch; ChatGPT as far as
    OpenAI's pages say; `llms.txt` for any other assistant). Their finished
    page is the skill's own Three.js starter, served on the site and shown
    whole. The tutorials' Markdown gains `text` blocks, for what is typed
    to an assistant.
  - **The starter pages** wrap their stage and start screen in a `<main>`,
    as the tutorials' pages do (axe's best practice: every part of a page
    in a landmark).

- **React, and QUAR as an npm package** (2026-12-18, phase 13 round 1;
  the user's choices: sticky notes on walls as the first React demo and the
  tutorial, a room planner as a second demo, the package named
  `quar-engine`, and the tutorial's readers given the package both ways).
  - **The package.** The SDK is now `quar-engine` (it was `@quar/sdk`,
    never published; the name is free on npm, which was checked), and
    packed (`npm pack` in `sdk/`, which runs `prepack`: the build, then
    `package-engine.mjs`, which copies the engine from `docs/pkg` and the
    licence) it carries the engine as well: `quar-engine` (the session and
    the wrappers, as before), `quar-engine/react`, `quar-engine/load`
    (`loadEngine()` loads the engine packed beside it, `engineWorker()`
    makes the worker the tracker runs in, both by `new URL(...,
    import.meta.url)`, which bundlers follow), `quar-engine/worker` (that
    worker's script) and `quar-engine/engine`. The session's
    `engineWorker` option may now be a function that makes the worker, as a
    bundler wants to see it made. React, React Three Fiber and Three.js are
    the page's (peer dependencies, the first two optional). It is not on
    npm yet: publishing it is the user's to do.
  - **The React layer** (`sdk/src/react/`, `quar-engine/react`): the
    session runs inside React Three Fiber's `<Canvas>`, from its frame loop
    (on the browser's AR, from the frames it hands Three.js), made from the
    canvas's own renderer, scene and camera. `createAR(options)` makes a
    store for one session (`start()` from a tap, `end()`, `ready()`,
    `onFrame`, `aim`, `parts`, `stage`); `<AR>` runs it (`render={false}`
    for a page that draws the scene itself); `<Held>` keeps what is placed
    where it was put, on an anchor, held again when its place changes;
    `<Reticle>` follows where the person aims (`on`: level, upright, any;
    `accept`, `onHit`); `<Surfaces>` and `<Pointer>`; `useAR`,
    `useARFrame`, `useARStore` and `useCoaching`. In each frame the camera
    and what is held are put where they are first, then `useARFrame`
    callbacks, then React Three Fiber's own `useFrame`, then the draw.
    `sdk/README.md` has an example, compiled in the type check
    (`src/contract/readme-react.tsx`), and unit tests hold the store.
  - **Sticky notes on walls** (`sticky-notes.html`, from
    `site/react/sticky-notes.tsx`): a note written in a form (five colours,
    up to 140 characters), stuck on a wall found where the square lands,
    plumb and facing out of it, at its real size where sizes are known;
    listed beside the view, to write again, take down, stick back or throw
    away. **A tap on a note chooses it** (the user's question, "are we able
    to select placed elements?", and their answer, "Yes, tap to choose"): it
    lifts off the wall and the list opens on its row. The words are kept
    on the device (`localStorage`), where the notes hung is not (a new
    session is a new world): they come back in the list. A headset's trigger sticks the note waiting where a controller
    points.
  - **A room planner** (`room-planner.html`, from
    `site/react/room-planner.tsx`): ten pieces of furniture at their real
    size on the floor, facing the phone: eight of Poly Haven's models (CC0:
    a buttoned leather sofa by Kirill Sannikov, a mid-century lounge chair
    by Kuutti Siitonen, an armchair by Vibrant Nordic, a coffee table by
    Amin, a side table and display shelves by James Ray Cock, a sideboard by
    Patrik Pangerl, a potted plant by Rico Cilliers) and a floor lamp and a
    rug drawn in the page. The models (about 13 MB) are all loaded before
    Start can be pressed, the start screen counting them in, so that none
    waits once the camera runs. Lit by a soft room, each casting its shadow
    on the real floor; moved with a finger and turned with two (`Gestures`)
    or with buttons; **a tap chooses a piece** (the one just put down is
    chosen too). A plan from above, drawn by React in SVG, shows the pieces,
    where the phone is and how far apart they stand, and pieces that
    overlap. On the engine nothing goes down until the floor is found and
    sizes are known (by the phone held 1.4 m above it, or the metres
    measured). `npm run vendor:furniture` (`sdk/vendor-furniture.mjs`)
    fetches the models from Poly Haven, checks every file by its SHA-256
    (`vendor-furniture.json`), packs each into one GLB as `vendor:model`
    packs the armchair, and checks the GLB; `tests/site/furniture/
    make-icons.mjs` draws the catalogue's pictures
    (`docs/assets/room-planner-pieces.png`) with the planner's own code.
  - **A tutorial, "Sticky notes in React"** (`react.html`, after A-Frame),
    whose finished page is a Vite project (`site/tutorials/projects/
    sticky-notes/`: `index.html`, `src/`, `package.json`, `vite.config.js`,
    `tsconfig.json`), not one HTML file. It comes in a fifth zip ("Download
    the React project", `quar-sticky-notes.zip`, about 0.6 MB): the project
    and the package as a folder (`quar-engine/`), which its `package.json`
    installs from there (`file:./quar-engine`); React, React Three Fiber,
    Three.js, TypeScript and Vite come from npm. Its README says how to run
    it (`npm install`, `npm run dev`, `?tracking=preview`), how to try it on
    a phone, and how to switch to `npm install quar-engine` once the package
    is on npm. The tutorial's code is cut from the project's files (the
    builder now reads `.ts` and `.tsx`, and JSX's `{/* [part] */}`
    markers). On the site the project's page is built by Vite with Three.js
    and the session left to the page's import map
    (`docs/assets/quar-tutorial-sticky-notes.js`), and the package's own
    files are copied to `docs/assets/quar-engine/` for the zip
    (`sdk/site-package.mjs`).
  - The React demos and the tutorial's page are built by Vite from their
    sources (`sdk/build-react-demos.mjs`, in `npm run build:site`); CI
    checks the built files as it checks the bundles. `npm run typecheck`
    type-checks the demos and the tutorial's project too (`site/react/
    tsconfig.json`).
  - The Claude Code skill gains `references/react.md` (getting the package,
    Vite's settings, a page), its code cut from the tutorial's project and
    the README's compiled example.
  - Tests: the two demos in the made-up room, on the engine, on IWER as a
    phone and as a headset; the tutorial's page in the made-up room
    (written, stuck plumb on the wall ahead, chosen with a tap, written
    again, taken down, the words kept after a reload), on the engine
    (in a worker) and on IWER; and the zip downloaded, its package checked
    against the site's files byte for byte, then type-checked and built
    with Vite as a reader would, and the built page run in the made-up room
    and on the engine with the tracker in the worker Vite bundled. None of
    it has been tried on a phone.

- **Two tutorials, "Fast on a slow phone" and "Testing without a phone"**
  (2026-12-18, phase 12 round 6; the user's choices: a meadow, and a test
  file in the starter). "Fast on a slow phone" (`fast.html`, its finished
  page `meadow.html`) puts a meadow on the floor: 3,000 blades of grass and
  400 flowers in three `InstancedMesh`es, so three draws, swaying in the
  vertex shader (`onBeforeCompile`), lit by one hemisphere light, drawn
  without smoothed edges at no more than 1.5 pixels to each of the page's.
  It measures how long frames take (the middle of the last sixty) and shows
  it, with the camera's frames the engine tracks a second; once, from 0.6
  to 3.6 s after placing, it draws lighter (1,000 blades and 150 flowers,
  by `count`, at one pixel to each of the page's) where the middle frame
  took over 45 ms, and remembers that on the device; a button switches,
  and the choice is kept. "Testing without a phone" (`testing.html`) tests
  the floors tutorial's page with Playwright three ways: in the made-up
  room, on Meta's IWER playing a phone in its office, and on QUAR's engine
  with Chromium's fake camera. The starter now holds those tests
  (`tests/`: a `package.json` naming `@playwright/test` 1.60.0, `iwer`
  2.9.2 and `@iwer/sem` 2.9.2, `playwright.config.mjs`, `serve.mjs` and
  `floors-and-tables.spec.mjs`; `npm install`, then `npx playwright
  test`), and the site tests unpack the starter and run them as a reader
  would. The build cuts code from `site/tutorials/pages/tests/` as it does
  from a finished page, and puts those files in the starter and nowhere on
  the site; a tutorial may show another's finished page, which its zip
  then holds once. Neither page has been tried on a phone.
- **A demo, "A hoop on your wall"** (`hoop-demo.html` +
  `docs/assets/quar-hoop.js`, 2026-12-18, phase 12 round 5), written in
  A-Frame as far as it goes (the user's wish): a mini basketball hoop hung
  plumb on a wall found (`quar-reticle="on: upright"`, `quar-hold`), at its
  real size where sizes are known (on the engine by the phone held 1.4 m
  above a floor found, or in metres), else sized by how far away it hangs.
  Its board, rim, bracket, net and balls are A-Frame's own shapes in the
  page; three components of the demo's own play the game: `hoop-game`
  throws the balls and bounces them off the rim, the board, the wall, the
  floor (found, or taken to be 1.4 m below) and any table or other wall
  found, and counts a ball that drops through the rim; `hoop-net` pushes
  the net out round a ball and swings it; `hoop-board` paints the score on
  the board. Three.js only where A-Frame has nothing for it: the shadows'
  catchers (`hoop-shadow-catcher`) and the net's points. A swipe up throws
  (faster harder, a little: twice as fast, about 8% further; slanted, to
  that side), a tap or "Throw" straight ahead as hard as it takes to reach
  the rim, a headset's trigger along its controller's ray (the user's
  choice, "Both"). The ball carries the QUAR wordmark and mark from the
  site's own logo files, laid on its panels. Its sounds are made in the
  page as they play (Web Audio, nothing recorded): the throw's whoosh, the
  floor, the board, the wall, the rim's ring, the net, a chime for a
  basket, an arcade jingle for a swish, a small crowd's cheer at three,
  five and ten in a row, and the buzzer of a new game. Not tried on a
  phone. The SDK now exports `takeEvent` and `eventTaken` (from
  `session/gate.ts`): a page that takes a press for itself, as the hoop
  takes a swipe, marks it so, and the desktop preview's controls leave it
  alone as they leave the gestures helper's (in the made-up room a swipe
  had thrown and turned the view at once).
- **A demo, "A picture that comes alive"** (`painting-demo.html` +
  `docs/assets/quar-painting.js`, 2026-12-18, phase 12 round 4). A painting
  of a harbour at dusk, made here (`docs/assets/harbour-painting.jpg`, a
  render of the very scene it opens onto, drawn by
  `tests/site/painting/make-painting.mjs`), found as an image target and
  framed in gilt. Until its size is measured it stays a flat painting;
  then the harbour behind it deepens into a window (everything drawn first
  on its line of sight from where it was painted, then let out to its true
  place over 2.4 s) and comes alive: the water moves, the boats bob, the
  lighthouse's beam sweeps out through the frame into the room, and gulls
  fly out round the person, a metre or so, and back in. The harbour is
  drawn only through the frame's opening, by the stencil buffer; what
  comes out (the gulls, the beam) is cut off at the picture's plane. Not
  seen for 400 ms, it is held where the painting was. "Again" puts it back
  to a painting. Made from simple shapes in the page, nothing downloaded
  but the painting itself (307 KB); its meshes kept under 16,384
  vertices each. Not tried on a phone.
- **A tutorial, "Looking like it's there"** (`tutorials/looking-real.html`,
  2026-12-18, phase 12 round 3). The armchair of "A model of your own" in
  a soft room it reflects (Three.js's `RoomEnvironment` through
  `PMREMGenerator`, now hosted as `docs/assets/vendor/RoomEnvironment.min.js`
  by `npm run vendor:three`, in the starter and fetched by the skill's
  `get-quar.mjs`), tone mapped (`NeutralToneMapping`), its shadow soft
  (`shadow.radius`, `normalBias`, a box round the model) and cast from the
  side so that it shows beside the model, a soft shade under its footprint,
  and the room's own light where the browser measures it (`session.light`:
  a `LightProbe` from its harmonics, the page's light taking its colour,
  strength and direction, kept 30 degrees above the floor, the shadow as
  dark as that light's share of the floor's light; eased in by time).
  Fifth in the tutorials' order, after the gestures; the skill offers it
  (`--page looking-real`). The light estimate has been tried only with a
  made-up one in the emulated phone (IWER has none); not tried on a phone.
- **Gaussian splats: a demo and a tutorial** (`splat-demo.html` +
  `docs/assets/quar-splat.js`, `tutorials/splat.html`, 2026-12-18, phase 12
  round 2). A potted plant as a Gaussian splat stands on the floor at its
  real size, facing the phone, a soft shadow painted under it, and is moved,
  turned and sized as the armchair is (`Gestures`, the turn and size
  buttons, Real size, Move keeping the size chosen). A splat of the
  visitor's own, `.ply` or `.spz`, is read on the device and sent nowhere,
  with "Up is" and "Units" for what its file does not say. Seen on both
  phones by eye (2026-12-18): on the iPhone on the engine ("close to
  perfect"), and on the A51 in Chrome on the browser's AR ("Placed, looks
  good"), once a restart had cleared the phone's stuck AR.
  - **Drawn by World Labs' Spark 2.4.0** (MIT), hosted with the site in
    `docs/assets/vendor/spark/2.4.0/` (`npm run vendor:spark`: checked by
    SHA-256, and refused if it names an address elsewhere) and given the
    site's own Three.js through the import map, with Three.js's `Pass`
    built beside it (`Pass.min.js`). Neither the engine nor the AR session
    draws splats.
  - **The plant was made here**: Poly Haven's "Potted Plant 02" by Rico
    Cilliers (CC0) drawn from 240 places round it in headless Chromium, and
    trained in 43 minutes into 128,411 splats by Brush 0.3.0 (Apache 2.0,
    built from its source) on this Mac's graphics chip; stored as SPZ,
    3.0 MB. The scripts
    are in `tests/site/splat/`. No splat was taken from elsewhere: none
    under CC0 could be found.
  - **Standing a splat up**: a splat's file says nothing of where it
    stands, which way is up or its units. Its box is taken from the middles
    of its splats (the nearly clear ones and the strays left out), it is
    turned upright by a turn chosen for its file, and set on the middle of
    its base. `Gestures` takes that box (`take(object, box)`,
    `measure(box)`, `ThingBox`), since a splat has no meshes to measure.
  - The page is drawn without smoothed edges (`prepareSession({ antialias:
    false })`, new): splats lie many deep, and smoothing made them two to
    five times as slow to draw on a laptop's Intel chip.
  - **The tutorial** ("A splat of your own", the fifth) comes in a fourth
    zip ("Download the splat", `quar-splat.zip`): its page, QUAR's session,
    engine and worker, Spark, the plant and Three.js.
- **The comparison with 8th Wall has a row for splats** (2026-12-18, its
  sources read again that day and every statement still standing): 8th
  Wall's Studio imports `.SPZ` splats exported from Niantic's Scaniverse,
  up to 100 MB, unlit and casting no shadows, by its own guide, which is
  now among the page's sources.
- **A demo: the distance check** (`distance-check.html`, 2026-12-17, phase 12
  round 3). How far off are the phone's distances? The printed sheet's QR
  code (`docs/assets/quar-measuring-sheet.svg`, 14 cm wide, with a line
  10 cm long to check the print by) says, live: what `tools/replay.mjs
  --code-size` does with a recording, done as the phone moves. On the
  phone's AR wherever the demos run on it (the browser's own AR on Android
  with ARCore, QUAR's engine on an iPhone and elsewhere, `?tracking=engine`
  to check the engine on Android); not in the made-up room, which has no
  camera picture.
  - **How**: the code is read in the session's camera picture with the
    engine's QR reader, on both back ends (every frame tracked on the
    engine, ten times a second on the browser's AR, whose picture's way up
    a code that reads tells, `PictureWay`). Each picture in which it reads,
    its tilt measured, is a sighting: where the camera was, and the lines of
    sight through the code's four corners and its middle. From 30 sightings
    whose lines open 5 degrees the corners and the middle are placed where
    their lines meet, as the replay places them (least squares, the lines
    further off than three times the typical angle left out once; the
    replay places them from 10 opening 3 degrees). Two measures follow, each
    the phone's metres for a true metre: the code's width there against its
    printed width, and the camera's distance to it there against the
    distance its size in the picture gives (the median over the sightings,
    with the tenth and ninetieth percentiles). The first does not lean on
    the lens the phone is taken to have; the second does.
  - **What it says**, at the foot of the view: "In the engine's metres, this
    14 cm code is 13.2 cm wide." (or the browser's), and "Distances to it
    read about 6% short. Four sightings of five: 4 to 8% short."; the
    readout gives the code's size in the picture and the verdict, and the
    code's outline is drawn where it was placed. On the engine, until the
    accelerometer has measured distances, the code is placed in the engine's
    own units, which the page says are not metres, and coaching asks for the
    slide in the measuring tape's words ("Slide the phone side to side,
    without turning it, to measure distances."); where motion readings do
    not come, or come too far apart, it says so. Sightings from before a
    change of the world's size (`onRescale`: distances put in metres, or a
    part of the map measured again) are set aside and the check starts
    afresh, which the hint says; the times measured again while checking are
    counted on the card. "Start again" forgets everything seen.
  - **The printed width** is given under More, in millimetres (140 unless
    given, kept on the device as `quar-sheet-code-mm`, apart from the QR
    demos' code size): printers often shrink a page, and a slider in whole
    centimetres would have been 7% a step. The start screen links the sheet
    and says to measure its line, to lay it flat or tape it to a wall, and
    to slide the phone 30 to 60 cm from it without turning it.
  - **More**: what tracks, what sizes go by, what the code says, its size in
    the picture and how far it is by that size, the sightings since sizes
    last changed, how far their lines open, both measures with their spread,
    the accelerometer's metres per unit and the times measured again (on the
    engine), the camera picture's size and how long reading it and looking
    for the code take.
  - **In the SDK** (`sdk/src/session/distanceCheck.ts`, in `quar-sdk.js`):
    `DistanceCheck` (`see(picture, code)`, `measure(width)`, `rescaled()`,
    `forget()`), `seenCode` (a code as the engine's QR reader gives it, its
    distance in widths of the code with `set_qr_size(1)`), `whereLinesMeet`,
    `diagonalsMeet` and the constants (`CHECK_LEAST_SIGHTINGS` 10,
    `CHECK_LEAST_OPENING` 3 degrees, `CHECK_MOST_SIGHTINGS` 1200); 13 unit
    tests (exact sightings, sightings half a pixel out, a corner misread now
    and then, too few or too little opening, a rescale between sightings, a
    corner seen in too few pictures, another code, the latest sightings
    kept, and the reader's codes taken or left out). The session's `details` gain `metresPerUnit`
    (the engine's `metres_per_unit`: metres per unit by the accelerometer so
    far on the part of the map the camera is on, null before any stretch;
    from the worker too).
  - **Measured** (site tests). In the made-up room on the engine, the sheet
    made 4.3 times larger (its code 60 cm wide, the page told so) 2 m ahead,
    the phone swayed 12 cm either way with its accelerometer: the world was
    put in metres 10, 25, 96 and 158 s in (four runs, the last two with
    other work on the machine, the motion readings coming 7 to 12 a
    second), and the code then read 59.5, 59.2, 62.3 and 56.6 cm wide
    (0.992, 0.986, 1.039 and 0.943 of a true metre by its width, and by
    distance within 0.001 of that, four sightings of five within 0.002 of
    each): the engine's metres in that room, as the check sees them, from
    6% short to 4% long. Before,
    in the engine's own units, it read 0.45 units throughout in one run,
    and from 0.45 down to 0.29 in another as the engine's map settled. On
    IWER, with camera access emulated and the code 14 cm wide half a metre
    ahead, the phone slid 4.5 cm either way: 14.0 cm in four runs (0.9995
    or 0.9996 by its width, 0.9989 to 0.9996 by distance), its middle placed
    within 0.2 mm of where it stands. Not tried on a phone, and the page
    says so; phone check 21 says how.

- **Moving, turning and sizing with the fingers** (`Gestures`,
  `sdk/src/session/gestures.ts`, 2026-12-17, phase 12). Asked for the same
  day: "In one of the tutorials please emphasize the scaling of the place
  object with the geasture".
  - `new Gestures(session, options)` and `take(object)` hand one placed
    thing to the fingers. One finger on it drags it along what it stands
    on: the session's hit test under the finger, on the same kind of
    surface (level, or upright for something hung with `on: 'upright'`),
    else a surface found there, else the plane it stood on, continued; it
    keeps where the finger took it, so it does not jump to the finger.
    Something standing slides on along its own plane over places found no
    more than a tenth of their distance above or below it (`SAME_LEVEL`):
    what the engine finds level under a finger lies a little above or below
    the floor it belongs to, and in one run of the site tests a chair
    dragged 0.7 along the floor stepped down a tenth of a unit with it. A
    table top is clearly another level, and it steps up onto it. Two
    fingers anywhere on the view turn it about up (about the wall's normal
    for something hung; clockwise on the screen is clockwise as seen) and,
    pinched, make it smaller or larger about its origin, which should be its
    base. Two fingers turn it only once they have turned 5 degrees, and size
    it only once their distance has changed 4%, so that a pinch does not turn
    it nor a twist size it, and neither jumps as it begins.
  - **Sizes are shares of the thing's real size** (`share`, `caught`,
    `sizeFrom`): real where the session's sizes are (`scaleFrom` 'metres':
    the browser's AR, the made-up room, the engine once it has measured
    distances; 'height': the engine sized by the phone's height), and a
    guess before that on the engine, which `sizeFrom` ('guess') says. A
    pinch passing real size stops there for 7% of the fingers' travel either
    way (`SIZE_CATCH`), enough to feel and to stop at on purpose. It goes no
    smaller than a tenth (`SIZE_LEAST`: smaller, most things are smaller
    than a fingertip at arm's length, and can be neither seen nor taken
    again) and no larger than ten times (`SIZE_MOST`: larger, they are
    larger than a room, and the camera ends up inside them); `least` and
    `most` change both. `setShare(1)` puts it back to its real size. The
    share chosen outlives a change of the world's units (`onRescale`): a
    thing pinched to half its guessed size before the engine knew sizes is
    half its real size afterwards.
  - **With a mouse** (the made-up room): a drag that starts on the thing
    moves it, and one that starts elsewhere still turns the view; Shift and
    a drag on it turns it (a drag across the whole view is a whole turn, and
    nothing as the drag begins); the wheel over it sizes it (a notch of 100
    about a fifth), and a trackpad's pinch (the wheel with Ctrl) anywhere on
    the view. The keyboard has no way of its own: a page gives buttons.
  - **Buttons for what two fingers do** (`sizeBy(ratio)`, `turnBy(degrees)`;
    the user's choice, for WCAG 2.1's 2.5.1 Pointer Gestures, level A, which
    asks that what two fingers do can be done with one pointer and no path).
    `sizeBy` makes it as many times larger about its origin, within the
    limits, and a step that would pass its real size stops there, as a pinch
    does; the next goes on from it. `turnBy` turns it about up (about the
    wall's normal for something hung), anticlockwise as seen for a positive
    angle, and holds it again as it now is: the session keeps a held thing
    turned as it was when it was held. Both end what fingers were doing, and
    the page hears of each press as of the fingers (`kind` 'size' or 'turn').
  - **A tap stays a tap.** A press that moves under 6 px and lifts within
    half a second is still `onSelect` where the back end has one (the
    browser's AR, the made-up room; the engine has none). A press that
    became a drag or a pinch never reaches `onSelect`: the session's selects
    now pass a gate (`sdk/src/session/gate.ts`, `selectGate`) that the
    helper holds while fingers are down and keeps shut 0.4 s after a gesture
    (`GESTURE_QUIET_MS`), so the select the browser's AR sends when the
    finger that dragged lifts is let go; a select waiting behind it after a
    tap is delivered. The made-up room's controls leave alone what the
    helper has taken (`eventTaken`).
  - The page's own controls are left alone (buttons, links, fields and
    anything marked `data-xr-ui`). A thing is let go while fingers have it
    (the session would put it back on its anchor every frame) and held again
    where it is left: a new anchor on the engine, the browser's own on
    WebXR. `onGesture` tells the page when a gesture starts, changes the
    thing and ends, with what it was found on for a move (`along`). The
    stage's `touch-action` is set to none while the helper is attached, and
    Safari's own pinch is kept from zooming the page.
  - Nothing in it imports Three.js. The session gains `stage`,
    `lineOfSight(x, y)` and `seenAt(position)` (`sdk/src/session/sight.ts`),
    on every back end. `sdk/README.md` has an example, compiled in
    `sdk/src/contract/readme.ts`. 29 unit tests (taps against drags, the
    angle and ratio of two fingers, the dead zones, the page's controls left
    alone, the stop at real size and the limits, the share kept through a
    rescale, the select after a drag kept from `onSelect` and the one after
    a tap delivered, a drag ending where the finger lifts, a drag over
    places found a little higher or lower, the buttons' steps with their
    stop at real size and their limits, a turn as seen from above and from
    below and on a wall, a press that ends a pinch under way). The Claude Code
    skill names it (`references/session.md`, compiled in
    `sdk/src/contract/skill.ts`) and offers the tutorial's page
    (`--page gestures`). On the iPhone, in the demo, the pinch, the twist,
    a drag with one finger and the buttons work, by the user's word the
    same evening ("gestures work fine on iPhone"); not tried on Android.
    Otherwise the site tests drive it in the made-up room with the mouse,
    and with pointer events made in the page on the engine and on IWER
    (which shows no page over its AR view and hands the page no touches,
    so those test the helper, not a browser's overlay).

- **A tutorial: move, turn and size with your fingers**
  (`tutorials/gestures.html`, the fourth of sixteen, 2026-12-17), after "A
  model of your own", whose armchair it uses: nothing more is downloaded.
  Centred on sizing with a pinch: the size said as a share of its real size
  (or of a guess, on the engine before it knows sizes, and "by the phone's
  height" where that is what sizes go by), the stop at real size and a
  button back to it, the limits and why, and the share kept when the world
  changes its size; buttons that do what two fingers do, for anyone who
  cannot pinch or twist (WCAG 2.1's 2.5.1): Turn left, Turn right, Smaller
  and Larger in a row under the size, named for screen readers, reached
  from the keyboard, with the size's words a status written only when they
  change; then turning, moving (taken up with Move and placed again, it
  keeps the size chosen), taps that stay taps, the mouse at a desk, a thing
  on a wall, and what the helper tells the page. On the
  engine the page places only on level ground the engine has found (Place
  stays disabled until then, and the hint says so). Its finished page is in
  the starter. Site tests: in the made-up room (a click places it; the
  wheel over it sizes it about its base, stops at its real size and at a
  tenth; Real size; dragged by its base onto the table top without turning
  the view; Shift and a drag turn it by an eighth of a turn for an eighth of
  the view; a press that starts on a button does nothing to it; the
  buttons: from a tenth, ten presses of Larger and the eleventh landing on
  real size, Turn left and Turn right by the keyboard, 15 degrees each,
  axe's checks on them once shown;
  placed again after Move at the share chosen), on the engine (sized by the
  phone's height, pinched to 56%, that share kept when the phone's height
  is changed and the world made 1.3 to 1.4 times larger, dragged along the
  floor at its height, turned 25 degrees by a twist of 30, a press on a
  button left alone, Larger and Turn left, the share kept through Move) and
  on IWER (pinched, dragged along the floor, turned, held within 1 mm while
  the phone walks, Larger and Turn left, the share kept through Move, gone
  when the AR view ends).

- **A demo: your own 3D model** (`model-demo.html` +
  `docs/assets/quar-model.js`, 2026-12-17, phase 12). The armchair of the
  tutorials at its real size on a floor or table top where the ring lands
  (on the engine, only on level ground the engine has found: Place stays
  disabled until then), its front towards the phone, its shadow on the real
  floor, moved, turned and sized with the fingers (`Gestures`); while its
  size is not its real size a badge says how large it is ("56% of its real
  size"), and Real size puts it back.
  - **Turn and size buttons** down the left edge (the user's choice, for
    WCAG 2.1's 2.5.1 Pointer Gestures): Turn left and Turn right, 15 degrees
    a press, and Smaller and Larger, 1.25 times a press, stopping at its real
    size on the way. Round, 46 px, in a named group, each named for screen
    readers, reached from the keyboard; two by two where a phone held
    upright has a screen under 620 px high, so that they stay clear of the
    hint. Shown only while the model stands. Its size is said to a screen
    reader once it settles, after a pinch, the wheel or a press (a visually
    hidden status); the badge is for the eye only.
  - **Placed again after Move, it keeps the size chosen** (the user's
    choice; Real size is the way back), which makes Move and Place the way
    to move it without a drag. Another model, or a new session, starts at
    its real size.
  - **Its fabric**, as a shop's configurator would offer it: Linen (as the
    model was made), Sage, Ochre, Dusty rose, Teal and Oxblood. What is grey
    in its picture (the seat, the back and the arm pads) is dyed in the
    shader, its weave and shading kept; the carved wood, which is coloured,
    is left as it is.
  - **A model of the visitor's own** ("Your model"): a .glb, or a .gltf
    chosen with the files it names, read on the device through object
    addresses and sent nowhere, which the page says. It stands where the
    armchair stood, at the size its file gives in metres, and plays its own
    animations. Its size is said; one over 10 m or under 1 cm across asks
    whether it was made in centimetres, millimetres or inches, and "Made in"
    puts it right (or makes it 10 or 100 times larger). A file that cannot
    be read is said so, and what was shown stays. "Back to the armchair".
  - Site tests: in the made-up room (on the floor at its real size, facing
    the phone, its shadow; three fabrics read off the back cushion; the
    wheel's size on the badge and Real size; a box made in the test read
    through the file picker, its animation playing; the same box made in
    centimetres, 20 m across, put right with Made in; a file that is no
    model; back to the armchair in the fabric chosen; nothing sent anywhere;
    the buttons: from the wheel's size, Larger until it lands on real size
    and on to 125%, each size said, Turn left and Turn right 15 degrees by
    the keyboard, and 80% kept through Move and Place; and the buttons at
    seven phone sizes, on the screen, reached by a press at their middle,
    clear of photo and record, the readout, the hint, the card and the
    footer's buttons, with axe's checks on them once shown), on the engine (nothing to place until level ground is
    found, then at its real size by the phone's height; Larger and Turn
    left; 125% kept through Move and Place) and on IWER (on the floor 1.55 m
    below at its real size, a pinch of pointer events on the stage, held
    within 1 mm while the phone walks, Larger and Turn left pressed, the
    share kept through Move and Place, gone when the AR view ends). Not
    tried on a phone, and the page says so.
  - A demo's source can load Three.js's glTF loader (`gltf: yes`, which
    adds it to the import map).

- **A tutorial: a model of your own** (`tutorials/model.html`, the third of
  fifteen then, 2026-12-17). Asked for the same day: "We need a tutorial on using
  GLB/GLTF model among others".
  - An armchair from a glTF file stands where the ring lands on level
    ground, on its base, facing the phone, at its real size, with its
    shadow on the real floor. The text says what glTF and GLB are (metres,
    +y up, the front towards +z), where models come from (Poly Haven's CC0
    models, Blender's export), how the page loads one (the loader and its
    name in the import map, the model loading as the page opens, how far it
    has come and why it failed said plainly), the box round it and a holder
    whose origin is the middle of its base, placing and holding the holder,
    its real size (metres on the browser's AR and in the made-up room; on
    the engine the phone's height once the floor is found, `phoneHeight`,
    and the holder's scale put back to 1 in `onRescale`, since the session
    makes what it holds as much larger as the world), its own animations
    (an `AnimationMixer` for `gltf.animations`; the armchair has none), a
    light and a shadow, compressed models (Draco, meshoptimizer and KTX2
    need decoders this page does not host) and A-Frame's `gltf-model`.
  - **Three.js's glTF loader is hosted with the site**
    (`docs/assets/vendor/GLTFLoader.min.js`, 47.8 KB, 13.8 KB gzipped):
    `GLTFLoader` from Three.js r187's examples with the two files it
    imports bundled in, `three` left for the page's import map to resolve,
    minified, under Three.js's own licence comment. `npm run vendor:three`
    builds it beside `three.module.min.js`, which comes out the same byte
    for byte. Pages name it `three/addons/loaders/GLTFLoader.js` in their
    import map, as Three.js's manual does.
  - **The armchair**: "Arm Chair 01" by Kirill Sannikov, from Poly Haven,
    CC0 (`docs/assets/models/arm_chair_01-1k-1.glb`, 768,212 bytes; 5,626
    triangles, three pictures 1024 across). Its glTF files as downloaded
    (five, 768,444 bytes in all) are packed into one GLB without being
    decoded again, and the occlusion map in its pictures, which its
    material did not use, is given to it. `npm run vendor:model`
    (`sdk/vendor-model.mjs`, no dependencies) fetches them from Poly Haven,
    checks each one's SHA-256 and makes the same GLB again, checked by its
    own; the note beside it (`arm_chair_01-1k-1.txt`) says where it came
    from and what was changed.
  - The starter holds the loader, the armchair (`model.glb`) and its note
    (`model.txt`); it comes out at about 1.9 MB, where it was 1.2. The
    Claude Code skill: get-quar.mjs puts the loader in `vendor/` with
    Three.js, and `--page model` brings the page with `model.glb` and its
    note (never the note beside a model of the person's own); SKILL.md
    offers the page, and the skill's section on models now starts from it
    rather than fetching the loader by hand.
  - Site tests: in the made-up room (on the table and on the floor, its
    base on the surface within 0.1 mm, its own height, facing the phone,
    held while the eye walks round it; a model of the tests' own with an
    animation of its own plays it, and its loading is said as it comes; a
    model that cannot be had is said so, and nothing can be placed), on
    the engine (at its real size by the phone's height, and again when
    told another height), on the browser's AR (IWER: on the floor 1.55 m
    below at its real size, facing the phone, held within 1 mm while the
    phone walks, gone when the AR view ends), from the unpacked starter,
    and as get-quar.mjs puts it beside a site. Not tried on a phone.

- **The door to the sea** (`portal-demo.html`, 2026-12-17). Asked for the
  same day: "can we make a nice high end portal demo and tutorial ?"; the
  user's choices: under the sea, a door that opens, and stepping inside.
  - A door of the demo's own design: a teal lacquered leaf with a porthole,
    a brass knob and a brushed brass kick plate, in a painted frame with
    casings, plinths and a cornice, on a stone step. On the AR session in
    Three.js, placed as the railway is: on level ground under an outline of
    its footprint (dashed on the engine where the floor is only assumed),
    its front towards the phone, held by the session. Its real size (the
    doorway 90 cm wide and 2.05 m high) where the world is in metres, and
    on the engine once the floor is found, by the phone taken to be held
    1.4 m above it (`phoneHeight`); before then, sized by how far away it
    is put. "More" says which.
  - "Open the door" swings it into the room. Behind it is the sea: sand
    with the sun's light rippling on it, light shafts, fog, rocks, coral,
    kelp, a shoal of sardines, reef fish, a manta ray, marine snow and
    bubbles. **It is drawn only where the doorway is seen**, by the
    stencil buffer: the doorway, drawn after the door, writes 1 into it,
    and the sea is drawn only there, cut off at the door's plane. From
    behind, the door is only a door. The sea's light and drifting motes
    spill through the doorway onto the real floor.
  - **Walking through the doorway** turns it over: the sea all round, and
    the room through the doorway behind; walking back turns it back. The
    doorway's mask is a shallow box in the frame's depth, open on the
    phone's side: a flat one would come nearer than the camera's near
    plane as the phone passed through it, and the sea would blink out.
  - Photos and video, coaching and the advice to slow down. A lighter
    drawing (fewer fish, less snow, fewer bubbles and light shafts) where
    frames come slowly in the first seconds after the door is placed, kept
    on the device; `?detail=full|lite` chooses. Nothing is downloaded for
    it: the door and the sea are made from simple shapes when the page
    opens, their textures drawn then (`docs/assets/quar-portal.js`, 28 KB
    gzipped).
  - Site tests: on the engine in the made-up room (the dashed outline,
    then the door on the floor found at its real size by the phone's
    height, opened, the sea drawn through the doorway and nothing on the
    floor in front of it, read back in the frame it was drawn, taken up),
    on IWER (at its real size on the floor
    1.55 m below, facing the phone; walked through in steps into the sea,
    the room through the doorway when turned round and the sea away from
    it, the door held within 1 mm, back out, gone when the AR view ends;
    and a photo, with camera access emulated, showing the sea through the
    doorway and the camera's picture above the door), and at a desk in the
    made-up room (on the floor at its real size, opened, the sea through
    the doorway and the room's wall above it on the stage and in a photo,
    walked through and back, the photo and record buttons clear of the
    readout and the page's buttons at seven phone sizes). Not tried on a
    phone, and the page says so.

- **A tutorial: a door to the sea** (`tutorials/portal.html`, the sixth of
  fourteen, 2026-12-17). A doorway on the floor with the sea behind it,
  drawn only where the doorway is seen. The text teaches the stencil buffer
  (a renderer made with `stencil: true`, a mask that writes only into it,
  the sea drawn where it is 1), the order things are drawn in
  (`renderOrder`, a group's included), a clipping plane at the doorway, fog
  that the room's things do not take, and stepping through: the three
  things turned over, and the plane moved out of the way rather than taken
  off, so that no shader is made again. Its page is in the starter, and the
  Claude Code skill offers it (`get-quar.mjs --page portal`). Site tests:
  in the made-up room (the sea through the doorway and the room above it,
  walked through, the room through the doorway once turned round, and back
  out), on the engine, and on the browser's AR (IWER: walked through and
  back, held within 1 mm). Not tried on a phone.

- **A tutorial on coaching of your own** (`tutorials/coaching-of-your-own.html`,
  the fifth of thirteen, 2026-12-16). A rug of 120 by 170 cm put on the floor
  at its real size, with coaching's seven topics shown above the view in
  their order: lit while the session wants one (`adviceFor(coachingState(
  session), options)`), filling as its settling time goes by
  (`COACHING_SETTLE_MS`), ringed while `coaching.update()` shows it. The text
  says what coaching goes by, why the order is what it is, how long each
  topic waits, options changed as the page goes on (`coaching.options.surfaces
  = null` once the rug is down), the page's own words (`words`) and hints
  (where to aim, before the motion that measures distances), the rug put back
  to its real size in `onRescale` once the world is in metres (the session
  has already made it as much larger as the world), and the advice to slow
  down (`session.turnRate`; `TurnMeter`, `slowDownAdvice` and `SettledAdvice`
  for a page that drives the engine itself). Its page is in the starter, and
  the Claude Code skill offers it (`get-quar.mjs --page coaching-of-your-own`).
  Site tests: in the made-up room; on the engine, Depth shown once wanted two
  seconds, the rug down at a guessed size while the accelerometer is held
  back, then at its real size once distances are measured; the advice to slow
  down on the engine; and on the browser's AR (IWER). Not tried on a phone.

- **A correction of drift is spread along the walk** (phase 11,
  2026-12-16). When the tracker comes back to what it mapped before a walk
  and takes out the drift gathered on the way, it used to move everything
  mapped since in one piece, by the drift at the walk's end: what was
  mapped early in the walk, with little drift, was put out of place. In
  three of twelve simulated walks round a room, a thing hung on the second
  wall came back into view 52 to 95 px off, and the camera ended up to 21%
  of the wall's distance astray.
  - What is kept: every keyframe, with the frame it began in, where the
    camera was, the part of the map it stood on, and whether the tracker
    came to it from the one before by following the picture
    (`Map::remember_keyframe`, at least the last 900); and for every map
    point and anchor, the frame in which it was last placed.
  - When: the tracker's own part of the map is carried over into an older
    part (`meet_another_part`), and the keyframes since the last one on the
    older part are one unbroken walk, with nothing of the part placed
    before the walk began. A walk broken by the picture lost, a smeared
    frame not matched while off the map, a leap onto the map, or the
    orientation put right as the gyroscope came into use, is moved in one
    piece, as before.
  - How (`src/tracker/pose_graph.rs`, a pose graph of the simplest kind: a
    chain with its two ends known): the last keyframe on the older part
    stays, and the camera of the moment takes the whole correction. The
    turn and the size grow evenly between them, each step between two
    keyframes keeps its course and length as it was followed, and what
    that leaves over is shared out equally between the steps. Each point
    and anchor moves as the frame it was placed in. Shared out by each
    step's length instead, the thing on the second wall came back 0.5 to
    3.3 px off in the six walks the spread changes, where equal shares put
    it 0.3 to 1.9 px off.
  - In the twelve simulated walks round (`tests/placed_ground_truth.rs`,
    rooms 11 to 16, smoothly and with footfalls) the thing on the second
    wall is within 0.1 to 1.9 px of its place when it is looked at again,
    and the camera ends 0.3 to 2.9% of the wall's distance from where it
    truly is. In two of them the thing came back a little further off than
    before (1.5 px against 0.8, and 1.1 against 0.8), where the camera had
    ended 17.5% and 16.2% astray and now ends 1.3% and 2.5%. No other
    session in those rooms came out worse; one in which
    the place had been found again from the picture alone no longer needs
    to (the thing in it 0.2 px off either way). Three new tests hold walks
    round in rooms 13, 14 and 16: the second thing within 3 px, the camera
    within 4%.
  - `frame_report().spread_over` gives the number of keyframes, in the
    frame a correction is spread (`spread_over` on the SDK's `FrameReport`
    too); `tools/replay.mjs` says so, and its table has the column.
  - On the ten recordings over five starts each, the poses are the same to
    the last digit in 47 of the 50 replays. In three a correction is
    spread, over 2 or 3 keyframes (sideways, from two starts; past the
    desk, from one): the poses after it move by at most 0.4% of the scene
    distance and 0.14 degrees, and the slide is the same to a tenth of a
    pixel, rms and worst frame alike.
  - What it costs: the spread itself takes 0.17 to 0.28 ms natively on a
    laptop, once, in the frame of the correction, nearly all of it moving
    1,200 to 1,500 mapped points (four walks round). That frame took 14 to
    19 ms natively and 20 to 24 ms in WebAssembly under Node, about twice a
    usual one, and as long with the part moved in one piece (three runs
    each): the time goes on finding the older part again, not on spreading
    the correction.
  - The engine grew by 8.8 KB (4.2 KB gzipped), to 749.7 KB (309.1 KB
    gzipped). Not tried on a phone: check 13 of
    `documentation/PHONE-CHECKS.md` asks for a walk round a room.

- **Lighter frames for a slow phone, to compare by hand** (2026-12-16). On
  the Galaxy A51 in Chrome, hit testing on QUAR's engine
  (`?tracking=engine`) ran the tracker in its worker for the first time:
  the motion readings came 60 a second, at most 22 ms apart (5 or 6 a
  second with the tracker on the page), and the gyroscope came into use
  there for the first time. But reading each frame took 50.7 ms and the
  engine 79.9 (55 to 58 on the page), so only 5 of the camera's 9 frames a
  second were tracked. At that rate the four markers placed drifted, the
  ring on the floor read "26 cm up", and the measure of metres waited for
  steady tracking. To find which sizes serve that phone, the session takes
  `cameraSize` (the longer side of the picture asked of the camera, 1280 at
  16:9 unless given; smaller is cheaper to read, and softer to look at),
  `details` gives `frameSize` and `videoSize`, and the demos on the session
  take `?video=` (the camera's picture) and `?frames=` (the tracker's
  frames, 640 unless given), only together with `?tracking=engine`; "More"
  says the sizes used ("Picture sizes"). Nothing changes by default. Any
  default that follows from it is to apply only where the engine was asked
  for explicitly, and only on a phone that proves slow (the user's rule):
  not on an iPhone, which runs the engine by default and fast, nor on the
  browser's own AR.
- **A page can say how high the phone is held, and the engine's world is
  sized by the floor it finds** (phase 10, step 6, 2026-12-16). Until the
  accelerometer has measured distances, which takes a few seconds of moving
  the phone side to side, the engine's units are its own: the typical point
  of the scene is taken to be 1.5 of them away. A phone held still, or
  turned on the spot, is never measured. (The floor itself is found only
  once the phone has travelled a little, a step or so, so a phone held
  quite still gets no sizes from the height either.)
  - `phoneHeight` (metres), an option of the SDK's session and a property a
    page can change as it runs. On the engine, once it has found the floor
    in a levelled world, the session makes the world as many times larger
    as puts where the phone started that high above the floor's middle
    (measured along up, as `aboveFloor` reads heights). It does so with the
    tracker's own `set_scale`, between two frames (in the worker, a
    `rescale` message ahead of the frame), and calls `onRescale(factor)`
    with the next frame, as when the world is put in metres; held things
    grow with the world, and keep their size against the scene.
  - Again for another floor (the real one, where a table top was taken for
    it first), for another height, and where the same floor, fitted again,
    has come a tenth from the height (`HEIGHT_DRIFT`). Within 1% nothing is
    done, and a floor that would make the world more than four times larger
    or smaller is not believed (`MOST_RESIZE`). Never once the world is in
    metres: `set_scale` would take it out of them. Each sizing begins the
    stretch of the metres measure being gathered again (those compared
    already are kept, in the new units).
  - `units` stays `'assumed'`. The new `scaleFrom` says what sizes go by:
    `'metres'`, `'height'` or `'scene'`. The browser's AR and the desktop
    preview are in metres and leave the height aside.
  - The hit-testing demo had done the same sum itself, from its "Floor below
    the phone" slider (1.2 m unless set), without touching the engine's
    world. It now hands the slider to the session, and moving it sizes the
    world again. The rocket keeps its own way (the ground under its ring,
    never a table top).
  - In the site tests' made-up room with a table (no motion readings, so
    distances are never measured): told 1.2 m, the session sizes the world
    once the floor is found, and the table reads 73 cm above the floor (75
    in the room). Told 1.8 m as it runs, the world is made 1.487 times
    larger with the next frame, and the floor then lies 1.800 below where
    the phone started. The floor there was fitted 1.6 degrees off level: its
    middle lay 1.21 below along up and 1.29 along its normal, which is why
    the sizing goes along up. In the room without a table the wall 4 m away
    reads 3.5 to 4.5 m with the tracker in a worker and on the page. Not
    tried on a phone. Sizes are as right as the height: a phone held at
    1.4 m taken for 1.2 m makes everything a seventh small.

- **The QUAR skill for Claude Code starts from the tutorials' pages too**
  (2026-12-16, "Now we can update the skill if needed").
  - `get-quar.mjs --page <name>`, as many as wanted, puts a tutorial's
    finished page beside QUAR's files, from the same commit, without the
    lines that only mark its parts for the tutorial's text, and with what
    it needs besides: A-Frame, or `picture.jpg` (the picture the picture
    tutorial looks for and the walls tutorial hangs). It never writes over
    a page or picture already there. Before writing anything, it refuses a
    page that needs files it does not fetch (faces, hands and the sky,
    whose downloads it names instead).
  - `SKILL.md` offers five pages to start from where the starters do not
    fit: a QR code, a picture or a label round a bottle, walls, the
    measuring tape, and photos and video.
  - Tests: the skill's own tests hold every page it offers to a tutorial's
    finished page that needs only what the script fetches. The script's
    tests run it from the checkout and from a stand-in for GitHub, the
    page from the same commit as the files. The site tests run the walls
    page fetched this way in the made-up room.
  - Brought up to date with what happened since: the measure of metres
    checked once against a bank card (about 7% short); the sky seen once,
    at dusk; `TargetAnchor` and `PictureWay` for standing things on codes
    and pictures; `wallAxes` for hanging them plumb; `turnRate`; the
    camera's picture on the engine read only while the page asked for one
    in the last 1.5 s; and `details.scale` and `details.backdrop`.
  - The reference on the engine by itself says that its starter page
    shows the camera's video as the browser plays it, which on an iPhone
    puts the drawing a frame behind its picture, and how `CameraBackdrop`
    draws the two in step, as the engine's own demos do (not yet seen on a
    phone).

- **The engine measures distances again as its map grows** (phase 10,
  step 4, 2026-12-16). Until now the world was put in metres once, and the
  map's scale was left to drift afterwards.
  - Once the world is in metres, the accelerometer's two-second stretches
    go on being compared with the tracker's positions, each noting the
    part of the map the tracker stood on. Where the latest four on the
    part it stands on agree as for the first measure (within 10%, their
    ratio known to 4%), on a ratio at least 5% from 1 (`AGAIN_LEAST`) and
    three times as far from 1 as it could be out (`AGAIN_CLEAR`), that part
    is made larger or smaller about the world's origin, with the camera,
    the surfaces resting on it and what was anchored on it
    (`rescale_own_part`). The rest of the map is left as it was.
  - The plan said the whole world would be rescaled. Only the part the
    camera stands on is: the likeliest cause is a part of the map begun
    after the picture was lost, whose scale the tracker could only guess
    (it takes the scene to be as far off as it had been lately), while the
    parts measured before it are right, and rescaling the whole world would
    put them wrong.
  - The first measure, too, counts only the stretches of the part the
    tracker stands on, and a part carried over into another takes its
    stretches with it, in the other's units.
  - `frame_report().metres_again` is true in the frame in which a part was
    measured again (`metres_applied` gives the factor, as for the first
    measure), and `metres_measured_again()` counts them. The session calls
    `onRescale(factor)` again each time (`details.metresMeasuredAgain`;
    `metresMeasuredAgain` on the SDK's `Tracker6DoF`). "More" in the demos
    says "measured again once" (or so many times), the tutorials'
    measuring tape says "Distances measured again.", and its tutorial
    explains it.
  - `tools/replay.mjs` reports each measure again (`result.measuredAgain`,
    the table's `metres_again`), and `--pkg <dir>` replays with another
    build of the engine.
  - In simulation (`tests/metres_ground_truth.rs`): a phone swayed in front
    of a wall is put in metres at 5.2 s, then turned round to the wall
    behind, half as far, with a hand over the lens for the turn's 1.5 s.
    Mapped after the picture was lost, the part behind came out 1.8 times
    too large; it was measured again 5.3 s after the turn, and a metre
    there then came out as 1.005. Turned back to the first wall, the
    tracker stands on its first part again, whose scale was never touched
    (a metre 1.004 to 1.006), and what was anchored before the turn has
    its place and its size (made larger by the first measure alone).
    Turned round in 4 s with nothing over the lens, the part begun in the
    middle of the turn came out 1.15 times too large and was measured again
    3.4 s after the turn (1.005 afterwards). A phone swayed in front of one
    wall for 12 s is measured once and not again.
  - On the ten recordings (eight from the iPhone, two from the A51) the
    poses are the same to the last digit, and the first measure comes in
    the same frame by the same factor. They are 8 seconds long and the
    first measure comes after about 6, so none holds more than one stretch
    after it: they say nothing of measuring again. Not tried on a phone.

- **A check of the engine's metres against a QR code of known size**
  (phase 10, first part, 2026-12-16). On the iPhone the tutorials'
  measuring tape read a bank card (85.6 mm) as 8 cm, about 7% short: one
  measurement, with nothing to say where the shortfall comes from. These
  are the means to measure it on recordings.
  - A sheet to print, `docs/assets/quar-measuring-sheet.svg` (written by
    `scripts/measuring_sheet.py` when the site is built): the site's
    address as a QR code 14 cm wide, and a line 10 cm long to check that
    the printer kept the size.
  - The record page looks for a QR code in every tenth frame, with the
    engine's own reader, and says when one is in view and how many pixels
    across ("QR code in view", under More, and the hint once a code has
    been seen). Its length is set under More, from 8 to 30 seconds, and
    kept on the device (`quar-record-seconds`).
  - `tools/replay.mjs --code-size <cm>` reads the code in every frame of a
    recording and places its corners and its middle in the engine's world
    by the poses of the replay, the frames before and after the world was
    put in metres apart. It reports two measures of the engine's metres:
    the code's width there against its true width, and the camera's
    distance to it by the engine against the distance its size gives
    (`QUAR_CODE_FRAMES=1`, every frame). A lens taken a little wrong moves
    both distances alike and leaves the width as it is, so neither leans on
    the field of view.
  - In the built package's tests the sheet, as the site serves it, is held
    up 60 cm from a phone swayed side to side in a room in metres: read in
    all 360 frames, about 98 pixels across, it says a true metre comes out
    as 1.007 in the engine's world by its width and by its distance, where
    the true poses say 1.004.
  - The measuring tape reads tenths of a centimetre under a metre ("8.1
    cm"), so that it can be checked against something of known size.
  - What the iPhone recordings show, with nothing of known size in view:
    the accelerometer agrees best with the frames 10 to 20 ms later than
    the gyroscope's delay puts them (a scratch sweep of the engine's own
    comparison, not kept). Allowing for that would raise the measure of
    metres by 0.2 to 1.3%; noise in the tracker's positions could account
    for at most another 0.3 to 1.6%. Neither explains 7%, so nothing in the
    engine was changed for it. (That counted only the jitter of the
    tracker's positions from frame to frame; see "Distances measured with
    the accelerometer are no longer made short by the tracker's own
    errors", 2026-12-17.)

- **Coaching asks to slow down when the phone turns too fast to follow**
  (`tooFast`, the first of its topics). Asked for on 2026-12-16: "I want to
  add a special hint when the phone is moving too fast to all the demos";
  the hint bar in the warning colour, ahead of every other hint, on every
  demo that uses the back camera.
  - `session.turnRate` is how fast the phone has turned over the last fifth
    of a second, in degrees a second (`TurnMeter`,
    `sdk/src/session/turning.ts`: the least rate of that time, so one
    reading alone says nothing). On the engine it comes from the
    gyroscope's rates, whose magnitude is the same in either browser's
    order of the axes (`MotionWatcher.turning()`), and otherwise from the
    turn between poses; on the browser's AR from the turn between its
    poses; never in the made-up room. A turn between poses is measured over
    a tenth of a second at least (`TURN_SPAN_MS`): a phone's AR can hand
    over one pose in two frames running (a camera at 30 frames a second
    under a screen drawn at 60), and measured frame by frame, a swing of
    180 degrees a second read as 7 on the emulated phone.
  - From 90 degrees a second (`TOO_FAST_DEG_PER_S`) coaching says "Slow
    down: the phone is moving too fast to follow." at once, before any
    other advice, and keeps it two seconds. At 70 degrees across a frame
    640 pixels long, such a turn moves the picture 24 pixels from one frame
    to the next at 30 frames a second, and smears it 12 pixels in a
    sixtieth of a second. On ten recordings (eight from the iPhone, two
    from the A51), a hand looking about never kept to more than 50 degrees
    a second for a fifth of a second (one reading alone, 92); the swings of
    the arm that smear the picture in the simulated rooms keep to about
    210.
  - Pages that drive the engine themselves: `slowDownAdvice(rate)`, and
    `SettledAdvice`, the settling in time that `Coaching` does, split out
    of it.
  - On the demos the hint bar turns coral, its small phone shakes and then
    settles, and the view's brackets turn coral while it shows. The demos
    that coach get it from `Coaching` (the QR anchor, the image target and
    the rocket show it even where they hold the rest of their coaching
    back); the hands, the sky, 6DoF tracking, basic tracking, camera and
    gyroscope, feature detection (which now asks for the motion sensors),
    the worker and the recorder from `slowDownCoach` in `quar-demo.js`.
    Not the face demo, the QR detection demo or lighting estimation.
  - Tested: the turn meter, coaching and the motion watcher in unit tests;
    the site tests have the gyroscope say the phone turns at 150 degrees
    a second on the engine (the AR cube) and at 120 in the 6DoF demo, and
    swing the emulated phone at 180 degrees a second on the browser's AR
    (hit testing): asked at once, in coral with the brackets, kept two
    seconds from when it came and until the turn had been over for 0.7 s,
    then let go. In the made-up room it is never asked, however fast the
    view is dragged round. **Not yet seen on a phone.**
- **A watch stays on the wrist while its hand is out of view** (the hands
  module's `whenLost: 'stay'`, and `keptHand(side)`). Asked for on
  2026-12-16 with a video from the hands demo: "When I want to have a look
  at the watch details, the watch disappears. Can we make it stay even if
  the hand is lost?" The user's choice: kept where the wrist was, with its
  hider, until the hand is found again or the picture stops showing the arm
  under the watch.
  - Brought close to the wrist, the phone loses the palm and the fingers
    from view, and the model loses the hand while the arm is still there.
    A lost hand is now kept as it was last placed while the picture shows
    its arm where it was: twelve small patches, 2 to 5 cm behind the wrist
    and across the arm (`ARM_ALONG`, `ARM_ACROSS` in `hands/kept.ts`),
    compared by hue with how the same places looked while the hand was
    followed (looked at every 300 ms then). Every 250 ms the patches in the
    picture are compared; while 60% of at least four look as they did, the
    arm is taken to be there. Two checks running without it, 100 ms apart,
    and the hand is let go. Hue and not lightness, because a phone brought
    close shades the arm and the camera's exposure follows; a sleeve under
    the watch is compared as a sleeve.
  - `attach(object, { whenLost: 'stay' })` leaves the object where it was
    for as long as its hand is kept (`'hide'`, the default, hides it as
    before); `keptHand(side)` gives the kept hand, as it was last placed,
    for a page's own drawing (the hider), and keeps lost hands while it is
    asked for. A kept hand goes when its side is found again, when the
    cameras are switched, when no camera frame has come for half a second,
    at `close()`, and when the session's world is reset or levelled. On the
    back camera the tracker keeps the watch still while the phone moves; on
    the front camera it stays put on the screen. In A-Frame, `quar-hand`
    and `quar-hand-occluder` take `whenLost: stay`.
  - The demo's watch and its hider stay; the hint says "Your hand is out of
    view, so the watch stays where your wrist was."
  - Tested in unit tests (a kept hand, its arm compared, let go when the
    arm goes, when frames stop, on a reset) and in the site tests (the
    drawn hand cut off at the wrist, the arm left in view: the watch stays
    and is let go once the arm is taken away too). **Not yet seen on a
    phone.**

### Removed

- **Engine code that nothing used** (2026-12-23), about 11,500 lines, tests
  included: bundle adjustment (`src/optimization/`), IMU preintegration, the
  Kalman filter, position stabilisation, robust flow filtering, the DLT
  triangulation and the older essential-matrix wrapper, the arena allocator
  and frame pool, the adaptive quality controller, the profiler, the error
  types, forward-backward optical flow, the general descriptor matchers and
  the 8-point way of tracking. None of it was reached by the tracker, the
  detectors, the SDK or the site.
  - No longer exported to JavaScript: `EngineConfig`, `Pose3D` (the class),
    `greet`, `console_log` / `console_warn` / `console_error`,
    `get_performance_now`, `get_grayscale`, `count_features`,
    `detect_features` (`detect_features_advanced` stays),
    `extract_features_with_descriptors`, `match_features`,
    `AdaptiveConfig`, `AdaptiveHandle`, `QualitySettings`, `QualityLevel`,
    `FrameTiming`, `BreakdownReport`, `TimingReport`, and
    `QrDetectorHandle`'s `debug_*` functions and `get_qr_size`.
  - The WebAssembly is 710 KB, 285 KB gzipped (796 and 325 before), under
    the 300 KB aimed for. Eight recordings from a phone replay to the same
    poses, to the last digit.
- **Four folders of the SDK that nothing used** (2026-12-23): `worker/`
  (`WorkerBridge`, `AetherWorker`, the shared frame buffers), `imu/`
  (`IMUManager`, the filters and ring buffers), `performance/`
  (`FrameTimer`, `AdaptiveQuality`, `PerformanceDashboard`) and `debug/`
  (`DebugOverlay`). The session does what the first two did, and does it
  right: the review found the bridge queueing frames without end, the IMU
  manager listening twice when started twice, and the overlay showing zeros.
  A page that drives the engine's tracker by itself asks for the sensors
  with `requestSensorAccess()` and hands their readings over raw, as the
  README shows.

### Changed

- **The car drawn anew, in chrome that reflects your street** (2026-12-23;
  `car-demo.html`). Its body is now one smooth surface from nose to tail,
  its panels cut out of it, with a black glass canopy, a strip of light
  across the nose that ends in QUAR's mark round the headlamps, one line of
  light across the tail, five pairs of blades in each wheel, and a new
  cabin. Six of its seven paints are chrome, tinted, and reflect the place
  it stands in: the camera's own pictures, laid round the car as you look
  about, on the device only; a made-up room fills in where the camera has
  not looked. 5.04 m long, 1.97 m wide and 1.42 m high. Its first design was
  seen on a phone, on a street; this one not yet.
- **The demos share what they have in common** (2026-12-23). Placing, sizes,
  sounds, sticks, records, loading lines, the heart's and the lungs' display,
  the two cities' drawing, and the styles and markup of their controls are
  written once, in `docs/assets/` and `site/parts/`, where up to 36
  pages each had a copy: about 5,400 lines fewer. Nothing changes for a
  visitor but two things: the trees' shadows above, and that ten demos which
  want level ground say "A wall" under "More" when aimed at one, as others
  did (they said "Nothing level yet"). Styles, sounds and what the heart, the lungs and the
  cities draw were compared with the pages as they were published.
- **What is placed no longer jumps when the engine corrects itself**
  (2026-12-23). When the tracker finds its way back onto its map, or takes
  the drift of a walk back out, what stood on an anchor used to step to its
  right place in one frame: 11 to 25 px on two of ten recordings from an
  iPhone. It now glides there over half a second, from rest and to rest. The
  engine tells a correction from the camera's own motion by the picture
  alone, so a phone that moves briskly eases nothing; what is out of view
  goes to its place at once; poses are what they were, to the last digit.
  Held things on the QUAR engine have it by themselves. For pages that drive
  the engine: `anchor_pose(id)` is where the anchor is on its way,
  `set_anchor_easing(seconds)` (0.5; 0 to have it step), and
  `frame_report().eased_px`; in the SDK, `Tracker6DoF.anchorEasing`. On the
  recordings the worst frame goes from 24.7 to 5.0 px and from 11.5 to 3.4,
  and in simulated walks round a room from 10.1 to 2.5. On a phone, by eye:
  the AR cube, the camera covered and uncovered a step aside, used to go back
  to its place in one step, and now glides there smoothly (the user, the same
  day).
- **The replay tool's slide was partly the tool's own** (2026-12-23). A point
  about to leave the picture was found again at its edge, 17 to 28 px from
  where it had gone, and the worst frames it reported were mostly those. Such
  points are let go. `--held` measures things hung on the engine's anchors as
  a page has them, with corrections eased and without, and `--from <frames>`
  begins a replay later: a change is judged over several starts.
- **The site's scripts are read by a linter** (2026-12-23): `npm run lint:site`
  in `sdk/`, in CI, reads every script written in a page, every module of
  `docs/assets` written by hand, and the tests and tools. A name declared twice
  or never brought in is said in seconds; until then only a browser test of
  that very page found it.
- **The videos are made by one script** (2026-12-23), `tests/site/video/make.sh`,
  where fourteen stood side by side.
- **`CLAUDE.md` is short again** (2026-12-23): 12 KB of what binds, where it
  had grown to 628 KB. The long accounts went to `documentation/`
  (`ENGINE.md`, `SESSION.md`, `MODULES.md`, `DEMOS.md`, `SITE.md`,
  `TESTS.md`, `VIDEOS.md`, `LIMITS.md`, `HISTORY.md`), as they stood.
- **The site's bundles are sent minified** (2026-12-23): `quar-sdk.js` is 65
  KB gzipped where it was 150, `quar-hands.js` 21 (51), `quar-face.js` 23
  (37), `quar-sky.js` 13 (28) and `quar-geo.js` 9 (19). Their declarations
  (`.d.ts`), with every comment, stay beside them. What a page says of its
  own size is written by the build from the files themselves
  (`{{size: engine}}` in a source).

- **The light from all round is turned into the session's world**
  (2026-12-18). On the browser's AR, `session.light.harmonics` came as the
  browser gives them, in its light probe's space, while `direction` was
  turned into the session's world: they are now turned the same way
  (`turnHarmonics`: the first band as a vector, the second as a quadratic
  form), held by a unit test.
- **The door to the sea and the model tutorial's armchair grow into their
  real size** (2026-12-18), over 0.8 s, eased and even on a log scale, at
  once where less motion is asked for, rather than jumping to it when the
  world is sized by the phone's height or put in metres. As `Gestures` does
  for what the fingers hold, after the splat on the iPhone ("it was a
  jump"). The door through `Growth` in `quar-demo.js`.
- **A thing the fingers hold grows into its new size** (`Gestures`,
  2026-12-18). Placed at a guessed size on the engine, the splat on the
  iPhone was made its real size in one step once the floor was found ("First
  it was smaller, but later it became bigger, and it was a jump"). Now, when
  the world's units change under it (`onRescale`: sized by the phone's height,
  put in metres, measured again), it grows or shrinks into the size chosen
  over 0.8 s (`GROW_MS`), eased and even on a log scale; at once where less
  motion is asked for, while fingers have it, or with `grow: 0`. A button, a
  pinch or letting go ends it at once. The splat and model demos and the
  gestures and splat tutorials' pages get it through the helper.

- **The advice to slow down follows the frames the engine tracks a second**
  (`sdk/src/session/turning.ts`, `coaching.ts`, 2026-12-18; the user's
  numbers: 90 degrees a second at 30 frames a second, 60 at 20, 45 at 15).
  Too fast is now a turn of 3 degrees between two frames the tracker is
  given (`TOO_FAST_DEG_PER_FRAME`, `tooFastFor(fps)`): at 70 degrees across
  640 pixels that moves the picture 24 pixels from one frame to the next,
  where the optical flow loses half its points from about 18 to 20 (and the
  gyroscope, in use, leads it from 25). Never above 90 degrees a second
  (`TOO_FAST_DEG_PER_S`, still exported, the most), and below 15 frames a
  second still 3 degrees a frame.
  - On the engine the session counts the frames its tracker keeps up with
    (`session.trackingRate`, from a `FrameRate`: frames over the time they
    took, both fading over 1.5 s, so the threshold does not jump; null
    until a second is covered, and a gap of over a second is a pause). The
    browser's AR keeps 90 (its tracking rate is null), and the made-up room
    never advises.
  - Pages without the session: `slowDownAdvice(rate, { framesPerSecond,
    words })` (the words alone, as before, still do) with a `FrameRate` of
    their own; `slowDownCoach(rate, framesPerSecond)` in `quar-demo.js`.
    The engine's own demos count the frames they track (6DoF, basic
    tracking, camera and gyroscope, the worker, the recorder); the hands
    and the sky go by the session's count; feature detection, which tracks
    nothing, keeps 90.
  - What it changes, on the recordings (on this machine only): on the eight
    from the iPhone, tracked at 30 frames a second, nothing (the threshold
    88 to 90, the advice never shown). On the two from the Galaxy A51,
    tracked at about 8.5 frames a second on the page (thresholds 22.5 to
    30), held turns of up to 28 and 19 degrees a second: the advice would
    have shown for a third of the first's 8 seconds, twice, and never in
    the second. At 5 frames a second, as the A51 tracks in a worker, it
    would show for 69% and 35% of them. A floor of about 30 degrees a
    second would keep it from both; the user chose none (2026-12-18): the
    advice shows whenever a turn is more than the tracker can follow.
  - Tests: Jest (the threshold at 30, 20, 15 and 5 frames a second, the
    count and its smoothing, the browser's AR and the made-up room
    unchanged, `slowDownAdvice` with and without a frame rate); in the site
    tests the AR cube demo and the 6DoF demo with a camera giving 8 frames
    a second, asked to slow down at 40 degrees a second, which 30 frames a
    second leave alone. Not tried on a phone.

- **The browser's AR keeps at most eight lines of sight through points
  other than the middle of the view** (`WebXRBackend`, 2026-12-17). Each has
  a hit test source of its own that the browser answers every frame, and a
  finger dragging a thing asks through a new point in nearly every frame.
  One more is set up every 4 frames at most (a point asked for meanwhile is
  answered null, and asked again), the one asked for least lately makes
  room, and one not asked for in 30 frames is let go; the middle of the view
  keeps its own from start to end.

- **A photo on the browser's AR keeps the page's stencil**
  (`sdk/src/session/webxr/WebXRBackend.ts`, 2026-12-17). There a photo is
  the camera's picture with the scene drawn again over it, into a render
  target of the session's own. That target had no stencil buffer, and
  WebGL passes every stencil test where there is none: a page that draws by
  the stencil, as the door to the sea does, would have photographed its sea
  all round the door. The target now has a stencil buffer where the
  renderer's canvas has one (`captureTargetOptions`), and its depth and
  stencil are both cleared before the scene is drawn into it. Unit tests
  of the target's options; the door's photo on IWER with camera access
  emulated. The demos' `prepareSession` takes `stencil` for the renderer
  (Three.js makes its canvas without one unless asked).

- **The engine tutorial draws the camera's picture in step with the scene**
  (`tutorials/engine.html`, and the Claude Code skill's starter engine page,
  2026-12-16). The frame the engine is given is copied to a canvas at the
  camera's size in the same callback (`keepForPicture`) and drawn as the
  scene's background, cropped as the stage covers it, so it reaches the
  screen with the pose found in it. Shown as the `<video>` itself, the
  picture came about a frame ahead of the drawing, which showed as shaking on
  an iPhone held still (the session's fix of the same day, `CameraBackdrop`).
  A new texture is made whenever the picture's size changes: Three.js keeps
  a texture at the size it was first given. Site test: the stage, with the
  video hidden, shows the picture kept (2.7 grey levels apart on average,
  against 8.0 for it upside down). Not tried on a phone.

- **The hands tutorial says what five tries on a phone showed**
  (2026-12-16). It still said the demo had been tried three times, the
  third with the watch growing too large and shaking.

- **What the pages say of the sky: seen on a phone once, at dusk, and
  measured at night** (2026-12-16). A photo from the user, taken with the
  sky demo's shutter at dusk in a park: the sky found through bare trees,
  and the night, the northern lights and the planet drawn only there, the
  trunks, the ground and the buildings in front; thin branches taken for
  sky and clumps of twigs for not-sky (the model sees the picture at 144 by
  256), so the planet had soft dark holes and its ring was smeared. Then
  the model on ten CC0 night panoramas from Poly Haven, each seen as a
  phone held upright sees it, exposed brighter and darker: a blue night sky
  over a lit city square, a modern quarter at dusk or a suburban street
  found well (looking up, 65 to 91% of the view taken for sky, with clean
  edges round buildings and leafy trees); bare trees taken whole for
  not-sky; an overcast city sky lit orange by street lamps hardly found (2
  to 14%), a purple-grey cloudy one only in patches; dark cloud straight
  overhead and a starry sky often missed looking up, though found near the
  horizon. The landing page, its questions, the README, `llms.txt`, the
  comparison with 8th Wall and the skill's limits say so. Nothing in the
  module changed.
- **A hand is placed by its palm as the model marks it** (`PALM_SHAPE`,
  `sdk/src/modules/hands/geometry.ts`). The placing fitted an average
  palm made from where the joints of a hand are; MediaPipe marks the wrist
  about 1.7 cm further along the hand and the knuckles about 1 cm towards
  the fingers, so the palm it sees is 7% smaller and shorter for its width
  (1.37 times as long as wide, against 1.50). The new palm was read off 770
  of the model's looks at 44 poses of the site tests' drawn hands. On those
  looks, hands now come out 2.8% too far typically, against 7.1% (8% at
  the 90th percentile, against 15%; 3 to 4% at poses left out of the
  reading). A real hand photographed beside a card of known size had come
  out 6% too far. The palm's facing comes out 8.2 degrees off typically,
  against 9.2: 2 degrees nearer on hands tilted away, 6 to 7 on hands
  turned aside, and on hands both tilted and turned 7 nearer (their 90th
  percentile 15 degrees, against 26); a degree further on hands facing the
  camera or seen from the back. A right hand turned 50 degrees aside is
  now read turned the other way, as the left one already was (the model's
  own reading decides there, and on those looks it was wrong): over all
  the poses the 90th percentile rose from 26 to 32 degrees by it. A
  stronger hold of the palm to the model's own turn was tried and made
  every measure worse. The model's shape is made the new palm's size
  before it is placed, so the fingers hang from its knuckles at their
  length.
- **The hands demo's watch sits 2 cm behind the wrist** (2.7 cm until now:
  on a phone it sat on a jacket's cuff), and **its case is kept on the arm
  as seen** (`roundTheArm` in `quar-hands-looks.js`). Which way the arm is
  turned about its length is the least certain part of a hand's placing,
  and on a phone the case sat on the edge of the wrist, half off the arm.
  Where the placing has the case more than about 40 degrees round from
  facing the camera (`caseLimit`: where the top of its crystal would be
  seen three quarters of the way from the arm's middle line to its
  outline, as the arm is placed), the watch is turned about the arm, with
  its hider, so that it is seen no further round. Towards the palm's side
  it goes round faster, and from 120 degrees round (`ROUND_UNTIL`) it is
  where the placing has it: behind the arm, as a real watch would be. A
  kept watch keeps its turn. On a video of a hand turning over and back it
  turns the watch 3 to 18 degrees while the hand is on its side; on the two
  photos from the phone the placing had the case 20 degrees round, and it
  does nothing there. It goes by the arm as placed, not by the picture: a
  misplaced arm takes the case with it. **Not yet seen on a phone.**

- **On the engine the camera's picture is drawn in step with the scene**
  (`CameraBackdrop`, `sdk/src/session/engine/backdrop.ts`). Asked for on
  2026-12-16 from an iPhone 13 Pro in Safari: in the 6DoF demo, "it's
  shaking too much when the phone is still", in the other demos too, and
  "the camera feed is not shaking like that"; the Android phone, on the
  browser's own AR, was steadier.
  - The cause, from the recording that came with it (241 frames over 8 s,
    made with 0.5.0). The tracker's poses are steady against the pictures
    they were found in: replayed with `tools/replay.mjs --slide`, objects
    pinned to 246 points shift together by 0.05 px a frame typically (95%
    under 0.19). Held still, the picture turned 0.4 to 0.5 px between
    frames (the hand's tremor). The page heard of each frame a median 7 ms
    after it was taken (2 to 16), and the engine took 6 ms more. The
    picture was the camera's `<video>`, which Safari shows as soon as a
    frame comes, on a layer of its own, while the scene for that frame was
    drawn only at the next drawing after the tracker had been through it.
    What was drawn reached the screen about a frame after its picture, so
    the tremor showed as the drawing shaking against the picture. The
    browser's own AR draws the two together.
  - Now the frame the tracker is given is kept on the graphics chip as it
    is read (`take`). It is shown once its pose is in the world (`show`)
    and drawn on a canvas of its own (`stage-layer backdrop`, just above
    the video, the frame's own size, covering the stage as the video
    does). It is drawn in the same frame as the scene drawn from that pose
    (`draw`, in the back end's `update`), so the two reach the screen
    together. Photos and video take the frame drawn.
  - With the tracker in a worker, the picture waits for the worker's
    answer. After 400 ms without one, the newest frame is shown as it is
    (`BACKDROP_PATIENCE_MS`). Where the tracker falls behind the camera,
    the picture now moves at the tracker's pace rather than the camera's.
  - Where WebGL cannot be had, the video shows as before.
  - The option `backdrop: 'frame' | 'video'`, with `?backdrop=video` in a
    demo's address (`backdropFromAddress`), shows the video as the browser
    plays it, to compare the two on a phone. `details.backdrop` says which
    is shown, and so does "Camera's picture" under "More" in the demos.
  - The demos that drive the engine themselves (6DoF tracking, basic
    tracking, camera and gyroscope) do the same.
  - Tested in headless Chromium: the hit-testing demo in the made-up room,
    four ways (the tracker in a worker reading the camera's frames, in a
    worker given pixels, on the page, and `?backdrop=video`). The frame
    drawn matches the video at a correlation of 0.68 to 0.74 against about
    0 for its mirror image. The SDK's unit tests (`backdrop.test.ts`) cover
    which frame is drawn when, a lost context and a frame that cannot be
    kept. **Not yet seen on a phone.**

### Fixed

- **What a black view on the browser's AR comes from, told under "More"**
  (2026-12-18). On the A51 the splat demo's view on the browser's AR went
  black, then the model demo's and the rocket's, while the engine showed the
  camera; a restart of the phone put it right, as on 2026-12-14, and the
  splat demo then showed the camera. To tell such a stuck phone from a page
  at fault, "More" on the browser's AR now says how many frames a second
  are drawn and the last error nothing caught (every demo): a page that
  draws, with no error, whose ring never lands, is looking at a phone whose
  AR gets no camera picture. The splat demo also takes `?spark=off` (Spark
  left out) and `?antialias=on` (smoothed edges, as every other demo has).
  With the phone restarted, the plant was placed there and looked good.

- **Sizes typed to the millimetre** (2026-12-18; the user's report from the
  iPhone, with a code printed 14.5 cm wide: "it's 14.5 but I cannot set it,
  only 14 or 15"; their choice, millimetres with a hint).
  - The distance check's width field takes millimetres, as before, now with
    decimals, and "mm" beside it. Its steps were whole millimetres, so 14.5
    met the browser's own message ("the two nearest valid values are 14
    and 15"), and the page had taken it as 14.5 mm, a tenth of the code. A
    width under 3 cm is now refused, and the note under the field says what
    to type ("Type it in millimetres: 145 for 14.5 cm."); over a metre too.
    A width is taken once typing pauses for 0.8 s or the field is left:
    taken at each key, 145 was 1 mm and then 14 on the way. What the
    browser cannot read as a number is said so once the field is left
    ("145." on a Mac whose region writes a decimal comma; Chromium reads it
    as 145 where the decimal separator is a point, as on Linux), and an
    emptied field shows the width in use again (on `blur` as well as
    `change`: the browser reads both as nothing, so emptying one after the
    other fires no `change`). A width under 3 cm kept on the device from
    before is let go (the sheet's 14 cm instead).
  - The QR anchor, QR detection and the image target set their target's
    size to the millimetre: the slider's steps are 0.12% (every millimetre
    up to 87 cm; they were 2.3%, in whole centimetres), and a field in
    centimetres beside it takes a size typed, since a finger on a slider a
    few centimetres long cannot set a millimetre. 145 typed there is
    refused with "Type it in centimetres: 14.5 for 145 mm." Sizes kept in
    whole centimetres are taken as they were. The fields share one look
    (`quar.css`: `.field`, `.field-note`, and the field's border in coral
    while what it holds is not taken, `aria-invalid`).
  - Tests, typing key by key into the fields as a person would: the QR
    demos' size test (slid, typed, refused, a number the browser cannot
    read, kept, and a size kept in whole centimetres) and the distance
    check's field (14.5 refused, 145 taken after the pause, 145.5, 1500
    refused, "145e", left empty, kept, a width kept in centimetres let go).
    Chromium reads "14,5" as 14.5 in English and German alike. Not tried on
    a phone.

- **Sky not yet looked at is drawn as the sky beside it, not as daylight**
  (`sdk/src/modules/sky/map.ts`, 2026-12-18; seen in the marketing video's
  shots, and asked for by the user: "Fix it in a small round"). Turned
  towards sky the model had not looked at yet, the sky effects drew
  nothing there until its next look: the camera's picture showed through,
  darkened by the night only to about a quarter, in a strip with stepped
  edges at the turn's leading edge. The map of the sky all round
  (`SkyMap.pack`) now guesses such directions for drawing: along each row
  from what was seen beside it at the same height, the nearest counting
  most, trusted less by e every 15 degrees across (`GUESS_REACH_DEG`); up
  each column from below, sky going on up and what was seen not to be sky
  stopping it. A guess is trusted as far as what it comes from, so it fades
  as the map does, and the next look replaces it; the cells are then
  blended with their neighbours, so no degree steps show. `skyAt` never
  takes a guess: a direction not seen lately is still null there.
  - In the site test (the park at night, turned 10 degrees with the model's
    looks held off), 97% of the sky newly in view is drawn as the night,
    against 1.8% before (and 95 to 96% of the sky the last look saw).
  - Cost: a look's own work, without the model, 2.24 to 2.8 ms in Node on
    a laptop (packing the map for the shader 0.46 to 1.0 ms); the model
    takes 23 to 28 ms a look on the processor in headless Chromium.
  - Jest: sky guessed beside what was seen at its height, ground not
    guessed into sky, a guess replaced by the next look and fading as the
    map does, `skyAt` unchanged. Not tried on a phone.

- **The engine in a worker answers at once for something just placed**
  (`sdk/src/session/engine/remote.ts`, 2026-12-18; asked for by the user in
  this round). On the page the engine gives an anchor as soon as it is
  placed; in a worker the page's side (`TrackerWorker`) answered null until
  the worker's next result, so a thing just held read as not located for a
  frame (the door tutorial's site test failed on CI on it once). The page's
  side now gives it as the engine would until its next frame (where it was
  put, unturned, scale 1, located) until the worker's answer for a frame
  handed over after it lists it, or leaves it out; it goes with
  `remove_anchor` and when tracking begins again. A place whose distance
  from the origin is not a finite number gets no number, as the engine
  refuses it. Jest, and a test of the built package: the page's side of
  the tracker in a worker answers to the last digit as the engine on the
  page does, from the frame an anchor is placed in. Not tried on a phone.

- **A brisk turn no longer loses the map: the gyroscope leads the tracker
  through it** (2026-12-17). From the user, on an iPhone 13 Pro in Safari
  with QUAR's engine tracking: "Door to the sea works fine although drifts
  a bit after you turn around", and later the same day "In some cases the
  door moves as I move (sea demo)". The second came from a door put down
  on the floor taken to be there, and was put right first (below). On a
  solid outline the door then stayed put through a slow half turn (4 to
  5 s) and a brisk one (about 2 s) in front of it, at 30 frames a second,
  the advice to slow down showing in the brisk one; the user chose to go
  on with this, for slower phones.
  - **What was wrong.** Lucas-Kanade (a window of 15, three levels) loses
    half the points it follows from about 18 to 20 px a frame. A half turn
    in 2.5 s that eases in and out turns 108 degrees a second at its
    fastest, which moves the picture 29 px a frame at 30 frames a second,
    43 at 20 and 57 at 15 (one in 2 s, as the user's brisk turn, 36 at
    30). The points were lost in the turn, the pose came off the map, and
    what came into view was mapped in a part of its own. Turned round
    inside a door it had walked through, the camera looked back at a side
    of the door that had never been mapped, so nothing put it right: in
    the simulated halls below, the door was 10 to 26 px off while its
    holder turned and looked back at 30 frames a second, and reported not
    located for 9 to 12 s of the 24 in six sessions of ten; at 20 and 15
    frames a second, 80 to 113 px off. Half turns in front of the door, as
    on the phone, come back to the side that was mapped, where the place
    can be found again (that was not simulated as such): this is most
    likely why the phone held where the simulation slid.
    The simulated turn is not harsher than the user's: their brisk one, if
    it eases in and out the same way, turns about 135 degrees a second at
    its fastest.
  - **What it is now** (`tracker_6dof.rs`, `track_with_pyramids_from` in
    `optical_flow.rs`). With the gyroscope in use, where its turn since the
    frame before moves the typical followed point 25 px or more
    (`GYRO_LEAD_PX`: 94 degrees a second at 30 frames a second, 63 at 20, 47
    at 15), each point is looked for from where that turn takes it
    (`turned_to`), until the turn moves it less than 8 px
    (`GYRO_LEAD_UNTIL_PX`), while the phone turns slower than 180 degrees a
    second and its rate changes by less than 800 degrees a second each
    second (a footfall's jolt or a glance aside is left to the flow), and
    while frames have been coming at least thirteen a second
    (`GYRO_LEAD_LONGEST_GAP_MS`: the gaps between frames over about two
    seconds, each counting once). Such a turn is bridged (`bridging`): what
    the tracker maps in it begins a part of its own, kept apart from the
    part it left while 12 of that part's points are still followed and the
    lead goes on (`left_in_the_turn`), then put together with it when the
    two are seen together, as parts are. Features are topped up in every led
    frame, and a keyframe begun in one takes new points first. The map keeps
    3000 points (1500 before: the points of the first view went before their
    holder came back to them). A part found again from the picture alone
    must pass its try-out on a quarter of the points that can be drawn as
    they should look from there, not of all in view. What is anchored on a
    part the tracker walked away from without a break, with the gyroscope in
    use, stays located (`walked_from`). A part measured again by the
    accelerometer is made larger or smaller about the place where the
    tracker walked onto it from another part without a break
    (`where_the_part_joins`), not about the world's origin: about the
    origin, a part begun in a bridged turn came away from the one before it
    (with an earlier version of this work, in a hall at 20 frames a second
    measured again 8% smaller, the camera stood 28 cm further astray
    against the door it had walked through, and the door, still reported
    located, moved 60 px in the picture; about the junction it was 10.5 px
    off at worst). With the engine as it is, no session in the halls below
    is measured again on a part of that kind (one is measured again, on its
    first part, which begins at the origin), nor any of 24 more in six
    other halls at 20 and 15 frames a second, nor any in
    `metres_ground_truth.rs`, so the simulation no longer shows the
    junction at work; a unit test holds the move itself.
  - **In simulation** (`tests/door_ground_truth.rs`, new; `Scene::lying_flat`
    in `tests/common/mod.rs`, so that a floor seen from the other side of
    the door looks as a floor does from there). A hall drawn as an upright
    phone sees it (360 by 640, 70 degrees), the door stood on the floor
    2.2 m ahead, walked through to 1.5 m beyond, turned round in 2.5 s with
    the phone 35 cm in front, looked back at, walked back through and
    turned round again; five halls, smoothly and with footfalls, frames 30
    a second or about 20 and 15 at uneven gaps; the gyroscope, the
    orientation sensor and the accelerometer as an iPhone gives them, the
    world sized by the phone held 1.4 m up. At 30 frames a second the door
    was 2.1 to 24.8 px off at worst while its holder turned and looked back
    (10.0 to 26.4 before), worse in four sessions of ten by 1.2 to 4.6 px,
    and reported located throughout (not located for 282 to 359 frames of
    720 in six sessions before); once the first view was back at the end,
    0.1 to 1.0 px off (0.1 to 43.2: with footfalls the drift of the walk
    back stayed). At 20 and 15 frames a second, 2.2 to 19.6 px (79.6 to
    113.4), 0.1 to 1.2 at the end.
    `a_door_on_the_floor_stays_put_while_its_holder_turns_round_inside`
    and `..._through_a_turn_at_fifteen_frames_a_second` hold the first hall
    to located throughout, under 15 px while turning, 10 looking back and
    5 cm slid along the floor (at 30 frames a second it is 5.7 px, 5.3 px
    and 2.8 cm; at 15, 2.2 px, 2.2 px and 1.2 cm). Turned round in 2 s
    instead (halls 11 to 13, smoothly): 5.8 to 8.5 px at 30 frames a second
    (24.7 to 45.3), 4.6 to 10.5 at 20 (94.2 to 97.2) and 1.5 to 12.4 at 15
    (94.1 to 101.9). In 4.5 s: the same as before at 30 frames a second
    (3.0 to 6.7 px; the lead never begins), 3.0 to 9.8 at 20 (20.8 to
    42.1) and 6.1 to 12.3 at 15 (58.6 to 96.8). The corrections were
    spread along the walk in 17 sessions of 30 (1 before). In
    `metres_ground_truth.rs` a phone turned round in 1.5 s comes out at
    1.65 units to the metre after the turn, where it came out at 1.92, and
    is measured again half a second sooner; turned round with the lens
    covered and back, 1.09 as it comes back (18 to 20 s) where it came out
    at 1.26 (the truth is 1 in both).
  - **What it does not do.** At 20 and 15 frames a second the door is still
    reported not located for 93 to 163 frames in eight sessions of twenty
    (and 4 in two more): in the one followed frame by frame, while its
    holder walked back through it and turned round again, drawn 12 to 63 px
    off where it was in view. The walk back drifts as any walk does (the
    camera 4 to 137 cm astray against the door after 3.7 m, 9 to 430
    before), and turned round again the door comes into view up to 115 px
    off at 30 frames a second (281 before) and 181 at 20 and 15 (207 at 20
    with the turns taking 4.5 s), until the first view is recognised (in the two sessions followed frame by frame:
    109 to 115 px off for 0.2 s at 30 frames a second, 12 px off for 1.5 s
    at 20). Between about 18 and 25 px a frame the flow can lose points
    before the lead begins: 68 to 94 degrees a second at 30 frames a second,
    45 to 63 at 20, 34 to 47 at 15. Without the gyroscope in use (refused,
    still being checked, or handed too few readings, as on the A51 with the
    tracker on the page) nothing leads, and nothing leads below thirteen
    frames a second either (a slow phone: the A51 tracks about five a second
    in a worker). There the phone travels too far between two frames for the
    flow to take up what the gyroscope's turn leaves: led at twelve, ten,
    eight and five frames a second, the tracker went on through the turns on
    points it was losing, and the door ended 105 to 833 px off its place, or
    out of sight, in 9 sessions of 40 (one of ten at twelve, none of ten at
    fifteen). Not led, the turns lose the map as they always did (at ten and
    twelve frames a second the door 58 to 165 px off while its holder turned
    and looked back, where led it was 2 to 68 but for one session; at eight
    21 to 96 px off, or far astray in two sessions, and at five mostly out
    of the picture), and the first view is recognised at the end in every
    session (1.6 px off at most). At twelve frames a second the test's
    uneven gaps now and then bring the frames of the last two seconds to
    thirteen a second or more, and two turns of ten were led in part (the
    door 13 and 32 px off where it had been 103). At fifteen every session
    is as it is with no line drawn.
    `a_door_on_the_floor_is_in_its_place_again_at_the_first_view_at_eight_frames_a_second`
    holds this. Led from 16 px instead, the walks round a room of
    `placed_ground_truth.rs` came out worse (what was hung at the start up
    to 54 px off once looked at again, where it had been up to 36, and 34 px
    in a smooth walk where it had been 0.4; why is not known). Not tried on
    a phone.
  - **Elsewhere.** `placed_ground_truth.rs`, rooms 11 to 16: 98 sessions of
    108 the same to the last digit. Of the ten that differ (walks round with
    footfalls, and walking backwards with footfalls of 3 degrees), room 12's
    two walks round are better (the first thing 2.3 px off at most where it
    was 2.8, and 0.6 at the end where it was 2.3 and 2.6) and so is walking
    backwards in room 16 (0.6 px at the end where 7.3, the camera 3.1% of
    the wall's distance astray where 8.5%). The others are within 0.5 px and
    0.3% either way, worse in room 14's second thing (0.8 px at most where
    0.3, the camera 1.1% astray where 0.8%), room 11's second thing (1.0
    where 0.7, 1.1% where 1.0%), room 13's first thing at the end (0.7 where
    0.4), and by 0.1 px at the end in rooms 14 and 16. All of these but
    walking backwards come from the map's room for 3000 points: kept to
    1500, the walks round come out as before to the last digit, and the
    door ends 4.3 to 25.9 px off with footfalls at 30 frames a second, where
    it ends 0.1 to 1.0 px off with 3000. The ten recordings
    replay to the same poses to the last digit, from every start (the lead
    never begins in them: the iPhone was never turned so fast, and in the
    A51's two, recorded with the tracker on the page, the gyroscope was
    never in use). The built package's tests give the same figures, and
    the sixteen sessions of `tape_ground_truth.rs`'s report come out the
    same to the last digit. The engine is 9.4 KB larger, 3.2 KB gzipped.

- **Aiming the phone no longer makes the engine measure distances again,
  and the measuring tape says what each end landed on** (2026-12-17,
  evening). With the measure worked out afresh (below), the user's iPhone
  (13 Pro, Safari, on the engine) read the long side of an A4 sheet as
  33.0 cm, 11 to 13% long, and marked again from the same spot, on a sheet
  printed or among things on the table, it read differently each time;
  whether "Distances measured again." showed between markings was not
  noticed. Their choice: both fixes now, and the tape tried again the next
  day.
  - **What simulation showed** (`tests/tape_ground_truth.rs`, new: the
    tape on a busy table, an A4 sheet printed with small marks among things
    lying and standing on it, books beside it; a phone 32 cm above it,
    swayed side to side for nine seconds, then aimed at the sheet's ends
    mark after mark, each mark where the middle of the picture lands, on
    an anchor, as the tape does). Turned from one end to the other, a phone
    turns 20 to 40 degrees while its camera hardly moves (6 mm rms at most
    in a stretch from one spot, 13 mm from places a few centimetres apart),
    and its accelerometer, a few centimetres from the camera, swings with
    the turn. Such stretches agreed well enough to count, with ratios 0.7
    to 4.9 times the truth, and the part of the map the phone stood on was
    measured again from them: with the marks put down from places apart,
    11 times in 9 of 24 sessions, by 0.91 to 1.43 times, so that in one
    session the same sheet read up to 44% apart from one marking to the
    next (from one spot, in none of 12).
  - **The engine** (`AGAIN_TRAVEL` in `src/tracker/metres.rs`, 15 mm). Once
    the world is in metres, a stretch counts towards measuring a part again
    only where the camera itself travelled that far by the tracker (rms,
    once the quadratic is taken out: `Stretch::travel`); stretches of
    swaying travelled 51 mm or more in simulation, and those that counted
    on the iPhone recordings 17 to 62 mm. The first measure is not held to
    it. In the same 24 sessions (and 12 more from one spot) nothing is
    measured again, and the readings of a session agree as closely in the
    engine's metres as the tape's geometry allows: 0.1 to 1.2% apart,
    where they had been up to 44%. Four tests hold four of them
    (`marking_from_one_spot_keeps_the_worlds_size_1` and `_2`,
    `marking_from_places_apart_keeps_the_worlds_size_5` and `_8`, the last
    two measured again while aiming before), each length within 3% of the
    others against the true distance between where its marks' lines of
    sight meet the table. `tests/metres_ground_truth.rs` passes as it
    did, "turned round and back" measured again as before; the replays of
    the ten recordings are the same to the last digit, and none is measured
    again, as before.
  - **What else simulation showed** (not changed here). A phone turned as
    it is swayed moves its accelerometer more or less than its camera: with
    the accelerometer 2 cm across and 5 cm along the phone from the camera,
    a sway that keeps the sheet in the middle of the picture made the first
    measure 11% long, a slide kept square right (the turning sway without
    the lever, 0.6% short). On the recordings, one lever fitted over every
    stretch that counted moves single stretches by -7.5 to +6.5% and the
    first measures by +0.2, -1.5 and -3%. Level surfaces found in 4 of the
    6 recordings that find one lean 5.4 to 6.9 degrees against up, steadily,
    so that a length along the view comes out about 10% long or short. An
    end on a level patch of mapped points jumps from frame to frame (7.8 cm
    at the 90th percentile on the sideways recording, 0.06 to 0.13 cm on a
    surface); in simulation, marked from one spot on a busy table, every end
    landed on the table's surface, even with books 3 to 7 cm high beside the
    sheet, and from places apart 5 of 240 on points, at the table's height.
  - **The tape** (`coaching-and-measuring.html` and its tutorial). Under
    the length it says what each end landed on ("From surface 2 to surface
    2."; `mapped points` for a level patch of points, `past its edge` for a
    surface's plane continued), in amber with "not one surface, so the
    length may be out" unless both ends are on one surface. Once distances
    are in metres it counts the times they were measured again, and keeps
    "Distances measured again." there, out of coaching's way, until the
    next mark. It asks for each end to be marked from above it (an end a
    centimetre too high moves 3.6 mm along the table where the line of
    sight comes down at 70 degrees, 14 mm at 35), and coaching asks, in the
    page's words, for a slide: "Slide the phone side to side, without
    turning it, to measure distances." The site tests check the words in
    the made-up room (both ends on the table, then one on the floor) and on
    the engine with the room's camera swayed (`the tape in metres`).
  - Not yet tried on a phone (`documentation/PHONE-CHECKS.md`, check 19:
    marked from above, mark after mark from one spot, reading what each
    end landed on and the count).

- **Distances measured with the accelerometer are no longer made short by
  the tracker's own errors** (2026-12-17). Twice the tutorials' measuring
  tape read short on the user's iPhone (Safari, on the engine): a bank card
  (85.6 mm) about 80 mm, about 7% short (6 to 8%; 2026-12-16), and the long
  side of an A4 sheet (297 mm) 27.8 cm, 6.4% short (5 to 8%, by where the
  marks sat at the sheet's edges; 2026-12-17). Asked what to do, the user
  chose to have it put right now and to measure the A4 sheet again once
  this is published.
  - **What was wrong.** Each two-second stretch's metres per unit was the
    fit of the accelerometer's account of the motion to the tracker's
    (`sf / ss`: the sum of their products over the tracker's sum of
    squares), and stretches were pooled the same way. That fit takes the
    tracker's positions as exact: whatever of the two accounts'
    disagreement lies in them makes it short, by the share of the motion
    the disagreement amounts to. The stretches that counted on the iPhone
    recordings in which the phone travelled agreed at 0.96 to 1.00
    (correlation), which leaves room for 0 to 8%.
  - **Where the disagreement lay** (the eight iPhone recordings, the 14
    stretches that counted in which the phone moved 13 mm or more, in four
    recordings; scratch scripts through the engine's own comparison, not
    kept). 66 to 86% of it changes over five frames or more: steps where a
    keyframe was taken, offsets over a second or so. The jitter of the
    tracker's positions from frame to frame (0.4 to 0.9 mm on each axis)
    made up 3 to 18% of it, and the accelerometer's own noise, at what its
    readings show held still (0.02 to 0.03 m/s²; at 0.03, 0.4 mm a frame in
    its account), 0.5 to 3%. Most of it is therefore in the tracker's
    positions, where the old fit puts none of it.
    The readings also agreed best with the frames 6 to 28 ms later than the
    gyroscope's delay puts them (one stretch 8 ms earlier), which moved
    single stretches' fits by -7 to +2%. What was said on 2026-12-16, that
    noise in the tracker's positions could account for at most 0.3 to 1.6%,
    counted its jitter only.
  - **What it is now** (`compare` in `src/tracker/metres.rs`). Within each
    stretch, the lag from -40 to 80 ms at which the two accounts agree best
    is found (every 8 ms, then between; `LAG_FROM_MS`, `LAG_TO_MS`), and
    the accelerometer's account is made with the frames taken that much
    later, the phone placed between readings by a cubic through where it
    was and how fast it went (`between`). The ratio is the accelerometer's
    sum of squares, less what of the disagreement its own noise would leave
    in it, over the sum of products: the fit the other way about, with the
    accelerometer's noise taken out. That noise is worked out for each
    stretch's own readings (`noise_energy`: white noise of 0.03 m/s² on
    each axis, `ACCEL_NOISE`, or what the readings have shown at their
    quietest if more, `Metres::noise`, integrated twice, placed at the
    frames and stripped of its quadratic as the readings are). Where it
    could account for all of the disagreement, the ratio is the old fit.
    Stretches are pooled the same way (`Σ felt / Σ sf`, each weighed by its
    sum of products), and the gates (`AGREEMENT`, `LEAST_MOTION_M`,
    `SPREAD`, `SURE`) and measuring again work on the new ratio unchanged.
    `frame_report().metres_lag` gives the lag found (`metres_lag` in the
    SDK's `FrameReport`), and `tools/replay.mjs` gives it with each stretch
    (`QUAR_STRETCHES=1`) and in its CSV.
  - **In simulation** (`metres.rs`'s unit tests: a phone swayed side to
    side, the stretches of eight hands over 30 s each, and the first
    measures of twelve). A tracker whose positions are off by jitter of
    1 mm, a wander of 3 mm and steps every half second, as on the
    recordings: the old way 4.1% short (its first measures 4.2%), now 0.1%
    long (0.2%). An accelerometer whose noise is 0.03 m/s² on a sway of
    2 mm, the tracker exact: the fit the other way about 2.9% long, now
    0.5% (the old way 0.2%). Readings that show the motion 25 ms late: the
    old way 1.5% short (2.0% at first), now 0.2% short (the lag found
    within 6 ms). All of it at once: 5.3% short (6.1% at first), now 0.1%
    long (0.3%). Single first measures of a rough tracker still range from 0.94
    to 1.06 (0.90 to 1.01 before): the measure is right on average, not
    each time. `tests/metres_ground_truth.rs` passes as it did: in metres
    at 5.2 s, a metre afterwards 1.000 units (0.999). In the built
    package's tests a true metre comes out as 1.045 (1.043) in the swayed
    room, and with the sheet held up 1.003 (1.004) by the camera's travel,
    1.006 (1.007) by the code's width and by its distance.
  - **On the recordings** (all ten replayed with the accelerometer, the
    engine before and after). The poses are the same to the last digit
    until the world is put in metres, which happens in the same frame, and
    the same after it but for the factor, which is larger: sideways 1.014
    (1.007), over a floor 0.731 (0.725), round a shelf 1.173 (1.114), 0.6,
    0.9 and 5.3% larger; from starts 6 and 12 frames in, 0.2 to 4.2% where
    the world is put in metres. The one stretch that agrees in the
    recording of 2026-12-16 (the iPhone of the two checks, held nearly
    still for the shaking it showed) says 0.817 where it said 0.770, 6.1%
    more. The stretches of a recording agree more closely sideways (1.012
    to 1.018, where they were 0.998 to 1.088: the first one's readings came
    24 ms late) and over a floor (0.712 to 0.737, where 0.704 to 0.739), and
    about as closely round the shelf. The slide is the same, and the A51's
    two recordings are not measured either way.
  - **What the A4 sheet should read now.** If the sessions of the checks
    were like the recordings, 0.2 to 6.1% more: 27.9 to 29.5 cm (29.7 in
    truth), and the card 80 to 85 mm. Not yet tried on a phone
    (`documentation/PHONE-CHECKS.md`, check 19). Less than that would point
    elsewhere. The accelerometer sits a few centimetres from the camera,
    and a phone turned as it is swayed moves the one more or less than the
    other: on the recordings an accelerometer 5 cm below the camera would
    have changed single stretches by -3.5 to +9.6%, a lever fitted to each
    stretch came out different every time, and where the accelerometer
    sits in the phone is not known, so nothing is taken out for it. The
    map's scale may also change after the measure, and the tape's marks
    land where hit tests put them.
  - **What it costs.** Working a stretch out, once a second, took 1.4 ms
    natively on a busy laptop (61 frames and 140 readings); the replays'
    time per frame, with other work on the machine, varied more from run to
    run than between the two engines. The engine is 3.5 KB larger gzipped.

- **A thing put down on a dashed outline is set on the floor once the
  engine finds it under it** (2026-12-17). From the user, on an iPhone 13
  Pro in Safari with QUAR's engine tracking: "In some cases the door moves
  as I move (sea demo)", and earlier the same day "Door to the sea works
  fine although drifts a bit after you turn around". The door had been
  put down while its outline was dashed, and it slid partly with them,
  the way they moved but less.
  - The cause. Until the engine has found something level under the
    outline or ring, the door to the sea, the toy railway, the rocket's
    pad and the markers of hit testing go down on a floor taken to be a
    set distance below where the phone started (1.2), in the tracker's
    units, which are not metres: one is whatever puts the scene's typical
    point 1.5 units away. In the made-up room of the site tests, a phone
    1.2 m above the floor looking 35 degrees down, the guess was twice as
    far as the floor. A door put down on it stood 4.2 m off where the
    floor it seemed to stand on was 2.1 m off, and slid against the
    picture about 15 px for each 10 cm the phone moved sideways. When the
    floor was found and the world sized by the phone's height, the door
    was made as much larger with the world and kept that depth: 65 px off
    its place after 0.44 m of travel.
  - Now (`GuessedFloor` in `quar-demo.js`, beside `dashedRing` and
    `landingOn`; the guessed floor is the demos' own, and the session, the
    tutorials and the skill have none): once a tracked frame the engine is
    asked what lies where the thing's base is seen. Once two looks within
    a second agree within 5% of the distance on level ground there (a
    surface, a level patch of mapped points, or a floor's plane continued;
    never a wall), the thing is moved along the line of sight from where
    the camera is, through its base, onto that ground, so that its base
    stays where it is seen, and held there afresh. It is done once, and
    only for a thing put down on the guess. The nearest level ground on the
    line of sight is taken, a table top in front of the floor included,
    since that is what the base is seen on; a base out of view waits; on a
    plain floor the engine never finds, the thing stays on the guess.
  - Its size, as each demo sizes a thing put down there: the door at its
    real size where sizes are real (by the phone held 1.4 m above the
    floor, or in metres), the railway by its distance, the rocket by the
    floor's distance below the phone, a marker as one placed there then. A
    door that stands on ground the engine found now takes its real size
    whenever the session sizes its world, however it got there; before, one
    put down on a level patch of mapped points before the world was sized
    kept the size it was given.
  - The hint says, while it waits, "Move the phone a step to the side to
    find the floor under the door." (the railway, the pad, the marker), and
    for three seconds after, "The door is now on the floor the engine
    found."; under "More" the door's and the railway's size reads
    "Guessed, until the floor under it is found" meanwhile.
  - Measured in the made-up room, three runs for each of the four, in a
    new block of site tests ("a thing put down on a floor taken to be
    there"): on the guess each stood 2.02 to 2.20 times as far as the
    floor where it was seen, and slid 15 to 16 px for each 10 cm of
    travel. It was set on the floor 0.03 to 0.17 s of the room after the
    floor was found, its base seen exactly where it was in that frame and
    0.2 to 0.8 px from where it was in the frame before; then as far as
    the floor where it is seen (0.99 to 1.01 of it), and 0.3 to 1.4 px off
    its place after 0.38 to 0.46 m of travel. Not tried on a phone. On
    the iPhone the same day, before this change, a door put down on a
    solid outline (the floor found) held through a slow half turn and a
    brisk one, the sea drawn at a steady 30 frames a second (the user, by
    eye): what slid was the door on the guess.

- **A watch kept while its hand is out of view no longer goes when the
  camera's frames stall for half a second** (2026-12-16). The hands module
  let every hand go, kept ones too, once no camera frame had come for
  500 ms (`STALE_MS`). A hand kept for something that stays now goes only
  after 2 s without frames (`KEPT_WITHOUT_FRAMES_MS`), its arm compared
  again once frames come back, and a hand followed when the frames stall
  is kept as when the model loses it. Found in the site test of the watch
  kept out of view, which lost it in two runs of four when two ran at
  once: with MediaPipe on the processor in both, the page drew two or
  three frames a second, and camera frames reached the hands module 0.6
  to 0.7 s apart (0.2 to 0.5 s with one test running). Four runs of two
  at once now all pass. A phone's camera gives thirty frames a second, so
  there only a page held up that long would show it. The test now waits
  for the hand to be let go before it looks (once, the model's first look
  at the arm alone still found the hand there), and its step bringing the
  camera nearer reads the hand only where the model has it.
- **Advice is no longer let go by a page held up** (2026-12-16). Advice
  that has been shown goes once it has not been wanted for 0.7 s
  (`COACHING_GONE_AFTER_MS`); that time was counted from the last update
  that wanted it, so a page held up for 0.7 s let the advice go at the
  first frame after, before any fresh reading had come: the advice to slow
  down went while the phone still turned. It is now counted from the first
  update that no longer wants it (`SettledAdvice`, which `Coaching` and
  `slowDownCoach` use). Found when the slow-down test on the browser's AR
  failed once in the whole site suite here, and three of twelve when run
  three times over. The test's emulated phone is now turned to where it is
  at each frame's own time, as IWER begins the frame: turned by a timer of
  the page's, a page held up handed the session a pose from before the
  hold with a time after it, and the turn read as slow (75 degrees a second
  for 180). The engine's test holds its made-up picture still (one that
  slides over the desk was now and then read as travel, and a point
  mapped, after which there was rightly no travel to ask for: 1 run in 8),
  and the rates are read until one comes. Run six at a time, six times
  each, all four pass.
- **The hands demo's watch strap is no longer cut off just past its case**
  (2026-12-16, from the user's fifth try on a phone, a photo and a video:
  "It's better, but still crops the model sometimes too much"). Where the
  arm was not measured within a second and a half (on the video, the back
  of the hand up, with a sleeve near the wrist), the watch was shown round
  an average arm and kept that strap, as it should once set; but the
  hider, which hides what lies behind the arm, followed the arm as the
  hands module measured it a moment later (wider, on the user's arm) and
  swallowed the strap just past the lugs. On the video the strap showed to
  the arm's outline for under a second, then was cut. Now the hider goes
  round the arm the strap was made for (`armUnderTheWatch`), and a watch
  shown round an average arm while it waited is fitted once more when the
  arm is measured, its case staying a real watch's size. The site test of
  hands lying tilted away hands the looks a hand whose arm is not measured
  for four seconds, then measured: the watch round an average arm, then
  round the arm measured and nothing else, and the hider as wide as the
  strap's arm in every frame shown; it fails on the code before. The same
  video showed a watch kept while the hand was out of view staying off the
  wrist for about 0.9 s when the arm moved along its length (the check
  compares colours, the same all along an arm): left as it is, and noted
  in CLAUDE.md's known limits. **Not yet seen on a phone.**
- **The sky forgets what it saw before the world was levelled.** On the
  engine, the sky module could look at the camera before the phone's
  orientation sensor had levelled the session's world: on a slow machine,
  while the tracker's worker was still starting. When the world was then
  levelled it turned under what had been seen, by as much as the phone was
  tilted at the start, so for a moment the sky was known in the wrong
  directions, and the map of the sky all round kept it there for seconds.
  The module now lets go of the view and the map when the session's world
  is levelled (`levelled` turning true; a session that does not say is left
  alone), and looks again. This was the sky test that failed on CI for
  0.6.0: the sky 40 degrees up ahead came out unknown. The test now holds
  the orientation sensor back until the sky has been seen, and fails that
  way without the fix. **Not yet seen on a phone.**
- **The site test of slowing down on the engine holds its phone still as a
  phone is held** (`gyroscopeSaying` in `tests/site/site.spec.mjs`). It had
  the gyroscope say a steady turn of 4 degrees a second for "still". Before
  a flat picture a turn and a step to the side look alike, so after a few
  seconds the engine took that gyroscope up, read the turn the picture did
  not show as travel, and began a map (319 points on CI), and the hint
  asking for travel that the test waits for never came: the test failed on
  CI for `e1933fb`. "Still" is now a tremor of half a degree a second
  (5 Hz): no map forms in 40 s and the hint stays, as on a phone held
  still.

## [0.6.0] - 2026-12-16

This release does six things:

- **Finding its place again.** After the lens was covered or the phone
  swung about, the engine finds where it is in its map from the picture
  alone. When the camera comes back to what it mapped first, after a walk
  round a room, the walk's drift is taken out.
- **Real distances without a marker.** Moved side to side for a few
  seconds, the phone's accelerometer puts the engine's world in metres.
- **Pictures followed**, several at once, and labels round a bottle or a
  cup.
- **The layer around the tracker.** Coaching that says what to do next,
  photos and video, A-Frame components, headsets through the browser's own
  AR, and a made-up room for working on a page at a desk.
- **Faces, hands and the sky**, as optional modules on Google's MediaPipe,
  hosted with the site and kept out of the engine and the AR session: a
  page that uses none of them downloads none of it.
- **Learning it, and finding it.** Twelve tutorials, each ending in a
  finished page that the site's tests run, with three downloads put
  together in the browser. The site moved to engine.quar.pro, every page
  says what it is to search engines and AI assistants, and a dated
  comparison sets QUAR beside 8th Wall. A Claude Code plugin carries a
  skill for building AR pages with QUAR.

New demos: lungs and smoking, a beating heart, a toy ship in A-Frame, a toy
railway, and faces, hands and the sky.

What has been seen on phones, by eye:
- the QR anchor on both phones, its tower staying once placed (2026-12-13);
- photos and video on the Android phone, on the browser's own AR, and the
  heart's sound on a phone (2026-12-14);
- faces on the iPhone and on Android, and the A-Frame demo and the toy ship
  on both phones (2026-12-15);
- the hands demo, three times, each report leading to a change; the latest
  changes have not been seen.

Not yet seen on a phone: finding its place again, distances from the
accelerometer, pictures followed, the engine in a worker on the Android
phone, headsets, the toy railway, the sky and the tutorials' finished
pages. They were measured in simulated rooms, on replays of the recordings
made on the phones, with an emulator for the browser's own AR, and in a
desktop browser. `documentation/PHONE-CHECKS.md` lists what to try.

Nothing is published on crates.io or npm.

### The sky, the third optional module (2026-12-16)

- **Asked for** after the forearm's round: "continue to the sky effects", the last of phase 9's three modules (decided on 2026-12-14 in `documentation/OPTIONAL-MODULES.md`: 8th Wall's sky model, which is MIT, run by MediaPipe). Which looks the demo has, how they are offered and how the tutorial's files come were the user's choices (below).
- **The model** is 8th Wall's semantics model, the one their sky effects ran: a MobileNetV3 network with separable layers at a quarter of its width, its weights in 16-bit floats, from their repository at commit `ca19df5` (2026-12-04), under the MIT licence (`docs/assets/models/LICENSE-8thwall.txt`). It takes an upright picture 144 pixels wide and 256 high and gives, for each pixel, how likely it is to be each of 20 classes: the sky first, then the ground, grass, a road, buildings, trees, people and others.
  - MediaPipe's image segmenter refuses a model with float input unless its metadata says how to scale the picture's values, and this one has none (8th Wall's engine scales them itself). `sdk/tflite-metadata.mjs`, with no dependencies, writes that metadata into the file, in front of the original, whose bytes are kept as they were: (value - 0) / 255, as 8th Wall's engine does.
  - `npm run vendor:mediapipe` fetches it (2,526,160 bytes), checks its SHA-256, adds the metadata and checks the result's (2,528,624 bytes, `sky_segmenter-8thwall-float16-1.tflite`). A note beside it says where it came from and what was changed.
  - The same network looks at a picture 256 wide and 144 high once the sizes written into the file are swapped (`landscapeModel`): it is all convolutions. That copy is made in memory, the first time a picture wider than it is high is wanted.
- **The module**, `docs/assets/quar-sky.js` (85 KB, 24 KB gzipped) with `quar-sky.d.ts`, built from `sdk/src/modules/sky/` by `npm run build:site` like the face and hands modules, and like them outside the engine and `quar-sdk.js`. It rides on the AR session's back camera, on the engine and on the browser's own AR where it hands its camera picture over.
  - `Sky.create({ session, mediapipe, model })`, before the tap: MediaPipe's runtime (shared with faces and hands) and the model begin to load at once, about 14 MB, or about 6 MB where the server compresses the WebAssembly (`loading`, `onLoading`).
  - The picture the model looks at is upright, the sky at its top, whichever way the phone is held: the frame is turned by quarter turns by which way is up in the world, then made 144 by 256 (or 256 by 144). A frame of another shape is squeezed into the model's up to 1.35 times, and its middle cut out beyond that. Measured on 213 views of three real panoramas (CC0, Poly Haven), against what the model says of the same directions looking at them upright in its own shape: 3:4 frames squeezed agreed at 0.98 (the sky's intersection over union), 9:20 frames at 0.99, landscape frames through the copy laid out for landscape at 0.97, and the same turned on their side for the portrait model at 0.49 to 0.55, some views at 0. So a wide frame is never turned on its side.
  - Each look is steadied: the last one is carried to where the same lines of sight fall in the new picture (the sky is so far off that only the camera's turn moves it) and mixed with it (`smoothing`, 0.5 unless given). And it is written into a map of the world's directions, a degree each, so that the sky beyond the edge of the view, and behind the person, is still known; a direction not seen again fades, its trust halving every 10 s. The model looks at no more than a third of the time unless told (`every`).
  - `SkyMask` hands the sky to Three.js: `apply(material)` draws a material only where the sky is, so that what is far off shows behind roofs and trees; `SKY_GLSL` and its uniforms do the same in a `ShaderMaterial`. `SkyLayer` draws a new sky before anything else, from GLSL of the page's own (`skyColour`, and `groundColour` for what is laid over the rest of the picture). `skyAt(direction)`, `share`, `details`, `onFrame`, `forget`, `close`.
  - A-Frame: `registerSkyAFrame` registers `quar-sky` (on the scene, beside `quar-ar`), `quar-sky-layer` (a new sky from a panorama or two colours, the rest darkened) and `quar-sky-mask` (an entity's meshes drawn only where the sky is).
- **The demo**, `docs/sky-demo.html` with its looks in `docs/assets/quar-sky-looks.js`, in three groups, at the user's word (2026-12-16: "Three groups", and every look offered):
  - **Night**: a clear night with twinkling stars and the Milky Way, and the Moon, northern lights, shooting stars and a ringed planet with its moons, which can be on together. The rest of the picture is darkened and turned a little blue, as a film darkens a day for night.
  - **Weather**, one at a time: snow from a grey winter sky, with a white cover building up on the ground the model finds; a storm, with rain, drops splashing on the ground and lightning that lights up the street; the clouds clearing to a bright sky with a rainbow.
  - **Flying**: striped hot-air balloons drifting at different heights, their burners flaring now and then; paper lanterns rising at dusk; a brass and canvas airship with its propellers turning.
  - New things appear where the phone points, and "Bring here" brings them there again. While the model loads, the start screen says how far it has come, beside a skyline in dots that lights up from the top. "More" says what tracks, where the model runs, its time a look, looks a second, how much of the view is sky and how the picture was framed. Photos and video.
  - The new skies are one shader, each look weighed by a uniform so that one passes into the next without the real sky showing between them. Its noise comes from a picture of random numbers (a fetch is far cheaper on a phone than hashing whole numbers), and the Milky Way is drawn once into a picture of its own (its clouds and dark lanes are noise in three dimensions, too costly for every pixel of every frame). The page draws at most one and a half pixels to each of its own, where the other demos draw two: the sky is worked out for every pixel of the view. On this Mac's Intel UHD Graphics 630 (headless Chromium through ANGLE's Metal, 390 by 780 pixels) the layer then took 2.2 to 3.5 ms a draw by the looks shown (night with the Moon and shooting stars 2.7, all four night looks 3.5, dusk with lanterns 2.2), where a layer of one colour took 1.2 and the mask alone 1.6; with the noise worked out for each pixel and the Milky Way drawn every frame it had taken 3.0 to 5.7. Not measured on a phone.
- **The tutorial**, "A night sky over the roofs" (`site/tutorials/sky.md`, its page `sky.html`): the park's sky turned to night, the rest veiled, and the Moon where the phone points, brought round by a button. Its files come in **a zip of their own**, at the user's word ("A zip of its own"): "Download the sky", about 6.4 MB (MediaPipe's runtime again, the sky model, the sky module, the AR session and the engine, Three.js). Laid out as the other two, so that any of the three can be unpacked over the others. Before building it I had guessed 14 MB; the zip measures 6.4.
- **The comparison with 8th Wall** checked again on 2026-12-16: every statement it makes about 8th Wall still stands on 8th Wall's own pages. It now says QUAR has sky effects, newer than its faces and not tried on a phone. The landing page, its questions and `llms.txt` say the same.
- **Tests**:
  - SDK: 26 new, 751 in all: the picture the model looks at (turned by the world's up whichever way the phone is held, taken back exactly, squeezed and cut); the view steadied from look to look, and the map all round; the copy laid out for landscape; the module with a stand-in segmenter (each frame, a phone on its side, how often it looks, forgetting, the processor when the graphics chip fails, loading); the mask and the layer in Three.js; the A-Frame components.
  - Site tests (163, from 155). The camera shows a real park, Greg Zaal's "Rooitou Park" from Poly Haven (CC0, `tests/site/pictures/rooitou-park.jpg`), as a phone's back camera would see it (`cameraInAPark`), with how much of each picture is sky known from the panorama itself.
    - On the engine, MediaPipe on the processor: the share of the view that is sky within 0.1 of the panorama's (0.629 against 0.626); the sky high ahead and not on the grass, in the world as in the view; every look drawn (the night's sky under 35% as light as the park's, the grass veiled; snow whitening the grass; the storm's lightning; the rainbow brighter than the storm; balloons in view); the photo as shown; things brought where the phone turned (30.0 degrees, the Moon on it); "More". The model took 27.8 ms a look there, three looks a second.
    - Loading on a network slowed to 1.5 MB a second: the start screen and the view started meanwhile count up.
    - On IWER, with camera access emulated (0.337 against 0.336). The emulated camera draws the picture by its two corners, which is exact only while the phone is level: tilted, a wide picture moved about twice as far as the turn and on a slant, so the page could never learn the way up from motion. This test hands over the way up as remembered on the device, and the learning stays tested by the hands and the photo tests.
    - A-Frame: the layer's colours where the park's sky is, and a ball drawn only in the sky.
    - The tutorial: the sky zip downloaded, compared with the other two byte for byte, unpacked, served and run; the tutorial's page on the site: the sky found, the night, the Moon in the sky where the phone points, and brought round after a turn; "Point the phone at the sky" looking down at the grass, and nothing said once it looks up again.
- **Not tried on a phone**, neither the demo nor the tutorial's page. Measured on one park's panorama in headless Chromium, with the model on the processor.

### The forearm followed where the wrist bends (2026-12-15)

- **Asked for** after the watch's last round: "you've told something about wrist bend as the next step". Until now the forearm was taken to go straight on from the hand, along the line from the middle knuckle through the wrist. Where a bent wrist turned the arm away in the picture, the arm was not found, or was cut at a slant and read wider, and the watch lay along the hand rather than the arm.
- **Where the arm runs** (`findForearm`, `locateForearm` and `axisThrough` in `sdk/src/modules/hands/forearm.ts`):
  - It is looked for straight on from the hand, then turned 35 degrees either way in the picture, along seven lines across each guess.
  - On each line, the run of the palm's colour at least 0.8 of an average arm's width that holds the line's middle, or lies nearest it, with both its ends in view. A run's middle lies on the arm's middle line whatever the slant at which a line crosses it.
  - The straight line through the middles that most agree, at least four, is where the arm runs in the picture.
  - In space, the arm is put on the plane through the camera and that line, at the wrist's depth, bent from straight on as little as the picture allows: one camera cannot see a bend towards it or away from it. A bend of more than 80 degrees is not believed.
  - The width is measured along that line, and again along the middle of the edges found there, up to three rounds. Failing all three guesses, it is measured straight on, as before.
- **Followed from look to look** (`ArmFollower`), in the hand's own axes, so that the hand moving or turning does not move it:
  - A reading is taken only where one of the two before it, from the last second, agrees with it within 10 degrees and 1 cm. One alone could be anything that looks like an arm once: the first frame of a phone's video gave one 65 degrees off.
  - The two together are taken in by half, or whole where they are 12 degrees or 2 cm from the line kept, and the arm goes over to the new line in a quarter of a second. Readings come five times a second, and stepping at each showed: 12 degrees at once, on the video.
  - The line is kept 2 s after it was last taken, then goes back to straight on over a second. It goes on being read after the arm's width is set.
- **What a hand reports** (`Hand.forearm`): besides `radii` and `measured`, `position` (where the arm's middle line passes the wrist), `rotation` (the arm's axes: y along the arm towards the hand, z out on the palm's side, x across) and `seen` (whether the line was taken in the last 2 s). Until the arm has been seen they are the wrist and the hand's own axes.
- **What follows the arm**:
  - `attach(object, { at: 'forearm' })`, and `quar-hand`'s `at` in A-Frame;
  - `HandOccluder`'s forearm;
  - the demo's watch, now on `at: 'forearm'`, and Points' arm and band. Points' hint adds ", bent 15° at the wrist" or ", straight at the wrist" once the arm's line has been seen;
  - the band of the hands tutorial, on `at: 'forearm'`.
- **On a video from a phone** (an iPhone 13 Pro, one hand palm up, turned over and back), through the module on this machine at 30 looks a second (403 frames, a hand in 400):
  - Found afresh in single frames in 301, bent 4.4 degrees typically (178 within 5 degrees, 4 over 25).
  - Followed in 330, the first 0.37 s in. Within 2.4 degrees in the picture of a fresh find typically, 7.5 at the 90th percentile. Bent 5.1 degrees typically, 24.8 at most.
  - The largest change from one frame to the next is 4.8 degrees (12.1 before the glide). A change of the bend is followed about half a second late.
  - With the back of the hand up and the sleeve at the wrist the arm is seldom found, and it goes back to straight on.
  - Drawn over the frames, the line followed runs down the middle of the arm palm up and with the hand on its side, where straight on misses the arm. The renders stay on this machine.
  - Finding where the arm runs and measuring it took 5.8 ms a look typically, 9.6 at worst; measuring alone took 0.6 to 2 ms.
- **The hands module** comes to 164 KB (46 KB gzipped), from 139 (39).
- **Tests**:
  - SDK: 10 new, 725 in all.
    - The arm found turned in the picture and to one side of the wrist, and measured across its own width; on a background with a grain; not in a sleeve, nor where no arm is.
    - The arm's line in the hand's axes: straight on where the arm runs so; the hand's axes turned the least way onto the arm; the forearm's place and turn in the world.
    - The follower: nothing until two readings agree; then by halves, going over to each in a quarter of a second, from where the line is shown; a far reading taken whole only once two agree on it, and never alone; kept 2 s, then back to straight on over a second.
    - The hands module follows the forearm where the wrist is bent and puts what is attached to it there.
  - Site tests (still 155):
    - The three drawn hands lying tilted away with their backs up have the arm's line seen (`forearm.seen`), within 10 degrees of the drawn arm in the picture (0.6 to 5.0 over two runs) and within a tenth of the palm's length of its middle line, across it (0.016 to 0.053).
    - The watch is on `hand.forearm`'s position and axes exactly, in the hands test and while the camera comes nearer a still hand. Only the arm's width is held from step to step there, since its line moves with the hand.
    - Points' arm and band lie on the arm's line, and its hint may end ", bent 15° at the wrist" or ", straight at the wrist".
    - The hands tutorial's band is on the forearm's place and axes, within a millionth.
    - The drawn hand lying palm up still has no arm found, and the test still allows it. That had been put down to its bent wrist; it is not the bend, since straight on runs within 4.5 degrees of the drawn arm in the picture there. Why is not known yet. Each pose now saves its picture before it is checked.
- **Not tried on a phone.**

### The site's look: the landing page, the tutorials and the comparison (2026-12-15)

- **A design pass, at the user's request**, over the pages people read: the landing page, the tutorials' index and pages, and the comparison with 8th Wall. The demos' chrome (the start screen, the readout, the brackets, the buttons, the hint, "More", the photo and record buttons) is as it was, at the user's word ("the demos chrome can stay without significant redesign, it's good"); only the shared tokens reach it.
- **The one bold thing is the live tracker.** On a wide screen the landing page's live view takes the larger share and runs past the text's grid into the right margin. The logo's brackets close in on it when the engine starts tracking, in 0.9 s (the site's one motion, off where less motion is asked for), and are muted while it is idle. Its four readings are large tabular numbers under their labels, with thin rules between them, two by two on a phone. The QR code that opens the page on a phone is framed by the same brackets: on the site, brackets mark what a camera looks at, and nothing else.
- **Type and colour.** Atkinson Hyperlegible Next stays, its headings heavier (800) and tighter. Code, file names and addresses are set in its companion, **Atkinson Hyperlegible Mono** (variable, latin, 17.7 KB, OFL 1.1: `docs/assets/fonts/AtkinsonHyperlegibleMono-latin.woff2` with `OFL-AtkinsonHyperlegibleMono.txt`, from `@fontsource-variable/atkinson-hyperlegible-mono` 5.3.1), fetched only by pages that show code. Two tokens in `quar.css`: `--text` (#d9d3e8) for running text, which eight rules had written out by hand, and `--mono`. Headings and values are in `--frame`, captions in `--muted`. An address such as `?tracking=engine` no longer breaks after its question mark.
- **The demo list** is a catalogue, in two columns on a wide screen, without rules between the entries; the group names are headings in their own right, and what a demo needs is a quiet line under it (an entry with an empty `demo-needs` shows none). A demo is still added by one entry in its group's list. "How a frame becomes a pose" numbers its four steps with large light numerals; "Works today" marks its items with filled dots, "Not yet" with open circles.
- **The tutorials**: the title heavier, the text in `--text` and its headings in `--frame`; code in the mono, sized so that a line of the longest the build allows (70 characters) fits the column on a laptop, and a whole page (lines of up to 75) a size smaller, so that no code scrolls sideways there (the whole pages did before); the finished page's panel flush with the header's right edge, its button on one line; the index's list without rules, numbered by light numerals.
- **The comparison**: its table takes the page's whole width on a laptop, so that its cells wrap less, with both columns compared headed alike; the text about it keeps the measure.
- **The live view showed an empty room** whenever the browser lost its graphics context after the room's textures had been drawn: they are drawn once, into a canvas of their own, and a canvas given back after the loss is blank, so only the cube showed. Headless Chromium on this Mac loses the context a third of a second into the page, and the screenshots of the committed site at a phone's size showed the empty room. A phone short of memory can lose it too. The textures are now put in again when the browser gives the canvas back, and the view is drawn again then (`contextrestored`), so that a paused view, or one with less motion asked for, is not left blank either.
- Nothing worded for search changed (the landing page's title, heading, lede, description and questions, `llms.txt`, `site/questions.md`), and no id, class or data attribute that the scripts and tests use. The landing page's first view is 121 KB (it was 99 KB; the budget is 160 KB), everything in its first seconds 979 KB (957 KB; 1.25 MB).

### Tutorials on faces and hands, in a zip of their own (2026-12-15)

Asked for the same day: "let's add tutorials for face effects and hands
effects to the roster", then "Maybe hands and faces in a separate zip?".

- **Two new tutorials**, between photos and video and A-Frame (eleven in all):
  - **Glasses on a face** (`tutorials/faces.html`, its finished page `faces.html`):
    - the face session made before the tap and started from it;
    - how far MediaPipe and the model have come (`onLoading`), on the start screen;
    - glasses on point 168 and a red nose on point 4 (`session.attach`);
    - the head's hider (`FaceOccluder`), and what `session.state` says;
    - the front camera shown as a mirror would, and photos saved as others see the face;
    - sizes and distances an average face's, and the A-Frame components named.
  - **A light on a fingertip** (`tutorials/hands.html`, `hands.html`):
    - the camera: a face session with `faces: 0`, the front camera, which works the same way on every phone and on a laptop, and `Hands.create` riding on it. The back camera is described in prose: on Android's own AR it needs camera access, which only some phones grant, and a little turn first.
    - a light on `indexTip`;
    - a band round the arm sized by `hand.forearm.radii`, with a stone on it at its own size: what goes round the arm takes the measure, and what sits on it does not;
    - the hider (`HandOccluder`);
    - the pinch: gold under 2.2 cm, and violet again only over 3.5.
  - Both say what has been tried:
    - the face demo has been seen working on an iPhone and an Android phone;
    - the hands demo has been tried three times on a phone, but not since its latest changes;
    - neither finished page has been tried on a phone.
- **Faces and hands come in a zip of their own**: "Download faces and hands", `quar-faces-and-hands.zip`, about 12.9 MB.
  - It is put together in the browser by `quar-starter.js`, from a second list that the build writes.
  - It holds:
    - the two finished pages;
    - `quar-face.js` and `quar-hands.js`, with their `.d.ts`;
    - MediaPipe 0.10.35;
    - both models, with their notes and licence;
    - Three.js and its licence, and QUAR's licence;
    - `README-faces-and-hands.txt` and `quar/SOURCE-faces-and-hands.txt`.
  - It is laid out as the starter is, so either can be unpacked over the other:
    - the three files both hold (Three.js, its licence, QUAR's licence) are the same bytes at the same path;
    - each zip's README and SOURCE are named apart, and only the starter has an `index.html`.
  - It runs by itself, unpacked and served.
  - The starter is unchanged at about 1.2 MB, with no MediaPipe, model, or face or hands module. Its README says where faces and hands are.
- **The build** (`scripts/site_tutorials.py`):
  - `READER_FILES` says which zip holds each file.
  - A tutorial's `download:` says which zip holds its page.
  - `<!-- starter: faces-and-hands -->` offers the second zip, its size measured as the starter's is.
  - A page that names a file its own zip does not hold fails the build.
- **The pages leave the delegate to the module** ('auto': the graphics chip where there is WebGL 2).
  - In headless Chromium that chip is SwiftShader. A frame takes 0.22 to 0.34 s for the face model and 1.06 s for the hand model, against 0.027 and 0.089 s on the processor.
  - The site tests serve the two pages with `delegate: 'cpu'` added (`onTheProcessor`), as the demos' tests run with `?delegate=cpu`.
  - The zip's test runs the unpacked face page as it is, on the graphics chip.
- **Tests**: site tests 149 → 155.
  - The two texts.
  - The face page:
    - the nose drawn on the point MediaPipe found, within 0.5 px (0 here);
    - that point 4 to 7% of the eye distance from the drawn tip (the test allows 15%);
    - the glasses on point 168, and the hider shown;
    - all of it gone with the face.
  - The hands page:
    - the light within 0.04 px of the point found (0.5 allowed), and that point 6.4% of the palm's length from the drawn tip (12% allowed);
    - the band 2 mm out of the arm as measured (1.07 times an average arm here), and the stone its own size;
    - the pinch's rule.
  - The faces-and-hands zip:
    - its pages and files;
    - what it shares with the starter;
    - unpacked alone and served: its face page run, and its hands page's model loaded.
  - The sizes the pages give for MediaPipe's WebAssembly and the models.
  - The starter's test now checks that none of faces' and hands' files is in it.

### CI: the Rust tests on Ubuntu only (2026-12-15)

- CI no longer runs the Rust job on macOS. GitHub never assigned that job a machine in five of the eight runs marked failed before this change ("The job was not acquired by Runner of type hosted even after multiple attempts", with GitHub's notice of a shortage of macOS runners), while every test job passed. The engine is pure Rust with nothing platform-specific, and what ships is the WebAssembly, which CI builds on Ubuntu.

### The watch steady on the wrist, its case its own size (2026-12-15)

- **From the phone.** With the strap fitted to the arm (below), the user wrote: "the watch is on the wrist now, but sometimes it gets too big. Once it is set, it's scale should not change. It shouldn't also shake so much, maybe a Calman filter?", with a screenshot of the watch too large on a fist. Then: "The points are good. The wrist is not always correct. When we placed watch and are moving the phone closer to the wrist, the watch should stay "immovable" if the wrist doesn't move". Their video was played through the whole pipeline on this machine to see why:
  - From frame to frame, the wrist's place across the picture shook by about 2.5 px, its distance by 1.1% and the palm's tilt by 1.5 degrees. These are medians of what a steady speed does not explain.
  - Five times in 13 seconds the hand went over to the other way its picture can be read, for a twentieth to half a second. It was then tilted the other way and a quarter further off or nearer, and the watch jumped and grew or shrank. In 11 of 403 frames the palm's facing stepped 12 degrees or more.
  - The arm was measured afresh every 200 ms. It went from 1.2 to 1.7 times an average arm as the hand turned over, since how far off the hand is placed changes with its turn, and the whole watch went with it.
- **Which reading of the picture** (`ReadingKeeper` in `sdk/src/modules/hands/steady.ts`; `handPlacements` in `geometry.ts`):
  - Each look places the hand both ways a nearly flat palm's picture can be read: as the model turns it, and as its mirror image about the line of sight.
  - A hand turns smoothly, so the reading nearer the turn expected from the looks before is kept.
  - The other reading is taken where the picture plainly says it, four looks running: its palm falls 3% of the palm's length closer to where the palm was seen, and 1.8 times as close. It is also taken where the model has given it for two seconds unbroken, or where the two together say so.
- **The pose filtered** (`PoseFilter`, `HandFollower`):
  - Three things are filtered: the way from the camera to the wrist, how far off the wrist is, and the hand's turn. Each is a Kalman filter that takes the hand to keep its speed. All three are in the world's axes, so the phone turning changes none of them.
  - What the picture is sure of, across it, is trusted far more than what it is not: the distance and the tilt. A still hand is smoothed most.
  - A look far from what is expected (4 spreads in distance, 5 in turn) is not believed, unless four running, over 200 ms, say the same.
  - `smoothing` (0.5 unless given) sets how strong it is, and 0 turns it off. The fingers keep their "1 euro" filter, and the wrist is drawn as filtered.
  - On a video from a phone, at 30 looks a second (medians, before → after):
    - the wrist across the picture: 2.5 → 0.9 px;
    - its distance: 1.1% → 0.11%;
    - the palm's tilt: 1.5 → 0.3 degrees, and its turn about the line of sight 0.46 → 0.13 degrees;
    - steps of 12 degrees or more in the palm's facing: 11 → 1 of 403 frames.
- **The arm set once** (`ForearmGauge`):
  - It is set when four readings of the last two seconds, taken over half a second at least, agree within 10% of their middle.
  - It is never measured again while the hand is followed, nor when the hand is found again within 3 s near where it was lost. A new hand starts from an average arm: the 10 s memory of each side's arm and the easing are gone.
  - It is kept between 0.8 and 1.25 times an average arm's width.
    - On the video the arm read 1.19 to 1.33 with the palm up and 1.47 to 1.73 with the back up. A photo beside a card of known size made it about 1.1.
    - Drawn over the frames, the readings with the back up had caught the wrist widening into the hand, where a loose sleeve covered the arm further back.
  - Measures come every 200 ms, or 20 times as long as the last one took, now up to 600 ms (`measureEvery`). Four must fit in the two seconds kept: a device on which a measure took over 33 ms would never have set the arm, and a unit test failed under load that way.
  - On the video the arm is set 0.6 s in, at 1.25 (1.33 without the bound), and stays there.
- **The watch** (`docs/assets/quar-hands-looks.js`):
  - The case is a real watch's size again. The strap, its buckle and keeper, and the shadow on the skin are made round the arm as set, once for each hand (`strapFor`, `fit(arm)`). The case sits on the back of that arm, 2.7 cm behind the wrist.
  - Made as many times larger as the arm measured, the whole watch had stood 1.33 times too large on the sleeve's cuff in one frame of the video. Renders of that frame and others, before and after, went back to the user.
  - The watch is shown once the arm is set, or round an average arm after 1.5 s and 10 of the model's looks. Meanwhile the hint says "Measuring your wrist for the watch. Hold your hand still a moment."
  - Points' band shows where the strap goes, round the arm as set.
- **The hands module** comes to 139 KB (39 KB gzipped), from 109 (31).
- **Tests**:
  - SDK: 21 new, 715 in all.
    - Turns, and the camera's axes carried into the world.
    - The filter: a still hand's jitter taken out; a moving one followed without falling behind; a hand moved across the picture not taken for one coming nearer; a jump believed only once it lasts; no smoothing at 0.
    - The reading kept: through the model's moments on the other one; given up where the picture plainly says so, or the model for two seconds; a slight difference, or faded evidence, not counted.
    - A still hand kept on its picture, at the same share of its distance, while the phone comes nearer, and not moved by the phone turning.
    - The arm set from four readings over half a second, and for good; within its bounds; measured often enough where measuring is slow.
  - Site tests (still 145):
    - Each pose of the hands tests now starts afresh: the drawn hands are taken away until none is followed, and the page waits 3.2 s before the next pose, so that nothing is carried over from the pose before.
    - The test of hands lying tilted away also brings the camera 9 cm nearer a still wrist in nine steps: the same hand, the same arm, the same watch, on the wrist within a micrometre.
    - The watch's case is its own size (`scale` 1), and its strap goes round the arm as measured. Its case is seen 0.86 to 0.95 as large as it would be where it belongs: the error in the wrist's distance, now held to 20%.
    - Starting each pose afresh showed that the drawn hand lying palm up never had its arm measured. Its forearm leaves the wrist at a sharp angle to the hand's axis in the picture, and the arm is looked for straight behind the wrist along the hand: every reading was empty. It had passed by taking over the width the right hand of the pose before had been given, remembered for 10 s, and failed when that ran out under load. The test now lets that hand's watch go round an average arm, and says why.
- **Not tried on a phone yet.** The forearm is still taken to go straight on from the hand: where a bent wrist turns the arm away in the picture, the arm is not found or is read wider, and the watch lies along the hand rather than the arm.

### Toy railway (2026-12-15)

Asked for the same day: "a new demo with placing the toy - a kids small
railway with the trains running around. Stylish and high end."

- **`railway-demo.html`**, on the AR session in Three.js, as the rocket,
  the lungs and the heart are: a wooden railway of the demo's own design,
  about 90 by 57 cm, put down on level ground under an outline of its own
  footprint (dashed on the engine where the floor is only assumed), its
  front, the level crossing, towards the phone, and held by the session.
  Its real size where the world is in metres; on the engine before then,
  sized by how far away it is put, as if that were 1.6 m (put 1.6 units
  away it is drawn at its real size, twice as far twice as large; 0.3 to
  3 times). "Stop" and "Go", "Whistle" (made by Web Audio on the phone,
  only from the tap), "Move"; a tap on the view where the page is not
  shown over it places the railway, then stops and starts the trains.
  Held upright, the photo and record buttons stand low on the right, above
  the page's buttons.
- **The railway** (`docs/assets/quar-railway.js`): two loops of beech
  track that never meet, with routed grooves, the grain drawn once on a
  canvas and each piece a slightly different board. On the outer loop an
  engine with its tender and two carriages (navy and cream, lined in
  brass, the windows lit) runs round at 11 cm a second, through a tunnel
  in a hill stacked from six painted layers, over a level crossing whose
  barriers come down as it comes (their lamps flashing) and go up once it
  has passed, and stops at the station for about three seconds on every
  round;
  the signal at the end of the platform is raised just before it leaves.
  On the inner loop a small tank engine pulls a wagon of logs and one of
  blocks round the water tower, the other way. Wheels turn, the coupling
  rods move with them, steam puffs from the chimneys as they go (soft at
  its edges, one draw for all of it), and the trains keep real time where
  frames come seldom (steps of at most a twentieth of a second, up to half
  a second between frames). Its own
  light, the soft room the lungs and the heart reflect, and a shadow on
  the real floor or table. Static parts are merged by material, the wheels
  and rods are instanced: 35 meshes in all, none over 15,000
  vertices.
- Tests: on the engine in the made-up room (the dashed outline before the
  floor is found, then put down on the floor the engine found, sized by
  its distance, both trains running with every car within 1 mm of the
  middle of its track (0.024 mm at worst), stopped and started, the
  whistle, taken up),
  on IWER (nothing on a wall; on the table 0.85 m below at its real size,
  90 cm long, held within 1 mm while the phone walks, gone when the AR
  view ends), and at a desk in the made-up room (on the table, the signal
  raised as the train leaves and the barriers down as it comes and up
  again, the photo and record buttons clear of the readout and the page's
  buttons at seven phone sizes).
- Not tried on a phone: not how it draws there, nor its frame time, nor
  how the whistle sounds from a phone's speaker. The page says so.

### A-Frame and the toy ship on both phones (2026-12-15)

- **The A-Frame scene and the toy ship work on both phones**, the iPhone and the Galaxy A51, by the user's word ("It works on a phone. I've tried before.", then "A-frame example and the ship demo both on both of the phones"). The browsers, and on the A51 which AR ran, were not said; nothing was measured there.
- The landing page's answer to "Which 3D libraries does it work with?" still said A-Frame had not been tried on a phone. That answer, its structured data, the README, the A-Frame tutorial, `llms.txt`, and the Claude Code skill's limits and A-Frame reference now say where it has, and the skill's A-Frame eval no longer asks for an answer that says A-Frame is untried on phones.
- The skill also said there was no hand tracking, and that faces had been seen working only on an iPhone. It now names both modules, faces seen on an iPhone and an Android phone, hands tried on a phone.

### The strap fitted to the arm in the picture, and a hand's side kept steady (2026-12-15)

- **From the phone.** The second photo had the watch's strap on the wrist but narrower than it, and the user chose to have it fitted to the wrist seen. It was worked out on a video from an iPhone 13 Pro (one hand held palm up, turned over and back) and a photo of a hand beside a card of known size, which put the hand 6% nearer than placed.
  - In the video, while the palm faced the camera, the arm in the picture was 1.2 to 1.35 times as wide as an average arm placed at the wrist.
  - The model called the left hand a right one twice, for a moment each time.
- **The forearm measured in the picture** (`sdk/src/modules/hands/forearm.ts`, `Hand.forearm`):
  - **Where it looks**: along seven lines across the arm as placed, 1.5 to 4.5 cm behind the wrist.
  - **What counts as the arm**:
    - The palm's colour is taken from a small disc on it. Along each line, an edge is where the colour changes, either side of a middle that looks like skin.
    - Each edge has to run straight through at least four of the lines, and the two nearly side by side. What lies between them has to be skin over three quarters of its width.
    - A sleeve, a table or a patterned floor beside the arm is not taken for it. Where the edges are unclear, nothing is measured and the arm stays an average one.
  - **What it says**: how many times wider the arm is seen than an average arm would be where the hand is placed, from 0.6 to 1.8.
    - Readings come every 200 ms. Three that agree within 12% settle the width, which is eased in over 0.3 s and kept while no readings come.
    - Each side's last width is remembered for 10 s, for a hand found again.
  - **`Hand.forearm`** is `{ radii, measured }`: an average arm's half-width and half-thickness (`FOREARM_RADII`, 29 and 21 mm), made as many times larger as measured.
    - It makes up for a hand placed too far or too near, as well as for the arm itself. Placed too far, an average arm there would be seen narrower, and the arm is measured as much wider.
  - **Cost**: 0.6 to 2 ms a measure on this machine (7.5 ms the first time). It reads a picture of at most 80 px across: on the engine from the video itself, on the browser's AR from the camera's picture. `forearm: false` turns it off.
  - **On that video**: measured in 44 of 64 looks with a hand. It read 1.21 to 1.35 with the palm up, and 1.46 to 1.66 with the back of the hand up. Drawn over the frames, the edges it found lie on the arm's outline.
- **What goes round the arm**:
  - `HandOccluder` hides the forearm as wide as it was measured.
  - The demo's watch is made as many times larger, about the wrist, its case with its strap. It stays in proportion to the arm in the picture, and a hand placed too far still gets a watch as large as it should be.
  - On a drawn hand lying tilted away, the watch is now drawn at 0.93 to 1.03 of its size, against 0.86 to 0.96 before.
- **A hand's side kept steady** (`Hands.ts`):
  - The model's word on left or right is weighed over the last second and a half, and a hand changes side only when the balance is clearly for the other.
  - A hand lost and found again near where it was, within 3 s, keeps its side, with a new number.
  - `sideScore` is now how sure that balance is.
  - Played through the demo at its own speed on this machine, the video had its hand called a right one in 12 of 96 samples before, and in none after, under one number throughout.
- **The demo**:
  - Points draws the arm as wide as it was measured, with the band where the strap goes.
  - Its hint adds the arm: "…, its arm 1.3 times as wide as an average one." (or "its arm not yet measured").
  - "More" has a row "Forearm, measured in the picture".
  - The hands module comes to 109 KB (31 KB gzipped), from 79 (23).
- **Tests**:
  - SDK: 13 new, 694 in all.
    - The lines across the arm, for a palm facing the camera, one seen from its side, a thicker arm, a hand behind the camera, and points that make no hand.
    - The measure on drawn arms 0.75, 1, 1.3 and 1.6 times an average one, within 4%: shifted and slanting, on grain, stripes, a wooden floor and a white wall. Nothing measured on a dark or a pale sleeve, with no arm, or with one edge out of the picture.
    - The gauge: settling, easing, keeping a width, starting from a remembered one.
    - The side kept through half a second of the other word, and changed after a second of it. Carried over a short loss with a new number. A hand found elsewhere, or much later, takes the model's word.
    - The forearm: average until measured; 1.25 to 1.35 on a drawn arm 1.3 times as wide; kept when the pictures stop; off with `forearm: false`. The hider as wide as measured.
  - Site tests (still 145):
    - The hands tests hold the arm measured to within 15% of how wide the drawn arm is seen from the camera: 1.00 to 1.11 over three runs, on hands held up, lying tilted away, and on the browser's AR. The drawn forearm is as wide as an average arm but thinner (12 mm against 21), so seen from a side it is narrower, and the test allows for that.
    - Points' arm as measured, the watch made as much larger, the hint's arm against the hand's, and "More"'s row.
- **Not tried on a phone yet**. The measure, the watch it sizes and the steady side have been run only on this machine, on drawn hands and on one video and photo.

### The hands demo shows what it finds (2026-12-15)

- **Asked for from a phone**: "Can we make a version with the detected hand visible? I want to see what it detects". The request came after a second photo of the watch, on a hand held palm up.
  - The photo was taken with the hands placed afresh (below). Run here, the strap's ring as the new placing puts it spans 580 to 792 px of the photo's height, and the phone's strap 567 to 815 px with its own thickness. The placing before would have put it at 539 to 832.
  - The strap was on the wrist now, with its buckle on the inside, but narrower than the wrist.
- **A fourth look, "Points"** (`HandPoints` in `docs/assets/quar-hands-looks.js`), shows:
  - **The points**: MediaPipe's 21 points and the lines between them, coloured by finger. They are drawn over everything, at a size that stays the same on the screen near or far.
  - **The palm's facing**: an arrow out of the palm, the way the hands module takes it to face.
  - **The forearm**: the arm the watch is laid round, as it is placed, see-through, 12 cm back from the wrist. A band marks where the watch's strap goes.
  - **The hint**: where the hand is, in numbers: "Right hand, 46 cm away, its palm 10° from facing the camera."
- **Run on the two photos from the phone**, on this machine only:
  - On the palm-up photo the forearm as placed is about two thirds as wide as the arm in the picture. The hand is most likely placed further off than it is, and everything drawn on it comes out smaller.
  - On a drawn hand in the site tests the forearm as placed matches the drawn one.
- **What the site says**: the README, the landing page, `llms.txt`, the questions and the comparison with 8th Wall said the new placing had not been seen on a phone. They now say hands were tried twice: off the wrist the first time, on the wrist but drawn narrower than it the second.
- **Tests**: the main hands site test (still 145 in all) now also checks the new look:
  - every dot on its point;
  - the arrow out of the palm;
  - the band 2.7 cm back from the wrist;
  - the dots' size, in shares of the distance;
  - the hint's distance against the hand's;
  - nothing else of the other looks shown, and the hider off.

### Hands placed afresh: the watch on the wrist, at its size (2026-12-15)

- **From a phone**, the first report on hands (which phone and browser were not said): a photo of the hands demo's watch on a hand lying back up, seen at a slant, and the words "Watches are not on the wrist and the size is inadequate".
- **Why.** MediaPipe gives each hand twice: its 21 points as seen in the picture, and its idea of the hand's shape in metres. Until now that shape was only moved onto the points' lines of sight, never turned. But the model sees a tilted hand as more nearly facing the camera than it is, and flatter. On drawn hands lying tilted away, the palm came out turned 25 degrees towards the camera typically (48 at worst), and the hand up to 58% further off than it was. The watch stands on the hand's own axes, so it stood off the wrist; further off, it was drawn smaller.
- **Now, in three steps** (`handInCamera`, with the fitting in the new `modules/hands/fit.ts`):
  1. The model's shape, seen along the line of sight to the palm (the model looks at the hand as if it were straight ahead), is turned and moved onto where the points were seen. That gives a first distance.
  2. An average palm (`PALM_SHAPE`: the wrist and four knuckles of the WebXR input profiles' generic hands, mirrored for a left hand) is turned and moved to fall where the wrist and the four knuckles are seen. It starts from the model's own turn of its palm and is held a little to it (`PALM_HELD`). The picture says how far the palm is tilted and how far off it is. The model says which way it is tilted, which a nearly flat palm leaves open.
  3. The fingers hang from where they join the palm (the thumb from the wrist), lying against it as in the model's shape and turned with the palm.
  - Each point then goes on its own line of sight at its depth, as before, and a hand with fewer than 21 points is only moved, as before.
  - Hung as the first step turned the whole shape, the fingers of a drawn hand lying palm up once bent back away from the camera, since that step had found the shape's mirror image. Their points came out 32% of the distance astray, against 6% for the palm.
- **The pinch** is measured across from where the picture shows the two tips, at the distance found, and in depth from the model's own shape (`pointsApart`). On an average palm the placed tips need not touch when the model has them touching.
- **Measured on drawn hands**, from MediaPipe's own readings recorded in headless Chromium, before and after. Each figure is typical, with the worst in brackets.

  | Poses | Palm's facing off | Distance off | Points off in space |
  |---|---|---|---|
  | 32 lying tilted, as on a table or a bed | 25 (48) → 9 (20) degrees | 9.5% (58%) → 5.8% (15%) | 8.6% (63%) → 7.4% (22%) of the distance |
  | 24 facing the camera, turned to one side | 15 (66) → 12 (81) degrees | 3.2% (12%) → 6.5% (15%) | 6.1% (13%) → 7.3% (16%) |
  | The new site test's four, six looks each | 43 (68) → 9 (10) degrees | 25% (33%) → 11% (12.5%) | 25% (44%) → 13% (13%) |

- **What is left.** A palm facing the camera and turned to one side can still be read as turned to the other. The picture cannot tell the two apart there, and the model's own reading, which decides, is wrong on some drawn hands: 81 degrees at worst, 66 before.
  - On hands facing the camera the distance comes out longer than before (6.5% typically, against 3.2%). Part of that is where MediaPipe puts a wrist: about 2 cm further along the drawn hand than the drawn hand's own joint, and the knuckles about 1 cm, so the palm it sees is a tenth shorter.
  - How any of this comes out on a real hand has not been measured, nor seen on a phone yet.
- **Tests**:
  - SDK (7 new, 681 in all): the fitting (a turn to and from any line of sight, the turn that lays one set of points on another, a shape moved and turned onto its lines of sight from a start well off). A hand is put at its tilt and distance where the model's shape is turned towards the camera and flattened: within 5 degrees and 3%, its fingertips within 2% of their depths, where moving the shape alone leaves it more than 12 degrees off. The pinch reads touching tips as touching, however the hand is tilted. With fewer points than a hand has, a hand is only moved.
  - Site tests (1 new, 145 in all). Four drawn hands lying tilted away as on a table: two back up, one in a corner of the picture, one palm up. Each is put at its tilt (0.5 to 11 degrees off, under 15) and distance (5 to 12% long, under 15%), its points in space 4 to 13% of the distance off (under 15%), and steady (the palm's facing wandering at most 2.3 degrees over twelve readings, under 6). The watch's head stands within 0.04 to 0.09 of the palm's length, as seen, of where it belongs on the drawn wrist (under 0.2), drawn at 0.86 to 0.96 of its size (within 15%); five runs.
  - The hands tests wait up to 5 s for a hand let go a moment ago before reading it. Four pages running the model on the processor at once held each other up past the half second after which hands are let go, and a hand read at that moment was missing.
  - The six poses and two hands of the main hands test, before and after: in space 3.3 to 8.6% → 3.2 to 8.5% of the distance; distance within 6% → 10%; the palm's facing 3 to 20 → 0.5 to 24 degrees off. The model's points in the picture are as they were (5.4 to 6.8% of the palm's length).

### The site moves to engine.quar.pro (2026-12-15)

- The site is at `https://engine.quar.pro/`, a domain of its own, decided on 2026-12-14 and switched once its DNS record was in. GitHub Pages forwards the old address, `https://funwayhq.github.io/quar_engine/`, to it. Every page's canonical address, link preview and structured data, the sitemap, `llms.txt`, the tutorials' QR codes, the README, the SDK's README, the plugin's manifest and the starter name the new address.
- The QR code of the address, on the landing page and offered by the QR demos, is drawn again by the site's own encoder. The shorter address makes a version 2 code, 25 modules across, where the old one was version 3, 29; the site tests take the count from one constant and size the drawn code by it.
- **`robots.txt`**, written by the build: every page is open to crawlers (the tutorials' finished pages say for themselves that they are not to be indexed, which a crawler barred from them could not read), and it names the sitemap. A site at `funwayhq.github.io/quar_engine/` could not have one, since crawlers read it only at the root of a host. The build writes `docs/CNAME` from the site's address too, and a new site test checks both (144 in all).
- `documentation/DOMAIN.md` records what was done and what is left: "Enforce HTTPS" in the repository's Pages settings once GitHub has issued the certificate, the organization's verification of quar.pro, the repository's website in "About", and Search Console and Bing.

### Hands: the second optional module (2026-12-15)

Phase 9's second module, begun at the user's word "continue to the next topic". As with faces, a page that uses no module loads nothing more than before.

- **The hands module** (`docs/assets/quar-hands.js`, 57 KB, 17 KB gzipped, with its declarations in `quar-hands.d.ts`; built from `sdk/src/modules/hands/` by `npm run build:site`):
  - `Hands` rides on a session the page already has: the AR session, for the back camera, or the face session, for the front one. Given both, it looks in whichever runs. It is made before the tap, and the model begins to load at once.
  - Each hand: which hand it is (the person's own left or right, as the model tells it, and how sure), its 21 points in the session's world, the wrist and the middle of the palm with the hand's own axes, its distance, how open it is, and how far apart the tips of the thumb and the index finger are. A number stays with a hand while it is followed.
  - `attach(object, { hand, at })` keeps an object on a hand: at its wrist, its palm or one of its 21 points, by name or number, turned as the hand is, and hidden while that hand is not found. `HandOccluder` hides what is behind the hand and the forearm.
  - **Where a hand is.** MediaPipe gives each hand's points twice: where it saw them in the picture, and in metres about the hand's middle. The second set is made the size of an average hand (`HAND_SIZE`: 9.8 cm from the wrist to each knuckle), then moved until it falls where the first was seen through the camera's lens; that gives the hand's distance. Each point is then put on its own line of sight at the depth found for it, so that what is drawn on a hand lies over the picture of it. Without the fixed size, the drawn hand seen from the back came out half its size, and so at half its distance.
  - The points are smoothed (a "1 euro" filter, `smoothing`, 0.5 unless given), which takes out the model's jitter while a hand is still and little of its motion.
  - The model runs on the graphics chip where the browser has WebGL 2, otherwise on the processor, and falls back to the processor if the graphics chip fails, as for faces. `details` gives its time a frame, the frames looked at a second and the hands found; `loading` and `onLoading` say how far it has come.
  - A-Frame: `registerHandsAFrame(AFRAME, options)` registers `quar-hands` (on the scene, beside `quar-ar` or `quar-face`), `quar-hand` (an entity kept on a hand, at its wrist, palm or a point) and `quar-hand-occluder`; `aframeHands(scene)` gives the scene's hands.
- **MediaPipe's hand model, hosted with the site**: `docs/assets/models/hand_landmarker-float16-1.task` (7,819,105 bytes, Apache 2.0, its terms beside it), fetched and checked by `npm run vendor:mediapipe`. The runtime is the one the face module uses (0.10.35). A first visit to the hands demo downloads about 11 MB.
- **The sessions hand a module the camera's frames**: `cameraFrame()`, on the AR session and the face session, is the camera's new frame in the frame being drawn, with its lens and where the camera was.
  - On the engine, the camera's video itself, every camera frame, tracked or not, seen through the lens the tracker assumes, from where the camera is drawn from.
  - On the browser's AR, the camera's picture, once the session has learned which way up it comes. That needs `cameraPicture` and camera access.
  - In the desktop preview, nothing: it has no camera.
  - The face session can run without faces (`faces: 0`): the front camera alone, with its mirrored view, photos and video, and no face model loaded.
- **The engine reads the camera's picture only while the page asks for it.** A page made with `cameraPicture` that has asked for no picture in the last 1.5 s costs nothing; on a Galaxy A51 a read took about 41 ms. The first ask after a pause finds none, and the next frame tracked has one. On the engine the hands demo reads no pictures at all: there the hands are looked for in the video itself.
- **The hands demo** (`hands-demo.html`, with `docs/assets/quar-hands-looks.js`):
  - Three looks, switched at the foot of the view:
    - **a watch on the wrist**, telling the time: a dress watch in yellow gold, 39 mm across, with a fluted crown set with an amethyst, an aubergine sunburst dial that catches the light in a bar as the wrist turns, applied gold markers and the site's mark, faceted hands, a seconds hand that sweeps in eighths of a second, the date, a domed crystal, and a plum alligator strap with its buckle on the inside of the wrist and its shadow on the skin. Made more high end at the user's request: "Let's make the watch more high end for this demo". The hand hides its face while the palm is turned to the camera, and the hint says to turn the hand over;
    - **a little flame over an open palm** (the user's choice, from those offered): it catches when the hand opens palm up, and goes out with a puff of smoke when the hand closes or turns over;
    - **sparks from the fingertips**, and a burst when thumb and finger touch.
  - The back camera first (the user's choice), with a button for the front one; at a computer, the front camera comes first.
  - Photos and video, from whichever camera runs.
  - "More": the camera in use, where the model runs, its time a frame, the frames looked at a second, and the hands found with how sure the model is of each.
  - While the model comes, the start screen says how far it has come, with a hand drawn in dots that light as the bytes arrive, as the face demo does with a face.
  - The page says that the picture is looked at on the phone and sent nowhere, and that sizes and distances are those of an average hand. The landing page links it beside the face demo.
- **Lights over the camera's picture.** The flame, its glow and the sparks are added to the picture, and leave the canvas's transparency as it is. Three.js's additive blending adds to the canvas's alpha as well, and the page's canvas is laid over the camera's video, so each spark darkened the picture under it by more than it lit it: sparks showed as dark specks. Their colours are now given as the shader writes them (they had come out darker than chosen), and the sparks are larger, each with a white core.
- `quar-demo.js`: `prepareHands` (one renderer, scene and camera with two sessions, the back camera's and the front's, and the hands on both), `handsOptions` and `HANDS_FILES`. `wireSessionStart` and `wireCapture` serve a page with more than one session.
- **Faces on Android**: the face demo works there, in the user's words "face demo working on Android" (2026-12-15). Which phone and browser were not said. The landing page, its questions, `llms.txt`, the comparison with 8th Wall (its statements about 8th Wall read again from its sources the same day, and all still stand) and the Claude Code skill's limits now say faces have been seen on two phones, and hands not yet on any.
- **Tests**:
  - SDK (28 new, 674 in all): where a hand is put from the model's two sets of points (each point on its line of sight, every hand taken for an average one, nothing behind the camera), carried into the world by where the camera was; its axes, the palm and how open it is; following hands from look to look under one number, and letting them go when frames stop; smoothing; attaching; how far loading has come and a file that cannot be fetched; falling back to the processor; looking in whichever of two sessions runs; the hider; the A-Frame components. `cameraFrame()` on each back end, and the face session without faces, are tested only through the site tests below.
  - Site tests (5 new, 143 in all). The camera shows the generic hands of the WebXR input profiles (`@webxr-input-profiles/assets` 1.0.20, MIT, now a devDependency of the site tests), with forearms, drawn by WebGL as a camera of known lens sees them, in front of a speckled wall that stands still, so every point is known in the picture and in space. MediaPipe runs on the processor there.
    - The hands demo, at six poses of one hand (palm on, turned 30 degrees, tilted, its back to the camera, the left hand aside, further off), with both hands, and on the front camera: the hand found on its side, its points on average 5.4 to 6.8% of the palm's length from where they are drawn, in space 3.3 to 8.6% of the distance, the distance within 6%, the palm's turn within 3 to 20 degrees. The watch sits on the back of the wrist and turns away with the palm, the flame lights over an open palm and goes out with a puff when it turns over, the sparks fly and a pinch bursts them, "More" reads, a photo is taken, and the cameras switch.
    - How far the model has come, on a network slowed to 1.5 MB a second: counted up in steps on the start screen, with the hand in dots, and over the view.
    - The A-Frame components, on a page of the test's own: a ball on the tip of the index finger drawn within 0.02 px of MediaPipe's point, which lies 6% of the palm's length from the drawn tip; the hider hiding; the ball and the hider hidden once the hand leaves the view.
    - The hands demo on the browser's own AR, emulated by IWER, with a picture of the drawn hand as the emulated camera's picture, 30 cm wide and half a metre ahead: no hand is looked for, and the page asks for a little turn of the phone, until the session has learned which way up the picture comes; then the hand is found, its points 5.5% of the palm's length from the lines of sight through the picture.
    - The hands demo also starts with Chromium's fake camera, as every demo does.
  - CI checks that `quar-hands.js` and `quar-hands.d.ts` are the build of their sources.
  - With nothing behind the drawn hand at first, the engine took a hand that turned for the camera going round it (0.25 units and 11 degrees), and the hand was then placed wrongly: hence the wall, and a check at every pose that the camera stays where it began (within 0.02 of the world's units and a degree; it stays exactly there).
- **Not tried on a phone.** Everything here ran in headless Chromium on a laptop, on drawn hands, with MediaPipe on the processor: 82 to 116 ms a frame for the model there, and 4 or 5 frames a second looked at, with the page and the drawn hands drawn by the processor too. The graphics chip path, Safari, the iPhone and the Galaxy A51 are untried, and so is how the looks sit on a real hand. On the browser's AR the hands have been tried only on IWER; there they need camera access, which only some phones grant, and a little turn of the phone before the first hand is found (once per device: the way up is then remembered).

### Faces on an iPhone, and how far the face model has come (2026-12-15)

- **On an iPhone**: with MediaPipe's WebAssembly in place (the entry below), the face demo works, in the user's words "it works now". Which looks were tried, where the model ran and its time a frame were not said. Not yet tried on Android.
- **Asked for then**: "Would be good if the face demo would have a preloader. It's boring to wait with a static page."
- **The demo**: while MediaPipe's runtime and the face model come (15 MB, about 7 over the wire, on a first visit), the start screen says how far they have come, in words and on a bar. Beside them, MediaPipe's own mean face is drawn in dots that light from the brow down as the bytes arrive, with a line where they have reached. It turns a little from side to side while it waits, and stands still facing out once the model is ready. While the model is being started, a line runs down the face. A camera started before the model has come shows the same over its view: the face in dots, still, where a face held at arm's length is seen, and the hint's foot filling; the dots fade once the model is ready. Where the visitor asks for less motion, nothing turns or runs.
- **The face module says how far loading has come**: `FaceSession.loading` (`stage`: fetching, starting, ready or failed; `received` and `total` bytes; `share`) and `onLoading(callback)`.
  - The session now fetches the WebAssembly itself, at the same time as the model, counting both, and hands it to MediaPipe from memory, so it is fetched once. Before, the model and then the WebAssembly were fetched one after the other.
  - A file that cannot be fetched is named: "What runs the face model could not be fetched (404 for ...)", where MediaPipe's own message said "both async and sync fetching of the wasm failed".
  - A server that compresses a file gives its compressed length, which is not what the page reads, so the page may give the sizes (`mediapipe.wasmSize`, `modelSize`); the site's demo does. Without them, from a compressing server, `total` and `share` stay null while the files come, and the demo says how many megabytes have come.
- Tests: SDK 3 new (646); site 1 new (138). On a network slowed to 1.5 MB a second the start screen counted 0, 3, 5, ... 21% in steps with the dots drawn; a camera started meanwhile shows them and the progress, and both go once the model is ready.

### MediaPipe's WebAssembly, left out of the commit (2026-12-15)

- **What happened.** Opened on an iPhone, the published face demo said "The face model did not start (Aborted(both async and sync fetching of the wasm failed)...)". The site had no `vision_wasm_internal.wasm`: `.gitignore`'s `*.wasm` rule had left it out of the commit, and the live address gave a 404. Every test had passed, on the copy in the working folder.
- **Fixed.** `.gitignore` lets the WebAssembly the site serves through (`!docs/assets/vendor/**/*.wasm`), and the file is committed.
- **So that it cannot happen unseen again**:
  - the site tests' server (`tests/site/serve.mjs`) serves `docs/` as a commit carries it, and does not serve files git ignores (`ignoredByGit`), saying which;
  - a new test fails if any file in `docs/` is ignored by git.
- Site tests: 1 new (137 in all).

### Faces: the first optional module (2026-12-15)

Phase 9 of the plan, its first module. A page that uses no module loads nothing more than before: the engine and `quar-sdk.js` are unchanged and gain no tracking.

- **The face module** (`docs/assets/quar-face.js`, 108 KB, 33 KB gzipped, with its declarations in `quar-face.d.ts`; built from `sdk/src/modules/face/` by `npm run build:site`):
  - `FaceSession`, shaped like the AR session: made before the tap, started from it (`start()` opens the front camera first, while the tap still counts), `onFrame`, `end()`, `photo()` and `record()`, and `loop: 'page'` with `beforeDraw` / `afterDraw` for a page that runs its own frame loop.
  - The camera's picture is drawn by the renderer as the scene's background, uploaded in the same task as its faces are found, so the two always belong to one frame. The page shows it as a mirror would (the canvas and the video turned by CSS). The session's world is the camera's, in metres, unmirrored: the camera at the origin looking along -Z, Y up.
  - Each face: its place and turn, its 478 points in metres, the points in the picture, and 52 expression weights. `attach(object, { face, point })` keeps an object on a face, or on one of its points, and hides it while that face is not found.
  - `FaceMesh`, the face's surface to paint, in MediaPipe's texture layout of its mean face, its eyes and mouth open or closed, lifted off the skin if asked. `FaceOccluder` hides what lies behind the head: the face's surface and an ellipsoid the size of an average head, kept at least 4.8 mm behind every point of the mean face (`HEAD_SHAPE`). Both draw nothing until a face is found.
  - The model runs on the graphics chip where the browser has WebGL 2, otherwise on the processor; on `delegate: 'auto'`, a model that fails on the graphics chip is made again on the processor.
  - A-Frame: `registerFaceAFrame(AFRAME, options)` registers `quar-face` (the scene's face session), `quar-face-anchor` (an entity held on a face or one of its points), `quar-face-paint` (the face's surface painted with a picture, a canvas or a video, laid over the skin or multiplied into it) and `quar-face-occluder`.
- **Google's MediaPipe, hosted with the site.** The runtime is `docs/assets/vendor/mediapipe/0.10.35/`: 11.2 MB of WebAssembly (3.3 MB gzipped) and its loader. The face model is `docs/assets/models/face_landmarker-float16-1.task`, 3.8 MB. Both are Apache 2.0, and their terms are beside them. `npm run vendor:mediapipe` (`sdk/vendor-mediapipe.mjs`) copies them and checks every file against its SHA-256. A first visit to the face demo downloads about 7 MB.
  - **Why 0.10.35, and not the newest (1.4.0).** From 1.0.0 on, MediaPipe's tasks send Google metrics from the visitor's browser, to `odml.pa.googleapis.com`, every minute and when a task closes. Google's notice asks pages to get their visitors' consent first. 0.10.35 is the last release without it. On the drawn head it found the same points and pose as 1.4.0, to every digit compared. Chosen by the user on 2026-12-15. The vendoring script refuses a runtime that names that address.
  - Both are named by their version and never changed in place, so pages name them without the site's version tag, and a browser keeps them between publications of the site.
  - It needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later): MediaPipe's build without it is not hosted, and the session says so.
- **Photos and video come out as others see you**, the right way round, while the page shows the camera as a mirror would. Chosen by the user on 2026-12-15.
- **The face demo** (`face-demo.html`, with `docs/assets/quar-face-looks.js`):
  - three looks, switched at the foot of the view:
    - round gold glasses and a top hat, which lifts when the eyebrows rise, with the head hiding what is behind it;
    - a gold mask, painted in the face's own texture layout, so that it moves with every expression, with feathers at the temple;
    - make-up (lipstick, blush, eyeshadow and eyeliner) multiplied into the picture of the face, in three sets of colours;
  - photos and video;
  - "More": where the model runs, its time a frame, how many frames a second it looks at and the camera gives, the picture's size, the faces found and the strongest expressions.
  - The page says that the picture is looked at on the phone and sent nowhere, and that sizes and distances are those of an average face. The landing page links it under "Recognise what is in view".
- `quar-demo.js`: `prepareFaceSession` and `faceSessionOptions` (`?delegate=gpu|cpu`). The start button's wiring serves the face session as well. An error from the face module is shown with its own message: the module carries its own copy of the session's error class, and it is told by name.
- The A-Frame helpers that both sets of components use moved to `sdk/src/session/aframeScene.ts`; the session's components are unchanged.
- **Fixed before it shipped: a black picture.** A plain `Texture` of the camera's video was given storage the size of the video element's `width` and `height` attributes, which are zero, and nothing was uploaded. The picture is now a `VideoTexture`, which Three.js uploads at the video's own size.
- **Tests**:
  - SDK (22 new, 643 in all):
    - the mean face;
    - the pose and points from MediaPipe's matrix, and the crop and field of view as shown;
    - the session with a stand-in model: the picture, the mirror, the camera, attaching, falling back to the processor, a browser without SIMD, ending and starting again, both loops, and its messages;
    - the mesh and the hider;
    - the A-Frame components.
  - Site tests (3 new, 136 in all). The camera is a drawn head: MediaPipe's mean face with eyes, brows and lips painted on, drawn by WebGL as a camera of known lens sees it, so every point is where the drawing puts it. MediaPipe runs on the processor there.
    - The face demo, at five poses (facing, turned 25 degrees, nodding and tilted, near and aside, further off): its points lie on average 2.9 to 3.7% of the distance between the eyes from where they are drawn, its distance is within 1 to 3.5%, and its turn within 0.4 to 6.5 degrees. A face to the camera's right is at +x. The looks are laid on the face and switch, "More" reads, and a photo shows the face on the side the camera saw it, where the page shows it on the other.
    - The A-Frame components, on a page of the test's own: a ball on the tip of the nose drawn exactly on MediaPipe's point, which lies 7% of the eye distance from the drawn tip; the face painted; the head hiding; A-Frame's camera freed; a photo; the ball hidden when the face leaves the view.
    - The face demo also starts with Chromium's fake camera, as every demo does.
  - CI checks that `quar-face.js` and `quar-face.d.ts` are the build of their sources, as it does for `quar-sdk.js`.
- **Not tried on a phone.** Everything here ran in headless Chromium on a laptop, with a drawn head, and MediaPipe on the processor: 27 to 29 ms a frame there for the model alone, and 3 frames a second looked at, with the page and the drawn head both drawn by the processor too. The graphics chip path, Safari, the iPhone and the Galaxy A51 are all untried, and so is how the looks sit on a real face.

### A site test that read a table wrong on a busy machine (2026-12-14)

- **What happened.** The site test "hit testing: on a table the ring says how high it is above the floor" read the made-up room's 75 cm table 44 cm high once on CI (`65a5593`). Six at once on a laptop, it read 19 and 26 cm in 2 runs of 12. In a third run its two reads of the ring's words fell either side of a change, and the height came out as nothing.
- **Why.** The made-up room's camera moved by the clock. Six at once, the page drew five or six pictures a second, and the tracker took two to five of them, unevenly: up to two thirds of a second apart, with the camera that much further on each time. The tracker does poorly on such frames near things close by (below).
- **What changed, in the test only.**
  - The room in that test moves on a thirtieth of a second for each picture drawn (`cameraInRoom(page, 35, { table: true, paced: true })`), as a video played frame by frame would. A busy machine now slows the room down, rather than have the camera jump between the tracker's frames. A room with the motion sensor (`sway`) still goes by the clock.
  - The test reads the ring's two texts at once.
  - It waits up to two minutes (it was 30 s) for the floor beyond the table's edge: on a busy machine a paced room is slow to get there (eight at once, 3 runs of 12 took longer than 30 s).
  - Paced, 36 runs six and eight at once read the table 64 to 85 cm high, and all 12 runs with the longer wait found the floor.
- **Measured in simulation** (`tests/tracker_ground_truth.rs`). The site tests' room with its table is rebuilt there, camera only, with the orientation sensor, and what the hit-testing page would read off each frame (`page_reading`).
  - Twelve sets of uneven gaps at fifteen frames a second: the table read 61 to 73 cm, the orientation within 1.13 degrees, and the floor beside the table was never read as raised.
  - At ten a second, one set of twelve read the table 97 to 99 cm.
  - At eight, two read the floor beside it 8 or 9 cm up.
  - At three, seven never read the table, and two read the floor beside it 12 and 22 cm up.
  - A new test holds the first of these at fifteen a second, and `report_frames_let_go` prints them all (`QUAR_RATES`, `QUAR_SEEDS`, `QUAR_STALLS`).
- **Not changed: the engine.** The leap guard (`farthest_step`) and the blur allowance (`BLUR_SHARE`) count frames given, not time. A version that counted both by time was tried: the allowance multiplied by the camera's frames since the last (the time since, over a thirtieth of a second, at most 30), and the blur measured per camera frame. At thirty frames a second it changed nothing, and at eight it moved the worst orientation errors by under 0.2 degrees either way. At three a second it held back no frame where the engine held back 29 in eight sessions, and the orientation's worst error to 8 s came to 1.4 degrees on average against 2.0. The table was still read wrong or not at all in most of those sessions, so it was left out.
- Rust tests: 1 new ground-truth test (97 in all), and one report.

### The words searched for, and QUAR beside 8th Wall (2026-12-14)

The rest of phase 8.

- **The words people search with.** They are "web AR SDK", "markerless AR in the browser", "WebAR on iPhone" and "8th Wall alternative".
  - The landing page's title is now "QUAR Engine: an open-source WebAR SDK for markerless AR in the browser", and its heading "Markerless AR in the browser".
  - Its lede and its description for search results name the WebAR SDK, the iPhone and Android.
  - The iPhone question's answer says that a WebAR page made with QUAR runs in Safari on an iPhone.
  - A new question asks "Is QUAR an alternative to 8th Wall?".
  - `llms.txt` and the README's first lines say the same.
- **QUAR Engine and 8th Wall, compared** (`docs/compare/8th-wall.html`, from `site/compare/8th-wall.md`):
  - What it covers. A table sets the two side by side: licence, history, image targets, faces, the sky, hands, AR tied to places on a map, distances in metres, and the hosted platform and editor. Then come sections on 8th Wall's world tracking and its binary's licence, where 8th Wall is ahead, what QUAR brings, what QUAR does not have, and coming from 8th Wall.
  - Its sources. The page says that QUAR's makers wrote it. Everything it says of 8th Wall is taken from five of 8th Wall's own pages and one article in Road to VR. Each is listed with its link, as it read on 14 December 2026.
  - Its date. The page shows that date, and gives it in its structured data (an `Article`, with `dateModified`).
  - What it leaves out. Where 8th Wall's pages say nothing (which browsers it supports, whether it uses WebXR, its size), the table has no row, rather than a guess.
  - Where it is linked: the landing page's questions and its foot, the README, the sitemap, and a "Comparisons" section of `llms.txt`.
- **How it is built.** `scripts/site_compare.py` builds a comparison with the tutorials' Markdown and reading layout.
  - That Markdown now has tables: a header row, a `|---|` line, then rows each named by its first cell, with `<th scope>` throughout.
  - A comparison must have a `## Sources` heading and the day it was `checked`.
  - A page in `docs/compare/` without a source fails the build.
- **Fixed: the tutorials' index on a wide screen.** From 64rem up, its heading and lede lay on top of its text, as the comparison's did at first. A tutorial's two columns were laid out by grid areas named on every page of text, and a grid without those areas puts everything named for them in the same cell. The areas are now named only on the pages that have them. The accessibility checks at a laptop's width could not see this; a test now does.
- **Site tests** (5 new, 133 in all):
  - the comparison's checks:
    - it is dated under its heading and in its structured data;
    - every row of its table is named;
    - every page elsewhere that it links to is one of its sources, or the project's own;
    - its links on the site lead somewhere, and nothing is loaded from elsewhere;
  - the landing page links it from its questions and its foot;
  - axe on it at both widths. It is also in the sitemap, in `llms.txt` and in every page's being-found checks;
  - at a laptop's width, each page of text has its heading above its text, and a tutorial has its finished page beside the text.

### The project's documents in a folder of their own (2026-12-14)

- The product requirements, the sprint plans, the notes on ORB-SLAM3 and how to record a session moved from `docs/` to `documentation/`. GitHub Pages publishes everything in `docs/`, Markdown included, so they were pages of the website; `docs/` is now the website alone. The repository is public, so they are still public there. `CONTRIBUTING.md` links the new place.
- Phase 9's decisions are recorded in `documentation/OPTIONAL-MODULES.md`: faces, hands and the sky as optional modules outside the core, run by Google's MediaPipe, faces first. Nothing of it is built yet.
- How the site moves to a domain of its own, `engine.quar.pro`, once its DNS record is in: `documentation/DOMAIN.md`. Nothing is switched yet.

### Being found (2026-12-14)

Phase 8 of the plan. Search engines, apps that show a preview of a shared link, and AI assistants are now told what each page is, and what QUAR is.

- **What each page says about itself**, written by the build (`scripts/site_found.py`):
  - a description of its own: a demo's new `description:` line in its source, a tutorial's summary;
  - its address on the site (canonical);
  - a link preview (Open Graph, and Twitter's card): its title, its description, and one picture for the whole site. The picture is the toy rocket standing on the made-up room's table, beside the logo (`docs/assets/quar-preview.jpg`, 1200 by 630). It is made by `tests/site/make-preview.mjs` from the desktop preview, never from a camera;
  - structured data (JSON-LD): the landing page as source code (MIT, the repository, its languages) with its questions and answers, each demo as a web application, each tutorial as a technical article in a series, and their index as a collection.
- **Questions on the landing page** (`site/questions.md`, built into the page between `<!-- [questions] -->` lines, and into its structured data in the same words): does it need an app, does it work on an iPhone and on Android, markers, size, the camera's picture, cost, libraries, how to start, what it does not do yet. The answers say what has been tried on a phone, and when.
- **`docs/sitemap.xml`** lists the landing page, the tutorials and the demos.
  - The tutorials' finished pages are marked not to be indexed (`noindex`): the tutorial is the page to find.
  - The sitemap has no dates. A page's last change is the commit that holds the sitemap, which the sitemap cannot name.
  - There is no `robots.txt`: crawlers read it only at the root of a host, and the root of `funwayhq.github.io` is not this site's. The sitemap has to be handed to Google and Bing by hand.
- **`docs/llms.txt`** (llmstxt.org), from `site/llms.md` and the pages. It says what QUAR is, what it does and where it has been tried, with dates, and what it does not do yet. It links the questions, the README, the SDK reference, the changelog, the Claude Code plugin, every tutorial and every demo.
- **The landing page**: its title is now "QUAR Engine: markerless AR in the phone's browser", and its "Works today" list no longer gives a test count that had gone stale. The README's test counts were stale too (541 and 94 Rust tests, 474 SDK tests on the badge): now 544, 96 and 621.
- **Accessibility**:
  - the demos' stage is now the page's `<main>`, and the tutorials' finished pages wrap their stage and start screen in one;
  - the landing page's code can be reached with the keyboard where it scrolls sideways;
  - axe (`@axe-core/playwright` 4.14.1, a devDependency of `tests/site`) finds nothing on any page, at a phone's width or a laptop's. It checks WCAG 2.1 A and AA and its best practices, on the demos as their start screens show them.
- **Site tests** (12 new):
  - every page's title, description, address, preview, structured data and heading;
  - the sitemap against the demos and the tutorials, and `noindex` on the finished pages;
  - the questions against their structured data;
  - `llms.txt`'s links: the site's own fetched, the repository's checked against the checkout;
  - axe on every page, at both widths;
  - the landing page's weight. Its first view must stay under 160 KB (about 115 now). Everything it loads in its first seconds, the engine for the live tracker included, must stay under 1.25 MB unzipped (about 0.96 now; GitHub Pages sends about 40% of that).

Not done, because it needs the owner of the site:

- a domain of its own, best decided before search engines have learned the current address;
- the searches that matter most;
- proving to Google Search Console and Bing Webmaster Tools that the site is theirs (a tag in the landing page's head, or a file);
- the repository's description, topics and preview picture, which are set in GitHub's settings.

### Tutorials (2026-12-14)

Asked for on 2026-12-14: "I want to add some tutorials pages to the site".
The answers to the plan's questions: for web developers new to AR, all
nine written before any is published, and a starter folder to download.

- **Nine tutorials** (`tutorials/` on the site), each a page of text with
  a finished page beside it: your first AR page (a cube in the room);
  floors and tables; a photo hung on a wall; coaching, and real sizes (a
  measuring tape); a tower on a QR code; a frame on a picture, or a label
  round a bottle; photos and video; the same in A-Frame; and the engine
  by itself, with recording a session to report a tracking problem. They
  teach the SDK's session, and say on each page what has and has not
  been tried on a phone.
- **Built like the demos.** The text is in a small subset of Markdown
  (`site/tutorials/*.md`) and the finished pages are plain HTML
  (`site/tutorials/pages/`). `scripts/site_tutorials.py`, called by
  `scripts/build-site.py`, writes `docs/tutorials/` and
  `docs/tutorials/try/`, with version tags. **Every piece of code the text
  shows is cut from its finished page** by markers when the site is
  built, so the two cannot drift apart. The build fails on a marker the
  page lacks, on a line of shown code longer than 70 characters (it would
  scroll sideways on a phone), and on a path in a finished page that the
  starter does not have.
- **A QR code of each finished page's address**, drawn by an encoder of
  the site's own (`scripts/qr_svg.py`), shown beside the text on a laptop
  so that the page can be opened on a phone; a link to try it in the
  made-up room where the page can run there.
- **The starter.** "Download the starter" on the index puts a zip
  together in the browser (`docs/assets/quar-starter.js`) from the site's
  own files: the SDK's bundle and declarations, the engine and its
  worker script, Three.js, A-Frame, their licences, a README, and the
  finished page of every tutorial with paths that work in the folder.
  Nothing is added to the repository, and the download always matches
  the site.
- **`TargetAnchor` and `PictureWay` moved into the SDK**
  (`sdk/src/session/targets.ts`, 10 tests, a README example compiled by
  `readme.ts`), since the QR code and picture tutorials need them; the
  demos take them from the bundle. The plan said the same of
  `wireCapture` and `showHint`; they stayed in the demos' script, and the
  tutorials show the few lines of DOM code they need instead, which a
  reader can change.
- The landing page has "Tutorials" in its navigation and a line in its
  code section.
- **Checks.** In the site tests (35 for the tutorials):
  - the landing page links the index, and the index lists every
    tutorial;
  - each text page has one heading, no sideways scroll on a phone,
    links that load, the QR code's label naming its page, version tags,
    and nothing requested from another server;
  - the starter is downloaded, unpacked, compared with the finished
    pages, then served by itself and run (the first page and the A-Frame
    page, the engine in a worker, nothing from another server);
  - each finished page runs on the engine in a made-up room, in the
    desktop preview where it can, and on IWER where it places things;
    the QR code and the picture with the emulated camera, on the engine
    and in the browser's AR, and the bottle's label found 30 cm away
    within 10%.
  The built package's test reads every tutorial's QR code with the
  engine's own reader, and finds its finished page's address.
- **Found on the way**: the QR finder counts a pixel exactly at its
  threshold as light, while Otsu's threshold is the top grey of the dark
  class. In a drawn picture whose dark modules are all one grey, on a
  wall of 150 grey or lighter, the threshold lands on that grey and no
  code is found (with one pixel of 25 grey added anywhere, every one
  reads). A camera's picture has no such flat greys, so it is left as it
  is; the tutorials' test draws on a wall of 128.
- **Not tried on a phone**: none of the finished pages. They are made
  from code that has been, as far as the known limits say, except the
  A-Frame page (A-Frame has not been tried on a phone).

### The heart drawn whole on an AMD graphics chip (2026-12-14)

Reported the same evening with a screenshot: "the heart example in the
desktop mode is broken". In the made-up room, with "Outside" chosen, the
heart looked cut open: dark splinters over the muscle, the chambers showing
through, the coronary arteries hanging where the wall should be.

- **What it was.** The Mac it was seen on has two graphics chips, an Intel
  UHD 630 and an AMD Radeon Pro 5300M. Headless Chromium drawing through
  Metal on the AMD chip shows the same picture; on the Intel chip, and in
  SwiftShader (which the site tests use), the heart is whole.
  - The page's own state was right on the AMD chip: no cut, no turn, the
    reveal finished, the clipping planes far away.
  - With the heart's shaders replaced by a plain Three.js material the
    surface was still torn, so the shaders were not at fault.
  - The same surface without an index drew far worse, though it is the
    same triangles.
  - A plain Three.js page with no QUAR in it does the same: a sphere of
    73,453 vertices draws whole, one of 84,693 loses its last rows, one of
    130,333 keeps only its top. Waiting ten seconds changes nothing. With
    the large sphere's triangles listed in reverse order its bottom is
    drawn and its top is torn; with its vertices numbered from the last it
    is torn all over.
  - So on that chip, as far as these tries show, what lies far enough into
    a large buffer comes out wrong when drawn. It is not the 32-bit
    indices: the large sphere drawn in parts of 32,000 vertices comes out
    whole with 32-bit indices as with 16-bit.
  - Where it begins depends on the page: in the heart's page the lighter
    surface (55,184 vertices, largest buffer 1.33 MB) broke as well, while
    its vessels (buffers of 252 KB at most) drew rightly.
- **The fix.** The heart's surface is handed over by its worker in pieces
  of at most 16,384 vertices (`inPieces`, `PIECE_MOST` in
  `docs/assets/quar-heart.js`), each with buffers of its own (262 KB at
  most) and 16-bit indices, and drawn as a group of meshes; so is its cut
  face. A vertex on the edge between two pieces is in both: 7 pieces and
  110,316 vertices for the 104,878 of one mesh (4 and 57,192 for the
  lighter drawing), the same 210,216 triangles. Cutting takes 18 ms (7 for
  the lighter drawing) in Node on a laptop.
- On the AMD chip the heart is now whole outside, see-through and cut
  open, at both levels of detail, and beside the healthy one in "Compare";
  it looks as it does on the Intel chip and in SwiftShader, where it was
  whole before as well. The lungs (189 KB at most to a buffer), the AR
  cube and the rocket drew whole on the AMD chip without any change; the
  other placing demos have no buffer over 32 KB.
- Tests: the heart's engine and desk tests check that the surface comes in
  pieces and that no buffer of it is larger than 16,384 vertices' worth.
  The site tests draw with SwiftShader, which never showed the fault, so
  they cannot see it come back; the size check is what guards it.
- Not tried: the user's own browser (which one is not known), Safari on
  the AMD chip, other AMD chips, and what the extra draws cost on a phone
  (seven for the surface where there was one, and as many for its shadow
  and for its cut face).
- The site tests counted how far the heart had beaten by adding up the
  phase's steps between looks, and a step of more than a whole beat (a
  frame that took longer than one, where the processor draws the shader)
  counted as a fraction of one: CI once found 1.97 beats where more than
  2 were wanted. They now count what the page asks of the heart, frame
  by frame (`delta / period`).

### The heart sounds on the audio thread (2026-12-14)

Asked for the same evening: "Heart demo: can we add the sound of the
heart beating? Should be generated and played in a separate thread", and,
while it was being made, "the sound is one and the same on every beat, we
can generate it once and just replay it".

- The heart had a sound already, made on the page's own thread: a frame
  that crossed a valve's moment built oscillators and a buffer of noise
  for it. A sound came only with the next frame drawn (on a phone tracking
  at 8 to 30 frames a second, up to a frame late), and a page held up
  dropped the sounds or bunched them together.
- **Now each sound is made once and played at every beat on the
  browser's audio thread** (`docs/assets/quar-heart-sound.js`, a module
  for an AudioWorklet). The audio thread makes the three sounds when it
  starts the module (10 to 16 ms in Node), and plays the same
  samples again at every beat, as loud as the story asks. Nothing is
  recorded.
- **The audio thread keeps the beat's clock.** The page tells it a few
  times a second where the beat it draws is: the phase, the beat's length,
  and the audio time at which that frame is seen (`getOutputTimestamp`).
  The clock is drawn in to the page's over 0.4 s, or put right at once if
  it is out by more than 0.12 of a beat (nothing it jumps over sounds).
  The beat is stamped with the time of the frame it was drawn in, not
  the moment the page gets round to saying so. Between the page's words
  it beats on by itself, so a page held up for a second or two (a new
  view's shaders being compiled, on a phone) still sounds on time. After
  4 s without a word it falls silent until the page is back; a heart
  taken up rests it at once, and a hidden page suspends the sound. (At
  2.5 s, the site test caught it falling silent: in headless Chromium
  the full heart takes about a second a frame, and a page held up for
  1.5 s had last spoken a second before.)
- **The sounds.** The first ("lub"): two closings 25 ms apart (mitral,
  then tricuspid), each a tone falling from 70 to 42 Hz. The second
  ("dub"): two closings 22 ms apart (aortic, then pulmonary), from 115 to
  72 Hz, shorter. The fourth: low and soft, from 55 to 38 Hz. Each tone
  has overtones at whole multiples of it that die sooner, and the valves'
  closings a short snap of noise. Measured in Node: the first sound's peak
  0.8, about 75 ms within a tenth of its loudest, and the second's peak
  0.6, about 65 ms.
- **On a phone's speaker.** It plays little below 200 Hz: the overtones
  are what it plays of the thud. With a first try, only 0.4 to 0.6% of
  the sounds' energy lay above 200 Hz. With the overtones now used, 8%
  lies above 200 Hz for the first sound and 11% for the second, and a
  rough model of such a speaker (two high-passes at 250 Hz) keeps -12 dB
  of the first, -9 dB of the second and -20 dB of the fourth. They are heard best with headphones,
  and the page says so.
- **The story.** During the heart attack the first sound is softer (0.7)
  and the fourth comes in 75 ms before it (an atrial gallop: the atria
  pushing blood into a ventricle stiffened by the starved muscle); the
  fourth fades as the scar forms, and the first stays a little softer
  (0.85). "More" has a row for the sound: "Playing on the audio thread"
  while it plays.
- Measured on the module in Node, with the page's word every 50 ms, 8 ms
  noisy, and its clock 0.2% fast: every sound within about 6 ms of the
  page's own moment for it. Four sounds came on time through a stall of
  1.5 s. After a jump of the slider, no sound was made twice. Playing
  them costs next to nothing: 570 times faster than real time.
- Tests: in the heart's engine test the sound is turned on from a tap.
  The audio thread's sounds come first and second in turn, a beat apart,
  with its clock within 0.03 of a beat of the beat drawn. The page's own
  thread is then held up for 1.5 s: from the last sound before the hold
  to the first after it they go on in turn and a beat apart, none missed
  and none late. Played offline by the same module, each sound begins at
  its moment of the beat (within 2 ms before to 12 ms after), with silence
  between, and the fourth sound only where it is asked for.
- **On a phone.** With the version before, the user heard nothing ("On
  the heartbeat demo I hear no sound"). With this one, live as `712f2e6`,
  they reloaded the demo, placed the heart, turned "Sound" on, and "More"
  said "Playing on the audio thread": "1-3 passed, all good". Which phone,
  and whether through its speaker or headphones, was not said. On Safari
  the page asks for the sound to play as a video's does
  (`navigator.audioSession.type = 'playback'`, heard with the phone on
  silent); whether that works has not been seen.

### The beating heart (2026-12-14)

Asked for the same day: "Lets start with the beating heart, high end, like
the lungs".

- **`heart-demo.html`**, in the lungs demo's mould: a heart on an
  anatomical stand, stood on level ground under the ring (or put in front
  of the phone without the stand), life size where the world is in metres,
  growing up from its stand and held by the session. The story's panel,
  its fold, the dock it shares with the photo and record buttons, the
  three views, "Compare" and the lighter drawing for a slow phone
  (`?detail=full|lite`) work as the lungs' do.
- **The heart** (`docs/assets/quar-heart.js`), made in a worker when the
  page opens (about 1.2 to 1.8 s on a laptop): four chambers, the left
  ventricle's wall thicker than the right's, the septum, papillary
  muscles, the auricles; the aorta with the three branches off its arch,
  the pulmonary trunk and arteries, both venae cavae, four pulmonary
  veins; fat along the grooves; the coronary arteries (left main, the left
  anterior descending artery with two diagonals, the circumflex with an
  obtuse marginal, the right coronary artery with its acute marginal and
  the posterior descending artery) and the cardiac veins (great, middle
  and small, the coronary sinus); four valves, the mitral and tricuspid
  with cords to the papillary muscles. A wet surface, as the lungs have
  it, with fibres, fat in lobules and a fine network of small vessels.
- **The beat**: the atria squeeze, then the ventricles, which shorten and
  twist; the valves between atria and ventricles shut as the ventricles
  squeeze, those out of the ventricles open and then shut as they relax.
  68 beats a minute at the start, 92 during the heart attack, 70 twenty
  years after stopping. "Slow beat" draws one beat over 4 s; "Sound" plays
  the two heart sounds, made with Web Audio, off until its switch is
  tapped.
- **See-through**: the walls fade, and the valves and drops of blood show,
  red where the blood carries oxygen and blue where it does not, held back
  at each valve while it is shut. **Cut open**: the heart turns on its rod
  and is cut through its four chambers: the chambers, the septum, the
  valves, the walls' thickness, and the scar through the wall.
- **The story**, on one slider: thirty years of smoking build plaque in
  the left anterior descending artery; a clot closes it, the muscle it
  feeds goes pale and stops moving while the rest of the heart beats on,
  then dies; in hospital the artery is opened with a stent, and over the
  weeks after the dead muscle becomes a thin, pale scar; after stopping,
  the risk falls, but the scar and the plaque stay. Words for each stage,
  and in "More" what the colours do not claim (in the first hours of a
  real heart attack, dying muscle shows little to the eye).
- The cut face writes its depth on the cut, so that the vessels lying in
  the tissue behind it do not show through, and works out its relief on
  the cut itself rather than from what neighbouring pixels saw: on faces
  seen edge on those pixels' lines of sight went wild and drew a dark,
  dotted seam down the septum (both seen in renders while it was made).
- Tests: on the engine in the made-up room at full detail (placed, growing
  up from its stand, beating with its valves in order, the story through
  the slider and played, slowed, the sound on and off, folded, seen
  through, cut open, compared, moved), on IWER at the lighter detail (on
  the table 0.85 m below at life size, held while the phone walks, gone
  when the AR view ends), and at a desk in the made-up room (placed on the
  table; the photo and record buttons clear of the story at seven phone
  sizes).
- Not tried on a phone: not how it draws there, nor its frame time, nor
  how the heart sounds come out of a phone's speaker.

### The skill's evals in a sandbox, and what they found (2026-12-14)

- **The evals were run with `claude plugin eval`** (one run of each case,
  with the plugin and without it). With the plugin, 0.8, 1.0 and 0.75 of
  the graded weight (a box on a table in A-Frame, a cube on the floor, the
  engine by itself); without it, 0 in each: those runs wrote no page,
  saying they could not find QUAR's interface and would not guess it. A
  first try, with subagents started from this repository, was not blind:
  each read this repository's CLAUDE.md, which says everything about QUAR.
- **`get-quar.mjs` goes through a proxy** where the machine names one
  (`HTTPS_PROXY`, `HTTP_PROXY` or their lower-case forms), as the eval's
  sandbox does. Node's fetch goes through one only with
  `NODE_USE_ENV_PROXY=1`, so the script runs itself again with that set,
  on Node 22.21 and later (tried on 24.10; 22.20 and older ignore it). Of
  the three runs with the plugin, one gave up on the download for want of
  this and two found the switch themselves. Where GitHub cannot be
  reached, the script now says why and what else to try (`--from` a
  checkout), where it said "fetch failed".
- The A-Frame case's grader missed the script's path when it was quoted
  (`node "…/get-quar.mjs" site --aframe`); with the grader right, that
  case scores 1.0.
- Tests: the files come through a stand-in proxy (skipped where Node does
  not go through one), and the script says what to try when neither GitHub
  nor a proxy answers.
- **Run again with these fixes** (one run of each case, as before): 1.0,
  1.0 and 0.75 with the plugin, 0 without. Where the script ran, it went
  through the sandbox's proxy on its first try. But the cube's 1.0 was too
  kind: that run copied the starter page out of the skill's folder with
  `cp` in the same command as the download, the evaluator refused the
  whole command (the skill's folder lies outside the project), and the
  files never came; its grader asked only that the command be tried. The
  engine case lost its answer's point for not saying what driving the
  engine by itself costs.
- **The skill now** has a starter page copied by reading it and writing
  it, and `get-quar.mjs` run as a command of its own, which the skill lets
  run without asking; has the hand-over of an engine-only page say once
  what the choice costs (the AR session would do the same with less code,
  and would use the browser's own AR on Android); and has every hand-over
  say what runs where. **The graders** that say QUAR's files came now look
  for the engine among the files the run created.
- **Checked** with four more runs. The engine case twice, before the skill
  said how to copy: one passed every grader; the other was refused again
  for a `cp` joined to the download. Then the A-Frame and cube cases with
  the new graders: both fetched through the proxy on the first try, and
  neither used `cp`; they scored 1.0 and 0.83, the cube's answer not
  saying that the iPhone runs QUAR's own engine (the line asking for that
  came after, and has not been run).

### Three.js r187 (2026-12-14)

Asked for the same day: "why are we using such an old three.js?", then
"Update three, ensure that all still works". The site had hosted r160
(December 2023) since the first AR demo loaded it from a CDN, and kept that
release when its copy came onto the site.

- **The site hosts r187** (October 2026), the newest release, with its
  licence. Three.js no longer publishes a minified build, and its module
  build now imports its core from a second file: `npm run vendor:three` in
  `sdk/` bundles the two into the one file the pages' import maps name
  (`docs/assets/vendor/three.module.min.js`) and minifies it, from the
  `three` of `sdk/package.json`. 757 KB, 186 KB gzipped (r160: 671 and 166).
- **What r187 does differently, and what was done about it**:
  - The lungs took their soft room at full strength. Under r187 a material
    lit by the scene's environment takes its strength from the scene
    (`scene.environmentIntensity`), never from its own `envMapIntensity`,
    which the lungs had set to half: they came out a fifth brighter and
    flatter, and the tar on the cut face paler. The room's strength is now
    set on the scene. Measured on the left lung against r160, in the
    made-up room: 4% brighter outside and 3% on the cut face, from r187's
    reworked reflections (with only the lungs' own lights, the two releases
    draw the cut face alike to a grey level).
  - `PCFSoftShadowMap` is gone (r187 warns and draws plain PCF shadows).
    The lungs and the rocket ask for PCF, which r187 blurs over a small
    disk: on the rocket's pad the shadows come out within a grey level of
    r160's soft ones.
  - The lungs' shader is spliced into Three's own at eleven places: each is
    still there, once, in r187, and none of the parts next to them changed
    in a way the splices depend on.
  - The session's photo on the browser's AR copies the page's camera without
    what hangs on it (`copy`, since a camera's `clone` copies its children
    whatever it is given; r187's type declarations no longer let it be
    asked otherwise).
  - The SDK's tests ran on r182 (npm had installed it as a peer); they run on
    r187, whose CommonJS entry only hands its ES module on: Jest compiles
    Three's files like the SDK's own.
- **Checked**: every demo that draws with the site's Three.js photographed in
  the made-up room with r160 and with r187, at the same moments: the AR
  cube, hit testing, the wall and the rocket alike to 0.2 grey levels on
  average; the lungs (outside, see-through, cut open, the lighter drawing)
  within 1.7 to 2.5, from r187's reworked reflections of the soft room. The
  site's tests now fail on any warning from Three.js, except two that the
  emulated browser AR causes: IWER's synthetic room brings a Three.js of its
  own, and A-Frame's renderer refuses a resize while IWER's session runs.
  The browser's AR path of r187 decides on projection layers as r184 does,
  which the session already hides; with camera access granted, r187 reads
  the camera's image itself every frame, beside the session's own reading.
  The A-Frame pages draw with A-Frame's own r184 and are untouched.
- The skill hands out r187 (`get-quar.mjs`), and its note on glTF models
  names the three files r187's loader needs.
- Not tried on a phone: the lungs, the rocket and the browser's AR on r187.

### The lungs' buttons stand clear of the story (2026-12-14)

Seen on the iPhone the same day: "On the lungs demo the play popup
intersects the photo and video buttons", with a screenshot. With Safari's
bars the view there is 746 px tall, the story's panel reached above the
middle of it, and the photo and record buttons, centred on the right edge,
sat on the panel's fold button beside Play.

- **Held upright, the buttons stand on the panel's top right corner** and
  rise and fall with it as it folds and opens (the panel and the buttons
  share one column at the foot of the view, the page's "dock"). On a short
  screen held upright (620 px or less) they stand side by side.
- **On its side**, the buttons keep to the right edge as on every demo, and
  the panel is kept narrow enough to stay clear of them (on a phone 667 px
  wide it reached under them).
- The shared capture buttons can be handed an element of the page's own to
  stand in (`wireCapture(session, { dock })`); every other demo keeps them
  on the right edge, as before.
- Tests: the lungs demo in the made-up room, at seven phone sizes upright
  and on their sides, with the panel open and folded: neither button meets
  the panel, its fold button, Play, the readout or the buttons below, or
  leaves the screen; upright, the buttons move with the panel as it folds.
- Not tried on a phone.

### A skill for Claude Code: building AR pages with QUAR (2026-12-14)

Asked for the same day: "Can we make a skill for working with Quar
Engine?", for people building AR pages with QUAR, as a Claude Code plugin
installed from this repository.

- **This repository is a plugin marketplace** (`.claude-plugin/marketplace.json`,
  `quar-engine`) with one plugin, `quar` (`plugins/quar/`). In Claude Code:
  `/plugin marketplace add FunwayHQ/quar_engine`, then
  `/plugin install quar@quar-engine`. The manifests set no version, so the
  plugin follows the main branch commit by commit.
- **Its skill, `ar-pages`**, teaches Claude to build an AR page: start from
  a starter page, get QUAR's files with a script (no CDN), serve them over
  HTTPS, and keep the rules that are easy to break, each with its reason
  (everything made before the tap and `session.start()` first in it, a
  transparent renderer in the stage, the session's loop, placing by
  `hold`, units and `onRescale`, coaching, `onReset` and `onEnd`). Five
  references go further: the session in full (options, members, surfaces,
  coaching, photos and video, the camera's picture and QR codes, light, a
  page's own loop), A-Frame, the engine by itself (the sensors raw,
  `process_frame_at`, the axes, anchors), hosting and trying it on phones,
  and what QUAR does not do yet, with what has and has not been tried on a
  phone.
- **Three starter pages**: Three.js on the session, an A-Frame scene with
  `quar-ar`, `quar-reticle`, `quar-surfaces` and `quar-hold`, and a page
  that drives `Tracker6DoFHandle` itself (its own camera, the sensors raw,
  frames with their capture time, a box on an anchor read back every
  frame). Each shows a ring where the view lands, coaching words, and a
  Place button that puts a box there and keeps it.
- **`get-quar.mjs`** puts QUAR's files beside a page: `quar/` (the session
  with its declarations, the engine, a worker script for the engine, the
  licence, `SOURCE.txt`) and `vendor/` (Three.js r160, A-Frame 1.8 with
  `--aframe`). From GitHub it first asks which commit the branch names, so
  that every file comes from that one; `--ref` pins another, `--from` uses
  a checkout. `SOURCE.txt` names the commit and nothing of the machine.
- **The session's declarations are built** beside its bundle
  (`docs/assets/quar-sdk.d.ts`, `npm run build:site`, with
  `rollup-plugin-dts`), and CI checks them as it checks the bundle.
- **Kept from drifting**: every piece of page code in the skill is cut
  verbatim from a starter page or from `sdk/src/contract/skill.ts`, which
  the SDK's type check compiles; `tests/skill/skill.test.mjs` fails on a
  piece that is neither, and checks the manifests (no person named), the
  skill's frontmatter and links, the starter pages' paths and the eval
  cases. `tests/skill/get-quar.test.mjs` runs the script from the checkout
  and from a stand-in for GitHub. Both run in CI.
- Tests: five site tests set the starter pages up as a site would be
  (get-quar.mjs from the checkout, a server of their own) and run the
  Three.js and A-Frame pages on the engine in the made-up room (the tracker
  in the worker get-quar.mjs wrote) and on IWER (the floor 1.55 m below, a
  box held within 1 mm while the phone walks, the start screen back after
  the AR view ends), and the engine page in the made-up room. A sixth runs
  the Three.js page at a desk, as the skill says to try a page
  (`?tracking=preview`: its ring on the table, a box standing on it).
  Nothing is requested from any other server.
- **Up to date with headsets and the made-up room** (written alongside
  them, and brought up to date when merged):
  - The skill says a headset's browser runs the same pages, aimed with a
    controller, and that this has been tried only in an emulator.
  - The Three.js starter draws the controller's ray (`PointerRay`), and the
    A-Frame starter has `quar-pointer`.
  - "Try it at a desk" tells how to see a page work without a phone
    (`?tracking=preview`), and what that does not show.
- **Evals**: three cases in `claude plugin eval`'s layout (a cube on the
  floor with Three.js, a box on a table in A-Frame, the engine by itself),
  in `plugins/quar/evals/`. They were first written inside the skill's
  folder, which Claude Code refuses for eval cases: that folder ships to
  everyone who installs the plugin, and the skill under test could read
  its graders. A run may take 60 turns and 25 minutes.
- **Installed from GitHub** into a throwaway Claude Code configuration (the
  user's own left untouched): the plugin installs at the pushed commit,
  enabled, with a skill identical to the repository's.
- Not tried: the starter pages on a phone. `claude plugin validate` passes,
  with a warning that no version is set (on purpose: the plugin follows
  main).

### At a desk: a made-up room (2026-12-14)

The fourth step of the layer round the tracker (phase 6 of the plan), its
second half: "a desktop preview in which a scene can be worked on without
a phone".

- **`prefer: 'preview'`, or `?tracking=preview` in the address.** The
  session runs in a made-up room drawn behind the page where the camera's
  picture would be. The room has:
  - a floor 1.5 m below where the view begins, with a rug;
  - a table 75 cm high, 1.2 m ahead;
  - walls 4.5 m ahead, 3 m to each side and 1.5 m behind, with a window,
    two pictures and a door.

  It is drawn with WebGL of its own; the session still imports nothing of
  Three.js at runtime. 'auto' never chooses it.
- **Looking round and walking.**
  - Drag to look round: the room follows the pointer.
  - Walk with W, A, S, D or the arrow keys (Shift to hurry), crouch and
    rise with Q and E, and step forward and back with the mouse wheel.
  - The eye keeps inside the room, and out of the table.
  - A click on the view is `onSelect`.
  - Keys typed into the page's own fields, and presses on its buttons, are
    left alone.
- **Reported as the browser's AR reports.**
  - In metres and levelled; `backend` is 'preview'.
  - The floor, the table top and the walls are found once each has been in
    view for 0.4 s, each with its label and a number that stays.
  - Hit tests land on them. A table leg or the table's edge is no surface,
    and the ceiling is never found.
  - What is held stays put.
  - Photos and video take the room with the scene drawn over it.
  - There is no camera picture (a page that needs one is refused, in words
    that say so), no light estimate and no engine.
- **The demos.** On a desktop (a mouse or a trackpad), the start screen of
  every demo on the session that does not need the camera's picture offers
  "No phone to hand? Try it in a made-up room". In the room, a line under
  the start button says how to move. "More" says "A made-up room
  (preview)", and the readouts say a surface is "of the made-up room".
- **Tests.**
  - In the SDK: what a line of sight meets in the room, how its surfaces
    are found, walking, looking round and clicks, and that the session
    takes the room only when asked.
  - In the site tests, at a phone's size: the hit-testing demo, with the
    wall ahead at 4.5 m, the table "75 cm up", a marker placed on it and
    kept while walking, and a photo with the room in it.
  - At a laptop's size: the wall demo, which offers the room from its
    start screen, hangs a picture on the wall ahead and finds the right
    wall 3 m away; and A-Frame, with its ring on the floor beside the
    table and a shape stood there.
- **What it is not: tracking.** The room never loses its place, needs no
  motion to find a surface, and is in metres from the start. A page that
  works here must still be tried on a phone.

### Headsets (2026-12-14)

The fourth step of the layer round the tracker (phase 6 of the plan), its
first half: the browser's AR on a headset. Asked for the same day: "lets
continue through the rest of phase 6 - but we skip Babylon and PlayCanvas
for now".

- **Aiming with a controller or a hand.** `session.hitTest()` without
  arguments is now where the person aims: the middle of the view on a
  phone, as before, and on a headset the ray of the controller or hand last
  used (its trigger, or a pinch, makes it the one; the right hand at
  first). `hitTest(x, y)` is still a point of the view. `session.pointer()`
  gives the ray itself (`{ origin, direction, hand }`), null on a phone and
  on the engine.
- **The ray drawn.** A headset's browser draws nothing along a pointer for
  the page: `PointerRay` (new in the SDK) draws a thin line from the
  controller to where it lands. Every demo on the session has one, through
  `prepareSession`, and A-Frame has it as `quar-pointer`, on the scene.
- **A-Frame's ring follows the aim.** `quar-reticle` asks `hitTest()`
  unless it is given `x` or `y`.
- **A trigger pull or a pinch is `onSelect`**, which the demos already took
  as their main action wherever the page is not shown over the AR view, as
  on a headset.
- Three.js draws a view for each eye itself, as it always did: nothing in
  the session had to change for that.
- Tests: on IWER's Meta Quest 3, in the same emulated room as the phone,
  hit testing draws both eyes, puts its ring on the table where the right
  controller points while the headset looks at the wall, draws the ray to
  it, places a marker with the trigger, takes the left controller's aim
  after its trigger, and keeps both markers within 1 mm while the headset
  walks and turns. The A-Frame demo puts its ring where the controller
  points and places a shape with the trigger. In the SDK's unit tests,
  `hitTest()` with and without a point, and the ray drawn to its landing.
- Not tried on a headset: everything above is IWER's. Hands are taken as
  controllers are and have not been tried, and gaze and pinch (Apple Vision
  Pro) is not followed: the middle of the view stays the aim there. On a
  headset nothing of the page shows over the AR view, so the demos'
  buttons, readouts, coaching and photo buttons are not seen.
- The SDK README said that photos on the browser's AR need `cameraPicture`
  as well; since this morning's fix `capture: true` asks for the camera
  itself. Put right.

### The lungs' story folds away (2026-12-14)

Asked for the same day: "the lungs demo is awesome, although I'd like to
make the main demo popup minimizeable", "because it covers the lungs".

- **The story's panel folds down to its first line**: a chevron at the
  right of that line leaves the stage of the story and Play, and folds the
  words, the years and the views away, so that the lungs are in view. The
  line stays where the foot of the panel was, above the buttons. Pressed
  again, the panel opens. It stays as it was left when the lungs are moved
  and placed again.
- Tests: both lungs tests (on the engine and on the browser's AR) fold the
  panel, check that its line stays in place and that Play still plays, and
  open it again.
- Not tried on a phone.

### Photos and video on Android again (2026-12-14)

The hotfix of the morning ("The camera's picture on Android", below)
stopped photos asking the browser's AR for camera access, on the theory
that asking for it had blacked out the Android phone's AR view. The phone
disproved that the same afternoon: its AR had got stuck for every page,
the immersive-web project's own sample included, and a restart cleared it
(see "The browser's AR draws through the older layer"). Then, on the AR
cube with camera access asked for (`?camera=on`):

- "AR features" listed camera access, and the photo and record buttons
  showed ("now yes", "both", "buttons are in place"). Chrome did not ask
  about the camera that time: it had before, and the user had chosen
  "Allow while using the website".
- A photo taken after turning the phone a little came out the right way
  up, with the room and the cube ("it is fine"), and a video played ("yes,
  it plays").
- The plain rocket still showed the camera afterwards ("yes").
- Why the first try with `?camera=on`, just after the restart, showed no
  buttons is not known.

So:

- **`capture: true` asks the browser's AR for camera access again**, as
  an optional feature (the browser may ask the person, or refuse), on the
  older single layer. The photo and record buttons are back on Android
  with no switch in the address; `?camera=on` is no longer needed for
  them.
- Where camera access is refused, "Photos and video" in "More" says "the
  browser's AR keeps its camera picture to itself", and `photo()` says why.
- Tests: the session asks for camera access for photos (optional) and not
  where nothing needs the picture (a page that cannot do without it makes
  it a condition); on IWER the photo tests run with no switch, and a phone
  with no camera to grant shows no buttons and says why.
- Not tried on a phone: photos on the engine back end (so not on the
  iPhone), and the recorded video in a phone's gallery.

### The browser's AR draws through the older layer (2026-12-14)

After the fix below ("The camera's picture on Android") went live, the
Android phone's AR view was still black: "The camera feed on Android is
still black", then "i think only 6dof demo works on Android, the rest are
black" and "with ?tracking=engine it works". So the phone's camera works,
and the engine, its tracker in a worker reading the camera's own frames as
it does on Chrome, ran there. Only the browser's own AR (WebXR) showed
black.

- Without camera access, the pages had started their sessions exactly as
  on 12-13, when the phone showed the camera. Either the phone changed
  overnight (Chrome, or Google's AR service), or the cause is somewhere not
  yet found.
- **Three.js is now given the older single layer on the browser's AR for
  every session** (`withoutProjectionLayers`), not only where camera access
  is asked for. It is the layer every browser's AR has offered from the
  start, and the one Chrome's camera access was made for. Chrome's
  developers put a camera bug on Android down to projection layers (three.js
  issue 33404). It is also the layer the site's tests draw through (IWER
  offers no layers). `projectionLayers: true` lets Three.js take a
  projection layer, and `?layers=projection` does so in the demos.
- **"More" says what ran on the browser's AR**: "Browser" (its name and
  version), "Drawn through" (the older single layer or a projection
  layer, from the browser's own render state) and "AR features" (what
  the browser granted the session, camera access among them or not), so
  that a screenshot tells.
- Tests: the session gives Three.js the older layer with camera access
  asked for or not, and a projection layer only where the page asks for
  one. On IWER, "More" names the browser and the older layer.
- **Seen on the phone the same hour: not the layer, and not our pages.**
  - "More" said "Browser: chrome 159, Drawn through: The older single
    layer, still black".
  - The immersive-web project's own AR sample (`ar-barebones.html`: no
    library, the older layer) was black too.
  - In the rocket the ring never showed.
  - So the phone's AR service got no camera picture, for any page. Either
    the phone changed overnight, or that morning's sessions with camera
    access left Chrome's AR stuck: the lungs demo, the first to fail, had
    asked for it. A restart of the phone tells which.
  - The older layer stays the rule. It is the layer the tests draw
    through, and the one Chrome's camera access was made for.
- **A restart of the phone brought its AR back** ("AFter restart all
  works"). Then, with camera access asked for (`ar-demo.html?camera=on`),
  the camera showed, so asking for it does not jam the phone's AR. But no
  photo buttons appeared: the page was not given a camera picture it could
  read. "AR features" was added to "More" to tell whether Chrome refused
  camera access or the picture could not be read.

### Tables as well as floors (2026-12-14)

Asked for in these words: "the hit test and related demos (rocket, ship)
see only the floor, I want to be able to place on the table as well as onto
the floor and see the difference".

- **The engine lands on a table top with only a few things on it**
  (`sparse_patch_under` in `src/tracker/surfaces.rs`). A bare table top
  gives the tracker no points of its own, and until then the line of sight
  went through to the floor. Now, where the surface the line would meet
  has none of its own points about the place, 3 well-placed points make a
  landing ("points") if they:
  - stand at least 0.15 of the scene distance in front of that surface
    along the line;
  - lie flat (within 0.045 of the scene distance in height);
  - spread both ways round the place where the line comes down;
  - belong to no surface found.
  Before a level surface this is tried also where the patch found lies at
  that surface's own depth: the floor's points round a low table that
  hides it.
  - In simulation, a table 1.2 by 0.8 m with 12 things on it is landed on
    from about frame 85; it went through to the floor until frame 165.
    With 6 lying in a row it is not.
  - On the nine recordings (seven from an iPhone, two from the Android
    phone) not one landing changes. Looser versions of the rule did change
    some. On the iPhone recording looking down at a floor, the holder's
    feet passed for a ledge (four points over 13 cm of height), and their
    shoes stood 0.09 to 0.1 of the scene distance in front of the floor.
    On the one stepping sideways, a few points in front of a wall passed
    for a table. In a made-up corner, two walls' points at one height
    made a table in front of it.
- **The browser's AR names the plane a hit lies on** (`ARHit.surface`:
  within 3 cm of it and no more than 5 cm outside its outline, the
  nearest where planes overlap; `outsideOutline` in `session/world.ts`),
  as the engine's hits do. It was always null there.
- **`session.aboveFloor(position)`**: how high a place is above the floor
  found, along up; null until a floor is found.
- **The demos say what the ring is on** (`landingOn` in `quar-demo.js`):
  the floor and how far away it is, something level and how high above the
  floor ("72 cm up"), something level with no floor found yet, or a wall.
  - Hit testing: "The ring rests on" and "Known from" under "More"; a
    marker on something above the floor gets a dashed line down to the
    floor with its height (`heightLine`); where the engine has found
    nothing under the ring, the floor taken to be there is drawn dashed
    (`dashedRing`).
  - The rocket stands on a floor or a table top, sized by the floor's
    distance below the phone, never the table's (the rocket is as tall on
    a table as on the floor). Where nothing has been found, its ring is
    dashed too.
  - The toy ship and the A-Frame scene say what the ring lands on.
- Tests:
  - Three new unit tests: a few things lying flat round the place are
    landed on, and at odd heights they are not; two walls at a corner
    are no table; the holder's shoes are no table. Each fails without
    the rule it holds.
  - `tests/surfaces_ground_truth.rs`: a table with 12 things on it and
    one with 30.
  - Site tests: a made-up room with a table 75 cm high just ahead, where
    hit testing says how high it is above the floor ("NN cm up", 55 to
    95) and, off its edge, "Floor". On IWER, over the office's table,
    hit testing says "70 cm up", the hit names the table's plane, and a
    marker's dashed line goes down to the floor 1.55 m below.
- The engine is 733 KB, 301.6 KB gzipped, 1.6 KB over the README's aim of
  300 KB.
- Not yet tried on a phone.

### The camera's picture on Android (2026-12-14)

- **On Android, in the browser's own AR, the camera's picture was black in
  every demo** (a Galaxy A51 in Chrome 159; the day before it had shown).
  That morning's photos and video had every placing demo ask the browser
  for camera access, which photos there need, and Three.js draws through
  a WebXR projection layer on Chrome 147 and later. Chrome's camera access
  was made for the older single layer: with a projection layer it crashed
  the page in Chrome 147 and 148 (three.js issue 33404), and Chrome 149
  reworked it. So:
  - `capture: true` no longer asks the browser's AR for camera access by
    itself. A page asks with `cameraPicture`, as the QR anchor and the
    image target do; photos and video on the browser's AR work where it
    has been granted.
  - Wherever camera access is asked for, Three.js is given the older
    single layer (`XRWebGLLayer`): the browser's offer of projection
    layers is hidden while the renderer is handed the session, then put
    back (`webxr/layers.ts`). `projectionLayers: true` overrides it. The
    QR anchor and the image target take that layer too.
  - The demos ask for camera access only with `?camera=on`. Two more
    switches tell on a phone what darkened the view: `?camera=layers`
    asks for it with a projection layer, as that morning, and
    `?camera=quiet` asks for it but reads nothing until a photo is taken
    (`learnCameraWayUp: false`, a new session option).
  - Without camera access the photo and record buttons are not shown on
    the browser's AR, and "More" says why. On the engine (an iPhone)
    nothing changes.
  - None of this has been tried on the phone yet: which of these was the
    cause, and whether the older layer brings photos back, is still to
    be seen. Later that day the phone's AR view turned out to be black
    for any page, the immersive-web project's own sample included, with
    nothing tracked: see "The browser's AR draws through the older
    layer".
  - Tests: the session hands Three.js the older layer where camera access
    is asked for and puts the browser's classes back afterwards; a
    placing demo asks for camera access only when told to.

### Lungs and smoking, drawn as a specimen (2026-12-14)

The lungs demo, made the same morning, drawn again to look like an
anatomical model rather than plastic. Still a teaching sketch: nothing in
it is measured from anyone's lungs, and the page says so.

- **The tissue**: a wet pleura (a clearcoat broken up by a fine relief,
  each lobule a little domed between its septa), salmon pink and gently
  mottled, deeper red low down and at the back. In a smoker: a grey-brown
  cast; tar as blue-black lines along the septa, beaded at first, then
  dots, stippling and blotches, worst in the upper lobes. The blisters of
  emphysema are pale, glassy and thin walled.
- **The anatomy**: a rounded apex, a base hollowed over the diaphragm, the
  left lung's cardiac notch and lingula, the fissures as deep clefts; at
  each hilum the roots cut where the heart was taken away (the pulmonary
  arteries in blue, the veins in red, as anatomical models colour them);
  the windpipe flattened at the back and ridged by its C-shaped rings.
- **Three views** under the slider: Outside, See-through (the airways
  with the arteries and veins beside them) and Cut open, which takes the
  front half away through the roots and shows the cut face: spongy
  tissue with the airways and vessels cut across, and in a smoker tar
  about the walls and airways, holes in the upper lungs where air sacs
  have broken down, and blisters cut open. After stopping the holes and
  the tar are still there. The face is drawn on the inside of each lung,
  one draw a lung, with no stencil buffer.
- **Smoke** while the story is smoking: a faint cloud drawn down the
  windpipe with each breath in, a little breathed out (one draw of 150
  wisps). After stopping none comes in, and the page says the tar it left
  stays.
- **The stand** of an anatomical model, and the pair growing up from it
  when placed (1.1 s); "Compare" slides the pair aside and grows a
  healthy one beside it.
- **A lighter drawing for slow phones**: where the frames drawn between
  0.6 and 3.6 s after placing take more than 45 ms typically, the tissue
  is drawn with less detail and without its shadow, and the phone keeps
  that: from its next visit the surfaces are coarser as well. Nothing
  moves or changes size. `?detail=full` or `?detail=lite` chooses
  instead; "More" says which is in use.
- **A hole in one lung, fixed**: on an iPhone the left lung showed a dark
  opening on its inner face. The sphere each lung is shaped from has its
  seam there, and the cardiac notch drew the seam's two edges in by
  different amounts (its angle jumped from 180 to -180 degrees across
  it), opening a slit up to 6 mm wide and 7 cm long. Every seam of both
  lungs is now closed, at both levels of detail.
- One pair outside: 76,782 triangles in 8 draws (42,414 lighter); Compare
  see-through, the most: 259,594 in 26. On this Mac's Intel graphics at
  800 by 800 a frame took 14 ms (11 lighter), and 18 to 20 for Compare
  see-through (15 to 16). Not yet seen on a phone.
- Tests: the story with smoke shown only while smoking, the three views
  (the cut face with bronchi and vessels cut through it), growing from
  the stand, at full detail on the engine and lighter on the browser's
  AR, as the address asks.

### Lungs and smoking (2026-12-14)

- **A new demo, "Lungs and smoking"** (`lungs-demo.html`, with the model
  in `docs/assets/quar-lungs.js`): a pair of lungs on a stand, put on a
  table where the ring lands (or in front of the phone where nothing level
  has been found), facing the phone.
  - The lungs: a wider right lung with three lobes and a narrower left one
    with two and the notch for the heart, the fissures between the lobes,
    the windpipe with its rings, the two main bronchi, and a bronchial tree
    inside each lung. They breathe, about 15 times a minute.
  - One slider through the story: 40 years of smoking, then 20 after
    stopping. "Play" runs it in 25 seconds, with a sentence for each stage.
    While smoking: tar settles as black dots and lines and spreads from the
    top of the lungs, grime greys the surface, the airways redden and
    swell, and later the blisters of emphysema rise, the upper lobes first,
    with the lungs overinflated and breathing shallowly. After stopping:
    the airways calm down within a year or so and some grime is cleared;
    the tar in the tissue and the lost air sacs stay. Stopping does not
    turn a smoker's lungs back into healthy ones, and the demo does not
    pretend that it does.
  - "See inside" makes the lungs see-through, showing the airways. "Compare"
    puts a healthy pair beside them, each labelled.
  - Life size (the windpipe's top 43 cm above the stand's foot) where the
    world is in metres; on the engine before it has measured distances,
    sized by how far away the ring is.
  - A teaching sketch: the shapes, the colours and the pace of the changes
    are drawn to show the idea, not measured from anyone's lungs, and the
    page says so. Built from shapes and shaders in Three.js: nothing is
    downloaded.
  - Site tests on the engine in the made-up room (placed in front of the
    phone, breathing, the story through the slider and played, inside and
    side by side, moved) and on IWER (life size on the table 0.85 m below,
    held while the phone walks, gone when the AR view ends).
  - Not yet tried on a phone or a headset.

### Fixed (2026-12-14)

- **"More" lies over the photo and record buttons once opened.** The
  buttons down the right edge of the view were drawn over the panel, on
  every demo that has them. A site test now opens "More" over them and
  checks which is on top.
- The "Photos and video" row of "More" answers its own question ("Both",
  "Photos only: ...", "Neither: ..."), where it said "Photos and video"
  again.
- The 6DoF demo's site test asked for the gyroscope's readings to be at
  least 150 ms apart, where they are sent 200 ms apart; a busy CI runner's
  timer made it 147. It now asks for more than the 100 ms the engine can
  bridge, which is what the readout's "too far apart" means.

### Toy ship (2026-12-14)

- **A new demo, "Toy ship"** (`ship-demo.html`, with its scene in
  `docs/assets/quar-ship.js`): a small glass tank of water put on a floor
  or a table where the ring lands.
  - In the tank: sand, pebbles, swaying weeds, and an island with a
    lighthouse whose lamp blinks.
  - A toy steamer sails round the island. It rises and falls and rocks
    with the water under its bow, stern and sides, leans into its turn,
    and leaves a wake of foam and smoke from its funnel.
  - "Make waves" starts a ring of waves where the middle of the view meets
    the water.
  - Size: 50 cm long where the world is in metres (the browser's AR, or
    the engine once it has measured distances); elsewhere sized by how far
    away it is put, and given in centimetres once distances are measured.
  - Written as an A-Frame scene with two components of its own
    (`water-tank`, `toy-ship`), built from simple shapes: nothing is
    downloaded. The tank has a light of its own and casts its shadow on
    the real floor.
- **`quar-reticle` can be told what to land on**: `on: level` (floors and
  table tops), `upright` (walls) or `any` (the default). Another value is
  warned about and lands anywhere.
- **Fixed: on the browser's AR, A-Frame's camera had the phone's pose twice
  over.** A-Frame's Three.js puts the view's pose on the camera's entity,
  and the session put it on the camera inside that entity as well.
  - What was drawn was right. A page that asked the camera where it stood
    or which way it looked got the wrong answer: the toy ship's waves
    began at the far end of the tank.
  - The session now moves the camera's entity on both back ends (a new
    option, `poseTarget`, which `quar-ar` sets), and the camera stands at
    the entity's origin.
- New tests:
  - SDK: the reticle's `on`, and the pose target in the adapter's test
    (585 in all).
  - Site tests, 3 new (61 in all). On the engine in the made-up room: the
    tank goes on the floor the engine found, sized by its distance; the
    ship sails, rises and falls with the water and keeps inside the glass;
    a ring of waves is made. On the browser's AR (IWER):
    - with a wall ahead, nothing level is found and the tank cannot be
      placed;
    - the ring lands on the table 0.85 m below and the tank is 50 cm long;
    - waves begin where the view meets the water;
    - the tank stays within a millimetre of its place, located, while the
      phone walks;
    - leaving the AR view clears it.
  - The A-Frame tests now read where the camera is in the world, not
    within its entity.
- Not tried on a phone.

### A-Frame (2026-12-14)

- **The AR session runs in an A-Frame scene** (`sdk/src/session/aframe.ts`).
  `registerAFrame(AFRAME, options)` registers four components:
  - `quar-ar` on the scene makes the session from the scene's own
    renderer, scene and camera, and drives it from A-Frame's tick and tock.
    The camera stands at the origin without its look and walk controls,
    since the session moves it. A-Frame's own way into AR and its motion
    sensor dialog are switched off. `aframeSession(sceneEl)` gives the
    session once A-Frame has started the scene.
  - `quar-hold` keeps an entity where it is while the session runs, and
    says whether it is `located`.
  - `quar-reticle` puts an entity where the middle of the view lands, its
    up along the surface's normal.
  - `quar-surfaces` outlines the floors, table tops and walls found.
- **A page can run the frame loop itself** (`loop: 'page'`): A-Frame insists
  on running it, as the browser's AR does. The page calls
  `session.beforeDraw(time, xrFrame)` before it draws each frame and
  `session.afterDraw(time)` after; photos and recordings work as before.
  Sessions that run their own loop are unchanged.
- **A-Frame 1.8.0 is hosted with the site** (`docs/assets/vendor/aframe.min.js`,
  MIT, with its licence and those of the libraries it bundles). It brings
  its own Three.js (r184); the session works with it as with the site's
  r160. A demo page declares it with `aframe: yes`.
- **A new demo, "A-Frame scene"** (`aframe-demo.html`): shapes put on a
  floor, a table or a wall where the ring lands, held while the phone
  moves, with coaching, photos and video, written as an A-Frame scene. Its
  inspector (loaded from another server when asked for) and its key into
  full screen are switched off.
- **Every page has an icon for an iPhone's home screen**
  (`assets/quar-icon-180.png`). Without one, A-Frame puts its own logo
  there, from its own server.
- New tests:
  - 15 in the SDK: the page-run loop (callbacks and photos from a frame
    the page draws, a failing callback), and the four components with an
    A-Frame stand-in (the session made from the scene's parts, attributes
    before options, a wrong `prefer` refused, a held entity, the reticle
    turned to each kind of surface, outlines).
  - Site tests: on the engine in the made-up room, the scene's own camera
    is moved by the session, the ring lands, a shape is held, surfaces are
    outlined and a photo holds the room. On the browser's AR (IWER), the
    ring lands on the floor 1.55 m below, a box stands on it, stays within
    a millimetre while the phone walks half a metre, and the page starts
    again after the AR view is left.
  - Every demo page is checked to load nothing from another server.
- Not tried on a phone.

### Photos and video (2026-12-14)

- **The AR session takes photos and makes recordings of what it shows**:
  the camera's picture and the scene together (`session.photo()`,
  `session.record()`, `session.recording`; `sdk/src/session/capture.ts`).
  - A photo comes from the next frame drawn, at the size the page draws
    at: JPEG, up to 1920 pixels along its longer side unless asked
    otherwise. It waits up to 30 frames for a picture to put together.
  - A recording takes the frames as they are drawn, up to 30 a second.
    Its first frame sets its size (up to 1280 pixels along the longer
    side). It goes through `MediaRecorder`, as MP4 where the browser makes
    it, else WebM. One at a time; ending the session stops it, and its
    video can still be had.
  - New in the back-end interface: `compose(canvas, longest)`. New in
    `can`: `photo` and `video`. A new option, `capture: true`, which on the
    browser's AR asks for its camera picture.
- **On the engine** the camera's video is drawn as the page shows it
  (scaled to cover), with the page's drawing of the scene over it.
- **On the browser's own AR** only where it grants camera access. Its
  camera texture is drawn into a picture of its own size, and the scene
  is drawn over it again from the same view (`CameraTextureReader.paint`:
  the texture's colours taken back to linear light, so that Three.js
  writes them out as they came). Where the browser keeps its picture to
  itself, `can.photo` is false, and `photo()` says so in words.
- **Which way up the browser hands its camera picture over is learned
  from the phone's motion** (`sdk/src/session/webxr/wayUp.ts`). The
  browser does not say, and the QR anchor and image target demos found
  out by reading their picture both ways until something read; a photo
  has nothing to read.
  - When the phone tilts, what is ahead moves down the picture or up it,
    by as much as the turn between the two views says. In a picture the
    right way up it moves the way the turn says; in one upside down, the
    other way.
  - The session keeps a small grey copy of the picture (128 pixels along
    its longer side). Once the view has turned enough for it to have
    moved 2 pixels up or down, it measures the shift against a new copy,
    coarse to fine.
  - Six clear shifts the same way, with at most one the other way,
    decide. A shift is clear when it is plainly better than any other 2
    pixels or more away, so a plain wall or a tiled floor counts for
    nothing.
  - A phone held still reads nothing back from the graphics chip.
  - What is learned is kept under the key the demos' `PictureWay` uses
    (`quar-camera-picture`). From then on the session hands
    `cameraPicture()` over the right way up (`orientationKnown` true),
    and the demos' "Picture way up" says "Known from the phone's motion"
    where nothing had been read.
- **The six demos that place things have a shutter and a record button**
  down the right edge of the view (`wireCapture` in `quar-demo.js`).
  - A photo flashes the view white for a moment.
  - What was taken comes up in a sheet, to share (where the browser can
    share files), save or close.
  - "More" says what can be taken there, and why not where nothing can.
- New tests:
  - 18 in the SDK: the kind of video chosen, photos waiting for a picture
    and refused when the session ends, a recording paced by its frame rate
    and sized by its first frame, the shift of a picture measured to a
    fraction of a pixel and not trusted on a plain or tiled picture, and
    the way up told by a tilting phone, a slow turn included, and kept.
  - Site tests on the engine, in the made-up room. A photo, with the
    camera held still, matches the page as it shows the room and the cube
    (0.9 grey levels apart on average, 10.6 against the photo turned
    over). A recording of two seconds holds the room and the cube.
  - Site tests on the browser's AR, emulated with camera access, the
    picture handed over either way up. The phone tilts a degree at a time
    until the way up is learned (one round of tilting down 6 degrees and
    back). The code in the photo then reads, and the cube stands below
    the middle.
  - Without camera access, no photo, and the page says why.
- Not tried on a phone. How MP4 or WebM recordings play on each phone,
  and whether ARCore's camera picture comes upside down, are still to be
  seen.

### Coaching (2026-12-14)

- **The SDK says what the person holding the phone should do next**
  (`Coaching`, `sdk/src/session/coaching.ts`). It goes by how the session
  stands, and gives one piece of advice at a time, the most pressing
  first:
  - `detail`: the engine follows fewer than 40 points, or the browser's AR
    knows only its turn.
  - `slowly`: the browser's AR has no pose yet.
  - `lookBack`: something held is not located (on the engine, the tracker
    stands on a part of its map not tied to the one the thing was placed
    on).
  - `depth`: the engine has no map yet. One camera sees depth only once it
    has moved.
  - `surfaces`: the page wants a kind of surface (level, upright or any)
    and none is found. Only where the back end reports surfaces: the
    browser's AR may not, and its hit tests land on walls all the same.
  - `metres`: the page wants metres, and the engine waits for the side to
    side motion that measures them, or is measuring (with its progress).
- Advice shows once it has been wanted for a moment (0.8 s for `lookBack`
  up to 2.5 s for `surfaces`). Once shown it stays at least 2 s, and until
  it has not been wanted for 0.7 s, unless other advice has settled
  meanwhile. It neither flickers as the number of points crosses 40 nor
  lingers.
- A page can give its own words for a topic, turn `depth` off, and change
  what it wants at any time: the rocket stops asking for a floor once its
  pad is down.
- `session.held` lists what is held (new in the back-end interface:
  `heldObjects`).
- **The demos that place things coach** through their hint, with a small
  phone drawn beside it making the motion asked for (`showHint` in
  `quar-demo.js`, in place of `distancePrompt`).
  - Their order: coaching where the tracking needs something first, then
    the page's own word on where to aim, then the measure of distances,
    then the page's last word.
  - The QR anchor and the image target coach only once their thing stands:
    until then, the target is what to point at.
  - Each says "look back" in its own words: "Point the camera back at the
    code", "...at the picture", "...towards the cube".
- Found on the way: with the QR code taken away, the anchor's page asked
  for a step to one side "with the code in view". Coaching now asks for
  something with more detail: the desk in the site test has too little on
  it to hold the tower by.
- New tests:
  - 14 in the SDK: the advice for each state, its order, the page's own
    words, and settling in time.
  - The site test: the AR cube in the made-up room, the camera held still
    for eight seconds. It asks for a little travel, then says nothing once
    the camera has moved and the map has begun.
- Not tried on a phone.

### Labels round a bottle or a cup (2026-12-14)

- **A picture wrapped round a cylinder or a cone** (a label round a
  bottle, a print round a cup) is found and followed like a flat one
  (`ImageTargetDetector::add_curved_template`; on the handle,
  `add_curved_template(id, rgba, width, height, radius_top, radius_bottom,
  side)`; `src/image_target/curved.rs`).
  - The template is the label as printed, flat. Its shape says where each
    of its pixels lies on the object: the picture's width goes round, its
    height runs down the side, and a cone's radius changes from the top
    edge to the bottom. The lengths are in the units the pose is to be
    given in. A label that would go round more than once is refused.
  - Found: the frame's corners are matched with the label's as for a flat
    picture. The object's pose then comes from where the matches lie on
    the surface, with no starting guess: P3P in MSAC, the solver that
    finds the tracker's place again (`pnp::pose_from_points`), refitted on
    the matches that agree with it and face the camera (`pose_from_map`).
    At least 12 must agree, and three quarters of them with the size the
    pose gives the label about them, as for a flat picture.
  - Followed: as a flat picture, with the object's pose in place of the
    homography. Each patch is drawn as the camera should see the curved
    surface there. Points are measured only where the surface faces the
    camera at least half-way: nearer its edges a patch is too foreshortened
    to find.
  - The pose is the object's: its origin on the axis, level with the
    middle of the label; X to the right as the label reads, Y down the
    axis, Z into the object through the middle of the label.
  - A result says whether it is `curved`. Its `outline` (60 points) runs
    round the part of the label in view, and its four corners are that
    part's.
- **The image target demo can wrap its picture round a bottle.**
  - Under "More", "Wrapped round a bottle" sets how wide the bottle is
    across (3 to 15 cm, kept on the device). The picture's width as
    printed says how far round it goes.
  - A band is drawn round the bottle where the label is, and the bottle
    hides what lies behind it.
- **Measured** natively on a laptop (`tests/image_target_ground_truth.rs`).
  The subjects: a made-up label 480 by 320 round a bottle 6.6 cm across,
  and round a cup narrowing from 8.4 to 6.4 cm. Each pixel's line of
  sight is traced to the surface.
  - Nine views: facing, turned 60 degrees on its axis, tilted towards the
    camera, leaning, aside, further off, and the cup from above and upside
    down. All were found, on 20 to 73 points.
  - In those views the label is drawn 0.8 to 2.5 px out at worst. The
    object is placed within 0.3 to 1.1% of its distance, and turned 0.6
    to 3.0 degrees from the truth.
  - Printed the other way round: never found. Among 100 QR codes drawn at
    varied poses: no label found.
  - Three paths of a second each: the bottle turned on its axis, swept
    across at 37 px a frame, and the cup brought in close and back.
    - Followed in every frame: the label drawn 0.09 to 0.21 px out (rms,
      0.40 at worst), at 2.6 to 2.8 ms a frame.
    - Found afresh in every frame instead: 1.5 to 1.8 px (3.8 at worst),
      at 5.2 to 5.7 ms.
  - A label is followed while it moves up to about 39 px a frame, and is
    lost at 43. A flat picture is followed up to about 45, and lost now
    and then from 51.
  - Nothing has been measured on a phone.
- **Found on the way.** The test path described below as "swept across at
  up to 45 px a frame" moved 32 px a frame at its fastest. It now moves
  44.5, and the picture is still followed in every frame. The figures for
  following given below are the new path's.
- **Cost**: the engine is 728 KB, 299.6 KB gzipped (was 718 and 295). A
  point's place on the label is worked out in one function, not inlined
  wherever it is needed (that saved 1.6 KB).
- New tests:
  - `tests/image_target_ground_truth.rs`: a label found in nine views, not
    found printed the other way round, not found in QR codes, and followed
    along three paths.
  - Unit tests of the label's geometry, in `curved.rs`.
  - The built package: a label round a bottle, traced in JavaScript, found
    and followed.
  - The site test: the demo picture wrapped round a bottle, drawn column
    by column as the page's camera would see it, found and followed.

### Image targets followed, and several at once (2026-12-14)

- **A picture once found is followed from frame to frame** instead of
  being looked for afresh in every frame (`ImageTargetDetector::track`; on
  the handle, `track(rgba, width, height)`; `src/image_target/follow.rs`).
  - Its points are carried on from the frame before by optical flow, which
    says roughly where the picture is now.
  - Then up to 64 of its points are measured against the registered
    picture itself. A 9 by 9 patch of it, drawn as the camera should see
    it there (from a halving pyramid of the picture, `Mip`), is looked for
    within 3 px by normalised cross-correlation, to a fraction of a pixel.
  - The picture's outline in the frame (a homography) is fitted to the
    points measured: four at a time, the best refitted to every point that
    agrees with it, then to their distances. Measured against the picture
    and not against the frame before, the place does not drift.
  - A fresh find is put right the same way, within 5 px.
  - Each picture reported says whether it was followed (`followed`).
- **Several at once.** Any number of pictures can be registered. Those not
  followed are looked for in turn.
  - The frame's corners are described once, and as many pictures are
    compared with them as 1.5 million comparisons of descriptions allow
    (`set_search_budget`): about four of 850 features each. A picture just
    lost is looked for first.
  - While some picture is followed, the rest are looked for in one frame of
    three. Describing the frame (7 ms on a laptop) costs more than
    following three pictures.
  - `forget()` lets go of what is followed (a new world, or another
    picture), and `following_count()` says how many are.
- **The image target demo follows its picture.** "More" says whether the
  last look followed it or found it afresh ("In the last look").
- **Measured** natively on a laptop (`tests/image_target_ground_truth.rs`:
  made-up pictures 480 by 320 registered 30 cm wide, drawn at known poses
  into 640 by 480 frames with blur and noise).
  - Three paths of a second each: drifting about the picture, swept across
    at up to 45 px a frame, and coming in close and backing away.
    - Followed in every frame: the corners 0.08 to 0.12 px out (rms, 0.22
      at worst), and placed within 0.05% of its distance.
    - Found afresh in every frame instead: 0.78 to 0.94 px (1.65 at
      worst), 0.17 to 0.25%.
  - 2.7 to 3.0 ms a frame followed, against 7.3 to 8.0 found afresh.
  - A picture with a plain sky (detail only at the bottom and in the
    middle), seen at a third of its registered size: followed in every
    frame, corners 0.68 px out (rms, 1.05 at worst). Found afresh: 6.6 px
    (rms, 16.6 at worst).
  - Three shown together, of 3, 8, 16 or 32 registered: all three found by
    frame 0, 3, 9 and 21; no wrong finds. Then 6.3 to 6.9 ms a frame with
    all three followed, and 17.7 to 18.7 ms in the frames in which the rest
    are looked for (a tenth of them).
  - So with pictures of about 850 features, one newly in view among 32
    registered is found within 24 frames (0.8 s) while another is followed,
    and within 8 when none is. A picture with more features takes a larger
    share of a look (the demo's photograph has 1070: three to a look).
    Nothing has been measured on a phone.
- **Found on the way.**
  - In the site test, the demo's own photograph was found afresh in every
    frame and followed in none. Points to follow were taken from the
    picture's pyramid levels near the size it was seen at, and spaced a
    tenth of its size apart. A photograph's corners gather where it has
    detail, and at a third of its registered size that left 19 points to
    measure and 9 for the flow, which needs 12. Corners of finer levels are
    now taken too (most of a picture's corners are of its finest levels),
    and the points may lie closer together. The new ground-truth test of a
    picture with a plain sky failed the same way before the change.
  - The ground-truth test measured the corners half a pixel from where the
    detector means them: the detector puts a pixel at its middle, the
    test's drawing at its corner. With that put right, the single views
    come out up to 0.8 px better than the figures given on 2026-12-13
    (facing, near: 0.44 px; a fifth of the frame wide: 5.4 px).
  - The demo trusted a find in the browser's camera picture, whose way up
    it does not know, only on 20 points or more. A fresh find put right by
    measuring reports the points measured: on the photograph seen small,
    19 before the change above, 50 after.
- **RANSAC for homographies** solves its samples of four points directly
  (`homography_from_four`), not through the eigenvector of a 9 by 9
  matrix. The finds are the same to the last digit.
- **Cost**: the engine is 718 KB, 295 KB gzipped (was 690 and 283). A sort
  the new code would have compiled twice more now shares the map's.
- New tests: following along the three paths and the picture with a sky,
  a picture taken away and brought back, and three pictures of eight
  registered (`tests/image_target_ground_truth.rs`); a picture found and
  followed in the built package; the demo's own picture followed in the
  site test.

### Real distances from the accelerometer (2026-12-14)

- **The engine puts its world in metres by itself** once the phone has been
  moved side to side for a few seconds. One camera cannot measure distance,
  but the accelerometer can say how far the phone moved. The engine is
  handed its readings raw, `acceleration` and `accelerationIncludingGravity`
  exactly as the browser gives them, with the gyroscope's time
  (`push_acceleration(time_ms, x, y, z, gx, gy, gz, screen_angle)`). It
  compares them with its own account of the motion (`src/tracker/metres.rs`).
- **How.**
  - Stretches of two seconds are compared, one beginning every second: the
    tracker's positions against the accelerometer's readings integrated
    twice in the tracker's world (turned there with the tracker's own
    orientation).
  - Some things neither account can know: where the phone was and how fast
    it went when the stretch began, the accelerometer's bias, and gravity
    in the reading that includes it. Together they make a quadratic in
    time, so the quadratic that fits each account best is taken out of
    both, and what is left (the sway of a hand) is compared. The ratio of
    the two is metres per unit.
  - A stretch counts where the two agree closely (a correlation of 0.9) and
    the phone moved at least 1.5 mm by the accelerometer. Browsers disagree
    about the readings' sign (WebKit's is the reverse of the standard's), so
    the sign is taken from the stretches themselves.
  - Once four stretches agree, within 10% of each other and with their ratio
    known to 4%, the world is made larger or smaller about its origin, once:
    poses, map, surfaces and anchors together, as `set_scale` does.
  - This is simpler than the plan said (scale, gravity and speed solved
    together from preintegrated readings): what neither account can know is
    taken out of both rather than solved for, and `imu_preintegration.rs`
    is not used. `scale_estimator.rs` (which compared an acceleration with a
    velocity) and `accelerometer.rs` (which took gravity off without turning
    it into the device's axes) are removed.
- **What the engine says.**
  - `units()`: "assumed", then "metres".
  - `metres_waiting_for()`, while not in metres: "motion" (move the phone
    side to side, with something near enough in view), "readings" (none, or
    more than 100 ms apart), "times" (frames without their capture time),
    "tracking" (the pose was interrupted too often); "" while it measures.
  - `metres_progress()` (0 to 1) and `metres_per_unit()` (by the stretches
    so far).
  - `frame_report()`: the latest stretch (`metres_stretch`,
    `metres_agreement`), and in the one frame where the world was put in
    metres, the factor (`metres_applied`).
  - An anchor says how many times larger the world was made under it
    (`anchor_pose(id).scale`): what stands on it is made as many times
    larger and keeps its size against the scene. Every surface counts as
    changed in that frame, so outlines are redrawn.
  - A page's `set_scale` afterwards takes the world out of metres again.
- **The SDK.**
  - The session hands the accelerometer to the engine with the gyroscope,
    in the worker too.
  - On the engine, `units` becomes "metres", and `onRescale(factor)` is
    called once, in that frame. Held objects are carried and scaled with
    the world; anything else a page keeps in the world's units it multiplies
    by `factor`.
  - `details` says how the measure stands (`units`, `metresWaitingFor`,
    `metresProgress`).
  - `Tracker6DoF` has `pushAcceleration`, `units`, `metresWaitingFor`,
    `metresProgress` and `metresPerUnit`, and an anchor's `scale`.
    `IMUManager.feedTracker` hands the accelerometer over too
    (`onRawAcceleration` for anything else).
- **The demos.**
  - "More" says how distances stand (the new "Distances" row), and
    "Gyroscope readings" is now "Motion readings".
  - Hit testing, walls and the rocket ask: "Move the phone side to side for
    a few seconds to measure distances."
  - Once measured, hit testing gives distances in metres from the phone's
    motion, the rocket stands at its real size, and the wall's picture is
    40 cm wide.
  - The QR anchor and the image target carry their own measures over. The
    6DoF demo shows the measured scene distance on its slider.
- **Recordings** (format version 4) note that the accelerometer was handed
  over (`settings.acceleration`). Its readings go with the rates' time, and
  replay exactly. `tools/replay.mjs --metres on|off` gives or withholds
  them and says when the world was put in metres (`QUAR_STRETCHES=1` lists
  each stretch).
- **Measured.**
  - Simulated (`tests/metres_ground_truth.rs`): a phone swayed about 15 cm
    either way in a room in metres, with an iPhone-like accelerometer
    (WebKit's sign, noise, bias, 5 cm from the camera). The world was put in
    metres at 5.2 s, and a metre of travel then came out as 0.999 (the test
    allows 7%). The same with the standard's sign, and with only the reading
    that includes gravity. With five readings a second, held still, or
    turned on the spot: never measured, and the engine says why.
  - The built package, in a room of the same kind: put in metres at 5.9 s,
    every position multiplied by 1.70; a true metre then comes out as
    1.043.
  - In Chromium, on the AR session with the tracker in a worker: the
    made-up room's wall, 4 m away, reads 3.9 m by the accelerometer alone.
  - On the seven iPhone recordings, replayed with the accelerometer as it
    was recorded:
    - stepping sideways: in metres at 6.2 s, every position multiplied by
      1.007 (the typical scene point was 1.51 m away when the map began);
    - over a floor: at 6.4 s, by 0.725 (1.09 m);
    - round a shelf: at 5.8 s, by 1.114 (1.67 m). A later stretch said
      0.949 m per unit: the map's scale and the accelerometer had come 5%
      apart;
    - held still, and turned on the spot: not measured. Nothing travelled,
      and no stretch agreed;
    - tilted down to a floor: 2 of the 4 stretches needed agreed;
    - past a desk: 3 agreed before the recording ended, at 0.08 to 0.10 m
      per unit. By those, the camera travelled about 12 cm, and the typical
      scene point was 13 cm away when the map began. That looks too near,
      and nothing in the recording says whether it is.
    - What a person sees does not change: the slide measure is the same to
      the last digit with and without the accelerometer (stepping sideways,
      over a floor, round a shelf).
  - The two Android recordings: not measured. The engine says it is waiting
    for steady tracking (camera only, at 8.5 frames a second, 27 degrees
    from the gyroscope by the end), and the readings came 5 or 6 a second,
    too few in any case. Both still replay exactly.
  - **Whether the measure is right on a phone is not known.** No recording
    yet has something of known size in view to check it against.
- **Cost**: nothing measurable. In Node on a laptop, the least of three
  replays with and without the measure: 11.6 against 12.0 ms a frame
  stepping sideways, 13.3 against 13.8 round the shelf, 9.8 against 9.8
  over a floor. The engine is 690 KB, 283 KB gzipped (was 674 and 276).
- **Limits.**
  - Measured once, at the start. The map's scale can drift afterwards (5%
    round the shelf), and the world is not measured again.
  - The phone has to be moved side to side, with something near enough in
    view to show it. Held still or turned on the spot it is never measured,
    and the page keeps asking.
  - Readings have to come at least ten times a second. On the A51 the page
    was handed 5 or 6 a second.
  - Not tried on a phone.
- New ground-truth test, `tests/metres_ground_truth.rs`: a phone swayed in
  a room, with an iPhone-like accelerometer (WebKit's sign, noise, bias,
  5 cm from the camera); either sign and either reading; readings too far
  apart; a phone held still or turned on the spot (never measured); what
  was anchored before keeps its place and its size. The built package's
  tests and the site's have a session of their own.

### Coming back round a room (2026-12-14)

- **After a walk round a room, what was hung at the start is back in its
  place.** Drift that builds up on a long walk is built into everything
  mapped on the way, and the tracker looked for what it had mapped earlier
  only about where the drifted pose expected it. Back at the wall it began
  at, the pose stayed out by its drift, and so did what was placed there.
  Measured in six simulated rooms, walked round with footfalls of 1.5
  degrees: four quarter turns, a metre and a half along each wall. What was
  hung at the start now ends 0.1 to 2.0 px from its place. It used to end
  1.8 to 29.4 px off, the camera up to 17% of the distance astray; now 0.7
  to 1.0%.
- **How.** The search for the map anywhere in the picture
  (`look_for_the_map_elsewhere`) now looks for the tracker's own points too,
  once they have been out of view for a second and a half (`LONG_UNSEEN`).
  Most of the drift was along the line of sight (up to 15% of the
  distance), so the step it fits to the finds may now go forward or back as
  well as to the side. Finds that lie within reach of the usual search are
  left to it.
- **A part carried over takes the scale of the part it joins.** A map from
  one camera drifts in scale too. What was mapped on the way round came out
  at 0.76 to 0.9 of the scale of what was mapped at the start. A pose put
  right without a change of scale crept away again, falling about 12% short
  of the travel after it.
  - When two parts are put together, the ratio of their scales is measured
    on pairs of followed points that sit next to each other in the picture,
    one from each part.
  - The younger part is scaled into the older if that is clear: 12 pairs or
    more, with the middle ratio clear of 1 by three times its uncertainty.
  - Anchors are moved and scaled with their part.
- **With a second thing hung on the next wall** and that wall looked at
  again after the walk:
  - Both things end 0.2 to 2.3 px from their places. They used to end up to
    40 and 84 px off.
  - On a smooth walk the figures are as before (0.5 px at most), except one
    room: there the second thing now ends 0.4 px off, where it stayed 92 px
    off.
- **What is not better.**
  - While the camera comes back, before the correction, the first thing is
    as far off as it was in four rooms of six (22 to 36 px in three of
    them).
  - A correction moves everything mapped on the way by the same amount, so
    what was mapped early in the walk, with little drift, is put out of
    place by the drift at its end.
  - In three of the twelve walks round, the second thing came back into
    view 52 to 95 px off. It was put right while in view, as the tracker
    found its wall again. In the one case looked into, the camera was then
    13% astray from where it truly is: the pose followed that wall.
- **Walking backwards with heavy footfalls** (jolts of 3 degrees, the
  shutter open 33 ms), the figures at the end moved both ways: 7.6, 1.0,
  2.4, 5.1, 4.7 and 5.2 px became 7.1, 0.6, 2.4, 7.9, 5.9 and 7.3. The worst
  figures did not change (14 to 22 px). In the smeared footfalls the new
  search takes up points a few frames earlier or later than the usual one
  did, and small differences grow from there. The other sessions of the
  placed-things test end as before, within about half a pixel either way.
- **On the recordings from phones:**
  - The past-a-desk recording changed, from two of five starts. There the
    camera comes back past what it mapped at the start. The points are
    found 18 to 35 px from where the old pose expected them, and the pose
    steps 31 to 37 px in that frame. The slide measure counts that step:
    rms 0.43 to 2.47 and 0.72 to 2.19 px.
  - The step was checked against the pictures alone. Points of the later
    frames were found again in earlier ones by their appearance, by code
    that shares nothing with the engine. The new poses put them within 0.3
    to 1.2 px of where the relative pose says they belong; the old ones put
    them 5 to 52 px off (mostly 18 to 35). The step takes out drift.
  - At the other three starts that drift was 4 to 10 px and is left as it
    was.
  - The other six recordings are unchanged; poses differ in two starts,
    and the slide by less than 0.1 px.
  - Both Android recordings still replay exactly.
  - Not yet tried on a phone.
- **Cost**: 0 to 0.3 ms a frame on the replays (2 to 3%), for the looks for
  points that have been out of view. The engine is 674 KB, 276 KB gzipped
  (was 664 and 273).
- New ground-truth test: a walk round a room with footfalls, and on to the
  second wall (`after_a_walk_round_the_room_what_was_hung_is_in_its_place`).
  The placed-things report has the walk round, smooth and with footfalls,
  and with a second thing on the way.
- The README and CONTRIBUTING no longer describe the old loop-closure
  module, which was removed on 2026-12-13.

### Finding its place again (2026-12-13)

- **After the picture is lost, the tracker finds where it is in its map
  from the picture alone.** A hand over the lens, or a phone put down and
  picked up a step away: tracking used to go on from wherever the picture
  was lost, and what was placed stayed displaced until the camera came back
  near where the pose expected it. Now the map is recognised wherever the
  camera is, and what was placed goes back to its place.
- **How a point is recognised.** Every mapped point keeps a description of
  how it looks, made when it is placed (ORB's 256 comparisons, made
  between small box averages, at four sizes). The pattern is turned
  upright by gravity, not by the patch's own brightness. A comparison counts
  only where the two boxes clearly differ. In simulation these two choices
  raised the share of true matches told apart from wrong ones from about a
  fifth to 83%.
- **How the place is found.** While the pose is adrift, the strongest
  corners of the picture are described and compared with the lost points of
  the map. A pose with no starting guess comes from three points at a time
  (P3P in a robust search, `src/tracker/pnp.rs`), checked against the
  gyroscope where that is in use and fitted again with the orientation held
  to it. It is then tried out on every lost point of that part of the map.
  Only a pose most of them confirm is taken.
- **Measured in simulation**, six rooms. A hand covers the lens for three
  seconds while the holder walks a metre back and most of one aside. The
  place is found in the first frame that can be compared, and what was hung
  is within 0.2 px of its place, with the camera alone as well. A thing on
  an anchor is located again. In another room made the same way the place is
  never found.
- **In the built package**, the landing page's room: the camera alone, the
  lens covered for 7.5 seconds while the camera turns 22 degrees and steps
  half a metre aside. The place is found in the first frame back (the cube
  was 219 px out until then), and the cube is 2.9 px from its place
  typically afterwards, against 3.3 in the round before the cover.
- **The other sessions of the placed-things test**, six rooms each, compared
  with the tracker before this change. Glances aside, walks away and back
  and walks backwards with heavy footfalls now find their place this way
  too. The heavy footfalls end closer (13.7 to 7.6 px, 4.8 to 1.0, 4.9 to
  2.4), and the rest end as before, within a tenth of a pixel or so; one
  room's second swing ends at 2.9 px against 2.5.
- **What it costs**: on a laptop, natively, a try that finds nothing takes
  7 to 8 ms and one that finds the place 10 to 12 ms. In WebAssembly under
  Node, the frame in which the place was found took 32 ms against 14 to 18
  for the frames about it; tries that find nothing are lost in the noise of
  the frame times. Tries come every third frame while the pose is adrift,
  and half as often after each try that finds nothing, down to one in 24
  frames. Describing each point as it is placed, and the tries, cost 0 to
  0.5 ms a frame on replays of the iPhone recordings (2 to 3%). The engine
  is 663 KB, 273 KB gzipped (was 618 and 255).
- **The recordings from phones are unchanged.** All seven iPhone recordings
  replay to the same poses as before, digit for digit, from each of five
  starts: the place was never found again on them, and nothing else moved.
  The two from the Android phone still replay exactly as they were recorded,
  "up" and surfaces included. Finding the place again has not been tried on
  a phone.
- **A fit from recognised points holds the orientation to the gyroscope**,
  as every fit from the map does. Without that, on a wall seen from one
  side the fit traded a turn for a step: what was hung there looked right,
  and a thing on the next wall came out 22 px off.
- `frame_report()` says `relocalized` when it happens, and so do the SDK's
  `FrameReport` and the replay tool's CSV.

### Removed (2026-12-13)

- **The old loop closure and mapping modules** (`src/loop_closure/` and
  `src/mapping/`, 3,334 lines with 65 unit tests). Neither was ever
  connected to the tracker, and neither could have been as written: the
  vocabulary hashed sampled bits of a description into one word, so two
  sightings of the same corner almost never shared one. The tracker's own
  map (`src/tracker/map.rs`) and finding its place again
  (`tracker_6dof/relocalize.rs`) do their work now. The engine the site
  loads is unchanged apart from 20 bytes: nothing it offers reached them.

### A QR code taken for a picture (2026-12-13)

- **The image target detector now and then "found" its picture where there
  was none.** The site test that shows the image target demo a QR code
  failed about once in 12 to 24 runs on a laptop, and once on CI. Caught in
  the act, the find was a fit to 8 chance matches, the fewest allowed, that
  laid the picture on the code as a mirrored sliver. Two checks now refuse
  such fits:
  - **A find must not be mirrored.** The front of a flat picture is never
    seen mirrored, and a chance fit is mirrored as often as not. Both
    chance finds caught in the demo were.
  - **A find's matches must agree with its size.** A corner of the frame is
    matched to the template's pyramid level nearest in size to the picture
    as the frame shows it. In a true find each match's level therefore
    agrees with the size the fit gives the picture there, and three
    quarters of a find's matches now have to agree, within a factor of
    two. In the chance fit 3 of 8 did. In true finds of a made-up picture
    every match did.
- **Measured.** The demo's own picture, drawn at 144 views (130 to 330 px
  wide, tilted and swung up to 50 degrees), was found in 87 with the checks
  and 88 without. The one find they took away was 82 px out. Run 40 times
  over, the site test no longer fails. A new ground-truth test
  (`tests/image_target_ground_truth.rs`) draws a made-up picture at known
  poses. It is found with its corners within 2.1 px, or 6.1 px at a fifth of
  the frame, and placed within 0.6% of its distance (8% at a fifth). It is
  not found mirrored or in QR codes. Those last two cases pass with the old
  detector as well: the chance fit needed the demo's photograph.
- **Found on the way, not fixed:** the detector is weak on the demo's
  photograph seen obliquely. At 130 px wide it is rarely found once swung
  30 degrees. Some oblique finds are 11 to 40 px out at the corners, and two
  of the 144 were wrong by 170 to 186 px; neither check catches those.
- **The site test of the 6DoF demo's readout failed now and then on CI.**
  It read the gyroscope's rate as soon as the readout said the readings
  came too far apart, which can be within half a second of the first
  reading. Three readings, one of them late, then still count as eight a
  second. It now reads the rate once it has settled.

### Fixed (2026-12-13)

- **The gyroscope's readings per second** under "More" are counted over
  the last two seconds. They were counted over the time since the oldest
  of them, and a busy page is handed its readings in bunches: where the
  oldest came late, 5 a second showed as 8. That failed a site test on CI.
- CI's site tests write their failures as annotations of the run, which
  can be read without signing in to GitHub.

### Pictures in the browser's own AR (2026-12-13)

- **The image target demo runs on the AR session**, as the QR anchor does,
  with the camera's picture needed.
  - On an Android phone with ARCore it looks for the picture in the
    browser's camera picture, and the frame has its place in metres from
    the first sighting.
  - Elsewhere it runs on the engine. There the picture's real width gives
    the tracker its scale once the picture has been seen from two places.
- **A frame is laid on the picture, and stays.** The demo used to outline
  the picture on the screen while it was in view. Now a frame lies on it in
  the room: four bars, a veil, its top left corner marked so its turn
  shows, and a light hovering over its middle. When the picture leaves the
  view or is taken away, the frame is held where it was last seen until the
  picture is seen again.
- **The real width is set from 1 cm to a metre** and kept on the device, as
  the code's size is on the QR demos. The picture is registered once, one
  metre wide, and what is found is scaled by the width set, so a new width
  needs no new registration.
- **Which way up the browser hands its picture over** is learned the same
  way for codes and pictures (`PictureWay` in `quar-demo.js`), and kept
  under one key. A picture found on 20 points or more says which way is
  right, since a mirrored picture matches on next to none.
- Tested on IWER with camera access emulated, the picture drawn upright
  25 cm ahead, both ways up: the frame lies on the picture within 1 cm, at
  its width in metres, facing the phone, and is held when the phone looks
  down. Not yet tried on a phone.
- Counts: 47 site tests.

### The engine off the page's main thread (2026-12-13)

- **On Chromium's browsers (Chrome, Samsung Internet, Edge) the AR
  session's engine back end runs the tracker in a worker.** On the Galaxy
  A51 the engine took 55 to 58 ms of every frame on the page's main thread,
  and a browser hands a page that busy next to no sensor readings: the
  gyroscope's came 5 or 6 times a second with gaps up to 380 ms, and the
  engine could never check it against the picture.
  - The page gives a worker script that calls `serveTracker` (the demos'
    is `docs/assets/quar-engine-worker.js`) as `engineWorker`.
  - `engineThread` chooses: 'auto' (a worker on Chromium where a script is
    given, the page elsewhere), 'page' or 'worker'. The demos take
    `?thread=page|worker` from the address (`threadFromAddress`).
  - Safari keeps the tracker on the page, as before.
  - If the worker cannot load the engine within 15 seconds, the tracker
    runs on the page.
- **The worker reads the camera's own frames**, so the page reads no
  pictures at all.
  - The page wraps the video's frame (`new VideoFrame(video)`, which copies
    nothing) and hands it over with its capture time.
  - The worker copies out the camera's planes and makes the grey picture
    the tracker takes, at its size (`videoframe.ts`). From YUV it takes the
    luma; from RGB it uses the engine's own formula.
- **Which way up the frames come is checked, not taken on trust.** A frame
  can come in the camera's orientation with only a note of how to turn
  it, and browsers have not always given that note.
  - Each tracker's first frame is compared with a small picture of the
    same frame as the page shows it, turned each of the eight ways.
  - The tracker is given no frame until one way is clearly right.
  - After ten seconds without an answer, or where the browser cannot hand
    a frame over or the worker cannot read its format, the page reads the
    frames itself, as it does without a worker, and hands over the pixels.
- **The tracker in the worker hears what it would on the page.** The
  sensors' readings go to it in the order they come. What the session asks
  between frames is answered from what the worker said after the last one:
  - hit tests, for pixels asked about in the last second (a new pixel is
    answered from the next frame on);
  - anchors, surfaces and "up";
  - how the gyroscope is read, remembered for the next visit as before.
  In the built package's test, 240 frames of the simulated room with the
  gyroscope and the orientation sensor give the same poses, up, hits,
  anchors and gyroscope state in the worker as on the page, to the last
  digit. Frames stored on their side as YUV give the same poses as pixels
  read on the page.
- **Measured in headless Chromium on a laptop, not on a phone.** The
  page's processor was slowed six times, the worker's engine held to 50 ms
  a frame as on the A51, and the page was sent 60 gyroscope readings a
  second. What reached the page:

  | Where the tracker runs | Readings a second | Longest gap |
  | --- | --- | --- |
  | On the page | 17 | about 200 ms |
  | In the worker, page reading the frames | 33 to 39 | 150 to 165 ms |
  | In the worker, worker reading the camera's frames | all 60 | 96 to 133 ms |

  The A51, which this is for, has not been tried yet.
- **"More" on the placing demos and the QR anchor** says where the engine
  runs, how long the engine and reading the picture take, frames tracked
  of the camera's, the gyroscope's state, and how often its readings come
  (`showEngineDetails`; `details.thread`, `details.sensorRate`,
  `details.scale`, `frameWay` 'worker').
- **`details.tracker` is null where the tracker runs in a worker**, and
  `details.scale` takes its place for the QR anchor.
- Counts: 526 SDK tests, 45 site tests (the room's hit testing runs three
  ways: worker reading the camera's frames, worker given pixels, page),
  18 tests of the built package.

### Tried on both phones; the code's size up to a metre (2026-12-13)

- **The QR anchor works on both phones**, the user's words: "It works,
  although my QR code is like 40 cm and I cannot set it bigger. Works fine
  on both phones."
- **The code's size goes from 1 cm to a metre** on both QR demos (it
  stopped at 30 cm, and a code shown full screen on a large monitor is
  about 40). Each step of the slider makes the size the same share larger,
  so small printed codes are as easy to set as before. The size is kept on
  the device for the next visit (`wireCodeSize` in `quar-demo.js`,
  `localStorage` key `quar-code-size`). A new size on the QR anchor
  measures the engine's scale again, since every distance to the code
  changes with it.
- **Our engine on the Android phone** (`?tracking=engine`): hit testing
  "works but worse than the WebXR", as the recordings led us to expect.
  The engine still runs on the page's main thread there.
- Counts: 43 site tests.

### QR codes in the browser's own AR, and a tower that stays (2026-12-13)

- **The AR session hands the page the camera's picture**, where the page
  asks for it (`cameraPicture: 'wanted'` or `'needed'` in the options;
  `session.cameraPicture()` in `onFrame`). It comes as RGBA, with the
  camera's focal length and middle in its pixels (what the engine's
  detectors' `set_intrinsics` takes) and where the camera was in the
  session's world when it was taken.
  - On the engine it is read from the same camera frame as the tracker's,
    with that frame's pose, at a size of its own (960 on the longer side
    unless `pictureSize` says).
  - On the browser's own AR it needs the browser's camera access. The
    browser hands the picture over as a texture, which is scaled down on
    the graphics chip and read back (`CameraTextureReader`, with a program
    and sampler of its own, so the browser's texture is not touched). The
    focal length and middle come from the view's projection
    (`intrinsicsFrom`).
  - The browser does not say which way up its texture is. It is read as
    WebGL draws (`orientationKnown` false), and `turnedOver(picture)` gives
    the other way.
  - With `'needed'`, a browser that will not hand its picture over runs the
    engine instead (on 'auto').
- **The QR anchor demo runs on the session.** On an Android phone with
  ARCore it reads the code in the browser's picture, and the tower has its
  place in metres from the first sighting. Until a code has been read, the
  demo tries the picture both ways up, and remembers the way that reads
  (`localStorage`, `quar-camera-picture`). It looks ten times a second
  there, and its "More" says how large the picture is, how long reading it
  takes and which way up it came.
- **Once placed, the tower stays** (asked for on 2026-12-13). When the code
  leaves the view or is taken away, the tower is held where the code was
  last seen, on the engine's anchors or the browser's, until the code is
  seen again.
  - Before the engine has measured its scale, the code is taken to be as
    far away as the scene the tracker sees (`TargetAnchor.guess`). A tower
    held by that guess looks right from where the code was last seen. As
    the phone travels it may slide a little, by as much as the code is
    nearer or further than the rest of the scene.
  - Another code moves the tower there and begins the scale afresh.
- **A demo QR code on the site** (`docs/assets/demo-qr.svg`), as there is a
  demo picture: the landing page's code with a proper margin, which fills
  the window when opened. Both QR demos offer it on their start screens,
  and the landing page and README point to it. The QR tests now read it.
- Tests:
  - The emulated phone (IWER) has camera access. The landing page's code
    is drawn where the phone's view sees it and handed over as a texture,
    either way up. The tower stands on the code within a centimetre, at its
    size in metres, turned as the code is, and is held when the phone looks
    away. The way up is found and remembered.
  - On the engine, the fake camera's code is taken away and brought back.
  - SDK unit tests cover the picture's size, its focal length and middle
    from a view's projection, and turning it over.
  - Counts: 474 SDK tests and 42 site tests.
- Not yet tried on a phone. Camera access with Three r160 crashed the tab
  in Chrome 147 and 148 (three.js issue 33404); the Android phone has
  Chrome 159.
- **Two recordings from the Android phone** (Galaxy A51, Chrome 159; not
  in the repository). Both replay exactly on a laptop: the same poses, the
  same "up", the same surfaces.
  - The engine took 55 to 58 ms a frame there, where the same frames take
    12 to 13 ms in Node on a laptop and the iPhone takes 3 to 5.
  - 8.5 frames a second were tracked.
  - The gyroscope's readings came 5 or 6 times a second, with gaps of up to
    380 ms, so it stayed at "checking" throughout.
  - They are the measure for moving the engine off the page's main thread.

## [0.5.0] - 2026-12-13

This release does four things:

- **Surfaces.** The engine finds floors, table tops and walls in its own
  map, and says what a line of sight lands on.
- **Placed things stay put.** What is placed is kept on anchors. When the
  tracker puts its map right, after the phone has looked away or been swung
  about, the things placed stay where they were put.
- **One AR session in the SDK.** A page is written against it once. It runs
  on this engine on an iPhone, and on the browser's own AR (WebXR) on
  Android phones with Google's ARCore.
- **The gyroscope.** It is checked against the picture's matches, instead of
  the camera's own account of its turning, and how it is read is remembered
  between visits.

What has been seen on phones, by eye (2026-12-13):
- On the iPhone, hit testing, walls and the rocket work on the session.
- On the Android phone the rocket and the wall demo work on the browser's
  own AR (WebXR).

Everything else was measured in simulated rooms, on replays of the iPhone
recordings, and, for the browser's own AR, with an emulator.

Two steps planned for this release wait for the Android phone: QR codes and
pictures inside the browser's AR, and the engine off the page's main thread
on slow phones.

Nothing is published on crates.io or npm.

### One AR session, on the engine or on the browser's own AR (2026-12-13)

Android phones with Google's ARCore have AR in the browser itself (WebXR):
the phone's pose in metres, hit tests, anchors and, in newer Chrome, the
planes it finds. The demos that place things now use it there, and this
engine everywhere else, through one session in the SDK. A page is written
once. Tracking is untouched: the engine's changes are a module taken out.

- **`ARSession` in the SDK** (`sdk/src/session/`). `ARSession.create({
  renderer, scene, camera, stage, engine })` chooses the back end: the
  browser's own AR where it offers `immersive-ar`, the engine elsewhere.
  `?tracking=engine` in a page's address (`preferenceFromAddress`) runs the
  engine on any phone, and if the person declines the browser's AR the
  engine runs instead. Both back ends report one world: Y up along gravity,
  the origin where the phone was at the start, and the way it faced then,
  levelled, straight ahead. The session has `start()` (from a tap),
  `onFrame`, `hitTest(x, y)`, `surfaces` and `floor`, `up`, `hold(object)`,
  `release` and `located`, `light`, `details`, `onEnd`, `onReset`,
  `onSelect` and `onError`. It says which back end runs (`backend`), in
  what units (`units`: `metres` or `assumed`), what that back end offers
  (`can`), and how tracking stands (`tracking`, `levelled`). It runs the
  frame loop and draws the scene itself, because WebXR insists on running
  the loop.
- **The engine back end** is the path the demos proved on the iPhone,
  moved into the SDK in TypeScript. It keeps each frame's capture time and
  the camera's own aspect ratio, reads frames through a canvas or through
  WebGL, and hands the gyroscope and the orientation sensor over raw. It
  remembers the gyroscope's reading and the field of view on the device, and
  keeps what is placed on the engine's anchors. What is new is the world:
  it is levelled by the engine's own idea of up (`Levelling`). Before,
  the demos placed and drew things in the tracker's world, which is aligned
  with the screen at the start. Everything the session reports goes through
  the same turn in the same frame, so a better idea of up moves nothing
  against the picture.
- **The WebXR back end** asks for `immersive-ar` with hit tests. Where the
  browser has them, it also asks for anchors, plane detection, light
  estimation and the page shown over the AR view (DOM overlay). Three.js's
  own WebXR manager draws. It gives:
  - hit tests through the middle of the screen, or through any other point;
  - the browser's planes as surfaces, with numbers that stay, outlines, and
    what the browser takes each for (`label`);
  - things held on the browser's anchors;
  - its light probe as `light`.

  Where the page is not shown over the AR view, taps on the view arrive as
  `onSelect`. Taps on the page's own buttons do not count as taps on the
  view.
- **The demos that place things are written once, on the session**: the AR
  cube, hit testing, walls and the toy rocket. Under "More", each says what
  it runs on. On the browser's AR:
  - hit testing gives distances in metres;
  - the picture on the wall is 40 cm wide;
  - the rocket stands at its real size, about 55 cm.

  The floor-distance slider and the engine's own readings (points,
  milliseconds, the gyroscope) are shown only where the engine runs.
- **The site loads the session as one file**, `docs/assets/quar-sdk.js`.
  It is built from `sdk/src/session` by `npm run build:site`, and
  `make site` and `make pages` run that. CI's SDK job builds it again and
  fails if the two differ. `quar-demo.js` takes its camera, frame, sensor
  and tracker code from that file, so the demos that show the engine's
  insides run the same code as the session.
  - New in `quar-demo.js`: `prepareSession`, `wireSessionStart`,
    `showTracking`, `backendLabel` and `levelLabel`.
  - Moved to the SDK: its `SurfaceOutlines`, `Anchors`, `landingAt`,
    `sceneUp`, `upLabel` and `toScene` are now `SurfaceOutlines`,
    `EngineAnchors`, `landingInWorld`, `surfacesInWorld` and `Levelling`.
- **Removed from the SDK**, what the session replaces:
  - `QuarEngine`;
  - the earlier `ARSession`, `PlacementReticle` and `createARSceneFactory`;
  - `HitTester`;
  - `AnchorManager` and `Anchor`, which kept poses in JavaScript and knew
    nothing of the engine's anchors;
  - `CameraManager`, `FrameCapture` and `ResolutionPresets`.

  Their tests went with them, and so did the types only they used:
  `QuarConfig` and its parts, `QuarEvents`, `HitResult`, `LightEstimate`,
  `DebugInfo`, `QuarError` and `TrackingState`. `DebugOverlay` now counts
  surfaces (`showSurfaces`, `setSurfaceCount`) instead of the plane
  detector's planes.
- **Removed from the engine**: the earlier plane detector (`src/plane/`,
  `PlaneDetectorHandle`), which nothing used any more, since the tracker
  finds surfaces itself. The module is 618 KB instead of 652 (255 KB
  gzipped instead of 267).
- **Tests.**
  - The site tests run the placing demos on the browser's own AR, with
    IWER as a phone standing in a furnished office. IWER is Meta's
    emulator of the WebXR interface (MIT; `iwer` and `@iwer/sem` 2.9.2).
    The tests cover:
    - hit tests in metres (the floor 1.55 m below);
    - surfaces with the browser's labels;
    - a marker that stays put while the phone walks half a metre;
    - the session ended by the browser, and started again;
    - a picture 40 cm wide, hung plumb on the wall ahead;
    - the rocket at its real size, flying and landing;
    - `?tracking=engine`;
    - the engine when the browser's AR is refused.

    There are 40 site tests in all.
  - 38 SDK tests for the session: the levelling, the engine's surfaces and
    landings in the session's world, things held on anchors (with a
    stand-in tracker), the outlines, and the choice of back end with its
    fallback. The SDK has 468 tests now.
  - The WebXR back end is type-checked against the standard's own
    declarations (`@types/webxr`, now a dependency in its own right).
- **Not yet tried on a phone.** IWER emulates the WebXR interface, not
  ARCore. It leaves out:
  - the page shown over the AR view;
  - taps on the AR view;
  - light estimation;
  - camera access.

  On Chrome 147 and later, Three.js r160 draws through WebXR layers, which
  IWER does not exercise either. A phone has to show whether all of that
  works.
- **QR codes and image targets stay on the engine.** A WebXR session hands
  the page the camera picture only with "camera access". IWER cannot
  emulate that, and asking for it crashed the tab in Chrome 147 and 148
  with this release of Three.js (three.js issue 33404). On Android those
  demos run on the engine.
- **The engine back end still runs on the page's main thread.** On a slow
  phone (the A51) that leaves the page few sensor readings. With the
  browser's own AR used there by default, it matters where the engine
  runs.
- **The engine back end gives no light estimate** (`light` is null). Where
  the browser has no plane detection (Chrome for Android has it from
  version 147), the WebXR back end reports no surfaces (`can.surfaces` is
  false). Its hit tests work all the same.

### What is placed stays where it was put: anchors, swings, a rough walk (2026-12-13)

The round before this one left three things open, each written down under
its limits: a thing placed while the tracker stood on a part of the map
that it had begun while adrift was not carried along when that part was put
together with the older map; a rough walk cost a few pixels; and an older
part of the map was found again only near where the drifted pose expected
it. All three are taken up here, with a fourth that showed on the way.

**The engine has anchors.** `place_anchor(x, y, z)` asks for a place of the
world to be kept (the position a hit test gives) and returns a number;
`anchor_pose(id)` says where it is now, `{ position, rotation, located }`;
`remove_anchor(id)` and `anchor_count()` do what they say. The tracker
revises its own past: it carries a part of its map over into another, takes
out drift, puts its orientation right when the gyroscope comes into use,
and is put into other units by `set_scale`. A thing left at a fixed
position does not go along, and ends up beside the wall it was hung on;
an anchor does. `rotation` is how the world has been turned under the
anchor since it was placed (none, as a rule): turn what stands on it by the
same. `located` is false while the tracker stands on a part of its map that
it has not tied to the part the anchor lies on; the position is then its
best guess, and is put right when the anchor's surroundings are seen again.
Anchors last until they are removed or tracking starts afresh, and a number
is not given out twice.

- The wall demo's pictures, the hit-testing demo's markers, the rocket's
  launch site and the AR cube are kept on anchors, through `Anchors` in
  `docs/assets/quar-demo.js` (`use(tracker)`, `hold(object)`, `update()`
  once a frame, `release`, `releaseAll`, `holds`, `located`).
- SDK: `Tracker6DoF.placeAnchor`, `placeAnchorForThreeJS`, `getAnchor`,
  `getAnchorForThreeJS`, `removeAnchor`, `getAnchorCount`, held to the
  engine's declarations by the contract like the rest. `AnchorManager`
  does not use them yet; it goes with the session of phase 2.

**A part of the map is what was mapped in one unbroken stretch.** A new
part used to begin only when the pose had been off the map for a third of a
second. It now also begins when a frame cannot be matched while the pose is
off the map: in a swing of the arm that smears the picture nothing says how
far the phone travelled, and what is mapped after it was being tied to what
was mapped before it by a guess. Parts are put together when they are seen
together, and until then the tracker stands on one at a time.

**A part left behind is looked for anywhere in the picture**
(`look_for_the_map_elsewhere`). After a swing the old part can lie a third
of the picture from where the pose expects it, far outside the reach of the
search around the expected place. Now, a few times a second while such a
part may be in view, some of its points are drawn as they should look from
here and compared with the corners of the picture. Each find says what step
of the camera would account for it; where a few finds say the same step,
the camera's place is fitted to them and tried out on every lost point of
that part, and if enough are found where they should then be, they are
taken up and the pose follows. The first version of this compared the lost
points with the points being followed, and found little: after a swing
those sit wherever the smear left them. In one simulated room sixty of
seventy-five old points were plainly in the picture, and a followed point
sat on three of them.

**Followed points are held to what their map points look like**
(`hold_to_their_looks`). Optical flow follows whatever is under a point. In
a picture smeared by a footfall the followed points slip, each by its own
amount, and were then followed faithfully from wherever they had slipped
to, with the pose out by the slip for good. In every sharp picture each
followed point that has a place in the map is now compared with its map
point, drawn as that should look from here. One that suddenly looks much
less like it than a moment ago is looked for round about and put back on
it. Where it is not to be found: if most of the followed points are in the
same case (a jolt), they are parted from their map points, which are then
free to be found again; if it is one or two, they are left, because what
surrounds a point also changes of itself wherever something nearer slides
across what lies behind it. If many look wrong at once and the picture has
lost its fine detail since the last look, it is the picture that is
doubted (out of focus, or shaken within one frame), and nothing is done.
`frame_report()` counts both (`map_reseated`, `map_parted`), and the replay
tool's `--csv` has them as its last two columns.

**Points that come back from out of view are heeded**
(`heed_what_came_back`). The fourth thing. Drift that builds up while the
tracker stays on its map all the time, on a walk with footfalls along
another wall, is built into everything mapped on the way. Back at the first
wall the old points say where the camera is, and they are right; but the
points mapped on the way are more, and the pose went with the many: the
thing hung on the wall stayed five pixels beside its place for good in two
of six simulated rooms. Now, when enough points that had long been out of
view agree on a pose that the points mapped since do not fit, what was
mapped since they were last seen (and anchored since) is made a part of
its own and carried over into the older map in the usual way.

Smaller things:

- The fit of the pose to another part of the map starts from the pose so
  far and from the pose a step to the side makes of it, and takes whichever
  more points agree with; with the gyroscope holding the orientation a good
  minority of the points is enough, as it is for the tracker's own part.
- **How far off a point's picture was taken from was not kept in step with
  the point.** When a point was placed again more exactly, or the world put
  into other units (`set_scale`), the distance its picture was cut from
  stayed what it had been, and the point was drawn the wrong size from then
  on, by as much as its distance had changed, when it was looked for again.
  Both are put right.
- An anchor's number is not reused after `reset()`, so that a page still
  holding an old one is not handed somebody else's anchor.

Measured in simulation, in six rooms (how far a thing ends up, in the
picture, from the place it was put; 360x640 frames; "before" is the engine
as published this morning, run on the same sessions):

| What the holder does | Before | Now |
|---|---|---|
| Stands a thing on a floor, swings to a wall (picture smeared), walks a few steps, swings back: the thing on the floor | within 5 px in five rooms, 48 px off in one | within 0.4 px |
| The same, with a second thing hung on that wall, and a swing to the wall again: the second thing | 25 to 173 px off for good in five rooms | within 2.5 px, a quarter of a second after the swing |
| Hangs a thing on a wall, turns to another wall, walks along it with footfalls, turns back | 0.3 to 4.7 px, and it stays | within 0.7 px |
| The same with a smooth walk and a smeared picture | 0.7 to 4.0 px | within 0.6 px |
| The same, with a second thing hung on the second wall on the way, looked at again at the end | 0.5 to 6 px | within 1.0 px on its anchor (left where it was put: up to 23 px) |
| Walks backwards from the wall with footfalls that jolt the phone by 1.5 degrees | up to 3.4 to 4.8 px, 2.4 to 3.9 at the end | up to 3.2 to 3.8 px, 1.7 to 2.9 at the end |
| The same with jolts of 3 degrees and the shutter open 33 ms | up to 16 to 26 px, 3 to 12 at the end | up to 14 to 22 px, 5 to 14 at the end |
| Glances aside and back; walks backwards smoothly; turns away and back smoothly | within 0.6 px | within 0.4 px |

The last row but one is the honest measure of how far the rough walk has
come: the worst moment is hardly better, because a slip is taken back out at
the next sharp picture and not before; what is gained is that it is taken
out. The row with jolts of 3 degrees is a walk rougher than a hand gives,
kept as a trial of strength; its figures swing from room to room and from
one build to the next, and nothing is claimed for it.

On the seven recordings from the iPhone, replayed (px per frame by
`--slide`, typical of five starts each with the worst start in brackets,
this morning's engine and now): still 0.04 (0.05) and the same, turning
0.26 (0.35) and the same, sideways 0.23 (0.27) and 0.25 (0.28), floor tilt
0.07 (0.08) and the same, over a floor 0.58 (1.23) and 0.58 (1.24), round a
shelf 0.41 (0.44) and the same, past a desk 0.22 (0.72) and the same. The
one difference is at one start of the sideways recording, where points that
had been out of view come back, disagree with what was mapped since, and
are heeded: the pose steps 2.2 px in that frame. Whether that step takes
drift out, as it does in simulation, a recording cannot say, since nothing
in it knows where the camera really was; the measure counts it as a slide.
In all seven the check of followed points against their map points acts
once (one point put back, in one frame over the floor) and parts none: on
these pictures it has nothing to do, and does nothing.

The engine is now 652 KB, 267 KB compressed (it was 599 and 249).

Limits:

- **A rough walk still costs a few pixels while it lasts**, as the table
  says: the slip of a footfall is taken back out at the next sharp picture,
  not before, and a point that has slipped further than 8 px is found again
  only by the slower way.
- **Parts of the map that are never seen together stay apart.** What is
  anchored on one is not located while the tracker stands on another: it is
  drawn at the tracker's best guess, which after a smeared swing can be a
  third of the picture out, until the part it lies on is seen again.
- **A part is found again only from about the side it was mapped from**,
  from between half and 2.2 times the distance, and if the camera is
  within half the scene distance of where the pose has it. Finding a place
  from nothing, or from the other side, is still to come.
- **A scene that repeats itself** (tiles, a patterned carpet) could have a
  part found one repeat along. Not tried.
- **Looking for a part elsewhere is not free**: the picture is searched
  for its corners and some thousands of comparisons are made, 3 to 4 ms on
  a laptop each time (9 at worst), for as long as at least twelve points
  of a part that is not being followed may be in view. It is done every
  sixth frame after a swing and then less and less often while it finds
  nothing, down to every twenty-fourth. Holding the followed points to
  their looks costs 0.06 ms a frame. On the recordings, where no part is
  ever left behind, the engine takes as long as before with the gyroscope
  in use (least of four runs in Node on a laptop, this morning's engine
  and now: 9.7 and 9.8 ms a frame over the floor, 11.6 and 11.7 past the
  desk, 12.9 and 12.4 round the shelf); camera only, up to a millisecond
  more over the floor, where the pose comes adrift.
- Not yet seen on a phone.

### Coming back to what was mapped (2026-12-13)

The first reports of placed things from the iPhone, the same day the wall
demo went up: a picture hung on a wall "swims" once the wall has been out of
view and comes back, and a screen recording of the rocket demo shows the
rocket standing 20 to 30 cm from where it was put after a quick swing of the
phone to one side and back, and staying there. Both were reproduced in
simulation (`tests/placed_ground_truth.rs`: a room whose detail shrinks with
distance, footfalls that jolt the phone, a shutter that smears the picture),
and four things were found and put right. The engine's interface does not
change.

- **A keyframe taken in a smeared picture could stand for seconds.** During
  a swing of the arm the tracker goes on finding points, so it never begins
  again from nothing; but a keyframe taken then notes its points where the
  smear put them, and no later picture fits that, however sharp. Its
  matches were still there and its picture had not shifted, so it stood
  until it was old (a second and a half), with a hundred points followed,
  none of them explained, and the position kept while the hand moved on. A
  frame that cannot be matched to its keyframe at all now becomes the
  keyframe.
- **Mapped points are known again from another distance, and with the phone
  held another way.** A point was recognised by an 11 by 11 patch of the
  picture cut when it was mapped; from half as far again its surroundings
  are that much smaller and the patch matched nothing. A point now keeps a
  wider piece of picture with the distance and attitude it was seen from,
  and is drawn again as it should look from where the camera is (`Looks`,
  `as_seen`): good from 2.2 times further off to twice as near.
- **A pose that has been off the map is allowed back onto it.** While
  nothing mapped is in view the pose rests on the keyframe alone and drifts
  a little; when the old points came back, the correction was refused as a
  leap. After a third of a second off the map (`adrift`), lost points are
  looked for four times further afield, on every frame, and a pose taken
  from them may be some way from the one it replaces.
- **What is mapped while adrift no longer outvotes what was mapped before.**
  Points placed from a drifted pose agree with that pose and with one
  another, and when the older points were recognised again the two sets
  pulled against each other and neither won. The map now knows its parts
  (`MapPoint::island`): a pose that comes adrift begins a new part, the
  pose is fitted to one part at a time, and when another part is seen well
  enough to say where the camera is by its reckoning, the two are put
  together, the younger carried over into the older (`Map::carry_over`).
  What was placed on the older part stays where it is.
- Two lost points that should appear at the same spot (a corner mapped
  twice over) no longer keep each other from being recognised.

Measured in simulation, in six rooms (how far a thing ends up, in the
picture, from the place it was put; 360x640 frames):

| What the holder does | Before | Now |
|---|---|---|
| Hangs a thing on a wall, turns to another wall, walks on, turns back | 3 to 12 px off for good | within 0.4 px |
| Stands a thing on the floor, glances aside and back (picture smeared) | up to 20 px off for good | within 0.6 px half a second after |
| Turns away and back as in the first row, with footfalls or a smeared picture | 1.5 to 4 px | 0.3 to 4.7 px |
| Walks backwards from the wall, smoothly, to twice the distance | within 0.3 px | within 0.4 px |
| The same with footfalls that jolt the phone by 1.5 degrees | 4 px | 3.4 to 4.8 px |

On the seven recordings from the iPhone, none of which has the camera look
away and come back, nothing changes beyond noise (px per frame by `--slide`,
typical of five starts each, before and now): still 0.04 and 0.04, turning
0.26 and 0.26, sideways 0.23 and 0.23, floor tilt 0.07 and 0.07, over a
floor 0.58 and 0.58, round a shelf 0.41 and 0.41, past a desk 0.22 and 0.22.
The engine takes as long as before with the gyroscope in use; camera only,
up to a millisecond a frame more on a laptop.

Limits (the first three were taken up in the round above):

- **A rough walk still costs a few pixels.** With every footfall smearing
  the picture the followed points slip a little along the smear, all the
  same way, and the pose goes with them: 3.5 px after five seconds of such
  a walk in every room tried. Not yet put right.
- What is placed while the tracker stands on a part of the map it began
  while adrift is not carried over when the parts are put together: it
  ends up off by the drift that was taken out. The engine has no anchors
  of its own yet.
- An older part of the map is found again only if it appears within about
  an eighth of the picture's longer side of where the drifted pose expects
  it. Further out than that, or seen from the other side, it is not
  recognised: finding a place from nothing is still to come.
- Not yet seen on a phone.

### Surfaces: floors, table tops and walls (2026-12-13)

The engine now finds the flat parts of a scene in its own map and says what
a line of sight lands on. Until now the demos looked for a floor in
JavaScript (`LevelFinder`), with which way is up read once at the start;
both are gone from the demos' script, and walls are found too. The engine's
interface changes by addition only, and tracking itself is untouched: all
seven iPhone recordings replay to the same poses, digit for digit, with this
build as with the one before it.

- **The engine learns which way is up.** `push_orientation(time_ms, alpha,
  beta, gamma, screen_angle)` takes `deviceorientation` readings exactly as
  the browser reports them (the same rule as for the gyroscope: nothing is
  converted in JavaScript). Each says which way is up as the camera sees it;
  the tracker's own orientation carries that into its world, and about ten
  seconds of readings are put together, one taken while the phone turns
  fast counting for less. `get_up()` gives the direction, `up_source()`
  whose word it is ("assumed": the top of the first picture; "sensor";
  "told"), and `set_up(x, y, z)` is for a page that knows and has no sensor
  to pass on. When the gyroscope comes into use and the orientation is put
  right, the balance begins again.
- **Surfaces** (`src/tracker/surfaces.rs`): `surfaces()` gives each with a
  number that it keeps, whether it is level or upright, whether it is taken
  for the floor, its middle, the way it faces, an outline, its area and how
  many mapped points it rests on; `surface_count()` how many there are. The
  map is looked over five times a second. A surface begins from mapped
  points that share a height, or that stand in one line as seen from above;
  a plane is fitted through them (an upright one exactly plumb) and grows by
  the points on it near its outline. It is reported if it rests on enough
  points whose place is known well (ten, a roughly placed one counting for
  half; more for a thick layer), is wide both ways (a row of points along
  the foot of a wall is not a surface), and has its points gathered at the
  plane, not merely cut by it. Level means within 7 degrees of level,
  upright within 15 of plumb; anything else is not reported. Two surfaces
  that turn out to lie in one plane become one under the older number
  (`took_over` names the other), and one that loses its points is gone. The
  floor is the lowest level surface found below the camera.
- **Hit tests**: `hit_test(x, y)`, for a point of the picture in pixels, and
  `hit_test_ray(...)`, for any line of sight, give where the line lands, the
  way the surface faces there, the distance, and what it landed on:
  "surface" (within a surface's outline, the nearest first), "points"
  (mapped points that lie level together but are too few for a surface yet),
  or "beyond" (the plane of a floor or a wall continued past what is mapped
  of it; a table ends at its edge). Null where the map shows nothing.
- **A wall demo** (`wall-demo.html`): the upright surfaces are outlined, and
  a picture hangs, plumb, where the ring lands on one.
- **Hit-testing demo**: the surfaces the engine finds are drawn (level ones
  green, upright ones amber, each with a faint fill), the ring lies on
  whatever it lands on, walls included, and markers stick out of walls. Once
  the engine has found the floor, the "floor below the phone" setting says
  how big its world is and distances are given in metres; before that a
  surface is named without one.
- **Toy rocket and AR cube**: the pad goes down on level ground the engine
  has found under the ring (never on a wall), and while aiming the ring
  follows the engine's "up" as it settles. The AR cube is levelled by it
  once, with the first frame, and then stays where it is.
- **Recordings, format version 3**: a recording says which orientation
  readings the engine had been given before each frame (`orientationSeq`
  per frame; `seq`, `fedTime`, `screenAngle` per reading;
  `orientationSeqAtStart`), and what the engine then took to be up and how
  many surfaces it had (`up`, `surfaces` per frame). A replay follows that
  to the letter and says whether "up" and the count come out the same.
  `tools/replay.mjs --surfaces` lists what the engine finds and what the
  middle of the picture lands on (`QUAR_SURFACE_FRAMES=1`: frame by frame);
  `--floor` is now another name for it, the demos' own finder being gone.
- **SDK**: `Tracker6DoF.pushOrientation`, `up`, `getUpForThreeJS()`,
  `upSource`, `setUp()`, `getSurfaces()`, `getSurfacesForThreeJS()`,
  `getSurfaceCount()`, `hitTest()`, `hitTestForThreeJS()`, `hitTestRay()`;
  `IMUManager` asks for the orientation sensor in the same tap as for the
  motion sensor, and `feedTracker` hands the tracker both. `HitTester` still
  wraps the earlier plane detector and knows nothing of these surfaces.
- **Demo helpers** (`docs/assets/quar-demo.js`): `watchOrientation` (feeds
  every tracker made with `newTracker`), `sceneUp`, `upLabel`, `landingAt`,
  `wallAxes`, `SurfaceOutlines`. `watchGravity`, `upFromTilt` and
  `LevelFinder` are removed.

Measured:

- **A simulated room** with a floor, a table and two walls
  (`tests/surfaces_ground_truth.rs`: 300 frames along a known path, with a
  gyroscope and an orientation sensor): up comes out 0.05 degrees off; the
  floor, the table top and both walls are each found within 2 degrees of
  how they lie (the bound the tests hold) and within 2% of where they are
  (as measured; the tests allow 3 to 11%), the table as a surface of its own
  with its outline within a tenth of a unit of the real edge; lines of sight
  land within 3% of their distance from the place aimed at; every surface
  keeps its number from the frame it first showed in. 300 points heaped
  about a room with no flat side to them show no surface.
- **The iPhone recordings** (`--surfaces`; frames, of about 241, in which
  the middle of the picture lands on a surface, on a level patch of points
  that is no surface yet, or on a floor or wall continued past what is
  mapped of it; the last column is in how many the demos' old finder found
  anything):

  | Recording | Surfaces found | On a surface | On points | Continued | Old finder |
  |---|---|---|---|---|---|
  | Holding still | none | 0 | 0 | 0 | 0 |
  | Turning in place | none | 0 | 0 | 0 | 0 |
  | Stepping sideways | 2 level, 2 upright | 78 | 48 | 74 | 115 |
  | Tilting down to the floor | 1 level, 1 upright | 0 | 89 | 48 | 86 |
  | Over a floor | the floor (327 points), 1 upright | 150 | 6 | 38 | 123 |
  | Round a shelf unit | the floor (323 points), 1 upright | 203 | 0 | 8 | 203 |
  | Past a desk | 1 level, 1 upright; 2 more did not last | 19 | 137 | 3 | 163 |

  I looked at the outlines drawn over a few frames of each recording: the
  floor and rug, a lace cloth hanging at the side, the front of the shelf
  unit, the desk with its keyboard, a monitor, the screen of a phone
  standing on the desk. In those frames nothing was outlined where there is
  no such surface. The two that did not last past the desk were a corner of
  the monitor (six frames, on 13 points) and the phone's screen (thirty
  frames), each lost as it left the view.
- **Cost**: about half a millisecond a frame on a laptop, averaged over the
  five looks a second (10.1 to 10.6 ms a frame on the floor recording, 14.1
  to 14.6 round the shelf, least of four runs each): about 3 ms for each
  look. That is more than the 1 ms a look this was meant to take. The
  engine's module grows from 504 to 586 KB (211 to 244 KB gzipped).

Limits:

- A surface needs things on it for the tracker to hold on to: a bare white
  wall or a plain floor is not found. And the phone has to travel a little
  while looking at it; turning on the spot maps nothing.
- An outline reaches as far as what has been looked at, and runs round the
  points without following a bend: an L-shaped floor is outlined across its
  corner.
- **The floor is the lowest level surface found.** One camera cannot tell a
  table top seen from near from a floor seen from further off, so until the
  real floor has been mapped a table top carries the mark (it does in the
  desk recording), and the hit-testing demo's metres are then out by as much
  as the table is higher than the floor.
- After the camera has turned right away from everything it had mapped, new
  parts of the map can come out at a scale of their own (about 0.8 in a
  simulated room), and their surfaces with them. The surfaces test walks
  the room in one unbroken sweep for that reason.
- None of this has been tried on a phone yet: the measurements are from
  simulated rooms and from replays of the seven recordings.

### First run on Android (2026-12-12)

The demos were tried on a Samsung Galaxy A51 in Samsung's browser. The
engine runs and tracks there. It takes about 28 ms a frame (3 to 5 on the
iPhone), only about 9 frames a second get through, and the gyroscope stayed
at "Checking". Replaying an iPhone recording as such a phone would see it
showed one way that happens: when the gyroscope's readings reach the engine
fewer than about ten times a second, as on a page too busy with every frame
to be handed them, the turn between two frames cannot be followed and the
check never gets to weigh anything. (A camera that hands frames over late
is not it: up to 170 ms late the gyroscope is still taken up, and beyond
that it is reported as left out, not as being checked.) Whether that is
what happens on the A51 is not known yet, so the engine and the demos now
say:

- **What the gyroscope check is waiting for**: `gyro_waiting_for()` gives
  "turning" (the phone has to turn a little), "readings" (they come more
  than a tenth of a second apart), "matches" (too few points in view) or
  "times" (frames without their capture time), and the demos show it in
  words next to "Checking". `gyroWaitingFor` in the SDK.
- **Where a frame's time goes** (6DoF demo, under "More"): frames the camera
  delivers per second, frames tracked per second, the time spent reading
  each picture out of the camera, and how many gyroscope readings arrive
  per second with the longest gap between them.

That readout, on the A51: 8 frames tracked a second of the 12 the camera
delivers, 77.5 ms to read each picture, 38.8 ms in the engine, and
gyroscope readings 4 a second with gaps up to 396 ms. So the page is busy
for nearly the whole of every frame, the browser hands it no sensor readings
meanwhile, and that is what keeps the gyroscope at "Checking". Most of the
time goes on fetching the picture: the camera's frame lives on the graphics
chip there, and drawing it into a canvas kept in memory fetches all of it,
at full size, before it is scaled.

- **Camera frames are read the faster of two ways** (`FrameGrabber` in the
  demos): through a canvas as before, or through WebGL, where the frame is
  scaled on the graphics chip and only the small picture is fetched. The
  first twelve frames are read by turns one way and the other and the
  faster is kept, so a phone on which the canvas is quicker keeps it. The
  6DoF demo says which way won. On the A51 WebGL won: 41.1 ms to read a
  picture where the canvas took 77.5. That frame's reading showed the
  engine at 60.1 ms, 10 of the camera's 11 frames a second tracked, and
  gyroscope readings 6 a second with gaps up to 257 ms: still too few for
  the check, which goes on waiting for readings. The page is busy for the
  whole of every frame either way; what is left is to take the tracker and
  the frame reading off the page's main thread.

Three more recordings from the iPhone (2026-12-12, made with 0.4.0: looking
straight down at a floor while stepping sideways, walking round a shelf
unit, sliding past a desk with hardly any turning) showed that the gyroscope
was being checked against the wrong witness. This round changes what it is
checked against and what follows from that. The engine's interface changes
by addition only.

### Fixed

- **The gyroscope was turned away exactly where it is needed.** It was held
  to the camera's own account of its turning. A camera sliding past a flat
  or distant scene takes its travel for a turn, so a gyroscope that rightly
  reported no turn "accounted for 1% of the camera's turning" and was
  rejected (the desk recording); tracking by camera alone then leapt 20 to
  73 px for eight frames. Now every way of reading the gyroscope (two axis
  orders, fourteen delays) is weighed each frame against the matches
  themselves: does its turn since the keyframe explain how the tracked
  points moved, by itself or with a direction of travel fitted to it? One is
  used once it has explained 90% of the matches over ten frames' worth of
  turning and failed in at most 15% of the frames, with the other axis order
  clearly worse. On the seven recordings it comes into use at frames 14 to
  30 (half a second to a second in); with 0.4.0 it was 32 to 68, and never
  past the desk (rejected) or while holding still (too little turning to
  tell by).
- **A new keyframe on every frame.** While the pose was taken from the map,
  a keyframe estimate that differed from it counted as "the map found
  again", which started a new keyframe, threw away first sightings and kept
  the map from growing. Only a pose that comes onto the map from off it
  counts now.
- **The orientation wandered from the gyroscope.** With the gyroscope in use
  the orientation could still follow the picture by 0.15 degrees, and over a
  recording it wandered up to 4.6 degrees from the gyroscope's own record,
  which tilted mapped floors by 3.6 to 5.7 degrees against "up". It is now
  held to 0.03 degrees: under 0.2 degrees of wander, floors within 1 to 2
  degrees of level.
- **The beginning of a step was read as a turn.** With the gyroscope, travel
  is taken up from a sixth of `min_parallax` (it was a half) and in full
  from a half (it was the whole), and the allowance for timing follows the
  change in turn rate since the keyframe, not the rate itself.
- **Leaps.** Two views of a flat or distant scene can be read in more than
  one way, and the wrong one puts the camera far from where it was a frame
  ago. An estimate further from the last pose than the recent step plus 3%
  of the scene distance is held back (`held` in the frame report) unless it
  lands in the same place three frames running; a map fit that leaps is
  refused.
- **Parts of the picture left without points.** Topping up considered only
  the 150 strongest corners of the frame; it now considers every corner.

### Added

- **A remembered gyroscope reading.** `set_gyro_reading(axis_order,
  delay_ms)`, given before the first reading, puts the gyroscope to use from
  the first frame, so a second visit never tracks by camera alone. The
  reading stays on trial: a wrong one is dropped within half a second, the
  right one found, and the harm undone. The demos keep what the engine found
  in `localStorage`; in the SDK `QuarEngine` does (`tracking.rememberGyroscope`,
  on by default), with `Tracker6DoF.gyroReading` / `setGyroReading` and
  `loadGyroReading` / `saveGyroReading` / `forgetGyroReading` for pages that
  manage it themselves. A recording notes what its tracker was given
  (`settings.gyroReading`) and replays exactly with it.
- **Orientation and position put right together** when the gyroscope comes
  into use (within the first ten seconds). Until then the orientation is the
  camera's own guess; where that is more than half a degree from the
  gyroscope's record since the first frame it is replaced, and the position
  moves to where the scene's typical point straight ahead is seen where it
  was, since the turn that is taken back was travel. Replacing the
  orientation alone made everything placed so far step across the picture:
  19.8 px in the simulated floor session and 7.7 px on the desk recording,
  now 0.4 px and nothing beyond the frame's own motion.
- **Which map points are well placed.** A point remembers how far its two
  sight lines had opened when it was placed. `get_settled_map_points()`
  gives those placed at 3 degrees or more (`getSettledMapPoints` in the
  SDK), and the fit of the pose to the map counts each point for as much as
  it is well placed.
- **Level surfaces where the line of sight lands** (hit-testing and rocket
  demos). The finder goes by the mapped points around the place where the
  line comes down, not by layers across the whole map, so a floor that the
  map has on a slight slope is still found; between full looks it takes in
  what was mapped since. It counts well-placed points first and roughly
  placed ones only ten at a time (five to nine of them on a cabinet front
  passed for a ledge that is not there).
- **Replay**: `--gyro-reading none|order:ms`; `QUAR_FLOOR_FRAMES=1` lists the
  frames in which the ring landed on a surface; the CSV gains the map's size,
  points found again and whether the gyroscope was weighed that frame.
- **Tests**: over a bare floor with the gyroscope (orientation within 0.3
  degrees, the mapped floor flat within 3%), what a remembered reading does
  right and wrong, an object placed at the start staying put as the
  gyroscope comes into use, a gyroscope kept while sliding past a wall; in
  the built package, the remembered reading and a recording made with one;
  on the site, the level finder on made-up maps and the reading remembered
  between trackers.

### Changed

- **The slide measure** (`tools/replay.mjs --slide`) leaves out points on
  things that move by themselves (the feet of whoever holds the phone, a
  curtain): a point whose object keeps stepping differently from the others
  followed at the same time. Figures from before this change are not
  comparable with those below.
- Where no mapped point is in view, the scene is taken to be as far away as
  the map's typical point has been lately, not the nominal scene distance.
- A picture smeared by motion places points less exactly: 5% of the median
  flow since the last frame is added to the match threshold.
- Camera only and already on the map, the fit to the map is also started
  from the last pose, and the better of the two is taken.

### Measured

How far virtual objects shift against the picture, in px per frame of the
360x640 frame the engine works on (rms over the recording, worst frame in
brackets), by `tools/replay.mjs --slide` as it is now, on the seven
recordings from the iPhone:

| Recording | 0.4.0 | Now |
|---|---|---|
| Holding still | 0.04 (0.1) | 0.04 (0.1) |
| Turning in place | 0.29 (1.4) | 0.26 (1.2) |
| Stepping sideways | 0.23 (1.5) | 0.21 (1.1) |
| Tilting down to the floor | 0.08 (0.3) | 0.07 (0.3) |
| Over a floor, stepping sideways | 0.80 (6.3) | 0.58 (5.7) |
| Round a shelf unit | 0.46 (3.2) | 0.38 (1.7) |
| Past a desk | 3.27 (34.5) | 0.43 (4.8) |

The gain is where the failure was (the desk). These figures swing with the
frame a session starts at. Leaving out the first 3 to 12 frames, the floor
recording gave 0.63 typically for 0.4.0 and 0.86 now, each up to about 1, so
this measure shows no gain over the floor (its worst frames there are those
in which the holder's feet and a curtain fill most of the picture); past the
desk it was 1.23 against 0.15. What the floor recording gains is a level map
and a floor that is found. The ring of the hit-testing demo lands on a
mapped surface in 123 of 241 frames over the floor (0.4.0: 11), 203 of 240
round the shelf (180), 163 of 241 past the desk (53), 115 of 241 stepping
sideways (75) and 86 of 242 tilting down to the floor (none).

The engine takes typically 3 to 5 ms a frame on the iPhone (360x640, 0.4.0
with the gyroscope and the map in use). Weighing the gyroscope against the
matches costs nothing measurable.

### Known limits

- **Camera only, a flat scene is read wrongly.** A camera passing over a
  floor that fills the picture cannot tell travel from turning by the picture
  alone: in the simulated floor session the orientation ends up to 22
  degrees off, and on the three new recordings the camera alone ends 5 to 21
  degrees from the gyroscope. A page that is refused the motion sensors
  tracks rooms with depth in them, not bare floors. A test holds this, so
  that the documents stay true.
- The three new recordings say nothing about the QR demos: the record page
  does not look for codes, and at its 360x640 the code in view is about 65 px
  wide.

## [0.4.0] - 2026-12-12

A review found that the 6DoF tracker returned the identity pose for every
input while all 543 unit tests passed. This release repairs the tracking
maths and checks it against simulated scenes where the camera's true motion
is known and against recordings from a phone; adds the gyroscope, a map that
keeps drift from building up, and QR codes that are read; rebuilds the
landing page and the demos; and brings the SDK back in line with the engine.

The version number jumps from 0.1.0 (crate and SDK) to 0.4.0 to rejoin this
changelog, whose earlier entries were numbered ahead of the packages.
Nothing is published on crates.io or npm.

### Fixed

- **Five-point solver** returned no solution for any input: the null space of
  the 5x9 system came out as four identical vectors. Rewritten with a
  Householder QR null space, Hessenberg and shifted-QR eigenvalues, inverse
  iteration and a Gauss-Newton polish. It recovers the true essential matrix
  in more than 99.9% of exact trials, in about 43 microseconds.
- **3x3 SVD** gave non-orthogonal factors for rank-deficient matrices, so 44%
  of essential-matrix decompositions were not rotations. Replaced with a
  one-sided Jacobi SVD.
- **Eight-point solver** was biased by 0.2 to 0.8 degrees on exact data and
  accepted degenerate point sets. It now enforces rank 2 after
  denormalising and returns `None` for degenerate input.
- **RANSAC thresholds** were compared with squared distances, which made the
  effective tolerance about 17 pixels. Thresholds are now distances, scoring
  is MSAC with adaptive termination, and the model is refined on its inliers.
- **Tracker pose**: orientation and position are composed consistently as
  camera-to-world from a keyframe. A 15 degree pan is now reported as 14.9
  degrees (it was reported as no motion).
- **Optical flow** lost every feature within 40 pixels of the frame border and
  rejected more than half of the correct tracks; features are topped up as
  they are lost instead of all at once.
- **QR detection** found nothing on a light background (the scan only tested
  runs that began with the colour of the row's first pixel), swapped the
  top-right and bottom-left corners, and computed its pose with a two-view
  decomposition that does not apply to a known target.
- **Image targets** were found only when they appeared at exactly the
  registered size, and were rejected when partly out of view. Templates now
  carry a size pyramid, descriptors are computed on a smoothed image, and the
  pose comes from the planar-target formula.
- **Hit testing and AR cube demos** took "down" to be the bottom of the
  screen at the moment they started, so a phone that was tilted at the start
  got a tilted floor. They now ask the orientation sensor which way is up.
- **Stale files after an update.** A browser could pair a newly published
  page with the previous engine or helper script from its cache, which showed
  as "set_smoothing is not a function" or a start button that did nothing.
  Every reference now carries a version tag (`scripts/build-site.py`, checked
  in CI), and a page that fails to load its code says so.
- **Default camera intrinsics** assumed the 60 degree field of view lay along
  the frame's width even for portrait frames; it now lies along the longer
  side.
- **Demos** stretched the camera picture to 640x480 before tracking (feeding
  the engine non-square pixels), drew overlays that did not line up with the
  video, and overlapped their panels on phones. The worker demo crashed when
  shared memory was available.

- **SDK: gyroscope axes.** `IMUManager` took `alpha`, `beta` and `gamma` for
  rates about X, Y and Z. The standard has them about Z, X and Y (WebKit
  does report X, Y, Z). Readings are now in device axes under an axis order
  that follows what the tracker found, the interval is in milliseconds on
  WebKit too, and `accelerationIncludingGravity` has the standard's sign
  under either convention.
- **SDK: sideways screens.** `deviceToCameraAccel` / `deviceToCameraGyro` had
  the conversions for screen angles 90 and 270 the wrong way round.
- **SDK: hit tests leaked and returned BigInt ids.** The engine's plane and
  hit objects were never freed, and their 64-bit ids reached the caller as
  BigInt where the types said number. They are read, freed, and the ids
  converted.
- **SDK**: an IMU calibration that timed out set its state to an enum member
  that does not exist (`CalibrationState.Idle`), which also failed the type
  check; it now becomes `Failed`. The SDK had no ESLint configuration, so its
  lint step could not run; `sdk/.eslintrc.cjs` adds one.
- **CI**: the codebase did not pass `cargo fmt --check`, nor Clippy on the
  current stable toolchain (1.100); both pass now.

- **Shaky pose on a real phone.** Recordings from an iPhone showed its camera
  sees about 70 degrees along the long side, not the 60 the engine assumed.
  With 60, the rotation error against the phone's gyroscope was three to
  five times larger (1.05 against 0.39 degrees per frame while turning, 0.78
  against 0.15 while tilting down to the floor). The default is now 70.
- **A camera that only turns** is now fitted as a pure rotation when that
  explains the matches as well as the full turn-plus-travel solution, which
  let turn errors pass as sideways steps. In simulation, turning in place is
  about ten times steadier.
- Feature tracks that disagree with the camera's motion for three frames
  running are dropped instead of being followed forever.
- `process_frame_vio` no longer applies its "fusion" step, which pulled the
  pose toward a one-frame gyroscope turn and returned the unsmoothed pose. It
  is plain `process_frame`; the gyroscope goes in through
  `push_rotation_rate` and `process_frame_at` (see Added).
- **Virtual objects trailing behind the picture.** Replaying the iPhone
  recordings with points of the picture followed independently of the tracker
  showed that the output smoothing was the largest remaining cause of objects
  sliding: a hand never holds still, and a smoothed pose trails behind it.
  Every strength of smoothing made the objects slide more, not less (while
  held still: 0.27 px a frame at the lightest setting against 0.08 without).
  Smoothing is now off by default.
- **A step sideways read as a turn.** Past a scene that is flat or far away,
  travelling and turning look alike to a camera, and part of each step was
  taken for a turn (and the reverse). With the gyroscope as a witness the two
  are told apart: in simulation the orientation error while stepping sideways
  falls from 0.31 to 0.13 degrees.
- The pose passed from "turned" to "turned and travelled" in one step, and
  while travel was only partly taken up the orientation and the position did
  not belong to the same explanation of the picture. The pose is now a
  mixture of the two explanations in between, so the picture stays explained
  all the way.
- Features were topped up only once fewer than 50 were left, so a phone often
  tracked on 30 to 50 points. They are now topped up below 100.
- **A tilted QR code** had its fourth corner completed as a parallelogram
  from the other three, which put it 26 to 35 px off in a 640x480 picture of
  a code tilted 35 degrees and gave the pose of a code facing the camera.
  The corner is now measured (see Added): within 1.1 px and 1.3 degrees for
  versions 2 to 6 at tilts of up to 41 degrees, 1.9 px and 2.1 degrees for
  version 1.
- **QR codes at an angle were often not found at all.** One finder pattern
  could be reported twice (its detections were gathered around the first of
  them, not around their middle), the three patterns had to sit nearly as
  those of a code facing the camera, and a turned code was taken for a
  smaller version than it is (its modules were measured along scan lines
  that cross them at a slant). Detections are now gathered around their
  running middle; a triple that only fits a tilted code is accepted if the
  code then reads; the version comes from measuring each finder pattern for
  itself; and where a false fourth pattern allows several triples, reading
  decides between them.
- **Drift that kept growing.** Every frame was measured against one recent
  keyframe and the result chained on to the last, so each keyframe added its
  own error and its own guess at the scale. The tracker now keeps a map (see
  Added) and takes the pose from it. In the simulated room, going round the
  same path six times without a restart, the cube ended 12.4 px from where
  it belongs and the orientation 1.7 degrees off; now they stay at 2.5 to
  2.9 px and 0.19 to 0.24 degrees from the first round to the sixth.
- **Something moving through the scene** could pull the rotation along with
  it: a group of matches that move together a little, slowly, was within the
  tolerance of the turn fit and was averaged in. The fit now judges each
  hypothesis after refitting it on its own support and ends with a weighted
  polish in which a match that fits less well counts for less.
- **The gyroscope went unchecked while the camera travelled.** Once in use,
  it was compared with the camera only in frames where the camera had turned
  without moving, so its timing could not settle and a gyroscope gone wrong
  was noticed late. Where there is a map, the mapped points now give their
  own account of the orientation in every frame, with nothing held to the
  gyroscope, and that is what it is checked against.

### Changed

- **`Tracker6DoFHandle` pose contract.** `rotation` and `translation` are the
  camera's orientation and position in the world, in computer vision axes.
  `set_scale` and `get_scale` now mean the assumed distance to the typical
  scene point (default 1.5), because a single camera cannot measure scale.
- **Default field of view: 70 degrees** along the longer side of the frame
  (it was 60).
- **Smoothing is off by default** (`set_smoothing(0..1)` still switches it
  on). Where the gyroscope is in use, a smoothed orientation is carried
  forward by the gyroscope's turn, so it no longer trails behind a real turn.
- **Recordings** are format version 2: each motion reading carries a number,
  the time it was given to the engine with and the screen's angle, and each
  frame says which readings the engine had been given before it. Version 1
  recordings still replay.
- **`set_scale` while tracking** rescales the world about its origin: the
  camera's position and the map move together. (It used to change only how
  later motion was scaled.)
- **`get_map_points`** returns each mapped point once, in world coordinates,
  including points not in view. It used to return the points triangulated at
  each keyframe, again and again, so the "map" was mostly duplicates.
- **The landing page's tracker is no longer restarted** every 15 seconds: the
  camera goes round the same path and the map holds the cube in place.
- **The demo pages are built from sources.** Every demo shared forty lines
  of shell (the head, the message for a page that did not load, the start
  screen, the import map), copied thirteen times. The shell is now
  `site/layout.html`, each demo's own part is `site/demos/<name>.html`, and
  `scripts/build-site.py` writes the pages in `docs/` from the two, then the
  three copies under `examples/`, then the version tags (it replaces
  `scripts/stamp-assets.py`). The published pages are the same static HTML
  as before, byte for byte apart from a note saying where they come from.
  `--check` (in CI) fails on a page, a copy or a tag that is out of date,
  and on a page without a source. `make site` rebuilds the engine and the
  pages; `make pages` the pages alone.
- **Three.js is hosted with the site** (`docs/assets/vendor/`, release 160,
  with its licence) instead of being loaded from a CDN. No page depends on
  another server any more, and the site tests no longer need the network.
- **Tracker configuration.** `ransac_threshold` (normalised units, squared)
  is replaced by `ransac_threshold_px` (pixels, default 1.0). Defaults are now
  a 15 pixel flow window, 150 features and a flow error limit of 30.
- **Breaking:** the exported console helpers are now `console_log`,
  `console_warn` and `console_error`. An export named `log` replaced the maths
  library's `log` in the WebAssembly binary.
- **Breaking:** a detected QR code's `corners` are the outer corners of the
  symbol (they were the centres of the finder patterns) and `size_pixels` is
  its side length. QR and image-target poses are in metres, to the centre of
  the target.
- `ImageTargetDetectorHandle::add_template` replaces a template that has the
  same id, and `get_template_feature_count` counts features over all sizes.
- At 640x480, `process_frame` takes 10 to 16 ms on a laptop, down from 95 to
  140 ms. Descriptor matching compares four 64-bit words instead of 32 bytes.
- `SPRINTS.md`, `ADDITIONAL_SPRINTS.md` and `PRD.md` moved to `docs/`.

- **Breaking (SDK): the SDK wraps the engine as it is.** It had fallen far
  behind: about twenty of the tracker wrapper's methods called engine
  functions that no longer existed, with every test passing against
  hand-written stand-ins.
  - `Tracker6DoF`: `processFrame(frame, timeMs?)`, `pushRotationRate(...)`,
    `gyroStatus` / `gyroAgreement` / `gyroDelayMs` / `gyroAxisOrder`,
    `frameReport()`, `sceneDistance`, `smoothing`, `fieldOfView`,
    `setFieldOfView()`, `setIntrinsics()`, `getMapPoints()` and
    `getMapPointsForThreeJS()`. Options are `sceneDistance`, `smoothing`
    and `fieldOfView`. The VIO, accelerometer and stabilisation methods are
    gone, with `processFrameVIO` and `pushIMU`. `createTracker6DoF` no
    longer returns a promise.
  - `ARSession`: `enableVIO` and `enableStabilization` are gone; `setIMU(imu)`
    feeds the gyroscope to the tracker; `update(frame, timeMs?)` takes the
    frame's capture time in milliseconds.
  - `QuarEngine`: the engine's location is passed in (`wasmUrl`, or an
    already loaded `engineModule`); frames go to the tracker at the camera's
    own aspect ratio instead of cropped to the canvas; `tracking.smoothing`
    (now off by default), `fieldOfView`, `sceneDistance` and `enableIMU` are
    applied; a connected Three.js camera also gets the field of view that
    matches the picture. Without the engine the state stays `initializing`
    (it used to say `tracking`) and `getLoadError()` says why.
  - Worker: `WorkerConfig` carries the tracker's real settings (`fieldOfView`,
    `sceneDistance`, `smoothing`) in place of four that nothing read;
    frames are processed with their capture time; `WorkerBridge` passes
    gyroscope readings on (`pushRotationRate`) and reports `gyroStatus`.
  - `IMUManager` readings carry the raw gyroscope reading and are on the
    events' own clock; `DebugOverlay` shows the frame's mode, mapped points
    in use and the gyroscope's status.
  - The package has an `exports` map, its CommonJS build is
    `dist/quar-sdk.cjs` (a `.js` file is an ES module under
    `"type": "module"`), and it no longer lists a `wasm/` folder it never
    had. `checkCompatibility().supported` no longer requires Web Workers.

### Added

- **Ground-truth tests** in `tests/`: 15 for the geometry solvers and 25 that
  render a synthetic scene along a known camera path and run the whole
  tracker on it, six of them with a simulated gyroscope and five on the map
  (repeated laps, scale from keyframe to keyframe, a one-centimetre step,
  something moving through the scene, recovery after the picture was lost).
- **Record and replay.** `docs/record.html` saves a few seconds of a session
  (every frame as the grey image the engine works on, the raw motion sensor
  readings, the engine's answers) as a zip. `tools/replay.mjs` replays it
  through the engine bit for bit, compares the camera's turning with the
  gyroscope's, and with `--fov-search` finds the camera's field of view.
- **Tests of what is shipped, in CI.** `tests/wasm/` runs the built WASM
  package under Node (the simulated room within drift bounds, determinism, a
  recording replayed exactly). `tests/site/` opens the landing page and every
  demo in a headless browser with a fake camera, finds a real QR code and the
  demo picture through a canvas standing in for the camera, and records and
  replays a session. The placeholder integration job is replaced by these.
- **Field of view.** `set_field_of_view(degrees)`, `get_field_of_view()` and
  `set_intrinsics(fx, fy, cx, cy)` on the 6DoF handle. It matters more than
  expected: a lens 10 degrees wider than assumed makes the pose about seven
  times shakier while the camera travels. The 6DoF demo has a slider for it,
  remembered per device and used by every demo.
- **The gyroscope, for rotation.** `push_rotation_rate(time, alpha, beta,
  gamma, screen_angle)` takes a `devicemotion` reading exactly as the browser
  reports it, and `process_frame_at(rgba, width, height, time)` takes a frame
  with its capture time. The readings are not taken on trust. Browsers
  disagree about which axis each rate belongs to (WebKit names them X, Y, Z
  where the standard says Z, X, Y), and devices about how late a frame is
  stamped, so the engine scores every combination against the camera's own
  turning and uses the gyroscope only once one of them clearly agrees
  (`gyro_status()`: none, checking, used, rejected; `gyro_axis_order()`,
  `gyro_delay_ms()`, `gyro_agreement()`). It then tells a turn from travel,
  holds the rotation steady while the camera travels, and keeps the
  orientation going when the picture gives nothing to hold on to. A
  gyroscope that contradicts the camera is left out, and tracking is exactly
  what it would be without it. The demos feed it through `watchMotion()` and
  `trackFrame()` in `docs/assets/quar-demo.js`.
- **A map, and the pose from it.** A point that has been seen from two places
  far enough apart for its sight lines to cross at a definite spot (1.5
  degrees) is placed in the world, and placed again, better, as the angle
  grows. Once a dozen mapped points spread over the frame are in view, the
  pose is whatever makes them fall where they are seen (a robust fit,
  started from the keyframe's estimate and held to its rotation, or to the
  gyroscope's where that is in use). Points that fit no longer are let go.
  A mapped point that leaves the view stays in the map with a small patch of
  the picture, and is taken up again when a tracked point turns up where it
  should be and looks like it, which is what ties the pose to places seen
  before. After the picture has been lost altogether (a hand over the lens),
  the map is searched more widely and the pose comes back onto it. While
  there is no map (at the start, or while the camera only turns), tracking
  is by keyframe as before.
- **Measured on the iPhone recordings** (how far virtual objects pinned to
  points of the picture shift against it, pixels of the 360x640 frame per
  frame, as shown on screen): turning 1.81 before, 0.28 now; stepping
  sideways 2.65 before, 0.26 now; tilting down to the floor 0.71 before, 0.08
  now; holding still 0.36 before, 0.04 now. Without a gyroscope the new
  figures are 0.42, 0.28, 0.08 and 0.04. (With the gyroscope and before the
  map: 0.31, 0.39, 0.15 and 0.08.)
- **`tools/replay.mjs --slide`** makes that measurement: it follows points of
  the picture through a recording by their appearance alone, pins a virtual
  object to each, and reports how far the engine's poses let the objects
  drift and shake. `--gyro on|off` gives the engine the recorded gyroscope or
  withholds it.
- **QR codes are read.** `detect` now returns what a code says (`text`,
  with `decoded`, `level` and `tilt_measured`) for versions 1 to 6, which is
  up to 41 modules a side and as much as a web address needs: digits,
  capitals and bytes (UTF-8, or Latin-1 where it is not valid UTF-8), with
  Reed-Solomon correction of damaged codewords. Kanji segments and larger
  versions are not read; such a code is still found and outlined.
  - `src/qr_target/grid.rs` lays the grid of modules over the picture. Each
    finder pattern is measured for itself (centre, and the size of a module
    across and down at that place), which gives the version and a first
    perspective. Versions 2 and up carry an alignment pattern near the
    fourth corner; with it the grid is exact. Version 1 has none, so its
    grid is focused instead: the fourth corner is moved about until the
    grid sits most squarely on the modules.
  - `src/qr_target/decode.rs` reads format information, unmasks, undoes the
    interleaving and parses the segments; `reed_solomon.rs` corrects.
  - Checked against codes written by an encoder that shares no code with
    the engine (`tests/data/qr_codes.txt`, 41 codes made with segno: every
    version, level and mask), as grids and drawn into pictures as a camera
    would see them: facing, turned, tilted up to 41 degrees, blurred, noisy
    and unevenly lit (`tests/qr_ground_truth.rs`, 9 tests). All 328 pictures
    in its report are read.
- **A target of known size gives the tracker its scale.** `TargetAnchor` in
  `docs/assets/quar-demo.js` takes the tracker's pose and a QR code's or an
  image target's pose from the camera, frame by frame. From two sightings a
  few centimetres apart it works out how many of the tracker's units make a
  metre, and from then on the target has a place in the tracker's world.
  The QR anchor demo uses it: the tower stands on the code, tilted as the
  code is, and stays where the code was after the code has left the view.
  The QR detection demo shows what the code says.
- **SDK: a check that cannot drift.** `sdk/src/contract/engine.ts` fails
  the SDK's type check when a wrapper's idea of an engine handle no longer
  fits the declarations the engine build writes (`docs/pkg/quar_engine.d.ts`),
  and `readme.ts` compiles every example of the SDK's README. Writing the
  first found the BigInt ids; the second caught two mistakes in the
  rewritten README before it was committed.
  Also new: tests of `QuarEngine` (there were none), and
  `CoordinateUtils.coverFieldOfViewY` for laying a Three.js camera over a
  camera picture that fills its view.
- **`frame_report()`** on the 6DoF handle says what the tracker made of the
  last frame: turned or travelled, how many matches each explanation
  accounts for, the parallax, whether the gyroscope was used and what it was
  checked against, how many mapped points the pose rests on, how many lost
  ones were found again, and how many the map holds.
- **Level surfaces in the demos.** The hit-testing and rocket demos look in
  the tracker's map for a floor or a table top: the height at which the
  mapped points gather, confirmed as a level plane by the engine's plane
  detector (`LevelFinder` in `docs/assets/quar-demo.js`). Where the ring
  lands on such a surface, at a place where the surface's own points are, it
  rests on that instead of on a floor taken on trust, and what is put down
  stays put as the phone moves. `tools/replay.mjs --floor` reports the same
  for a recording. On the two iPhone recordings where a map forms, it finds
  a desk top and the top of a cabinet; the floor in the second one is seen
  only while the phone tilts down without travelling, which is not enough to
  map it, so there the demos fall back on the set distance as before.
- **Pose smoothing**, off by default. A speed-adaptive low-pass filter
  ("1 euro") on the pose `process_frame` returns; `set_smoothing(0..1)` sets
  its strength. Worth switching on where the estimate really is noisy (poor
  light, few features) or the picture is not shown behind the objects. The
  6DoF demo has a slider for it.
- **Toy rocket demo** (`docs/rocket-demo.html`). Aim a ring at the floor, put
  the launch pad down where it shows, and launch: a countdown, lift-off in a
  cloud of smoke, a climb to follow with the phone, and a landing back on the
  pad under a parachute. The rocket throws a shadow on the real floor, which
  shows how high it is. Rocket, pad, parachute and smoke are built from
  Three.js shapes when the page starts (`docs/assets/quar-rocket.js`); there
  are no model files.
- **Landing page** with the tracker running live on a simulated room, so the
  engine can be seen working without a camera.
- **Shared design system** for the landing page and all eleven demos
  (`docs/assets/`): the QUAR logo, a palette taken from it, one typeface
  (Atkinson Hyperlegible Next, self-hosted under the OFL), and viewfinder
  brackets that change colour with the tracking state.
- All demos rewritten on the shared pieces. They pass frames at the camera's
  own aspect ratio, report errors on screen, and describe only what they do.
- The image target demo ships with a picture to look for
  (`docs/assets/demo-target.jpg`), so it works without choosing one first.
- `pose_from_planar_homography`, `refine_essential`, `inverse_depths`,
  `project_to_essential` and `jacobi_eigen_symmetric` in the tracker module.
- `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md`.

### Removed

- **Breaking:** the parts of the 6DoF tracker and its handle that
  `process_frame` never reached: the accelerometer and "VIO" calls
  (`push_imu`, `process_frame_vio`, `set_vio_enabled`, `get_gravity`,
  `get_vio_scale` and the rest), the stabilizer calls, the Kalman switch, and
  the bundle adjustment and loop closure wiring on the Rust side. The modules
  themselves (IMU preintegration, Kalman filter, optimisation, loop closure,
  stabilisation) stay in the crate with their tests. The gyroscope now goes in
  through `push_rotation_rate`.
- **Breaking:** `TrackerHandle`, the older rotation-only tracker, which mixed
  up its axes, together with `flow_compensation.rs` and `rotation.rs`, which
  only it used. Use `Tracker6DoFHandle`.
- The `wasm-bindgen-futures` dependency, which nothing used.
- `Tracker6DoFConfig::scale_method` (only its fixed value was ever read) is
  now `scene_depth`, and `TrackerConfig` loses three fields nothing read.
  `reset()` keeps the scene distance, like the other settings.
- The debugging export `Tracker6DoFHandle.test_essential()`, and the two old
  demo pages under `sdk/`.
- The WebAssembly binary is 489 KB (205 KB gzipped) with the map and the QR
  reader; it was 395 KB (168 KB) after the removals above and before either.

### Known issues

- The map holds drift down while the camera stays near what it has mapped.
  It does not find its place again from scratch: after wandering far, or
  after the picture was lost and the phone moved a long way meanwhile,
  tracking goes on from wherever it thinks it is. Loop closure and the
  accelerometer code are not connected to the tracker, and the tracker does
  not measure scale by itself (a target of known size gives it: see
  Added). Of the motion sensors only the gyroscope is used.
- A local bundle adjustment over the last five keyframes (each point placed
  from every keyframe that saw it, each keyframe from every point it saw)
  was tried at each new keyframe and is not in: on the simulated room and
  on the recordings it changed the figures above by less than they vary from
  run to run, and left unbounded it once let the map run away.
- A surface is mapped only while the camera travels. Tilting the phone down
  to a floor without moving it does not map the floor, and the demos then
  use the distance they are given.
- The gyroscope has been checked on one iPhone (recordings) and in
  simulation; Android phones are untested. The engine's own check decides
  per device whether to use it.
- QR codes above version 6 (more than 41 modules a side) and kanji segments
  are not read. A code that is not read is outlined with its fourth corner
  completed as a parallelogram, so its pose is that of a code facing the
  camera. Reading has only been tried on drawn pictures and on the landing
  page's own code through a canvas, not yet on a phone.
- The SDK has been checked against the engine's declarations and with
  stand-ins in Jest, not in a browser against the real engine: no page in
  this repository uses it.
- Real-phone results so far come from four recordings on one iPhone.

## [0.3.0] - 2024-12-31

### Added
- **Lighting Estimation** (Sprint 11)
  - Histogram-based ambient light analysis
  - Directional light estimation via 3x3 luminance grid
  - Color temperature detection using McCamy's approximation
  - LightingManager for Three.js integration
  - Temporal smoothing for stable light updates
  - 67 new Rust tests, 54 new SDK tests

## [0.2.0] - 2024-12-30

### Added
- **Three.js SDK** (Sprint 9)
  - ARSession for complete AR scene management
  - HitTester for plane-based object placement
  - AnchorManager for world-locked anchors
  - Tracker6DoF wrapper with IMU fusion
  - DebugOverlay for visual debugging
  - CoordinateUtils for CV-to-Three.js conversion
  - 440+ SDK tests

- **Loop Closure** (Sprint 18)
  - LSH-based visual vocabulary
  - Bag-of-Words image representation
  - TF-IDF weighting for place recognition
  - Pose graph optimization for drift correction
  - 38 new tests

- **Bundle Adjustment** (Sprint 16)
  - Levenberg-Marquardt optimizer
  - Reprojection residuals with Jacobians
  - Huber robust cost function
  - Structure and motion optimization
  - 39 new tests

- **Plane Detection & Hit Testing** (Sprint 19)
  - RANSAC plane fitting
  - Horizontal/vertical plane classification
  - Ray-plane intersection
  - Hit testing API
  - Gravity-aligned world frame

- **Web Worker Architecture** (Sprint 5)
  - WorkerBridge for main thread communication
  - SharedFrameBuffer for zero-copy transfer
  - AetherWorker for off-thread processing
  - worker-demo.html

## [0.1.0] - 2024-12-15

### Added
- **6DoF Tracking** (Sprints 6-13)
  - Essential matrix via 8-point algorithm
  - RANSAC outlier rejection with Sampson distance
  - SVD-based pose decomposition
  - Chirality check for correct pose selection
  - DLT triangulation for 3D point recovery
  - Pure-Rust linear algebra (no nalgebra dependency)
  - Camera intrinsics modeling

- **Visual-Inertial Odometry** (Sprint 8 VIO)
  - IMU preintegration (Forster et al.)
  - Accelerometer + gyroscope fusion
  - Automatic scale estimation
  - Gravity estimation and alignment
  - Bias correction

- **Robust Feature Tracking** (Sprint 21)
  - RANSAC flow outlier rejection
  - Feature quality scoring
  - Tracking confidence levels (Lost/Low/Medium/High)
  - Grid-based feature distribution

- **Gyro-Compensated Flow** (Sprint 20)
  - Gyro-based rotation prediction
  - Flow compensation to isolate translation
  - Gyro buffer with interpolation

- **Kalman Filter** (Sprint 22)
  - Extended Kalman filter for position/velocity
  - Mahalanobis gating
  - Motion model adaptation

- **Accelerometer-Aided Translation** (Sprint 23)
  - ZUPT (Zero velocity Update) detection
  - Gravity removal
  - Accelerometer integration with drift mitigation

- **Position Stabilization** (Sprint 24)
  - Multi-sensor stationary detection
  - Position anchoring
  - Drift decay
  - Visual anchors

- **ORB Descriptors** (Sprint 14)
  - 256-bit binary descriptors
  - Patch orientation (intensity centroid)
  - Hamming distance matching
  - Cross-check and ratio test

- **Keyframe Management** (Sprint 15)
  - KeyFrame struct with covisibility graph
  - MapPoint for 3D landmarks
  - Keyframe selection criteria

## [0.0.1] - 2024-11-15

### Added
- **Project Foundation** (Sprint 1)
  - Rust/WASM scaffold with wasm-pack
  - Build pipeline configuration
  - TypeScript SDK structure

- **Camera Access** (Sprint 2)
  - CameraManager for video stream
  - FrameCapture for frame extraction
  - iOS Safari support
  - Grayscale conversion

- **Feature Detection** (Sprint 3)
  - FAST-9 corner detector
  - Non-maximum suppression
  - Keypoint scoring
  - Grid-based NMS

- **Optical Flow** (Sprint 4)
  - Lucas-Kanade tracker
  - Image pyramids for multi-scale
  - Sub-pixel refinement

- **3DoF Tracking** (Sprint 5)
  - Rotation-only pose estimation
  - Homography-based approach

- **Memory & Performance** (Sprint 12)
  - Arena allocator
  - Frame buffer pool
  - Adaptive quality controller
  - Performance profiling

## Performance Milestones

| Version | WASM Size (gzip) | Tests | Features |
|---------|------------------|-------|----------|
| 0.7.1   | ~296KB           | 511 Rust, 697 SDK | What is placed stays after a quick swing, the floor from a small swing, the place found again after a page stood still |
| 0.7.0   | ~293KB           | 501 Rust, 755 SDK | The world's size held by the accelerometer, walks closed all the way round a thing, headsets and VR, places on a map, shoes, and many demos |
| 0.6.0   | ~302KB           | 641 Rust, 751 SDK | Finding its place again, metres from the accelerometer, pictures followed and labels, coaching, photos and video, A-Frame, faces, hands and the sky |
| 0.5.0   | ~255KB           | 659 Rust, 468 SDK | Surfaces, anchors, one AR session on the engine or the browser's own AR |
| 0.4.0   | ~205KB           | 627 Rust, 540 SDK | Tracking that is checked against ground truth, gyroscope, map, QR reading |
| 0.3.0   | ~51KB            | 493 Rust, 440+ SDK | Lighting |
| 0.2.0   | ~48KB            | 426 Rust, 440 SDK | BA, LC, Planes |
| 0.1.0   | ~35KB            | 300+ Rust | 6DoF, VIO |
| 0.0.1   | ~20KB            | 50+ Rust | 3DoF |
