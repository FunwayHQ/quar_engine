---
title: A slipper over your shoe
summary: Shoes to try on: the shoes on a person's feet found in the back camera's picture, and a model of your own drawn over them, hidden where the trousers fall over it, with a ring of light at every step.
page: shoes.html
download: shoes
preview: no
---

Point the phone down at your own feet and they are in red slippers, each with a pompom on it. Walk, and where a foot comes down a ring of light runs out over the floor.

QUAR's shoes module finds the shoes a person is wearing and says where they are in the room. What is drawn over them is yours: a model of a shoe, or anything else that goes on a foot.

## Get the files

The page is in a zip of its own, since what finds the shoes is 22 MB:

<!-- starter: shoes -->

Serve the folder, and open `http://localhost:8000/shoes.html`. It is a page for a phone: a laptop's camera seldom sees feet.

## What finds the shoes

Google's Objectron, a model that learnt from films of shoes. It is one of MediaPipe's first web packages (Apache 2.0). QUAR loads it from beside the page and runs it in a worker, on the graphics chip. The camera's picture goes nowhere.

It needs shoes. It finds sneakers, boots and most closed shoes, slides and flip-flops often, fluffy slippers seldom, and bare feet not at all. So this page draws a slipper over a shoe, not on a foot.

## The session

The feet are seen by the back camera, and the slippers stand on the floor of the room, so the page needs an AR session. It asks for QUAR's own engine on every phone, since the module has been tried only with the pictures the engine takes:

<!-- code: shoes.html#session -->

## The shoes, on the session

`Shoes.create` takes the session whose camera to look in, the folder Objectron is in, and the script of the worker it runs in:

<!-- code: shoes.html#shoes -->

The model begins to load at once, and `shoes.onLoading` says how far it has come. From then on, whenever the session runs, one look at the picture follows another, a few in a second. A look is late by the time it is done. That does not matter: what it found is put into the room by where the camera was when it took that picture, and a shoe that stands still stays where it is between looks, however the phone moves.

## A slipper

A model for `WornShoe` stands on its sole at the origin, its middle over it, its toe along +Z and Y up. Its size may be in any unit, as long as you say what it is; here it is metres. This one is half a ball and a drum, bent to the shape of a foot, with a pompom:

<!-- code: shoes.html#slipper -->

A shoe from a modelling program does as well: load it with Three.js's glTF loader, as the tutorial on [a model of your own](model.html) does, turn it so that it stands like this, and give its size. For a shoe that is not the same on both sides, mirror one of the two with `scale.x = -1`, on a group inside the worn shoe.

## On the feet

`WornShoe` follows one foot. Put its `object` in the scene, and your model in its `object`:

<!-- code: shoes.html#worn -->

It does three things. It moves with the shoe that was found, gliding from look to look. It stretches the model over that shoe, a little larger, so that the real one does not show round its edge (`cover`, 1.08 unless you say otherwise). And it takes away what the trousers hide.

That last part works on the picture. The module looks at the colours above the ankle, tells the leg from the shoe and the floor, and `WornShoe` takes the model out of the page's canvas wherever the leg is seen, so that the camera's picture shows there. It needs a canvas that is transparent over the picture, as the session makes it. Where the trousers have nearly the shoe's own colour, an average leg is taken instead.

A tall boot goes round the leg, not under the trousers. For that, set `worn.left.legWay = 'inside'`, and tell it where the leg comes out of the model with the `opening` option. [Lacelight](../lacelight.html), QUAR's shoe demo, has a button for the one or the other.

## A step

`shoes.onStep` is called when a foot is put down after it moved, with the side, where the sole came down, and how fast it went before:

<!-- code: shoes.html#steps -->

## What to tell the person

`shoes.waitingFor` says what is missing: `'model'` while it loads, `'floor'` until the session has found the floor, `'shoes'` while none is in the picture, and then null. Without the floor nobody knows how far off the feet are, so the first thing to ask for is a slow move from side to side:

<!-- code: shoes.html#words -->

## How large they are

`shoes.details.length` is how long the shoes are, measured by the floor they stand on, or null until enough looks agree. It is in the session's units, which are metres once `session.units` says `'metres'`. It is an estimate from one camera, a few per cent out either way, and it is the shoe's length from outside. Do not turn it into a shoe size on a page that sells shoes.

## Try it

Put on closed shoes, open the page on a phone, and point it down at your feet from the height you would hold it anyway. Move it slowly from side to side until the slippers come. Then walk.

What has been tried: the demo on the same module, Lacelight, has been tried on an iPhone several times, in slippers under jeans. This finished page has not been tried on a phone yet. It has been run over a recording made with one.

<!-- page: shoes.html -->

Next: the same pages as tutorials 1 and 2, as an A-Frame scene.
