# Headsets: what to try

Written on 2026-12-18, before any headset has been tried. Nothing here has
been seen on a real headset. Everything QUAR says about headsets comes from
its code and from the site tests, which run on IWER's emulated Meta Quest 3
(its controllers, in a made-up office). There is no headset to hand yet:
this list is for when there is one. A Quest 3 is assumed below; on another
headset, say which.

Phase 15 (headset support) will add a panel drawn inside the view, worked
with the controllers or the hands. Steps marked **(after phase 15)** wait
for it. Until then, use what each step without that mark says.

## Before you start

- Use the headset's own browser (the Quest Browser on a Quest).
- Note the headset, its system version and the browser's version. On a
  Quest these are in Settings, under System and About.
- Set up the room first, so that the headset knows its walls, floor and
  furniture (Space Setup on a Quest). The browser may hand those to pages
  as surfaces.
- **Inside AR, nothing of the page is shown.** The buttons, the readout,
  the hints, the coaching and "More" stay on the flat page and cannot be
  seen in the AR view. Choose anything a demo offers on its page before
  pressing **Start**. Inside AR, each demo does its main action with the
  trigger.
- Leave AR with the headset's own menu button. The demo's start screen
  should come back.
- For each step, say what worked and what did not. A screenshot or a short
  video from the headset's own capture helps wherever something looks
  wrong.

## 1. Does AR start? (hit testing)

<https://engine.quar.pro/hit-testing.html>

- Press **Start**. Does the browser ask for permission, and does the AR
  view open with the room around you?
- Is a thin ray drawn from the right controller? Does a ring land where it
  points: on the floor, on a table, on a wall?
- Are the surfaces outlined as the headset finds them (floor, table,
  walls)? Are they where the real ones are?
- Pull the right trigger: is a marker put where the ring was? Point at the
  floor with the left controller and pull its trigger: does the aim move
  to the left controller, and is a marker put there?
- Walk round the markers and away from them. Do they stay where they were
  put, against the real floor and table, without drifting or shaking?
- Leave AR, then press **Start** again. Does it start again?

## 2. Hands in place of the controllers

Put the controllers down and let the headset follow your hands. QUAR takes
a hand as a controller, but this has never been tried.

- In hit testing, is a ray drawn from a hand? Does a pinch put a marker
  down?
- Does the aim move from one hand to the other as it does with the
  controllers?

## 3. Each demo, with the trigger

Start each from its page, pull the trigger, and walk round what was put
down. For each one:

- Did it start?
- Is what was put down where the ring or ray was?
- Is it the right size? On a headset every demo works in real metres.
- Does it stay put while you walk round it?
- Is it smooth, or does it stutter?

| Demo | What the trigger does | Look for |
|---|---|---|
| [AR cube](https://engine.quar.pro/ar-demo.html) | Puts the cube ahead | The cube on its grid, level |
| [Walls](https://engine.quar.pro/wall-demo.html) | Hangs a picture where the ray meets a wall | Flat on the wall, upright, 40 cm wide |
| [Toy rocket](https://engine.quar.pro/rocket-demo.html) | First pull: the pad on the floor. Second: lift-off | About 55 cm tall; the flight, the parachute, the landing |
| [A-Frame scene](https://engine.quar.pro/aframe-demo.html) | Puts a shape where the ring is: a box, a ball, a cylinder and a cone in turn | The ray drawn, the shape standing on the surface |
| [Toy ship](https://engine.quar.pro/ship-demo.html) | First pull: the tank. Then: waves | A tank 50 cm long; the ship sailing; the glass and water |
| [Toy railway](https://engine.quar.pro/railway-demo.html) | First pull: the railway. Then: stop and go | About 90 by 57 cm; every car on its rails |
| [Door to the sea](https://engine.quar.pro/portal-demo.html) | First pull: the door. Then: open and shut | A doorway 2.05 m high; the sea only through it. Walk through it: the sea all round, the room seen back through the doorway |
| [Your own 3D model](https://engine.quar.pro/model-demo.html) | Puts the armchair down (choose the fabric first) | Its real size (85 cm wide, 1.07 m high), its shadow |
| [Gaussian splats](https://engine.quar.pro/splat-demo.html) | Puts the potted plant down | Its real size; whether it draws smoothly with two eyes to draw |
| [Lungs](https://engine.quar.pro/lungs-demo.html) and [heart](https://engine.quar.pro/heart-demo.html) | First pull: the lungs or the heart on its stand. Then: the story plays | Life size; smooth? (the heaviest drawing of all the demos) |
| [Hoop](https://engine.quar.pro/hoop-demo.html) | First pull: the hoop on a wall. Then: a throw along the ray | The rim at a real hoop's size; the ball's flight and bounces; the sounds |
| [Sticky notes](https://engine.quar.pro/sticky-notes.html) | Sticks the note you wrote before Start on the wall the ray meets | Flat on the wall, about 15 cm a side |
| [Room planner](https://engine.quar.pro/room-planner.html) | Puts the piece you chose before Start on the floor | Its real size, facing you, its shadow |
| Glasswell (once published) | First pull: the well on a table. Then: drop the piece. After game over: a new game | The well 20 cm square; the pieces falling. Only dropping works in the headset until phase 15 |

## 4. What should not work yet: confirm what happens

These need the camera's picture, which the Quest Browser is reported to
refuse to pages in AR (one developer's report, on Horizon OS v85). Each
should say so on its page rather than fail silently. Say what each one does:

- [QR anchor](https://engine.quar.pro/qr-tracking-demo.html),
  [image target](https://engine.quar.pro/image-target-demo.html),
  [distance check](https://engine.quar.pro/distance-check.html),
  [a picture that comes alive](https://engine.quar.pro/painting-demo.html),
  [sky](https://engine.quar.pro/sky-demo.html) and
  [hands](https://engine.quar.pro/hands-demo.html).
  Refused the camera by the browser's AR, these fall back to QUAR's own
  engine. Does anything start? Does the browser ask about the headset's
  cameras? Is there a picture at all?
- Photos and video in any demo: are the photo and record buttons missing,
  and does "More" say why?
- [Faces](https://engine.quar.pro/face-demo.html) needs a front camera,
  which a headset has not got.

## 5. What the headset gives a page (for phase 15)

- **The cameras on the flat page.** Open
  [Camera and gyroscope](https://engine.quar.pro/advanced-demo.html)
  without entering AR. Does the browser ask for the camera, or for the
  "headset cameras"? Is there a picture, and is it the room as you see it
  (the passthrough)? Does it lag behind your head? Do the gyroscope
  readings move? Some report a picture there on some headsets. If it is
  real, it could feed the QR anchor, the image target, the sky and the
  hands.
- **The room as the headset knows it.** In hit testing (step 1), which of
  the real surfaces were outlined? Were the sofa or a cupboard outlined
  too, or only floor, table and walls?

## 6. With the panel inside the view (after phase 15)

- Is the panel easy to read at arm's length? Does it follow you, and can it
  be pinned in the room?
- Can its buttons, toggles and sliders be pressed with the ray and the
  trigger, and with a pinch?
- Are the hint and the coaching shown on it?
- In each demo of step 3, do the panel's controls do what the page's own
  do? For example: the lungs' and heart's story and views, the railway's
  Stop and Go, the room planner's catalogue and turns, Glasswell's moves
  and turns.
- In sticky notes, can a note be written inside the view? Does the
  headset's own keyboard come up?

## 7. Comfort and speed

- Is the passthrough smooth? Does what is drawn keep up with your head, or
  swim against the room as you turn?
- Which demos stutter? Is it worse up close, where a model fills the view?
- After ten minutes: how warm is the headset, and how much battery went?
