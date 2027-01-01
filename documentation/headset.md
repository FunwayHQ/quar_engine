# Headsets: what to try

Written on 2026-12-18, before any headset had been tried. **First report
from a real headset** (2026-12-19, a Meta Quest 3, the site as of
`308c20f`): the hoop demo works ("it works fine on Quest 3"). The trigger
hung the hoop where the controller pointed at a wall, threw balls along the
controller's ray, the panel in the view was pressed, and the sounds were
heard. The browser and its version were not said. Everything else below
comes from QUAR's code and from the site tests, which run on IWER's
emulated Meta Quest 3 (its controllers, in a made-up office). A Quest 3 is
assumed below; on another headset, say which.

Phase 15 (headset support), round 1 (2026-12-19), added a panel drawn
inside the view: each demo's hint, readings and buttons (and the lungs' and
heart's story, the model's and the splat's turn and size buttons), pressed
with a controller's ray and its trigger. It stands about 55 cm ahead and a
little below the eyes, comes round after them once they have turned well
away, and has **Pin here** (leave it where it is in the room; **Follow me**
undoes it) and **Fold** at its top. It too has been tried only on the
emulated Quest 3. Step 6 is about it.

Round 2 (2026-12-19) ran every demo that places things on the emulated
Quest 3, and put right what a trigger alone could not do: the model and the
splat are dragged with a trigger held on them, the room planner's trigger
on a placed piece chooses it, the ship's waves start where the controller
points at the water, and the hints and coaching speak of looking and
pointing a controller, never of a phone. Step 3 lists what to try in each,
and step 8 the new things.

Tries on a real Quest 3 are few and short.
The section below is the one to ask for first; the numbered steps after it
are for when there is more time.

## If there is time for only one try (about ten minutes)

In the Quest's own browser, with its room set up (Settings, Physical space,
Space setup). A few words or a screenshot for each is enough.

1. **[Hit testing](https://engine.quar.pro/hit-testing.html)**: Start, then
   look round. What does "Room" on the panel say (so many surfaces, things,
   a mesh)? Are the table and the walls named where they really are? If
   nothing is named after a few seconds, does the panel offer **Set up the
   room**?
2. **[Your own 3D model](https://engine.quar.pro/model-demo.html)**: put
   the armchair down on the far side of a real table or couch, then step
   so that the real thing is between you and it. Is the armchair hidden
   behind it? Then hold the trigger on the armchair and point elsewhere on
   the floor: does it slide there?
3. **[The car](https://engine.quar.pro/car-demo.html)**: park it, choose
   another paint on the panel, leave the AR view and start again. Does it
   come back where it was, in that paint? (Pressing **Move** afterwards
   forgets it.)
4. **Anything that went wrong**: which demo, what was done just before,
   and the browser's version (in its settings, About).

## Before you start

- Use the headset's own browser (the Quest Browser on a Quest).
- Note the headset, its system version and the browser's version. On a
  Quest these are in Settings, under System and About.
- Set up the room first, so that the headset knows its walls, floor and
  furniture (Space Setup on a Quest). The browser may hand those to pages
  as surfaces.
- **Inside AR, the page itself is not shown; the panel shows its controls.**
  The buttons, the readout, the hints and the coaching are on the panel;
  "More", and anything typed (a sticky note's words), stay on the flat page
  and cannot be reached in the AR view. Type anything a demo asks for before
  pressing **Start**. Pointed anywhere but the panel, each demo's trigger
  does its main action, as before.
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
| [Toy ship](https://engine.quar.pro/ship-demo.html) | First pull: the tank. Then: waves where the controller points at the water | A tank 50 cm long; the ship sailing; the glass and water |
| [Toy railway](https://engine.quar.pro/railway-demo.html) | First pull: the railway. Then: stop and go | About 90 by 57 cm; every car on its rails |
| [Door to the sea](https://engine.quar.pro/portal-demo.html) | First pull: the door. Then: open and shut | A doorway 2.05 m high; the sea only through it. Walk through it: the sea all round, the room seen back through the doorway |
| [Your own 3D model](https://engine.quar.pro/model-demo.html) | Puts the armchair down (choose the fabric first). Then hold the trigger on it to drag it | Its real size (85 cm wide, 1.07 m high), its shadow; Larger, Smaller and the turns on the panel |
| [Gaussian splats](https://engine.quar.pro/splat-demo.html) | Puts the potted plant down. Then hold the trigger on it to drag it | Its real size; whether it draws smoothly with two eyes to draw |
| [Lungs](https://engine.quar.pro/lungs-demo.html) and [heart](https://engine.quar.pro/heart-demo.html) | First pull: the lungs or the heart on its stand. Then: the story plays | Life size; smooth? (the heaviest drawing of all the demos) |
| [Hoop](https://engine.quar.pro/hoop-demo.html) | First pull: the hoop on a wall. Then: a throw along the ray | **Seen working on 2026-12-19** (hung, thrown, the panel, the sounds). Still to say: the rim at a real hoop's size? |
| [Sticky notes](https://engine.quar.pro/sticky-notes.html) | Sticks the note you wrote before Start on the wall the ray meets | Flat on the wall, about 15 cm a side |
| [Room planner](https://engine.quar.pro/room-planner.html) | Puts the piece chosen on the panel on the floor. On a placed piece: chooses it; held: drags it | Its real size, facing you, its shadow |
| [Glasswell](https://engine.quar.pro/glasswell.html) | First pull: the well on a table. Then: drop the piece. On the panel: move, turn and tip it, pause, go on, a new game | The well 20 cm square; the pieces falling; the moves go the way they look from where you stand |
| [A car at its full size](https://engine.quar.pro/car-demo.html) | First pull: the car on the floor. Then: a pull on a door, the bonnet or the boot opens it; held on the rest of the car, drags it. On the panel: what opens, the paint, the lights, Smaller | 5.04 m long, its near end where the ray met the floor; can you walk round it and look in? Smooth with two eyes to draw? |
| [Skidway](https://engine.quar.pro/kart-demo.html) | On the panel, choose the circuit or the figure of eight. First pull: the track on the floor. Then: use the pick-up. The left thumbstick goes and brakes, the right one steers, a grip drifts; on the panel, start the race | About 2.2 by 1.4 m; your kart going the way the sticks say (right is right); the lights, the laps and the card on the panel |
| [Gyrolane](https://engine.quar.pro/gyrolane.html) | On the panel, choose one of the four tracks. First pull: the track on the floor. Then: use the pick-up. The left thumbstick goes and brakes, the right one steers, either grip or the A button jumps; on the panel, start the race | About 2 m long; your robot leaning the way it turns; whether you can follow it over the jump and through the loop; the lights, the laps and the card on the panel |
| [TestoRace](https://engine.quar.pro/testorace.html) | On the panel, choose a track and a truck. First pull: the arena on a table or the floor. Then: the left thumbstick goes and brakes, the right one steers, a grip is Stunt, a trigger is Nitro; on the panel, start the race, Night | The arena 1.2 m across on a table, larger on the floor; your truck going the way the sticks say; a flip with the grip held over a jump |
| [TestoRace garage](https://engine.quar.pro/testorace-garage.html) | First pull: the truck on the floor. Then: a pull on a door, the bonnet or the back opens it; held on the rest of it, drags it. On the panel: the four trucks, what opens, Lights, Engine, Rev, Horn, Smaller | About 5.5 m long: in a room, make it smaller first; can you look into the cabin? Smooth with two eyes to draw? |
| [Bangerdome](https://engine.quar.pro/bangerdome.html) | On the panel, choose derby, battle or cup, an arena and a vehicle. First pull: the dome on a table or the floor. Then: the left thumbstick goes and brakes, the right one steers, the right trigger fires, the left one is Nitro, a grip does the trick; on the panel, start, Night | The dome 1.2 m across on a table, larger on the floor; seven others that come at you; a rocket with the right trigger once you have picked some up; the big screen shows words, not the replay |
| [Stillmere, a koi pond](https://engine.quar.pro/stillmere.html) | First pull: the pond sunk into the floor where the ray meets it. Then: a pull on the water rings it where the ray meets it, and the koi come to look. On the panel: Rain, Move | About 1.4 by 1 m; the water and the koi only inside the stones as you walk round and lean over it; the rings from where the ray met the water |
| [Slowpour, liquids on your table](https://engine.quar.pro/slowpour.html) | First pull: the glasses and bottles on the table. Then: a pull on a bottle chooses it; held on a glass, it pours into it. On the panel: Pour, Ice, Empty, Wipe, Cards, Move | A glass 13 cm tall; the layers read from the side; the stream landing in the glass pointed at |
| [Waxglow, a glowing wax lamp](https://engine.quar.pro/waxglow.html) | First pull: the lamp on the table. Then: held on the glass, it warms the wax there. On the panel: the colours, Heat, Lamp, Dusk, Music, Move | 40 cm tall; the wax inside the glass with depth to it from both eyes; smooth close up? |
| [Quickgleam, liquid metal over your table](https://engine.quar.pro/quickgleam.html) | First pull: the dish on the table. Then on the metal: a quick pull pokes it, held and moved away it stretches until it snaps, held still it rises in spikes. On the panel: the metals, the shapes, Slice, Music, Microphone, Move | Does the metal have depth to it from both eyes, and sit over the dish? It reflects a made-up room there: the browser gives no camera picture |
| [Brookboard, a water puzzle on your table](https://engine.quar.pro/brookboard.html) | First pull: the board on the table. Then a pull on a cell sets the piece chosen, on a piece turns it; held on a piece, it moves it. On the panel: the pieces, Turn it, Take it off, Open the tap, Levels, Move | Easy to hit the right cell from a chair? Does the water sit on the board from both eyes? |
| [Hoverlea, a flying school](https://engine.quar.pro/hoverlea.html) | First pull: the pad on the floor. Second: the motor. Then the thumbsticks fly it, as a transmitter's sticks (left: climb and turn, right: forward and sideways). On the panel: Show me, Lessons, Set up, Cut | Are the thumbsticks fine enough to hover? Can you tell which way it faces from across the room? |
| [Mogsworth, a cat in your room](https://engine.quar.pro/mogsworth.html) | First pull: he comes in, on the floor. Then the trigger held on his head or his back strokes him. On the panel: Fill his bowl, Clean his tray, Feather (it follows where the controller points), Call him, Take him out | Does he use the couch and the table your room setup knows, with his paws on them and not in them? Does he look at you? |
| [Quaylight, a canal city](https://engine.quar.pro/quaylight.html) | First pull: it stands there, as large as fits the table. Then the trigger on a boat takes its helm (left thumbstick goes, right one steers, a grip rings), on a bridge raises it. On the panel: Take the helm, High water, the hour, Take an errand | Are the houses upside down in the water in the right place in both eyes? How smooth is it? |
| [Highglass, a city of glass towers](https://engine.quar.pro/highglass.html) | First pull: it stands there, as large as fits the table. Then the trigger on a flying car takes it (left thumbstick climbs and sinks, right one flies it as you see it), on a tower opens it. On the panel: Fly a taxi, Rain, Fog, the hour, Start a shift, Leave the car | Towers up to 65 cm tall; the rooms behind the windows, from both eyes; the wet streets' mirror, right for each eye?; whether the car goes the way the stick says from any side; what the glass mirrors (a Quest hands over no picture: a guess); the frame rate at night in the rain |
| [Moara Roșie, the Red Mill](https://engine.quar.pro/moara-rosie.html) | First pull: it stands there at 1:40. Then the trigger on a wall or a machine opens its card. On the panel: the two sliders, Look inside, Its story, Move | Can the cards be read on the panel? Bend down to the open front: how smooth is it? |
| [Speleorex AR](https://engine.quar.pro/speleorex.html) | First pull: the ring lies there and the centipede walks in it. Then the trigger on a small ring asks about that part, on the animal it starts. On the panel: the parts, True size, Who eats whom, Lights down, Previous, Next animal, Move | Does Lights down darken your room at all? Bend down to it: how smooth is it? |

## 4. What should not work yet: confirm what happens

These need the camera's picture, which the Quest Browser is reported to
refuse to pages in AR (one developer's report, on Horizon OS v85). Each
should say so on its page rather than fail silently. Say what each one does:

- [QR anchor](https://engine.quar.pro/qr-tracking-demo.html),
  [image target](https://engine.quar.pro/image-target-demo.html),
  [distance check](https://engine.quar.pro/distance-check.html),
  [a picture that comes alive](https://engine.quar.pro/painting-demo.html) and
  [hands](https://engine.quar.pro/hands-demo.html).
  Refused the camera by the browser's AR, these fall back to QUAR's own
  engine. Does anything start? Does the browser ask about the headset's
  cameras? Is there a picture at all?
- Photos and video in any demo: are the photo and record buttons missing,
  and does "More" say why?
- [Faces](https://engine.quar.pro/face-demo.html) needs a front camera,
  which a headset has not got.
- [Lacelight](https://engine.quar.pro/lacelight.html), the shoes to try on,
  asks for QUAR's own engine and the camera's picture. Does it start, or say
  why not?

## 5. What the headset gives a page (for phase 15)

- **The cameras on the flat page.** Open
  [Camera and gyroscope](https://engine.quar.pro/advanced-demo.html)
  without entering AR. Does the browser ask for the camera, or for the
  "headset cameras"? Is there a picture, and is it the room as you see it
  (the passthrough)? Does it lag behind your head? Do the gyroscope
  readings move? Some report a picture there on some headsets. If it is
  real, it could feed the QR anchor, the image target and the hands.
- **The room as the headset knows it.** In hit testing (step 1), which of
  the real surfaces were outlined? Were the sofa or a cupboard outlined
  too, or only floor, table and walls?

## 6. With the panel inside the view

- Is the panel easy to read at arm's length? Too large, too small, too low?
- Turn away from it: does it come round after you, smoothly, without
  getting in the way? **Pin here**: does it stay where it is in the room
  while you walk round it? **Follow me**, **Fold** and **Open**?
- Can its buttons, toggles and sliders be pressed with the ray and the
  trigger? A press begun on a button and let go off it should do nothing.
  Drag the lungs' story slider with the trigger held.
- With hands instead of controllers (step 2): does a pinch press it?
- Are the hint and the coaching shown on it, and does it change as the page
  does (the readings, a button that comes and goes)?
- Point at the floor, then at the panel's Place button and press it: the
  thing should go down where the ring stayed, not where the ray points.
- In each demo of step 3, do the panel's controls do what the page's own
  do? For example: the lungs' and heart's story and views, the railway's
  Stop and Go, the room planner's catalogue and turns, Glasswell's moves
  and turns.
- Does the panel ever hide what you are placing, or sit inside a wall?

## 7. Comfort and speed

- Is the passthrough smooth? Does what is drawn keep up with your head, or
  swim against the room as you turn?
- Which demos stutter? Is it worse up close, where a model fills the view?
- After ten minutes: how warm is the headset, and how much battery went?

## 8. New in round 2 (2026-12-19)

- **The hints speak to a headset.** In each demo, read the hint on the
  panel: it should ask you to point a controller, or to look somewhere,
  and never mention a phone, a camera, a tap, a swipe or fingers. Nor
  should it ever ask you to slow down.
- **Drag with the trigger.** Put the armchair (or the plant) down, then
  point at it, hold the trigger, move the controller to point at another
  place on the floor, and let go. Does it slide there, its foot where your
  ray was, without jumping as you start? Does it stay put afterwards? Try
  it with a table between: does it step up onto the table?
- **Standing right next to something.** Stand beside the armchair made
  large, and press the panel: does the press reach the panel, or does the
  armchair take it? (A ray that meets the armchair before the panel is the
  armchair's.)
- **Choose in the room planner.** Put two pieces down, then pull the
  trigger on the first one: is it chosen (its row on the panel), with
  nothing new put down?
- **The ship's waves.** Point at a spot of the water and pull the trigger:
  does a ring of waves start there?

## 9. New in round 3: the Quest's own room (2026-12-19)

Done in the Quest's room setup first (Settings, Physical space, Space
setup), with the table, the couch or a cupboard marked, unless the first
step below says otherwise.

- **What the Quest knows.** In
  [hit testing](https://engine.quar.pro/hit-testing.html), are the walls,
  the floor and the table named where they are, and is each piece of
  furniture outlined as a box with its name over it? Do the boxes sit on
  the real things? What does "Room" on the panel say (so many surfaces,
  so many things, a mesh)? Under **More**, which things are listed?
- **Real things hide yours.** Place the
  [AR cube](https://engine.quar.pro/ar-demo.html) or the
  [armchair](https://engine.quar.pro/model-demo.html), then walk so that a
  real table, couch or wall stands between you and it. Is it hidden behind
  the real thing, cleanly at the edge? Does what stands on the table, or
  against the wall, ever get cut where it touches? Is anything hidden that
  should not be (by an invisible wall, or by a box larger than the thing)?
- **No room set up.** If you can, try once with the room setup cleared
  (or in a room never set up). After a few seconds, does the panel say
  this headset has no room set up, and offer **Set up the room**? Does
  pressing it open the Quest's own room setup, and does the page come
  back afterwards, now knowing the room?
- **Kept for next time.** Hang the
  [hoop](https://engine.quar.pro/hoop-demo.html), park the
  [car](https://engine.quar.pro/car-demo.html) in a colour of your choice
  with its lights on, and stick two
  [notes](https://engine.quar.pro/sticky-notes.html). Leave each AR view,
  take the headset off, then come back to each page and start again. Does
  each come back where you left it, the car in its colour with its lights
  on? How long until it shows? Press **Move** (or take a note down), leave
  and come back: is it gone for good? Does the Quest ask before a page
  keeps anchors?
- **Balls off real furniture.** In the hoop, throw at the edge of a real
  table, or across a couch: does the ball bounce off it, and does **More**
  name it under "Bounced off"?

## 10. New: VR on Apple Vision Pro (2026-12-21)

Nothing here has been tried on a Vision Pro: there is none to hand, and
every figure comes from an emulated headset (IWER, with a look-and-pinch
added by the tests, since IWER has none). Safari on visionOS offers VR
(`immersive-vr`) and no AR, so every demo on the session there now starts
in VR, in the made-up room of the desktop preview drawn all round at its
real size. Things are aimed by looking and placed by a pinch.

- **Does it offer VR?** Open
  [hit testing](https://engine.quar.pro/hit-testing.html) in Safari. Does
  the start button say **Start in VR**, and "More" say "A made-up room, in
  VR"? Does a tap on it go straight into the room, without a question
  first, or does Safari ask?
- **The room.** Since 2027-01-01 it is a furnished flat in late
  afternoon light: a window over hills to the left, a sofa, a low table, a
  floor that shines. Does it come, or the plain painted one (More says the
  same of both)? Does it look solid and in scale in both eyes, or does
  something swim, flicker or look flat? Do the frames come evenly? Is the
  room all round you, the floor about where your
  feet are (1.5 m below your eyes; it may be off by how tall you are), the
  table ahead and a little to the left, the walls at their distances? Is
  it steady and sharp when you turn your head? Is it comfortable?
- **Look and pinch.** Look at the floor: does the ring follow where you
  look? Pinch: is a marker placed there? Look at the table: does it say
  "75 cm up"? Is there any ray drawn from your hand (there should be
  none)?
- **The panel.** Is the panel with the page's buttons readable ahead and
  a little below? Look at **Clear** and pinch: does it clear?
- **Moving things.** In the
  [armchair](https://engine.quar.pro/model-demo.html), place it with a
  pinch, then look at it, pinch, and turn your head (or move your hand):
  does it slide along the floor to where you look? **Larger** on the
  panel?
- **The games.** In [Skidway](https://engine.quar.pro/kart-demo.html),
  hold a pinch: does your kart drive towards where you look, and a quick
  pinch use a pick-up? In [Gyrolane](https://engine.quar.pro/gyrolane.html),
  the same, and does a quick pinch jump? In
  [TestoRace](https://engine.quar.pro/testorace.html), the same, and does a
  quick pinch turn a stunt? In [Icewell](https://engine.quar.pro/icewell.html),
  do pinches cut the ice, let the jig down and strike, and does holding a
  pinch reel?
- **What should not work.** The QR anchor and the picture need the
  camera's picture, which VR does not give: do they run on QUAR's engine
  with the headset's camera, or not start at all? Faces and
  hands: what happens?
- **Leaving.** Leave the VR view (the Digital Crown): is the start screen
  back, and does **Start in VR** work again?

