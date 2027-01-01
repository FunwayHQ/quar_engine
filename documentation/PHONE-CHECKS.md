# What to try on a phone (2026-12-16)

Everything here was built after 14 December and has not yet been seen on a
phone. It is in the order it is most worth trying, the outdoor parts first.
Every page is on the live site from version 0.6.0 on, checks 5 and 6
from the two updates that followed it on the same day, checks 12 to
15 from the updates of 16 and 17 December, check 16 from the update
that adds the door to the sea (its turning round from the one in which
the gyroscope leads the engine through a brisk turn), check 17 from the
one that adds the tutorial on models, check 18 from the one that sets
things put down on a dashed outline on the floor once it is found, check
19 from the one that keeps the measure of distances from changing while
the phone is aimed (the evening of 17 December), check 20 from the one
that adds moving, turning and sizing with the fingers, check 21 from
the one that adds the distance check, check 35 from the one that finds
where the accelerometer sits (19 December), check 36 from the one that
adds the car, and check 38 from the one that draws large splats lighter.
Checks 1, 2 and 45
were for pages that are no longer on the site. Check 30 is for a computer first:
the skill in the Claude app and in Codex. Headsets have a list of their
own, for when there is one to hand: `headset.md`.

For each page, tell me which phone and which browser, and take a
screenshot with **More** open. More says what ran (the browser's own AR,
or QUAR's engine), and how fast. That is the part I cannot see from here.

## Outdoors

### 3. Distances in metres (the iPhone)

<https://engine.quar.pro/hit-testing.html>

- Stand about 3 metres from a brick or stone wall: something with texture.
  Count your steps, or measure.
- Start, then move the phone side to side, a hand's width, for a few
  seconds, until the hint stops asking for it and More's **Distances** says
  "In metres, from the phone's motion".
- Aim the ring at the wall. What distance does it read? Then at the ground
  a few steps ahead: does that distance look right? The reading is how far
  the ring is from the phone.

### 4. Finding its place again (the iPhone)

<https://engine.quar.pro/wall-demo.html>

- Hang a picture on a textured wall. Cover the lens with your hand, take a
  step or two to the side, and uncover it facing the same wall. Does the
  picture come back to its place within a second or so?
- If you have a minute, the same as a recording:
  <https://engine.quar.pro/record.html>. Look at the wall for a few seconds
  while moving a little, cover the lens, step aside, uncover it facing the
  same wall, then stop and save. Send me the zip.

## Anywhere

### 5. Held still, the drawing should no longer shake (the iPhone)

On QUAR's engine the camera's picture is now drawn by the page, in the same
frame as what is drawn over it. Before, the picture reached the screen
about a frame ahead of the drawing, and every tremor of the hand showed as
the drawing shaking. Adding `?backdrop=video` to an address shows the
picture the old way, to compare.

- <https://engine.quar.pro/6dof-demo.html> against
  <https://engine.quar.pro/6dof-demo.html?backdrop=video>: hold the phone
  as still as you can, then sway it slowly. The cube and the points should
  stay on the picture with the first address, and shake with the second as
  before.
- The same with <https://engine.quar.pro/ar-demo.html> and
  <https://engine.quar.pro/ar-demo.html?backdrop=video>. More says
  **Camera's picture**: "Drawn in step with the tracker", or "Shown by the
  browser as it comes" with `?backdrop=video`.
- Does the picture itself look as smooth and as sharp as before?
- If it still shakes, a recording made while holding still (the record
  page) is the most useful thing to send.

### 6. Moving too fast (either phone)

When the phone turns faster than the picture can be followed, the hint
over the view now says so before anything else: "Slow down: the phone is
moving too fast to follow.", in coral, with a small phone that shakes and
then settles, and the corners of the view coral too.

- On <https://engine.quar.pro/ar-demo.html> (and on the iPhone the
  6DoF demo), swing the phone quickly to one side and back. The coral hint
  should come at once and go about two seconds after the phone is still.
- Look around the room at an ordinary pace for half a minute. It should
  never come then: tell me if it does, and how fast you were moving.
- On the A51 the same page runs on Chrome's own AR: the hint should come
  there too.

### 7. Hand effects (the iPhone, then the A51)

<https://engine.quar.pro/hands-demo.html>

- **Flame**: open your hand, palm up. Does the flame stand on the palm,
  steady, and go out when you close or turn the hand?
- **Sparks**: move your fingers, then touch thumb and finger together. Is
  there a burst at each touch?
- **Points**: do the 21 points lie on your fingers? The hint says how far
  away the hand is: about right?
- Screenshot of More: **The hand model runs on**, **Model time a frame**,
  **Frames looked at a second**.

### 8. The toy railway (on a floor or a table)

<https://engine.quar.pro/railway-demo.html>

- Place it, and watch both trains. Try **Stop** and **Go**, **Whistle** and
  **Move**. Does it stay put while you walk round it? Do the trains run
  smoothly?
- On the iPhone, place it once while its outline is still dashed: see
  check 18.

### 9. QUAR's engine in a worker (the A51, in Chrome)

<https://engine.quar.pro/hit-testing.html?tracking=engine>

- Screenshot of More: **Engine runs** (it should say in a worker),
  **Reading the picture**, **Frames tracked per second**, **Gyroscope**
  (does it reach "In use"?), **Motion readings**.
- Is it better than last time? You wrote then that it worked, but worse
  than the browser's own AR.
- More: **Camera's picture**. The picture now moves at the pace the
  engine keeps, so on this phone it may look less smooth than before.
  Compare with
  <https://engine.quar.pro/hit-testing.html?tracking=engine&backdrop=video>.
- Seen on 2026-12-16: in a worker, the gyroscope in use, 60 motion
  readings a second, but 5 of the camera's 9 frames tracked (reading 50.7
  ms, the engine 79.9): very slow, the markers drifted. Lighter frames, to
  compare (More: **Picture sizes**, **Frames tracked per second**,
  **Reading the picture**, **Engine**; do the markers stay put?):
  - <https://engine.quar.pro/hit-testing.html?tracking=engine&video=640>
    (a smaller picture from the camera; the tracker's frames as before)
  - <https://engine.quar.pro/hit-testing.html?tracking=engine&video=640&frames=480>
    (smaller frames for the tracker as well)

### 10. The tutorials' finished pages (a few, either phone)

- <https://engine.quar.pro/tutorials/try/first-page.html>: a cube ahead.
- <https://engine.quar.pro/tutorials/try/floors-and-tables.html>: the ring,
  and things placed with a tap.
- <https://engine.quar.pro/tutorials/try/faces.html>: glasses and a red
  nose (the front camera).
- <https://engine.quar.pro/tutorials/try/hands.html>: a light on the tip of
  the index finger, which turns gold when you pinch.

### 11. Photos and video on QUAR's engine (the iPhone)

- In any page above, take a photo and a short video. Do they come out the
  right way up, with the place and what you put there? Does the video play
  in Photos?

### 12. A code of known size, to check the distances (the iPhone)

The bank card on the measuring tape read about 7% short, and an A4 sheet
6.4%; after the measure was changed, the sheet read 11 to 13% long. These
two recordings say how far the engine's metres are out, and why.

(Done once, 23 December, with a code 145 mm wide, but for 8 seconds each:
2.5% short and 2.7% long as far as they went, `LIMITS.md`. Eight seconds are
too few for the engine to be sure: still wanted at 20.)

- Print <https://engine.quar.pro/assets/quar-measuring-sheet.svg> at
  actual size (100%, not "fit to page"). Measure the line at its foot: it
  should be 10 cm. If it is not, measure the code itself, from the outer
  edge of one black corner square to the outer edge of the other, and tell
  me that width.
- Lay it flat on a table, or fix it to a wall, in good light.
- Open <https://engine.quar.pro/record.html> and set
  **Length** to 20 seconds. Point the phone at the sheet: the hint says when
  the code is in view and how many pixels wide. Come near enough for about
  100 (roughly 40 to 60 cm away).
- First recording: press **Record**, then move the phone side to side, a
  hand's width or two, with the code in view, for about ten seconds; then
  step back and forth for the rest. Save it and send me the zip.
- Second recording: the code in view as you press **Record**, then walk
  about the room for a quarter of a minute, and come back to the code for
  the last few seconds.

### 13. A walk round the room (the iPhone)

When the tracker comes back to what it mapped at the start of a walk, it
takes out the drift gathered on the way. That correction is now spread
along the way the phone walked, so a picture hung early on the walk should
stay on its place too. It has only been tried in simulated rooms.

<https://engine.quar.pro/wall-demo.html>

- Hang a picture on a wall with things on it. Turn to the next wall and,
  once it is outlined, hang a second picture there.
- Walk slowly round the room, a step or two along each wall, the phone
  looking at each wall in turn, and come back to where you began, facing
  the first wall. Then turn to the second wall again.
- Where is each picture when it comes back into view: on its place, or
  beside it, and by how much (a finger's width, a hand's, a picture's)?
  Does it jump as it comes back, and does it then stay?
- If you can, the same as a recording: on
  <https://engine.quar.pro/record.html> set **Length** to
  30 seconds, and record the walk from the first wall round and back to
  it. Send me the zip.

### 14. The engine tutorial's page, held still (the iPhone)

The tutorial on driving the engine by itself now draws the camera's
picture itself, in step with the scene, as the demos have done since the
shaking was put right. It has not been tried on a phone.

<https://engine.quar.pro/tutorials/try/engine.html>

- Start it, point at a floor or a table with things on it, and move the
  phone a little to one side until the ring shows. Tap Place.
- Hold the phone as still as you can. Does the box shake against the
  table, as the 6DoF demo did before the fix, or stay on it?

### 15. Coaching of your own (both phones)

The new tutorial's page shows coaching's advice in order above the view.
It has not been tried on a phone.

<https://engine.quar.pro/tutorials/try/coaching-of-your-own.html>

- Start it and watch the row of topics. On the iPhone, Depth should light
  up and be ringed two seconds later, then go once you move the phone a
  little to one side; on the A51, Slowly for a moment at the start.
- Point at the floor and tap Place. On the iPhone, move the phone side to
  side until the hint says the rug is at its real size: does it look 120
  by 170 cm on your floor? On the A51 it should be at its real size at
  once.
- Swing the phone quickly: does Too fast light up, with the hint in coral,
  and go about two seconds after you stop?

### 16. The door to the sea (both phones)

A door on the floor that opens onto the sea, drawn only where the doorway
is seen, and walked through. Tried on the iPhone (2026-12-17, the user,
by eye): the sea at a steady 30 frames a second; put down on a dashed
outline, the door slid partly with the phone (check 18); put down on a
solid one, it held through a slow half turn (4 to 5 s) and a brisk one
(about 2 s), and the advice to slow down showed in the brisk one. Not
yet tried on the A51. It needs
room to walk: two or three steps in front of the door and two behind it.

<https://engine.quar.pro/portal-demo.html>

- On the iPhone (QUAR's engine): point at the floor and move the phone a
  little to one side until the outline is drawn solid, then tap **Place the
  door** two or three steps away. Does **More** say "Real size if the phone
  is held 1.4 m above the floor"? Does the door look about two metres high
  beside you? (If you hold the phone higher or lower than 1.4 m, it should
  look as much too small or too large.)
- On the A51 (the browser's own AR): the same; **More** should say "Real
  size", and the outline is solid from the start.
- Tap **Open the door**. Is the sea seen only through the doorway, with the
  room all round the door? Walk round to its back: is it only a door from
  there?
- From the front, walk slowly through the doorway with the phone held out
  in front of you. Does **You are** turn to "In the sea", with the sea all
  round? Does anything flicker, go black or show the room as the phone
  passes through the opening? Turn round: is the room through the doorway?
  Walk back out: the room again?
- Take a photo from in front of the open door, and one from in the sea
  looking back. On the A51 the photo buttons show only where Chrome lets
  the page have the camera's picture.
- How smooth is it? A screenshot of **More** in the sea: **Frames per
  second** and **The sea drawn** ("Lighter" means the phone was found slow
  in the first seconds and draws fewer fish from then on).
- On the iPhone, place it once while the outline is still dashed, as you
  did when it moved with you: see check 18.
- **Turning round** (since the update in which the gyroscope leads the
  engine through a brisk turn). On a solid outline, with the door open:
  1. Standing in front of the door, make a slow half turn (four to five
     seconds), then turn back to it. Then the same briskly (about two
     seconds each way). Does the door stay where it was each time?
  2. Walk through the doorway into the sea and on a step, then turn round
     briskly to look back at the door, and look at it for a few seconds.
     Does it stand where it was, its foot on the floor, or a few
     centimetres to one side? Then the same with a slow turn. This is the
     case that moved in the simulation before the update: seen from the
     sea side, the floor round the door looks different, and the engine
     cannot recognise it until you are back in the room.
  3. Walk back out into the room and turn round to the first view: is the
     door where it was? In the simulation it can come into view a little
     off its place and jump back a moment later (up to a second and a
     half at twenty frames a second): say if you see that, and how far it
     jumps.
  4. A screenshot of **More** in the sea: **Frames tracked per second**
     (about 30 is what the update is checked against on the iPhone; tell
     me if it is under 25; under 13 the gyroscope does not lead at all),
     **Gyroscope** (it should say "In use"), and whether "Slow down"
     showed during the brisk turns.

### 17. A model of your own (both phones)

The new tutorial's page stands an armchair from a glTF file on the floor,
at its real size, with its shadow. It has not been tried on a phone. The
armchair is 0.77 MB to download.

<https://engine.quar.pro/tutorials/try/model.html>

- How long does the start screen take to say "The model is ready."? Does
  it count up while it loads ("Loading the model: 40%")?
- On the A51 (the browser's own AR): point at the floor until the ring
  shows, and tap **Place**. Does the armchair stand on the floor, neither
  sunk into it nor floating, facing you? Does it look the size of a real
  armchair (85 cm wide, 1.07 m high)? The hint should say "At its real
  size: 85 cm wide and 1.07 m high."
- On the iPhone (QUAR's engine): the same. If it is placed before the
  floor is found, the hint says "At a guessed size, until the floor is
  found."; once found, "At its real size if the phone was held 1.4 m above
  the floor at the start." Does it then look its real size beside you
  (as much too small or too large as the phone was held lower or higher
  than 1.4 m), still standing on the floor?
- Walk round it: does it stay where it was put, with its shadow under it?
  Does it look much brighter or darker than the room?
- Tap **Move**, and place it on a table: does it stand on the table top?

### 18. Things put down before the floor is found (the iPhone)

On QUAR's engine the door, the railway, the rocket's pad and the markers
of hit testing can be put down while their outline or ring is still
dashed: on a floor taken to be there, before the engine has found it.
Such a thing could stand further off than the floor it seemed to stand
on, and slide with you as you moved ("In some cases the door moves as I
move"). Now it is moved onto the floor as soon as the engine finds the
floor under it, staying where you see it. It has not been tried on a
phone.

<https://engine.quar.pro/portal-demo.html>, then
<https://engine.quar.pro/railway-demo.html>,
<https://engine.quar.pro/rocket-demo.html> and
<https://engine.quar.pro/hit-testing.html>

- Start with the phone held still, looking at the floor a few steps
  ahead, and put the thing down while its outline (or ring) is still
  dashed. The hint should say "Move the phone a step to the side to find
  the floor under the door." (the railway, the pad, the marker), and
  **More** should give its size as "Guessed, until the floor under it is
  found" (the door and the railway).
- Move the phone a step to one side, slowly, still looking at the floor
  under the thing. When the floor is found, the thing should not jump on
  the screen: where it stands stays where it was, and at most its size
  changes (the door takes its real size, about two metres high; the
  railway and the rocket should look about the same size as before).
  The hint says "The door is now on the floor the engine found." for a
  few seconds.
- Then walk a few steps to the side and round it: does it stay put on
  the floor now, rather than drift with you? Turn away and back: is it
  still where it was?
- On a bare, plain floor the engine may never find it, and the thing
  then stays where it was put down, as before. Say if that happens, and
  what the floor was like.

### 19. Distances again, marked from above, mark after mark (the iPhone)

Twice the measuring tape read short: a bank card about 7% (16 December),
and the long side of an A4 sheet 6.4% (27.8 cm for 29.7, 17 December).
The way the engine works out each stretch of motion was changed on 17
December, and the same evening the sheet read 33.0 cm, 11 to 13% long,
and differently each time you marked it again from the same spot. Since
then (the evening of 17 December):

- A phone turned as it is swayed moves its accelerometer more or less
  than its camera. In simulation, turning it to keep the sheet in view
  made distances 11% long, and sliding it without turning made them
  right. The tape now asks for a slide: "Slide the phone side to side,
  without turning it, to measure distances."
- Turning the phone from one end of the sheet to the other could make the
  engine measure distances again between two markings, so that the same
  sheet read differently. It no longer does: only moments in which the
  phone travelled count towards that. In simulation it then never
  happened, mark after mark.
- The tape says what each end landed on, under the length: for instance
  "From surface 0 to surface 0." when both are on one surface (the number
  is the surface's own, the first one found being 0). "mapped points"
  means the end landed on a level patch of points (things lying on the
  table) instead of the table's surface, and can be centimetres out;
  "past its edge" means a surface's plane carried on beyond what has
  been found of it. The line turns amber, with "not one surface, so the
  length may be out", whenever the two ends are not on one surface.
- Once distances are in metres it counts the times they were measured
  again ("Times measured again: 0."), and says "Distances measured
  again." from the moment it happens until the next mark.
- It asks for each end to be marked from above it. An end that lands a
  little too high or low moves along the table four times as far when
  the phone aims at it from far off as when it is held over it.

It has not been tried on a phone.

<https://engine.quar.pro/tutorials/try/coaching-and-measuring.html>

- Reload the page first, so that the new engine is the one that runs.
- Lay the A4 sheet on the same table as before, as busy as it was. Start,
  and slide the phone side to side, a hand's width, keeping it facing the
  same way (not turning it to keep the sheet in view), until the page
  says it measures in metres.
- Hold the phone over the sheet's near short edge, pointing down at it,
  and tap Mark; then over the far edge, and tap Mark. What does it read,
  and what does the line under it say each end landed on? A screenshot,
  please.
- Then mark the same two edges again four or five times without moving
  your feet, holding the phone over each edge as before. Note each
  reading, and what the two lines under it say (what each end landed on,
  and the times measured again). Is it still different each time? Does
  the count stay at 0?
- Then the bank card along its long side, the same way.
- If you have a minute more: reload, sway the phone as you did before
  (turning it as it comes naturally), and measure the sheet once more,
  from above. Which reading went with which way of moving?
- If you have the time, check 12's recordings with the printed sheet would
  say the most: from them I can measure the engine's metres frame by frame.
  Check 21 does the same measure live, on the phone, and is quicker.

### 20. Your own 3D model, moved, turned and sized with the fingers (both phones)

The armchair again, now handed to your fingers: one finger on it drags it,
two fingers turn it, and a pinch makes it smaller or larger, stopping for a
moment at its real size. Four buttons down the left edge do the same a
press at a time, for anyone who cannot pinch or twist. On the iPhone (the
evening of 17 December) you said the gestures work fine: the pinch and the
twist, a drag with one finger, and the buttons, in this demo. Still to try
there: Move, then Place again at the size chosen, and whether the armchair
looks its real size (85 cm wide, 1.07 m high). On the A51 none of it has
been tried.

<https://engine.quar.pro/model-demo.html>

- On the A51 (the browser's own AR): point at the floor until the ring
  shows, and tap **Place it**. Then pinch on the armchair with two
  fingers. Does it get smaller or larger, staying on its feet where it
  stands? Does the badge at the top say "56%" and "of its real size", or
  whatever size it is? Pinch back towards its real size: do you feel it
  stop at "Real size" for a moment before it goes on? Does **Real size**
  put it back?
- Twist two fingers: does it turn the way your fingers turn, without
  changing size? Pinch without twisting: does it change size without
  turning?
- Put one finger on it and drag: does it slide along the floor under your
  finger, without jumping to it, and without bobbing up and down? Drag it
  onto a table: does it go up onto the table top? Lift your finger: does it
  stay where you left it while you walk round it?
- Does a drag or a pinch ever place it again, or do anything a tap would?
  Does the page itself zoom or scroll under your fingers (it should not)?
- The buttons on the left (both phones): **Turn left** and **Turn right**
  should turn it 15 degrees a press, the way their arrows go as seen from
  above; **Smaller** and **Larger** should make it a fifth smaller or a
  quarter larger, and stop at "Real size" on the way. Are they easy to hit
  with a thumb, and do they stay clear of the photo and record buttons and
  the fabrics, held upright and on its side? Does pressing one ever place
  the armchair again or move it?
- Make it smaller with a pinch or the buttons, tap **Move**, and place it
  again: does it come back at the size you chose, not its real size? (Real
  size is the way back.)
- If you use VoiceOver or TalkBack: do the buttons say "Turn left",
  "Smaller" and so on, and is the size read out after a press or a pinch?
- Pick a fabric: does the seat, the back and the arm pads change colour
  while the wood stays as it was? Does it look like upholstery, or like
  paint?
- On the iPhone (QUAR's engine): the same. **Place it** stays greyed out
  until the engine has found the floor or a table (move the phone a little
  side to side while pointing at it). Does the badge say "of its real size"
  once the floor is found? A tap on the view does nothing on the engine:
  that is expected.
- **Your model** (either phone): pick a .glb file from the phone, if you
  have one. Does it stand where the armchair stood, and does the card say
  its size? If it is far too large or small, does the hint ask what it was
  made in, and does **Made in** put it right?
- The tutorial's page, the same with less around it:
  <https://engine.quar.pro/tutorials/try/gestures.html>. The size at the
  top of the view should say "Real size" at first, and a share of it once
  you pinch; its four buttons are in a row under it.
- A screenshot of **More** after pinching, and say how the pinch felt:
  too eager, too slow, the stop at real size too long or too short; and
  whether 15 degrees and a quarter are the right steps for the buttons.

### 21. The distance check, against the printed code (the iPhone, then the A51)

A new page sets the phone's own distances against the printed sheet's QR
code, whose size is known: what check 12's recordings would tell me, worked
out on the phone as you move it. It reads the code in every picture, places
its corners where the lines of sight from the places you held the phone
meet, and says how wide the code comes out by the phone's metres and how
far off its distances to the code are. On the iPhone it checks QUAR's
engine; on the A51 the browser's own AR (ARCore), and with
`?tracking=engine` QUAR's engine there. It has not been tried on a phone.

<https://engine.quar.pro/distance-check.html>

- Print the sheet (the start screen links it, or
  <https://engine.quar.pro/assets/quar-measuring-sheet.svg>) at full size,
  and measure the line at its foot: it should be 10 cm. If it is not,
  measure the code itself, from the outer edge of one black corner square
  to the outer edge of the other, and once the camera has started type
  that width in millimetres at the top of **More** (145 for 14.5 cm;
  decimals are taken). Typed in centimetres, it is refused, and the note
  under the field says what to type.
- Lay it flat on a table, or tape it to a wall, in good light.
- On the iPhone: reload, start, and hold the phone 30 to 60 cm from the
  code. Slide it side to side a hand's width, without turning it, with the
  code in view, until the hint stops asking. The card at the foot says "In
  the engine's own units, not metres yet" until the accelerometer has
  measured distances; then, for instance, "In the engine's metres, this
  14 cm code is 13.2 cm wide." and "Distances to it read about 6% short."
  What does it say? A screenshot, and one with **More** open.
- Keep sliding for half a minute. Do the two lines settle, or wander? Does
  "Times measured again" appear on the card (each time, the check starts
  afresh)?
- Tap **Start again**, and this time turn the phone as you sway it, as
  comes naturally, keeping the code in the middle of the picture. What does
  it read then? In simulation, turning made distances about 11% long.
- On the A51, in Chrome: the same, on the browser's own AR (More should
  say "The browser's own AR (WebXR)"). The first time, it may need a little
  turn of the phone before it reads the code: it learns which way up its
  camera's picture comes. Then add `?tracking=engine` to the address,
  <https://engine.quar.pro/distance-check.html?tracking=engine>, and do it
  again: does it ever say the engine's metres, and how many frames a second
  does More say were tracked?
- What to send back: for each phone and each way of moving, the card's two
  lines and a screenshot with More open, and the width you gave if it was
  not 140 mm.

### 22. Slowing down on a slow phone (the A51, then the iPhone)

The advice to slow down (check 6) now goes by how many frames a second
QUAR's engine keeps up with: 3 degrees of turn between two frames, which
is 90 degrees a second at 30 frames a second (the iPhone, where nothing
changes), 45 at 15, and 15 at 5. On the A51 with `?tracking=engine` the
tracker kept up with about 5 frames a second in its worker, so the advice
comes much sooner there. On its recordings of 2026-12-13 (8.5 frames a
second on the page) it would have shown for a third of one 8 s recording
and never in the other; at 5 frames a second, for a third to two thirds of
them. Whether that is too often is what this check is for: a floor of about
30 degrees a second would keep it from showing at an ordinary pace, and you
chose none for now (2026-12-18). Tell me if it nags.
It has not been tried on a phone.

<https://engine.quar.pro/ar-demo.html?tracking=engine>

- On the A51: look around the room at an ordinary pace for half a minute,
  as you would to find somewhere to place a cube. How often does the coral
  "Slow down" come? A screenshot of More, for the frames tracked a second.
- Then turn slowly enough that it does not come. Does the cube stay put
  better than when it comes?
- On the iPhone, the same page without `?tracking=engine`: it should come
  no more often than in check 6.

### 23. Sizes typed to the millimetre (either phone)

The QR anchor, QR detection and the image target now have a field beside
their size slider, in centimetres, and the slider goes to the millimetre;
the distance check's field takes decimals, in millimetres. Typed in the
other unit (145 in centimetres, or 14.5 in millimetres), a size is
refused and a note says what to type. Not tried on a phone.

<https://engine.quar.pro/qr-tracking-demo.html>

- Start, open **More**, and type the printed code's width in the field
  beside the slider: 14.5 for your 14.5 cm code. Does the keyboard give
  you a decimal point (or comma), and does the tower stand on the code at
  its size once it is read?
- Type 145 there, then tap elsewhere: the field's border goes coral and
  the note says "Type it in centimetres: 14.5 for 145 mm." Is it easy to
  read over the camera's picture?
- Drag the slider: can you land on a size you want, or is the field the
  only way to a millimetre?

<https://engine.quar.pro/distance-check.html>

- Under **More**, type 14.5, then 145: the first is refused with "Type
  it in millimetres: 145 for 14.5 cm.", the second taken. The card then
  says "this 14.5 cm code".

### 24. Gaussian splats (both phones)

A potted plant made into a Gaussian splat on this project's machine, from a
free model, drawn by World Labs' Spark: 128,411 splats, 3.0 MB. The
demo stands it on the floor at its real size, and takes a `.ply` or `.spz`
of your own.

**On the iPhone** (2026-12-18, on the engine, by eye): "close to
perfect". It was placed at a guessed size and became larger in one step
once the floor was found; it now grows into its real size over 0.8 s.
How fast it draws there, and how hot the phone gets, are still to know.

**On the A51** (2026-12-18, Chrome 159, the browser's AR): black at first,
and then the model demo and the rocket too, while the engine showed the
camera: the phone's AR was stuck, as on 2026-12-14. After a restart the
splat demo showed the camera first thing, and the plant, placed, looked
good ("Placed, looks good"). How fast it draws there is still to know.

<https://engine.quar.pro/splat-demo.html>

- Start and place the plant on the floor. Does it come up within a few
  seconds, and does it look like a plant (leaves, the pot's glaze), not a
  cloud of blobs? Is its size right for a pot about 70 cm wide and 84 cm
  high, standing on the floor and not floating?
- Walk round it. Does it stay put, and does it look solid from every side?
  Under **More**, how many frames a second does it draw, and does that
  drop as you come close?
- Pinch it smaller and larger, twist it, drag it with one finger; then
  Real size. Does it feel the same as the armchair in the model demo?
- Take a photo. Is the plant in it, the right way up, with its shadow?
- If you have a splat of your own (from Scaniverse, Polycam, Luma or a
  trainer), choose it with **Your splat**. Is it read, and does "Up is"
  stand it up? Does a large one (tens of MB) load, and how slowly?
- On the A51 (the browser's AR), the same, and say whether it draws
  smoothly while the phone turns.

### 25. Looking like it's there, and growing into size (both phones)

The tutorial page of "Looking like it's there": the armchair in a soft
room, tone mapped, a soft shadow beside it and a shade under it, and, on
the browser's AR, the room's own light as the browser measures it. The
light estimate has been tried only with a made-up one in an emulated
phone, which has none of its own. Also the door to the sea and the model
tutorial's armchair, which now grow into their real size where they used
to jump.

<https://engine.quar.pro/tutorials/try/looking-real.html>

- On the A51 (the browser's AR), place the armchair on the floor. Does the
  hint say "Lit by the room, as the browser measures its light."? Turn a
  lamp on or off, or stand it near a window and then away from it: within
  a second or so, does the armchair grow lighter or darker, warmer or
  cooler, and does its shadow move round to the side the light comes
  from? Does it look more like it is in the room than in the model
  tutorial's page (<https://engine.quar.pro/tutorials/try/model.html>)?
- On the iPhone (the engine), the hint says the page's own light is used.
  Does the armchair still look right: the fabric not burnt out, the wood
  with a sheen, a soft shadow beside it and a darker floor under it?
- On the iPhone, place it before moving the phone side to side, then move
  it: once the floor is found, does it grow into its real size smoothly,
  rather than in one step? The same for the door to the sea
  (<https://engine.quar.pro/portal-demo.html>), put down on a solid outline.

### 26. A picture that comes alive (both phones)

A painting of a harbour at dusk, made for the demo. Found in the camera's
picture, it gets a gilt frame; once its size is measured (on the browser's
AR at once, on the engine after a little slide of the phone), the harbour
deepens behind the frame like a window and comes alive: the water moves,
the boats bob, the lighthouse's beam sweeps out into the room and gulls fly
out round you. Tried only in a made-up room and an emulated phone.

<https://engine.quar.pro/painting-demo.html>

Open the painting on another screen (a laptop's, full screen) or print it,
and give its width under **More** (25 cm unless set).

- On the iPhone (the engine), point at it. Does the frame come round it
  within a few seconds, the hint asking you to move the phone a little to
  one side? Slide the phone: does the harbour deepen behind the frame
  smoothly, and does it look like the painting from straight in front?
- Look in from one side, then the other. Does it look like a window onto a
  deep harbour, the headland hiding the town as you move? Does the frame
  stay on the painting, or does it slide?
- Wait a few seconds. Do gulls fly out of the frame, round you and back in,
  and does the beam sweep out of the frame? Are they drawn smoothly, and
  how many frames a second does **More** say?
- Look away and back. Is the harbour still there, alive, where the painting
  is? Press **Again**: is it a painting once more, then alive again?
- On the A51 (the browser's AR), the same; there its size is known from the
  start, so it should come alive without the slide.
- Take a photo while a gull is out. Is the gull in it, and the harbour?

### 27. A hoop on your wall (both phones)

A mini basketball hoop on a wall, written in A-Frame. A swipe up throws (a
faster swipe throws a little harder, a slanted one to that side), a tap or
**Throw** throws straight ahead; the ball bounces off the rim, the board,
the wall, the floor and any table found, and the board keeps the score.
Tried only in a made-up room, an emulated phone and an emulated headset.

<https://engine.quar.pro/hoop-demo.html>

- On the iPhone (the engine), point at a wall with something on it and
  move a step to the side. Does the ring come onto the wall? Press **Hang
  the hoop**: is it plumb, flat against the wall, and about the size of a
  mini hoop (the board 46 cm wide; **More** says its size)?
- Stand two or three metres back and tap the view with the hoop in the
  middle of it. Does the ball rise from below the view and come down
  through the rim, or off it? Does the board's score go up, and the hint
  say "In!" or "Swish!"?
- Swipe up, fast and slow, straight and slanted. Does a fast swipe throw
  further, and a slanted one to that side? Does a swipe ever do nothing, or
  throw twice?
- Listen (sound is on unless switched off under **More**): the whoosh, the
  bounces, the rim, the net, the chime or the jingle, and the cheer at
  three in a row. Are any too loud, too quiet or late? Does the buzzer
  sound on **New game**?
- Miss on purpose: does the ball bounce on your floor where the floor is,
  and off a table or another wall, or does it go through them?
- Walk aside and back: does the hoop stay on the wall?
- On the A51 (the browser's AR), the same; there it is at its real size
  from the start.

### 28. A meadow, fast on a slow phone (the A51, then the iPhone)

The tutorial "Fast on a slow phone": a meadow of 3,000 blades of grass and
400 flowers on the floor, swaying, drawn in three draws. The corner says how
long frames take and which drawing is used; where frames take over 45 ms
from 0.6 to 3.6 seconds after it is placed, the page draws lighter (1,000
blades, 150 flowers, fewer pixels) and remembers it on the phone. Tried only
in a made-up room, on the engine with a made-up camera, and on an emulated
phone.

<https://engine.quar.pro/tutorials/try/meadow.html>

- On the A51 (the browser's AR), point at the floor, move a little, and
  press **Place**. Does the meadow stand on the floor, about a metre
  across? Does the grass sway smoothly, or in jerks?
- Read the corner before and four seconds after placing: how many ms a
  frame, and does it say "lighter" afterwards? Does the meadow then look
  thinner, and the frames come faster?
- Press **Full detail** (or **Lighter**) and read the corner again. Reload
  the page: does it start as you left it?
- The same on the A51 on the engine
  (<https://engine.quar.pro/tutorials/try/meadow.html?tracking=engine>):
  the corner also says how many of the camera's frames are tracked a
  second. Does the meadow stay put while you walk round it?
- On the iPhone (the engine), the same: does it stay in full detail, and
  how many ms a frame does the corner say?

The tutorial "Testing without a phone" needs no phone: its tests run on a
computer (`npm install`, then `npx playwright test`, in the starter's
`tests/` folder).

### 29. React: sticky notes, the room planner and the tutorial's page (both phones)

Two demos and a tutorial written in React with React Three Fiber, on QUAR's
React layer. Sticky notes are written in a form and stuck on walls; the
room planner puts ten pieces of furniture (about 13 MB, loaded before
**Start**) on the floor at their real size, with a plan from above. A tap
on a note or a piece chooses it. Tried only in a made-up room, on the
engine with a made-up camera, on an emulated phone and an emulated headset.

<https://engine.quar.pro/sticky-notes.html>

Tried on the iPhone on 2026-12-18: it works fine (the user's word). What
follows was not reported item by item; on the A51 it is still to try.

- On the iPhone (the engine), point at a wall with something on it and
  move a step to the side. Does the square come onto the wall? Write a
  note, choose a colour, and press **Stick it on the wall**: is it flat on
  the wall, upright, and about 15 cm a side (a large sticky note)?
- Stick two or three. Tap one on the wall: does it lift off the wall, and
  does the list open on its row? Does a tap on the view that misses every
  note do anything it should not?
- In the list, write one again, take one down and press **Stick it here**
  on another wall, throw one away. Does the keyboard cover what you need?
- Walk aside and back: do the notes stay where they were stuck? Reload:
  are the words still in the list, ready to stick again?
- On the A51 (the browser's AR), the same.

<https://engine.quar.pro/room-planner.html>

Tried on the iPhone on 2026-12-18: it works well (the user's word). What
follows was not reported item by item; on the A51 it is still to try.

- How long does the start screen take to count the furniture in, on each
  phone's connection? Does **Start** wait for it?
- On the iPhone (the engine), point at the floor and move a little. Does
  the outline come onto the floor, and **Put down the sofa** become
  pressable once the floor is found? Is the sofa on the floor, facing you,
  and the size of a real sofa (1.8 m long)?
- Choose other pieces from the catalogue and put them down. Tap one: is it
  chosen (its ring shows)? Drag it with a finger, turn it with two, and
  with **Turn left** and **Turn right**. Do pieces put down overlapping
  show it, on the floor and on the plan?
- Open **Plan**: does it show the pieces where they stand, where you are,
  and how far apart the chosen piece is from its nearest?
- How smooth is it with six or eight pieces down? Walk round them: do they
  stay put, and their shadows on the floor?
- On the A51 (the browser's AR), the same; does it run smoothly there?

<https://engine.quar.pro/tutorials/try/sticky-notes.html>

- The tutorial's page, on either phone: start, stick a note on a wall, tap
  it to choose it (the list opens on it), take it down and stick it
  elsewhere. Reload: is its text still in the list?

### 30. The skill in the Claude app and in Codex (a computer, then a phone)

Not a phone check at first: QUAR's skill for AI assistants, until now tried
only in Claude Code, now comes as a zip for the Claude app (and ChatGPT)
and as a plugin for Codex. Neither has been tried. Its script fetches
QUAR's files through git from `github.com` alone where GitHub's other
servers are shut, as in the Claude app's sandbox; that was tried on this
Mac only.

<https://engine.quar.pro/tutorials/with-claude.html>

- Press **Download the skill**. In the Claude app, **Customize**, then
  **Skills**, **+**, **Create skill**, **Upload a skill**, and give it
  `ar-pages.zip` as it is. Does it take it? Does it complain about
  anything in `SKILL.md` (its `allowed-tools`, `license` or
  `compatibility` lines)? Is code execution on (**Settings**,
  **Capabilities**)?
- In a new chat: "Make an AR page where my phone stands a red cube on the
  floor. It has to work on my iPhone and on an Android phone." Does
  Claude use the skill (it says so as it reads it)? Does it run
  `get-quar.mjs`, and what does the script print: "fetching through git
  from github.com instead", or that nothing could be reached? Does Claude
  hand you one zip with the page, `quar/` and `vendor/`, or the page alone
  with the words about the starter?
- Put what it gave you online (or beside the starter's `index.html`, as it
  says) and open it on a phone: does the cube go on the floor and stay?

<https://engine.quar.pro/tutorials/with-codex.html>

- In a terminal: `codex plugin marketplace add FunwayHQ/quar_engine`.
  Does Codex take the marketplace? In Codex, `/plugins`: is **QUAR**
  there, with its icon and its three suggested prompts? Install it and
  start a new session in an empty folder.
- Ask the same. Does Codex ask to let the script reach the network? Allow
  it: do `quar/` and `vendor/` come? Then try once refusing: does it
  write the page anyway and name the starter download?
- If your workspace in ChatGPT offers skills (**Skills**, **Add**,
  **Upload from your computer**), upload the same zip and ask the same:
  what happens?

### 31. Glasswell, and the game tutorial's page (either phone, at a table)

New on 2026-12-18 and not yet tried on a phone: a game of falling blocks in
a glass well on a table, written in React. Everything was checked in the
made-up room, on the engine there, and on an emulated phone and headset.

<https://engine.quar.pro/glasswell.html>

- Point the phone at a table top and move it a little until the outline
  lands, then **Place the well**. Does it stand on the table, one side
  towards you, about 20 cm square and 40 cm tall (it says its size under
  **More**)? On the iPhone, how long before **Place the well** could be
  pressed?
- Play a game. Does a drag to the right slide the piece to the right as
  you see it? Walk round to the other side of the table and drag again:
  is it still the way your finger went? Does a tap turn it, and two
  fingers twisted? Do **Tip away** and **Tip right** tip it the way their
  names say, as you see it? Does a quick swipe down drop it?
- Fill a layer. Does it clear with a flash and a chime? Are the sounds
  heard from the phone's speaker, and do they go off with **More**'s
  switch?
- Turn the phone away from the table until the well is out of view, then
  back: does the game wait, and go on by itself once the well is back?
  Switch to another app and back: does it wait for **Go on**?
- Does the well stay on the table while you play, or does it drift?
  How large do the cells look against what tracking holds: would larger
  cells be easier?
- Is the page smooth to play (under **More**, the frames a second), and
  does anything warm the phone?

<https://engine.quar.pro/tutorials/try/table-game.html>

- **Put the well down** on a table. Do **Left**, **Right**, **Away** and
  **Nearer** go that way as you see it, from either side of the table? Does
  a tap turn the piece, and a quick swipe down drop it?

### 32. Nothing changes on a phone after the headset's panel (both phones)

Phase 15 round 1 (2026-12-19) put a panel in a headset's view with each
demo's hint, readings and buttons (`documentation/headset.md`, step 6, for
when there is a headset). On a phone it should never show: the page is over
the view there, as before.

- Open [hit testing](https://engine.quar.pro/hit-testing.html), the
  [lungs](https://engine.quar.pro/lungs-demo.html),
  [Glasswell](https://engine.quar.pro/glasswell.html) and the
  [A-Frame scene](https://engine.quar.pro/aframe-demo.html). Is anything
  drawn in the view that was not there before (a dark panel low in the
  middle, a small lilac dot)?
- Does each still place, and do its buttons still work as before?
- On the A51 (the browser's AR), does a tap on the view still place?

### 33. A phone's words and fingers are unchanged after every demo on a headset (both phones)

Phase 15 round 2 (2026-12-19) gave a headset words of its own (the hints
and coaching say "point a controller" and never ask to slow down there),
let a controller's trigger drag what `Gestures` holds, offered a press to
whatever its ray meets nearest, started the ship's waves where a controller
points, and let the room planner's trigger choose a piece. On a phone all
of it should stay as it was.

- In [your own 3D model](https://engine.quar.pro/model-demo.html), the
  [splat](https://engine.quar.pro/splat-demo.html) and the
  [room planner](https://engine.quar.pro/room-planner.html): does one
  finger still drag what was placed, two still turn it (and pinch it, in the
  first two), and a tap still choose a piece in the planner?
- Do the hints still speak of the phone ("Point at the floor or a table,
  and move the phone a little to one side.") and never of a controller?
  Turned briskly, does "Slow down" still show?
- In the [toy ship](https://engine.quar.pro/ship-demo.html), do "Make
  waves" and a tap on the view (the A51) still start waves where you look?

### 34. Skidway, a kart race on the floor (either phone, then a Quest)

New on 2026-12-19 and not yet tried on a phone or a headset: a toy race
track on the floor and a kart driven like a radio-controlled car. Checked
in the made-up room, on the engine there, and on an emulated phone and
headset.

<https://engine.quar.pro/kart-demo.html>

- Point the phone at the floor, a metre or so of it clear, and move it a
  little until the outline lands, then **Place the track**. Does it lie
  flat on the floor, the start line towards you, about 2.2 by 1.4 m (under
  **More**)? On the iPhone, did it first go down on a dashed outline, and
  did it then settle onto the floor?
- Drive round before the race. Does the left stick go forward when pushed
  up, and brake then back when pulled down? Does the right one steer the
  way it is pushed, as the kart sees it? Can you drive with both thumbs
  while still holding the phone pointed at the track?
- Are the karts large enough to follow from where you stand, or would a
  larger track be better? Does the track stay put on the floor while you
  drive and walk round it?
- **Start the race**. Do the lights beep, then go green? Do the rivals
  race round and keep to the track? Drive over a boost pad and a row of
  gems: does the pick-up's button name what you have, and does it work?
  Hold **Drift** in a bend: do the sparks turn amber, then violet, and
  is there a boost when you let go?
- Finish three laps. Does the card say your place, your time and each
  lap? Is the best lap kept after a reload (under **More**)?
- Is it smooth (under **More**, the frames a second), and does the phone
  warm up?

The figure of eight and the ghost (added later the same day): choose
**Figure of eight** before placing. Does its outline change to the eight,
and is it about 1.7 by 1.1 m once placed? Drive over the bridge and under
it: does the kart climb and come down smoothly, and is the one under the
deck hidden by it as it should be? Race it: after your first lap, does a
see-through kart drive your best lap again in the next race, and can you
drive through it? Is it easy to see on the floor, or too faint? Does
**Forget it** under **More** take it away?

On a Quest, in its browser: does the first trigger pull put the track down
where the controller points? Do the thumbsticks drive it (left to go,
right to steer, right is right) and a grip drift? Can you start the race
from the panel in the view?

### 35. Distances with the phone turned as it sways (the iPhone)

New on 2026-12-19 and not yet tried on a phone: the engine works out where
the phone's accelerometer sits from its camera, and takes its swing out of
the measure of distances. Until now a phone turned as it was swayed (to
keep the sheet in view, say) measured long; in simulation 10 to 11%, and on
the iPhone the A4 sheet read 33.0 cm for 29.7 (check 19). In simulation it
now reads within 1% either way of swaying.

<https://engine.quar.pro/tutorials/try/coaching-and-measuring.html>

- Reload the page first, so that the new engine is the one that runs.
- Lay the A4 sheet on the table, as before. Start, and this time sway the
  phone as comes naturally, turning it to keep the sheet in view, until
  the page says it measures in metres.
- Mark the sheet's long side from above each end, as in check 19, three
  or four times. What does it read each time (29.7 cm is right), and does
  "Times measured again" stay at 0?
- Then reload, slide the phone without turning it, and mark the sheet
  again the same way. Do the two ways of moving now read the same?
- If you have the time: check 21's distance check with the printed sheet,
  swaying both ways. Its card says how far off the phone's distances are.

### 36. A car at its full size (either phone, out of doors or in a large room, then a Quest)

New on 2026-12-19 and not yet tried on a phone or a headset: a grand
saloon of the demo's own design, parked at its real size (5.19 m long then;
drawn anew on 2026-12-23 at 5.04 m, for which see check 62 too).
Checked in the made-up room, on the engine there, and on an emulated phone
and headset.

<https://engine.quar.pro/car-demo.html>

- Find about six metres of clear floor (a garage, a car park, a large
  room), point the phone at the floor a step or two ahead, and move it a
  little until the outline lands, then **Park it here**. Does the car's
  near end stand where the outline's did, the car beyond it, turned so
  that you see its front and one side? Does it look its real size against
  the room (a real car beside it, if there is one)? Does it stand
  there at once as you press, the first time too? (Since 2026-12-23 it is
  made ready on the start screen; before, the page stood still for a moment.)
- Walk round it. Does it stay where it was parked, on the floor, without
  sliding as you walk? Is it smooth (under **More**, the frames a
  second), and does the phone warm up?
- Tap each door, the bonnet and the boot. Does each open on its hinges
  and close on a second tap? Does a door ever open when you meant to tap
  another, or when you dragged? Do the six buttons in the card do the
  same, and show which are open?
- Go up to an open front door and look in. Can you see the seats, the
  wheel and the screens? What happens when the phone goes inside the car?
- Choose each paint. Does each look like a car's paint in the room's
  light? Switch the lights on: do the lamps light, and the floor ahead and
  behind brighten a little?
- Where there is no room, pinch it smaller with two fingers (or press
  **Smaller**). Does it shrink about where it stands, and **Real size**
  put it back? **Move**, then park it again: at the size you chose?

On a Quest, in its browser: does the first trigger pull park it where the
controller points at the floor? Does a pull with the controller on a door
open that door, and does holding the trigger on the rest of the car drag
it? Do the panel's buttons open things, change the paint and switch the
lights on?

### 37. Nothing changes on a phone after the Quest's own room (both phones)

Phase 15 round 3 (2026-12-19) gave a headset its own room: what it knows
of its walls and furniture hides what is placed behind them, a headset
with no room set up is offered its room setup, and the hoop, the car and
the sticky notes are kept between visits on the Quest's persistent
anchors. On a phone none of it should show.

- In the [AR cube](https://engine.quar.pro/ar-demo.html),
  [hit testing](https://engine.quar.pro/hit-testing.html) and the
  [hoop](https://engine.quar.pro/hoop-demo.html): is everything placed
  still drawn whole, with nothing cut away by a wall or a table? Is there
  no "Room" reading and no **Set up the room** button?
- Hang the hoop, park the car and stick a note, then leave the AR view and
  start again: on a phone they should not come back (the browsers on the
  phones keep no anchors between visits; the notes stay listed as before).

### 38. A large splat drawn lighter (the iPhone 13 Pro first, then the A51)

New on 2026-12-19, after the office lounge and the statue splats you were
sent (about 800,000 splats each) were drawn 13 times a second on the
iPhone 13 Pro. On a phone, a splat of more than 250,000 splats is now
drawn lighter: a few seconds after it loads, Spark makes a version in
which neighbouring small splats are merged, and draws no more than
250,000 of them (500,000 until 2026-12-20, when you chose 250,000 from the
readings below). Every splat is also drawn at 1.5 pixels to the page's
(it was 2) and without its faint rim. On this Mac at the iPhone's screen
size, the two went from 63 to 71 ms a frame to 25 to 30 with the splat
filling the view. Not tried on a phone.

<https://engine.quar.pro/splat-demo.html>

- Start, choose **Your splat** and one of the two, and set **Up is** to
  Y down. Place it, then open **More**. Does **Full detail** say "being
  made lighter" at first, then "lighter: 249,9… of its … drawn" a few
  seconds later? How many seconds?
- Walk round it with **More** open. How many frames a second does it say
  now (13 before)? Is it smooth to the eye?
- Go close to the armchair's fabric and the statue's carving. Does
  anything sparkle or shimmer as you move, and is it bothersome?
- Press **Full detail** (On), walk round again: the frames a second, and
  does it look better? Press it again (Off): lighter again at once? Reload
  the page: is your choice still there?
- The plant (128,411 splats) is never drawn lighter: is it as smooth as
  before?
- The tutorial's page, [A splat of your own](https://engine.quar.pro/tutorials/splat.html):
  the same splat, its frames a second by eye.

On the A51 (Chrome, the browser's AR): the same, if it holds a splat that
large at all.

**What the iPhone said** (2026-12-19, the statue): 20 to 21 frames a second
drawn lighter, 17 with Full detail on (13 before the round), and nothing
sparkled as you moved. The lighter
drawing gained less there than on this Mac, where it halved the time a
frame: the phone's time goes on something it hardly touches.

**Where the time goes.** Each address below changes one thing (the row
**Drawn at** under **More** says what is in use). Stand in one spot, with
the statue filling most of the screen as in your first reading, and note
the frames a second once they settle:

1. <https://engine.quar.pro/splat-demo.html?spark=off>: no splat at all
   (place the shadow alone). What the camera, the tracker and the page
   cost by themselves.
2. <https://engine.quar.pro/splat-demo.html>: the plant, placed as it
   comes (128,411 splats, never drawn lighter).
3. <https://engine.quar.pro/splat-demo.html?pixels=1>: the statue at one
   pixel to the page's (1.5 now). If this gains most, the time goes on
   blending pixels.
4. <https://engine.quar.pro/splat-demo.html?budget=250000>: the statue
   drawn lighter to 250,000 splats (500,000 now). If this gains most, the
   time goes on the number of splats.
5. <https://engine.quar.pro/splat-demo.html?reach=2>: each splat drawn
   less far out (2 standard deviations, 2.24 now): the picture's edges a
   little harder.
6. <https://engine.quar.pro/splat-demo.html?pixels=1&budget=250000&reach=2>:
   all three, and how it looks.

What it said (2026-12-20, the iPhone 13 Pro, the statue): 1. 60 frames a
second; 2. the plant 60; 3. one pixel 30; 4. 250,000 splats 37 to 41;
5. the tighter edge 16 to 22 (no gain); 6. all three 15 to 25, read last,
with the phone likely warm. The number of splats drawn is what costs the
time there, then the pixels; the camera and the tracker do not.

**Fitted to the phone** (since 2026-12-20, on
<https://engine.quar.pro/splat-demo.html> with nothing added): both
splats, Full detail off. The number of splats drawn now changes as you
look: fewer while frames come slower than about 36 a second, more while
they come faster than 40, starting from 250,000 (or where it was left on
this phone last time).

1. Place the statue and hold the phone still on it for 20 seconds. Under
   **More**, "Drawn at" should end "fitted to 36 frames a second". What do
   **Full detail** ("lighter: … of its … drawn") and the frames a second
   say after 20 seconds? On the 13 Pro it should stay near 250,000 and
   about 40.
2. Walk up close to it and hold still again: does the number fall, and do
   the frames come back to 36 or more within a few seconds?
3. Any change of detail you can see as it fits (a pop or a flicker)?
4. Optional: with Low Power Mode on (frames held to 30), the number should
   dip once for a second or two and come back, not keep falling.

### 39. Icewell, fishing through the ice (either phone, then a Quest)

New on 2026-12-20 and not yet tried on a phone or a headset: a hole cut
in a sheet of ice on your floor, a lake under it, and fish to catch.
Checked in the made-up room, on the engine there, and on an emulated phone
and headset.

<https://engine.quar.pro/icewell.html>

- On the start screen, does **Start** take a moment longer to light up
  than before (about a third of a second on a laptop)? Everything the ice
  and the lake draw is made ready there since 2026-12-20, after "When
  placing the hole it freezes": does the cut now come at once, with no
  stop? And a few seconds later, does the picture never stand still?
- Point the phone at the floor a step ahead, move it a little until the
  outline lands, then **Cut a hole here**. Does the ice lie flat on the
  floor, the hole about 38 cm across? Look down into the hole: can you see
  the lake's bed, light coming down, and now and then a fish going by? Is
  the water too dark, or the light too strong?
- Walk round it and lean over it. Does it stay put? Does the lake show
  only through the hole, never through the ice or the floor beside it?
- Swipe down on the view (or press **Drop the line**). Does the jig go
  down? Tap now and then: does it hop? When a fish comes and the float
  goes right under, tap: is there time to see it and strike? How long
  do you wait for a bite at each depth?
- In the fight, wind the reel round with a finger. Is it comfortable to
  wind, and does the line come in as fast as you wind? Does the meter
  tell you in time to ease off? Has the line ever snapped, and did it
  feel fair?
- A fish landed: does it lie on the ice beside the hole, flapping, where
  you can see it past the card? Is the log easy to read, and is it still
  there after you close the page and come back?
- Is it smooth (under **More**, the frames a second), and are the sounds
  right (on with **Sound** under **More**)?

On a Quest, in its browser: does the trigger cut the hole where the
controller points, then drop, hop and strike? Does holding the grip reel
in, and does turning the right thumbstick round?

### 40. Feltway, mini golf on your floor (either phone, then a Quest)

New on 2026-12-20 and not yet tried on a phone or a headset: nine holes
of mini golf put down on your floor one at a time, and the tutorial "A
hole of mini golf". Checked in the made-up room, on the engine there, and
on an emulated phone and headset.

<https://engine.quar.pro/golf-demo.html>

- Find a stretch of open floor about 2.5 m long and a metre wide. Point
  the phone at it, move it a little until the outline lands, then press
  **Put the hole here**. Does it lie flat on the floor at a sensible size (the first
  hole is about 1.8 m long)? Walk along it: does it stay put?
- Press the view and pull back, away from the cup, then let go. Is the
  pull comfortable, and is it clear how hard the putt will be before you
  let go (the dotted line and the strength)? Does the ball roll as you
  expect, slowing on the felt, off the rails?
- Try the buttons instead: aim left and right, softer and harder, then
  **Putt**. Is the ball, 4.3 cm across, easy to see from where you stand?
- Hole it. Does the card say the score, and does **Next hole** bring the
  next one up where the last stood? Play on through the gates, the
  stream, the windmill and the loop: is any hole too hard, or unfair?
- Putt hard off the side of a hole that has no rail, or towards a wall.
  Does the ball roll on across your floor, and stop at your wall? Is it
  then put back where you putted from, with a stroke added?
- Open **Scorecard**: after closing the page and coming back, are your
  best scores still there?
- Is it smooth (under **More**, the frames a second), and are the sounds
  right (**Sounds** under **More**: on unless switched off)?

<https://engine.quar.pro/tutorials/try/golf.html>

- The tutorial's one hole: can you bank the ball off a rail round the
  block into the cup? Is the ball easy to press to begin a pull?

On a Quest, in its browser: does the trigger put the hole down where the
controller points? Point a controller at the felt where the ball should
go: does the dotted line follow it, and does the trigger putt it there?
Does the panel's **Next hole** bring the next one up?

### 41. Places on a map (either phone, out of doors)

New on 2026-12-20 and not yet tried on a phone or out of doors: QUAR's
location module (`quar-geo.js`), which lines the phone's GPS and compass
up with the tracking, its three demos, and the tutorial "Things at places
on a map". Checked only with the GPS and the compass emulated, on the
engine in the made-up room, on an emulated phone and in the desktop
preview. Go out of doors, away from cars and steel: the GPS is a few
metres out at best, and a compass near metal points wrong. The browser
asks whether the page may know where you are: allow it (on the iPhone it
asks for the motion sensors too).

<https://engine.quar.pro/signposts.html>

- Point the phone at the ground until the ring lands, then press **Place
  the post**. Do the boards point the right way? Check one you can see, or
  use the phone's own compass app and the **N** of the rose, or the
  **Sun** board on a sunny day: is it within a few degrees of the Sun?
- Under **More**, what do "Compass" and "North from" say, and how far
  may the heading be out? Walk twenty paces and back: does the post stay
  put, and does the heading's spread fall?
- Press **Mark this place as home**, walk 50 m or more away, and place
  the post again: does the home board point back, and is its distance
  about right?

<https://engine.quar.pro/notes-here.html>

- Write a note and press **Leave it here**. Close the page, walk away,
  then come back and open it again: does the note stand again near where
  you left it (a few metres either way is the GPS), and does the arrow
  show the way to it from further off?

<https://engine.quar.pro/treasure-hunt.html>

- Choose **A garden** (or **A park** with more room), then **Hide the
  treasure**. Walk: do "warmer" and "colder" make sense, does a chest come
  up once you are close, and does **Open it** open it? Is a chest ever
  hidden where you cannot go (a wall, a road)?
- Press **Share this hunt** and open the link on the other phone at the
  same place: are the chests in the same places, within a few metres?

<https://engine.quar.pro/tutorials/try/places.html>

- Does the red arrow point north? Drop a pin, reload the page: does it
  stand again near where it was, and does the hint say how far and which
  way the nearest pin is?

Whatever you see, under **More** read "Compass", "GPS" and "North from"
before closing the page: they say what the module heard.

### 42. Tumbleline, a domino run (either phone, then a Quest)

New on 2026-12-20 and not yet tried on a phone or a headset: dominoes
stood along a line drawn across your floor, then tipped over. Checked in
the made-up room, on the engine there, and on an emulated phone and
headset.

<https://engine.quar.pro/domino-demo.html>

- Find a stretch of open floor a metre or two across. Point the phone at
  it until the ring lands (on the iPhone, move it a step to the side first,
  so that the floor is found), then draw a line across the floor with a
  finger. Do dominoes stand along it as your finger goes, 4 cm apart, the
  size of real dominoes (6.4 cm tall)? Walk round them: do they stay put?
- Draw on from the arrow at the end of the line, round a bend. Then add a
  **Fork**, **Stairs** on one branch and a **Bell**, **Ball** or **Flag**
  at the end of each. Is it clear where each piece goes (the arrow), and
  does **Undo** take the last one away?
- Press **Tip it over**. Does every domino fall, round the bend, up and
  down the stairs and along both branches, and does the bell ring, the
  ball roll off its ramp, the flag go up? Does the click of each domino
  sound right, faster as the run speeds up?
- Press **Replay slowly**: does it fall the same way again, at a quarter
  of the speed? Then **Stand them up**, and tap one domino in the middle:
  do only that one and those after it fall?
- Is it smooth (under **More**, the frames a second), with 200 dominoes or
  more?

On a Quest, in its browser: hold the trigger and sweep the controller
across the floor. Do dominoes stand along where it points? Does the
panel's **Tip it over** tip them, and does a short pull of the trigger on
one domino push it?

### 43. Duskjar, catching fireflies (either phone, then a Quest)

Tried on the iPhone on 2026-12-22: "works fine", and the fireflies were
caught with a real hand ("Yes I was able to catch them with hand"). How
long the hand model took to come, the frames a second, Android and a
headset are still to try.

New on 2026-12-21: fireflies
pinched out of the air with your own hand and carried to a jar. Checked
in the made-up room (with the mouse, and with a hand made in the page),
before a drawn hand (the hand model finds it), on the engine there, and
on an emulated phone and headset.

<https://engine.quar.pro/duskjar.html>

- The first time, the hand model comes (about 11 MB): does the start
  screen count it in, and how long does it take?
- Point the phone at a table or the floor until the ring lands (on the
  iPhone, move it a step to the side first), and put the jar down. Is it
  the size of a real jar (13.5 cm tall)? Does dusk fall round it, and do
  the fireflies come out and drift within reach of your other hand?
- Hold the phone in one hand and reach in front of the camera with the
  other. Under **More**, does "Hands" say your hand and how far apart
  thumb and forefinger are? Bring them together on a firefly: is it
  caught (a pip, and it follows your fingers)? How often does a pinch
  catch nothing when it should, or catch one it should not have?
- Carry it to the jar and open your fingers over it: does it fly in, and
  does the jar glow brighter? Open them anywhere else: does it get away?
- Do the fireflies stay in front of your hand, or does your hand hide
  those behind it?
- Try a **one-minute round**. Is the clock clear, and are there enough
  fireflies within reach to keep you busy? Open the **Firefly log**: are
  the kinds you caught there, with the day?
- Is it smooth (under **More**, the frames a second, and the hand model's
  time a look)?

On Android on the browser's AR, the hand needs camera access, and the
page asks for a little turn of the phone first; without it, a finger on
the screen catches them instead. On a Quest, in its browser: hold the
trigger with the controller pointing at a firefly, then point at the
jar's mouth and let go. Does it go in?

### 44. The solar system on your street (either phone, out of doors, then a Quest)

New on 2026-12-21 and not yet tried on a phone or a headset: the Sun put
down where you stand and the eight planets on posts down the street at
true scale, a passport of visits, and light to race. Checked in the
made-up room (where the GPS and the compass are stood in for), on the
engine there with them emulated, and on an emulated phone and headset.

<https://engine.quar.pro/solar-system.html>

Out of doors, on a pavement or a path with room ahead. Choose **About
300 m** for a first try (Mercury is then 3.9 m from the Sun, the Earth
10 m, Jupiter 52 m).

- Does the page ask where you are once, and under **More** does "North
  from" settle on the compass within a few seconds?
- Point the phone at the ground until the ring lands (on the iPhone,
  move it a step to the side first), the arrow at its foot along the
  pavement, and put the Sun down. Is it the right size (about 9 cm across
  for 300 m), and do the near planets' posts stand along the line the
  arrow showed?
- Walk to Mercury: does its card come, with "You beat the light by …",
  and its close-up beside the post? Is the planet itself (a third of a
  millimetre) findable by its ring and label?
- Walk on to the Earth and Mars. Does the arrow on the ground keep
  pointing the right way, and the distance under **Next** count down as
  you walk? At Jupiter (52 m), does the beam over it show where it is
  from far off, and does its post stand where the arrow led you (by the
  map, with the GPS)? How far off was it, roughly, when you got there?
- Open the **Passport**: are the planets you reached stamped with
  today's date?
- Is it smooth (under **More**, the frames a second), and how warm does
  the phone get over a walk?

On a Quest, in its browser (indoors, so only the first few planets): put
the Sun down with the trigger, and point at the Sun and pull the trigger
for its card.

### 46. Bees in your wall (either phone)

New on 2026-12-21 and not yet tried on a phone: a hole opened in a real
wall onto a colony of wild honeybees, the queen, the workers and the
drones. Checked in the made-up room, on the engine there, and on an
emulated phone and headset.

<https://engine.quar.pro/bee-hive.html>

Indoors, at a wall with something on it (a picture, a switch, a
skirting board) and a metre or so of room in front of it.

- On the engine, after a step to the side with the wall in view, does
  the ring land on the wall and say how far it is? Does **Open the wall**
  open it there, plumb, without a pause?
- Is the colony easy to see through the hole, and does it stay put in
  the wall as you move and lean to look in at a slant?
- Tap a worker, a drone and the queen: does each card name the right
  kind, and is the close-up large, clear and above the card?
- Tap a cell with no bee on it: does it say what is in it?
- **Find the queen**: how long did it take, did the hints help, and is
  the best time kept after a reload?
- Do foragers fly out past you and come back? Can you hear the hum,
  and a buzz as one passes (speaker or headphones)?
- Is it smooth (under **More**, the frames a second), and did the page
  choose the lighter drawing by itself (under **More**, "Drawing")?

### 47. Nothing changed by the VR mode (either phone)

New on 2026-12-21: a VR mode for headsets whose browser has VR and no AR
(Apple Vision Pro). Its own checks are in `headset.md`, step 10. On a
phone nothing should change: a quick look is enough.

- Does [hit testing](https://engine.quar.pro/hit-testing.html) still say
  **Start** (not **Start in VR**), and run as before, on the iPhone (the
  engine) and on the A51 (the browser's AR)?
- In a desktop browser, does "No phone to hand? Try it in a made-up room"
  still open the room on the page?

### 48. Stillmere, a koi pond (either phone, then a Quest)

New on 2026-12-21 and not yet tried on a phone: a koi pond sunk into the
floor, edged with stones, with ten koi, water lilies, striders and rain
on a switch. Checked in the made-up room, on the engine there, and on an
emulated phone and headset.

<https://engine.quar.pro/stillmere.html>

Indoors, on a floor with something on it (a rug's pattern, boards, a
shoe), with a metre and a half of open floor.

- On the engine, after a step to the side with the floor in view, does
  the outline lie on the floor (solid, not dashed)? Does **Sink the pond
  here** sink it there without a pause, at about 1.4 by 1 m?
- Does the pond look sunk into the floor as you walk round it and lean
  over it, the water and the koi only inside the stones?
- Tap the water: do the rings spread from under your finger, and do the
  koi come to look where you tapped? Tap right over a koi near the top:
  does it dart away and come back?
- Draw a finger through the water: does it leave a wake behind it?
- **Rain**: do the drops ring the water and tap on the lily pads? Can
  you hear the rain, the drops and the taps (speaker or headphones)?
- Is it smooth (under **More**, the frames a second), and did the page
  choose the lighter drawing by itself (under **More**, "Drawing")?

On a Quest, after `headset.md`'s first steps: does the trigger sink the
pond where the controller points, and does a pull on the water bring
the koi? Is **Rain** on the panel?

### 49. Slowpour, liquids on your table (either phone, then a Quest)

Seen working on a phone (2026-12-22: "work fine on a phone"; which phone,
and the questions below one by one, not said). Not yet on a Quest.

New on 2026-12-22 and not yet tried on a phone: three glasses and six
bottles of real liquids on a table, poured with one finger. Checked in
the made-up room, on the engine there, and on an emulated phone and
headset.

<https://engine.quar.pro/slowpour.html>

At a table with something on it (a cloth's pattern, a magazine), with
about 60 by 40 cm free.

- Does **Put the glasses here** put them down without a pause, a glass
  about 13 cm tall?
- Drag a bottle over a glass with one finger: does it come along under
  the finger and wait over the glass? Slide down: does it tip and pour,
  and stop as you slide back up? Is it easy to pour slowly?
- Pour honey, water and oil slowly into one glass: three clean layers?
  Then pour water fast on to dish soap: do they mix where they meet?
- Pour to one side of a glass: does the puddle lie on the real table?
  Does **Wipe** clear it?
- **Ice**, sparkling water's bubbles and foam, and **Cards** with
  **Check it**: is the score fair?
- Do you hear the note rise as a glass fills, and the bottle's glug?
- Is it smooth while pouring (under **More**, the frames a second), and
  did the page choose the lighter drawing by itself?

On a Quest: does a trigger on a bottle choose it, and does holding the
trigger on a glass pour until it is let go?

### 50. Waxglow, a glowing wax lamp (either phone, then a Quest)

Seen working on a phone (2026-12-22: "work fine on a phone"; which phone,
and the questions below one by one, not said). Not yet on a Quest.

New on 2026-12-22 and not yet tried on a phone: a glass lamp on a table,
its wax worked out for each pixel of the glass. Checked in the made-up
room, on the engine there, and on an emulated phone and headset.

<https://engine.quar.pro/waxglow.html>

- Does **Put the lamp here** stand it on the table without a pause, about
  40 cm tall?
- Is it smooth, from a step away and with the lamp filling the view
  (under **More**, the frames a second)? Did the page choose the lighter
  drawing by itself, and does the wax still look round in it?
- Hold a finger on the glass: does the wax near it glow and come towards
  it?
- **Heat** down and up, **Lamp** off and on: does the wax settle, and
  rise again within half a minute or so?
- **Dusk**: does the room darken on the screen and the lamp light the
  table round it? Do the six pairs of colours look good there?
- Is the music pleasant, and does it follow the wax?

On a Quest: does holding the trigger on the glass warm the wax there?

### 51. Quickgleam, liquid metal over your table (either phone, then a Quest)

Seen working (2026-12-22: "Quickgleam works fine", said when asked for a
try on a phone; which phone, and the questions below one by one, not
said). Not yet on a Quest.

New on 2026-12-22: liquid metal floating over
a dish, worked out for each pixel, reflecting the room. Checked in the
made-up room, on the engine there, and on an emulated phone and headset.

<https://engine.quar.pro/quickgleam.html>

- Is it smooth, from a step away and filling the view (**More**, the
  frames a second)? Did the page choose the lighter drawing by itself?
- Turn about once after starting: does the metal pick up the colours and
  the lights of your room, on the right side of it? (**More** says how
  much of the room it has seen.)
- Tap it, pull a strand out until it snaps, swipe across it, hold a
  finger still on it: does each do what the hint says at the first try?
- The shapes and the metals: which look best against your room?
- **Music**, then **Microphone** (it asks first): does it move with the
  beat, and with your voice? On an iPhone, **does the camera's picture go
  on while the microphone is on**, and after it is switched off?

On a Quest: does the metal look round, with both eyes, and can it be
pulled apart with the trigger?

### 52. Brookboard, a water puzzle on your table (either phone, then a Quest)

Tried on the iPhone on 2026-12-22: at level 2 the tap was opened and no
water came. The game was waiting because the engine, over a dim cloth, was
not sure where the board stood ("Few features"). Put right the same day, and
three levels then worked there ("brookboard: 3 levels on iPhone work
fine"). Levels 4 to 10, Android and a headset are still to try.

New on 2026-12-22: a game of leading water down a board. Checked in the made-up room, on the engine there, and on an
emulated phone and headset.

<https://engine.quar.pro/brookboard.html>

- Does the board stand still on the table, about half a metre tall, and is
  a cell large enough to tap from where you sit?
- Level 1: is it clear what to do without help? Set two chutes, turn one
  with a tap, drag one, drag one off the board, open the tap.
- Is the water smooth, and does it look like water? (**More**, the frames
  a second, with the tap open.)
- Levels 4 and 5: is it clear that the wheel opens the red gate, and that
  the dark wheel wants a bucketful?
- Which levels are too easy or too hard? Are the stars fair?
- The sounds: trickle, plinks, the wheel's clack, the tune?

On a Quest: is a cell easy to hit with the trigger, and can a piece be
moved by holding it?

### 53. Hoverlea, a flying school (either phone, then a Quest)

Seen working on the iPhone (2026-12-22: "works fine on iPhone although the
sensitivity is too much"). Its sticks are gentler since: a thumb goes twice
as far, and everyone begins with a new setting, Gentle. Not yet tried: the
gentler sticks, Android, a real transmitter and a headset.

<https://engine.quar.pro/hoverlea.html>

- Palm quad, most help, lesson 1: press **Show me** first. Is it clear
  what the sticks do? Then your turn: can you take off, hold it and land?
- Do both thumbs work at once, and can you still see the aircraft over them
  while you hold the phone?
- **The gentler sticks**: is it still too twitchy, or now too slow? Which of
  the climb, the lean and the turn? (**Set up**, **Stick sensitivity**:
  Gentle, Soft, Normal, Quick.) Try some help, then none.
- If you fly real ones: does it feel right? What is wrong first: the
  climb, the turn, the drift, or how it stops?
- Does the pad stay where you put it while you look up at the aircraft?
- The frames a second under **More**, in the air.
- The sounds: does each sound like what it is, and does it get quieter as
  it flies away?
- Out of doors: the 450 helicopter, four big steps away. Can it be seen in
  daylight?
- A Bluetooth controller, or a real transmitter on a cable: does **Set
  up** find it?

On a Quest: the trigger puts the pad down and starts the motor, the
thumbsticks fly. Is it easier than on the phone?

### 54. Mogsworth, a cat in your room (either phone, then a Quest)

Tried on an iPhone (2026-12-22, a short video of him washing). His elbow came through his back as he washed, and a dotted line ran
round his shoulders: put right the same day. Not tried on a headset.

<https://engine.quar.pro/mogsworth.html>

Best in a room with a couch or a low table. Look slowly round at the
furniture and a wall first, then at the floor, and let him in.

- How long does the start screen take before **Meet him** can be pressed?
- While he washes, and as he puts his paw down again: does anything still
  come through his skin? Is the dotted line behind his shoulder gone?
- Does he look like a cat, near and far? His fur, his eyes, his ears, how he
  walks, how he sits down?
- Is he the right size, and do his paws stay on the floor as he walks and as
  you walk round him?
- **More**, **Furniture he has found**: does it list your couch or table, at
  about its real height? A plain, soft couch may be missed.
- Does he put his paws up on it, jump on to it, scratch the wall? Are his
  paws on the edge and on the wall, neither in them nor short of them?
- **Stroke him with your own hand**: hold the phone in one hand and reach in
  front of the camera with the other. Does he purr? Is he hidden behind your
  hand where he should be? How near does your hand have to be?
- His voice and his purr: loud enough on the phone's speaker, and not too
  often?
- **Fill his bowl**, **Clean his tray**, **Feather**, **Call him**: is it
  clear what each does?
- The frames a second under **More**, near him and across the room, and how
  many layers of fur; does the phone get warm?
- Leave him, come back an hour later: does he remember, and is he hungry?

On a Quest, whose room setup knows the couch and the table: does he use
them? Stroke him with the trigger held on him.

### 55. A finger's drag over the demos (Android)

Until 2026-12-22 Chrome took a finger's drag for a scroll and cancelled it,
seen in Chromium here, not on a phone. On the A51, one drag on each is
enough:

- <https://engine.quar.pro/golf-demo.html>: press by the ball, pull back,
  let go. Does it putt?
- <https://engine.quar.pro/domino-demo.html>: draw a line on the floor.
- <https://engine.quar.pro/hoop-demo.html>: swipe up to throw.
- <https://engine.quar.pro/slowpour.html>: drag a bottle over the glass.
- <https://engine.quar.pro/solar-system.html>, the passport: does the list
  still scroll?

## When something goes wrong

A screenshot with More open, which phone and browser, and what you did
just before.

If the view is black on the browser's AR (Android) while **More** says
frames are drawn ("Drawn a second" above 0), "Last error" is None and the
ring never lands, and the same page with `?tracking=engine` shows the
camera, the phone's AR is getting no camera picture: restart the phone and
try again. It has happened twice on the A51 (2026-12-14 and 18). For anything about tracking, a recording from the record page
says more than anything else (`documentation/RECORDING.md` says how).

### 56. Quaylight, a canal city (either phone, then a Quest)

Seen working on the iPhone (2026-12-22: "working good so far"; the questions
below one by one, and the frames a second, not said). The ship's sails
flickered in a video from the phone (2026-12-23): put right the same day, not
yet seen there since. Not yet tried on Android or a headset.

<https://engine.quar.pro/quaylight.html>

Best on a table about a metre across, with a cloth or some things on it, or on
a rug. The outline is the city's edge with its canals.

- How long does the start screen take, and does the picture of the city come
  before **Start camera** can be pressed?
- **-** and **+** before it is put down: is it easy to fit it to your table?
- Is it about 1 m across at its real size (measure your table), and does it
  stay where it stands as you walk round it and bend down to it?
- The water: do the houses stand upside down in it, and do they stay in place
  in it as you move? Any flicker, stripes or black spots?
- The sailing ship, by day and in the evening, from the side and from astern:
  does any light or shade jump about on its sails?
- Tap a bridge, then a boat, then the pigeons on the large square: does each
  do what you meant? How near do you have to be to hit a boat?
- **Take the helm**: do both thumbs reach the sticks while you hold the phone,
  and can you see enough of the city between them? Is a boat easy or hard to
  steer, and do the houses in front of it open?
- **Take an errand**: is it clear where to go, and when you have stopped in the
  right place?
- **Ring** in front of a bridge in the water bus or the ship.
- The hour's slider to 21:00: the lamps, the windows and their light on the
  water. Is it too dark?
- **High water**: do you see the walkways, and the square go under?
- The frames a second under **More**, from above and close to, and the drawing
  it chose; does the phone get warm?
- The sounds: the bell, the bridge, the accordion in the evening. Too loud, too
  often?

On a Quest: put down with the trigger, a boat taken with the trigger on it,
steered with the thumbsticks, a grip for the bell. Is the water's mirror right
in both eyes?

### 57. Moara Roșie, the Red Mill (either phone, on a table, then at the mill)

On an iPhone it works on a table (2026-12-23, the user's word: "works fine");
which of the questions below were looked at, and the frame rate, were not
said. The sack on its rope went through the boards of the floors: since then
it goes up through a trap in each, not yet seen there. Not yet tried at the
mill, on Android or on a headset.

<https://engine.quar.pro/moara-rosie.html>

On a table first, with something on it to see:

- How long does the start screen take the first time, and the second? Does its
  picture of the mill come before **Start camera** can be pressed?
- Does it begin in your phone's language? Change it with **RO**, **RU** or
  **EN** at the top while the camera runs. Is every word right, in Romanian and
  in Russian above all?
- Is it 54 cm long at 1:40 (measure your table)? Drag it with a finger, turn it
  and pinch it with two.
- It slides from today to 1902 by itself. Then slide it by hand: is it clear
  which side is which?
- **Look inside**: do the engine, the belts and the stones turn smoothly? Tap
  some of them, and some walls: does the card fit what you tapped? Does the
  sack go up through the holes in the floors, touching nothing?
- The evening: are the lit windows easy to see? Is it too dark?
- The frames a second under **More**, closed, half and half, and open; the
  drawing it chose; does the phone get warm?

At the mill (Strada Moara Roșie, on Inzov hill), from the pavement across the
street, 20 to 30 m from its front, with **At the mill, in Chișinău** chosen:

- How far from the real walls do its lines stand at first, and how far round
  are they turned? How many metres does the page say you are from it?
- **Here**, three times: are the three points easy to find on the real building
  (the two corner posts and the tip of the tower's roof)? How well do the lines
  lie on the walls afterwards?
- Dragging the lines with one finger, turning and pinching with two: easier or
  harder than the three points?
- Slide between today and 1902. Do the windows and the ledge meet the real
  ones? Which do not, and by how much? A photo of it half and half says most.
- Walk ten steps to one side: does it stay on the building?
- Open the front, then the evening.
- What the real building has that the model has not, or the other way round.

### 58. Gyrolane, robots on one wheel (either phone, then a Quest)

Not yet tried on a phone or a headset.

<https://engine.quar.pro/gyrolane.html>

- Choose a track at the foot of the view: are the four small drawings clear?
  **Place the track** on a floor with 2 m or so clear. Does it lie flat, its
  start line towards you? Does placing it make the view stand still?
- Ride round before the race. Can you hold **Go** right up over the ramp while
  you hold the phone pointed at the track? How often do you fall short?
- Is steering a robot that leans easy, or does it wobble and fall too often?
  Is it clear why you fell (the words at the top)?
- **Jump** at the lip of the ramp, and again in the air: did you land a
  somersault, and was there a boost?
- Race on each of the four tracks. Which is the best, which is too hard? Are
  the rivals too quick or too slow?
- Are the robots (14 cm) large enough to follow from where you stand? In the
  loop, in the corkscrew and up the tower, do you still see which is yours?
- The sounds: the motors, the robots' voices, the crowd. Too loud, too much?
- The frames a second under **More** while all four race; does the phone get
  warm?

On a Quest: the track chosen on the panel, put down with the trigger, driven
with the thumbsticks, a grip or A to jump. On its side of the room, can you
walk round the track while you race?

### 59. Highglass, a city of glass towers (either phone, then a Quest)

Not yet tried on a phone or a headset.

<https://engine.quar.pro/highglass.html>

- How long does "Raising the towers" take on the start screen? Does putting the
  city down make the view stand still?
- **Put the city here** on a table: does it lie along the table, as large as
  fits? On the floor: 1 m across, its tallest tower 65 cm?
- Turn round once in the room, then look at the glass: does it mirror your own
  room, and plausibly? **More** says how much of the room it has seen.
- Come close to a tower: do the rooms behind the windows look like rooms as you
  move past them? Is it smooth there?
- Tap a flying car. Is it easy to hit? Fly it: does the right stick send it the
  way you push it, from any side of the table? Is it too quick, too slow?
- Fetch somebody and bring them where they ask. Are the arrows in the air clear?
  Does it land by itself when you let go over a pad? Do towers in front of your
  car open enough to see it?
- **Start a shift**: are three minutes about right?
- Tap a tower: does its glass clear? Which one is best, which one dull?
- Drag the hour to night, then **Rain**, then **Fog**. The frames a second under
  **More** in each; does the phone get warm? Did it go over to the lighter
  drawing by itself ("Drawing" under **More**)?
- The sounds, and the music at night: too loud, too much?

On a Quest: put down with the trigger, a car taken with it and flown with the
thumbsticks, the rest from the panel.

### 60. Placed things glide when the engine corrects itself (the iPhone)

**The camera covered: seen on a phone** (the user, 23 December, by eye; which
phone was not said). The AR cube, the camera covered, a step aside, uncovered:
with the engine before it the cube "slides" back to its place, with this one
it glides back smoothly. The walk with your back to it, and whether it ever
trails, have not been told of yet.

<https://engine.quar.pro/ar-demo.html>, or anything else you can put down in a
room.

- Put something down, walk round the room with your back to it for half a
  minute, and come back to it. If it is a little off its place as it comes into
  view, does it slide back into place smoothly, or jump?
- Put your hand over the camera for two seconds while you take a step aside,
  then take it away. The same question.
- Walk about it at your usual pace. Does it ever swim, or trail behind the
  picture? (It should not: only corrections are eased.)

### 61. Lacelight, shoes to try on (the iPhone first)

<https://engine.quar.pro/lacelight.html>. Wear closed
shoes: slippers are found only sometimes, socks and bare feet never. Good light
and a floor with something on it to see.

- Stand, point the phone down at your feet, and move it slowly to one side and
  back. How long until both shoes are on? Is each on its own foot?
- Stand still for ten seconds: do they stay, or shake?
- Shuffle one foot a few centimetres, then take a step. How far behind does the
  shoe come? Does it jump?
- Do the trousers lie over the heel and the ankle as they should, from in front
  and from the side?
- New since the last try: turn "Trousers over" off, with each pair in turn. Is
  the front of the shoe whole, with nothing cut away? Do the trousers come up
  out of the boots' shaft, from above, from behind and from the side, with the
  phone held low and high? Does the edge of the shaft stay still?
- In dark shoes and dark trousers, does the front of the new shoe stay whole?
  Beside the trousers, does its heel go in under them, with no strip of it over
  the floor? (Yes in a recording of 2026-12-23, one foot under jeans, by eye.)
  With a hand held in front of the ankle, is no heel drawn over the hand?
- **More**: does the shoe model run in a worker or on the page, how long does a
  look take, how many a second? Does the phone get warm after two minutes?
- New on 2026-12-24: as the shoes come onto your feet, a line of light runs over
  each from the toe to the heel, your own shoe ahead of it. Does it lie across
  the foot, smoothly and without a stutter? Does it come again when you choose
  another pair or colour, and run back when you turn **New shoes** off? Does it
  come when it should not, while you just stand there?
- New on 2026-12-24: take a few steps on the spot, then walk past the phone held
  low. Does each step leave a print where the foot came down, on the floor and
  the right way round, once and not twice? Is it heard? Do the four pairs sound
  different, and is any of them unpleasant?
- New on 2026-12-24: tap **Beside you**. Does the pair stand on the floor to the
  right of your feet, the size of real shoes once "Your shoes" gives a length?
  Does a finger turn it, does a tap on the floor move it, does it stay put as you
  walk round it, and does its shadow lie under it?
- Is there a shadow under the shoes on your feet now? (There was none before.)
- Step aside and back until "Your shoes" gives a length: what does it say, and
  how long are your shoes from outside, by a tape?

### 62. The car drawn anew, its paint reflecting the street (either phone, out of doors)

New on 2026-12-23: the car's body, lamps, wheels and cabin made again, and
its paint chrome that reflects what the camera has seen round it. Checked in
the made-up room, on the engine there, and on an emulated phone and headset.
Its first design was seen on a phone, on a street; this one not yet.

<https://engine.quar.pro/car-demo.html>

- Before parking it, turn slowly all the way round once, the phone upright.
  Then **Park it here**. Does the paint show the street: the sky on the bonnet
  and the roof, the houses or trees along its sides? Under **More**, how much
  of the surroundings does it say it has seen?
- Walk round it. Do the reflections slide over the body as they do on a real
  car, or do they jump, flicker or show seams?
- Choose **Mirror chrome** (the silver swatch), then each of the others.
  Which looks best out of doors? Does any look too dark or too bright?
- How long does the start screen take before **Start the car** can be
  pressed? Does it stand still meanwhile?
- Under **More**, the frames a second beside the car, and after two minutes.
  Does the phone get warm?
- Open all four doors, the bonnet and the boot, and look in and along every
  edge. Does anything stick through, flicker or leave a gap?

### 63. TestoRace, monster trucks (either phone, then a Quest)

Not yet tried on a phone or a headset.

<https://engine.quar.pro/testorace.html>

- How long does the start screen take before Start can be pressed? Are the
  drawings of the four tracks and the four trucks clear?
- On a table: does the arena fit it, its low stand towards you? On a floor: is
  it larger, and level? Does putting it down make the view stand still?
- Before the race, drive about. Is the left stick to go and the right one to
  steer easy, also when the truck comes towards you?
- Hold **Stunt** as you leave a ramp: can you turn a backflip and let go in
  time? Hold it while driving: does it rear up?
- Race five laps. Are the rivals too fast or too slow? Do the old cars crush,
  do parts come off, does the crowd cheer? Too loud?
- **Night**: is it dark enough for the floodlights to show?
- Each of the four tracks, and under **More** the frames a second in the middle
  of a race, with **Full detail** on and off. Does the phone get warm?

On a Quest: the left thumbstick goes, the right one steers, a grip is Stunt and
a trigger Nitro. Is the arena smooth to walk round during a race?

### 64. The TestoRace garage, the trucks at their real size (out of doors)

Not yet tried on a phone or a headset. A truck is about 5.5 m long, 4.1 m wide
and 3.3 to 4.2 m high: a car park, a yard or a lawn.

<https://engine.quar.pro/testorace-garage.html>

- Turn slowly all the way round once, then **Park it here**. Does it stand on
  the ground and stay there as you walk round it? Does it look as large as it
  should beside a real car?
- Tap each door, the bonnet and the back, then use the buttons. Look into the
  cabin, under the bonnet and into the back: does anything stick through,
  flicker or leave a gap?
- **Engine**, then hold **Rev**; **Lights**; **Horn**. Do they sound like what
  they are? Too loud?
- Choose the other three trucks: each in the first one's place, at once?
- Does the chrome show the place you stand in?
- Pinch it down to a toy, then **Real size**.
- Under **More**, the frames a second with the engine off and on.

### 65. Bangerdome, eight cars in a dome (either phone, then a Quest)

Not yet tried on a phone or a headset.

<https://engine.quar.pro/bangerdome.html>

- How long does the start screen take before Start can be pressed?
- On a table, then on a floor: does the dome fit, and stand still?
- Drive about. Can you tell which car is yours among the eight? Do the ribs of
  the dome get in the way when you look in from above, or from the side?
- **Derby**: ram the others with your nose. Do you see who is nearly out? Is
  the last knock-out shown again on the big screen, slowly?
- **Battle**: pick something up, fire it with the orange button; do your own
  trick with the violet one. Is it clear what hit you?
- **Cup**: four bouts, each arena once. Does the next arena come at once?
- Each arena once: the crane on The Heap, the edge of Top Deck, the clock tower
  of Toppleton, the lava on Mount Grumble.
- Are the others too good or too easy? The sounds: too many, too loud?
- **Night**. And under **More** the frames a second in the middle of a battle,
  with **Full detail** on and off. Does the phone get warm?

On a Quest: the left thumbstick goes, the right one steers, the right trigger
fires, the left one is Nitro and a grip does the trick. Smooth to walk round?

### 66. Roundkeep, a thing scanned into a splat (the iPhone, then an Android phone)

The trial it grew from was tried on the iPhone on 2026-12-24 ("good enough");
the page as published not yet, and nothing of it on Android.

<https://engine.quar.pro/roundkeep.html>

- Something of 20 to 40 cm, on a stool or the floor, in good light; best on a
  printed cloth or a rug.
- Does the ring lie on the surface the thing stands on? Size it, and put it
  round the foot.
- Walk round it, stopping at each step. Does the globe turn with you, and light
  the tile you stand at? Does each click come soon after you stop?
- After one round the hint asks for another **from higher up**, then one **from
  low down**. Does the white dot climb and sink on the globe with the phone? Is
  it clear where to go next (the amber tile)?
- **The amber phone in the room** goes ahead of you: does it lead you round, up
  and down again without a word read? Is it, or are the little ones round the
  thing, in the way? Does it hop about where you stand still?
- Does the ring glide lower after the fourth picture (More says "The ring lay
  too high")? Is it right then?
- Does the phone stand up to 60 pictures and more?
- **Behind the thing**: does the ring stay round it? If it leaves, does it come
  back? **Ring again** keeps the pictures.
- **Done**, then **Good**. How long does it take, against what it said? Turn it
  with a finger meanwhile. Leave the page for a minute and come back: does it
  go on?
- Trim it: tap it, move the sliders. **Sharpen it**. Is it sharper?
- **Keep it**. **Turning video**: can it be shared? **Save .spz**, **Save
  .ply**: do they open elsewhere?
- **Stand it in your room**: beside the real one, is it as large?
- Close the page and open it again: is the scan on the shelf?
- If anything stops: **More**, **Copy the report**, and send it.


### 67. All the way round a thing, on the engine (the iPhone, then an Android phone)

The tracker takes the drift of a walk round a thing out where it knows the
beginning again (2026-12-25). Seen in drawn walks only.

<https://engine.quar.pro/roundkeep.html>, or any demo that stands something on
a table or a floor.

- Put the ring round a thing on a patterned cloth or a rug, and walk all the way
  round it at **one height**, in half a minute or more.
- When you are back where you began: does the ring glide back to the foot of the
  thing within a few seconds, and stay there as you walk on? Does it ever jump
  to a wrong place (a square of the cloth aside, say)?
- A second round at the same height: is it steadier than the first?
- **A recording of it says the most**, as none so far goes all the way round:
  <https://engine.quar.pro/record.html>, the length at 30 s, once round in about
  22 seconds and on past where you began for the rest. (It holds the camera's
  pictures: it is looked at on the Mac only.)

### 68. Something tall, with Roundkeep's dome drawn out (the iPhone, then an Android phone)

The dome round the thing can be made higher and wider (2026-12-25). Seen in the
made-up room only.

<https://engine.quar.pro/roundkeep.html>, and something clearly higher than wide:
a lamp, a tall plant, a scene with several things on it.

- Before **Put the ring here**: draw the dome up with **Height**, then with two
  fingers one above the other. Side by side they make it wider. Do the lines show
  well enough against the room? Is it easy to fit it over all of the thing?
- Walk: does the amber phone go to heights you can reach: near the foot, half way
  up, about level with the top?
- Hold the phone to the upper half, the foot out of the picture: are pictures
  taken there, without "Keep the thing in the picture"?
- **Shape**, in the middle of the walk: make it higher. Do the lit tiles still fit
  where you took pictures? Does it count on?
- After the making: does the trimming begin with all of the thing inside, its top
  too? Is its upper half as sharp as its foot?

### 69. Distances that hold their size (the iPhone, then an Android phone)

The engine holds the size of its world with the accelerometer all the time
(version 0.7.0, 2026-12-25). Judged on recordings, not yet live on a phone.

<https://engine.quar.pro/distance-check.html>, then
<https://engine.quar.pro/tutorials/coaching-and-measuring.html>.

- The distance check, as in check 21, on the engine: type the code's true width
  under **More** first. What do the two lines on the card say after ten seconds
  of sliding, and after half a minute? Then walk about the room for half a
  minute and come back to the code: do they say the same?
- The tutorial's tape: mark the long side of an A4 sheet (29.7 cm) three times.
  How far apart are the three readings?
- Any demo that stands something on the floor: put it down before moving much,
  walk to the other end of the room and back. Does it glide to a better place
  now and then, and ever by so much that it looks wrong? Is it where you put it
  when you come back?
- A recording to send: on <https://engine.quar.pro/record.html>, the length at
  30 s, all the way round something, on foot, with the printed sheet lying
  beside it.

### 70. The ring stays on the thing while you walk round it (the iPhone that saw it move)

On 2026-12-25 Roundkeep's ring moved along with the phone (engine 0.7.0).
Mended since on the recording of that walk, not yet seen live.

<https://engine.quar.pro/roundkeep.html>, the same thing on the same table.

- Put the ring round the thing and walk all the way round it, at the speed you
  would film it. Does the ring stay on the thing, in front of it, beside it and
  behind it?
- Then swing the phone away and back quickly, once or twice, and go on. The ring
  may be off for a second or two; does it glide back?
- If it moves again: the page's report (**More**, then the report) and a
  recording of the same walk on <https://engine.quar.pro/record.html> say why.

### 71. A floor from a small swing, and a page that stands still (the iPhone, then an Android phone)

Since 0.7.1 (2026-12-26) the engine finds a floor from a small swing of the
phone begun anywhere, and finds its place again after the page has stood still
for a moment. Seen in simulation only.

- <https://engine.quar.pro/hit-testing.html>, sitting down: hold the phone out at
  the floor and swing it about a hand's breadth to and fro, no more. Does the
  mark lie down on the floor within two or three seconds? Do it three times,
  once forward and back in place of side to side.
- Any demo: put something down, then switch to another app or pull the
  notifications down for a second or two, move the phone a little and come back.
  Does the thing stand where it stood, at once or after a moment?

### 72. The engine of 0.7.2: the lens, the size, a hand on the screen (the iPhone, then an Android phone)

Since 0.7.2 (2026-12-27) the camera and the motion sensors are solved together,
and the engine finds the phone's lens. Tried on one iPhone on that day: the
distance check read a code of 14.5 cm as 14.9 and 15.2 cm, and, after a few short
walks, 22.8 (begun wrongly; mended since, by the recording). Roundkeep's ring
stayed round its figure for a walk and a half round it.

- <https://engine.quar.pro/distance-check.html>, with the printed code (or one on
  a screen) and its true width put in: hold the phone 30 cm from it and move it
  a hand's breadth from side to side and up and down for ten seconds. What does
  it say of the width? Write down three tries, begun anew each time.
- With the code on a table: slide the phone until the width shows, walk two or
  three metres off and back, twice, and read it again. Is it the same?
- Then press **More** with the hand partly before the camera, wait a few seconds
  and look at the code again. Is the width what it was?
- <https://engine.quar.pro/roundkeep.html>: put the ring round a thing on a
  patterned rug, walk round it, and lower the phone from above it to its face and
  back. Does the ring stay?
- Another phone than an iPhone, any demo: put something down and walk half round
  it. Does it slide? Then open the page **6DoF tracking**: its slider shows the
  lens that was found (70 where none was).

### 73. The engine of 0.7.3: the first seconds, and there and back (the iPhone, then an Android phone)

Since 0.7.3 (2026-12-29) sizes come in metres sooner, and a thing left some metres
away is looked for in the whole picture on the way back. By recordings and
simulation only: not tried on a phone yet. After **Reload** each time, as the
phone may still hold the version before.

- <https://engine.quar.pro/distance-check.html>, the phone 30 cm over the printed
  code (or one on a screen) with its true width put in: slide it a hand's width
  from side to side. After how many seconds does it say a width, and which? Five
  times, begun anew each time.
- With the width showing, walk five metres off, round a corner if there is one,
  and back within half a minute. Does it still say the same, and is the mark on
  the code? Three times.
- Any demo, opened while walking along: put something down as soon as it lets you,
  and walk on past it and back. Is it where it was put?

### 74. Something put down at once (the iPhone, then an Android phone)

Since 0.7.4 (2026-12-29) what is put down before the tracker has a map that lasts no
longer glides away when the sizes come in, and the camera no longer falls after a
fast turn. By recordings and simulation only: not checked on a phone yet.

- Any demo that lets you put a thing on the floor or a table: tap as soon as the
  page lets you, within a second or two, and go on moving the phone gently. Does
  the thing stay, or does it sink or glide away some seconds later? Five times,
  begun anew each time.
- The same, and then turn round on the spot as fast as you would to look behind you,
  and back. Is the thing where it was? Does the picture ever seem to drop?

### 75. Walking round a thing on the floor (the iPhone, then an Android phone)

Since 0.7.5 a thing put down goes with the floor around it while the engine learns how
far off that floor is. By simulation and public recordings only: not checked on a phone
yet.

- Any demo that puts something on the floor. Mark a spot (a coin, a corner of a tile),
  sway the phone until the page lets you, and put the thing on the mark about two metres
  ahead. Walk half way round it, not too fast, and stop. Is it still on the mark? About
  how many centimetres beside it? And back where you began?
- Three times, begun anew each time.

### 76. The floor after a still start (the iPhone, then an Android phone)

Since 0.7.6 a floor is found though the phone was held nearly still for the first
seconds. By an iPhone's recording played again on a computer only: not checked live on a
phone yet.

- Sit down, open any demo that puts something on the floor, start it with the phone
  pointed at the floor about a metre away, and hold it as still as you comfortably can
  for fifteen seconds. Then sway it from side to side by a hand's width. Does the page
  find the floor? After about how many seconds of swaying?
- Three times, begun anew each time; once over a carpet or another floor with a pattern.

### 77. A tap beside a wall (the iPhone, then an Android phone)

A tap past the end of a wall lands on what stands there since 0.7.7. By
public recordings and simulation only: not checked on a phone yet.

- The hit testing demo, in a room with a cupboard, a shelf or a plant beside a wall with
  pictures. Look at the wall first, moving sideways, until the ring lies on it. Then point
  at the thing beside it. Does the ring come forward to it, or stay at the wall behind?
  What does the page say under "Known from"?
- Then a bare piece of wall over a sofa or a bed. Does the ring stay on the wall, or jump
  forward into the air?

### 78. A page that stands still as something is put down (the iPhone, then an Android phone)

Since 0.7.7 the engine knows how far the phone was turned while the page
stood still. By public recordings and simulation only: not checked on a phone yet.

- Any demo that puts something on the floor. Put it down and turn to the side at once, by a
  quarter of a turn, before the page has drawn it; then turn back. Does it stand where it
  was put? If not: about how far beside it?
- Five times, with something new to load each time (another model, another demo).

### 79. The phone turned on its side (the iPhone, then an Android phone)

Since 0.7.7 what was put down stays when the phone is turned between
upright and on its side. (The phone's own lock on turning the screen has to be off.) Tried
on the user's iPhone on 2026-12-31, before the release, on the hit testing demo, by eye:
with the marker on a wall ("the marker stays on its spot"), then on the floor ("the marker
stays"). Which of the ways below it was turned was not said, so all are still worth a try.

- Any demo that puts something on the floor. Put it down on a mark, wait until distances are
  in metres, then turn the phone on its side as you would for a film. Does the thing stay on
  its mark, upright? Then back; then on the other side; then from one side straight to the
  other. After each: about how far beside the mark?
- The hit testing demo, on its side: does the ring lie where you point, and does a tap put
  the marker there?
- Once more, turned within the first second after Start.
- Turned as quickly as you can, and once with a finger held on the screen meanwhile. Does the
  thing stand upright afterwards, on its mark?

### 80. Speleorex AR, a cave's animals (the iPhone, then an Android phone)

2027-01-01, the user, on their iPhone: "Speleorex AR is super cool. Works on iPhone." Nothing
more was said of the points below; not yet tried on Android or a headset.

<https://engine.quar.pro/speleorex.html>

- How long until **Start camera** can be pressed? Is the centipede on the start screen
  drawn whole?
- **Put it here** on a table: is it about as large as your forearm, in its place, with its
  shadow under it? Walk round it. Does it stay in its ring?
- Tap a few of the small rings on it, then the buttons with the parts' names. Are the
  rings easy to hit? Can the sign over a part be read? Tap the animal itself: what does
  it do?
- **True size**: is the ruler's 6 cm as long as 6 cm of a real one laid beside it? Which
  animals can you still see?
- **Who eats whom**: can the names be read from where you stand? Tap one of them.
- **Lights down**: is the room dark enough to be a cave, and can you still see the
  animal? In a bright room, and with your own lamp switched off.
- All seventeen with **Next animal**: is any slow to come, or drawn oddly (dark seams,
  parts missing)? The frames a second under **More**; does the phone get warm?
- Turn the phone on its side: is everything still to be reached?

### 81. The gauge, and the first thing waiting for it (the iPhone, then an Android phone with the engine)

Not yet tried on a phone.

- [Hit testing](https://engine.quar.pro/hit-testing.html) on the iPhone: a second after Start,
  is there a ruler with a small phone sliding over it, above "Slide the phone from shoulder to
  shoulder and back, to measure real sizes."? Do its marks fill as you slide, and how long does
  it take? Does it say "Measured", and go?
- Is **Place marker** grey until then, and can it be pressed at once after?
- Do as it says at your own pace. Then start again and hold the phone nearly still: can you
  place something after 15 seconds all the same?
- [Speleorex AR](https://engine.quar.pro/speleorex.html) and the
  [room planner](https://engine.quar.pro/room-planner.html): is the first thing its right size
  from the start, or does it still change size after it was put down?
- Is the gauge in the way of anything, the phone upright and on its side? Is it shown once, and
  not again when you place the next thing?
- On an Android phone with its own AR: no gauge at all (sizes are known there).
- [Roundkeep](https://engine.quar.pro/roundkeep.html) on the iPhone, a thing on a table: does the
  ruler show while the ring lies on the table, and is **Put the ring here** grey until it says
  "Measured"? Are the ring's width and height right then, by a tape measure, and does the ring
  keep its size on the walk round?

### 82. A long walk, and plain walls (the iPhone, then an Android phone)

Since 0.7.8 the engine follows fainter corners where little stands out, and three ways are
mended in which the camera and the sensors could stay at odds for a whole walk. Judged on
public recordings and in simulation. Tried by the user on 2027-01-01, the evening it came out,
by eye: asked to put something down, look at a plain wall for a while and come back to it with
their iPhone, they said "Check 82: ok". The longer walks and the widths below are still worth a
try, and an Android phone.

- [Distance check](https://engine.quar.pro/distance-check.html), the phone 30 cm over the
  printed code with its true width put in, slid from shoulder to shoulder until it says a
  width. Then walk as long a way as there is, along plain walls and through doors, a minute at
  least, and back. What width does it say then, and is the mark on the code? Three times.
- [Hit testing](https://engine.quar.pro/hit-testing.html), opened while walking along a corridor:
  a marker at a door, on to the end and back. Is it at the door?
- In the evening with little light, and close to a bare wall: does anything stray that used to stay?
