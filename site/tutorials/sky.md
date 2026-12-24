---
title: A night sky over the roofs
summary: The sky found in the back camera's picture: a starry night drawn where the sky is, and a Moon that goes behind roofs and trees.
page: sky.html
download: sky
preview: no
---

Point the phone at the sky, and it turns to a starry night: deep blue overhead, violet at the horizon, the stars twinkling. The roofs and trees stay where they are in the picture, darkened a little, and the Moon goes behind them.

QUAR's sky module finds the sky in the back camera's picture with a model made by 8th Wall and released under the MIT licence, run by Google's MediaPipe in the page, as the face and hands modules run theirs. What it finds is kept in the session's world, so the new sky stays where the real one is as the phone turns.

## Get the files

The page comes in a zip of its own, laid out as the starter is: the page, QUAR's AR session and engine, the sky module, MediaPipe, the sky model and Three.js.

<!-- starter: sky -->

Serve the folder, and open `http://localhost:8000/sky.html`. The page needs the back camera, so try it on a phone: the first tutorial says how.

## The page, the session and the sky

The page is the first tutorial's, with the sky module beside QUAR's session:

<!-- code: sky.html#imports -->

The sky is far off, so the camera sees to a kilometre:

<!-- code: sky.html#camera -->

The session is the first tutorial's, with one thing more. On an iPhone, and wherever the page runs on QUAR's engine, the sky module looks at the camera's frames as the engine tracks them. On Android's own AR the browser hands the page its camera's picture only with camera access, which only some phones grant: `cameraPicture: 'needed'` asks for it, and where it is refused the session runs on the engine instead. `pictureSize` is how large a picture the session reads there: the model looks at 256 by 144, so a small one does.

<!-- code: sky.html#session -->

`Sky.create` takes the session to look in, and where MediaPipe and the sky model are. MediaPipe is the same as for faces and hands; the sky model is 2.5 MB. `SkyMask` hands what the sky module has found to Three.js:

<!-- code: sky.html#sky -->

The model begins to load at once: `sky.onLoading` says how far it has come, in the same terms as the face session's `onLoading`. Whenever the session runs and the model is ready, the sky module looks at the camera's new frames before the scene is drawn: at every one while a look takes little time, and never for more than a third of the time.

## A new sky where the real one is

`SkyLayer` draws all over the view, before anything else. Where the sky is, it draws what `skyColour` gives; elsewhere, what `groundColour` gives, or nothing where the page has none. Each is GLSL, given a direction in the world: `d.y` is how far up it points, 1 straight up. Colours are premultiplied by their alpha and drawn as they are, without tone mapping: an alpha below 1 lets the camera's picture show through.

<!-- code: sky.html#layer -->

Between the sky and what is not sky, the two are mixed by how sure the model is, so the edge of a roof is soft. The stars stay where they are in the world as the phone turns: each belongs to a cell of directions, not of the screen.

## The Moon behind the roofs

`mask.apply` draws a material only where the sky is: where a roof or a tree stands in front of a point of the mesh in the picture, that point does not show. The Moon is an ordinary sphere, 50 metres across and half a kilometre off:

<!-- code: sky.html#moon -->

It goes where the phone points once the session knows which way is up (`session.levelled`), and again at the button:

<!-- code: sky.html#bring -->

On QUAR's engine the world's units are a guess at first (the tutorial on coaching and measuring says why). The Moon is so far off that it does not matter.

## What the person should know

`sky.share` is how much of the last picture was sky. On Android's own AR, the session learns which way up the browser's picture comes from a little turn of the phone, and the sky is not looked for until then:

<!-- code: sky.html#note -->

## What it knows of the sky

The model sorts each pixel into one of 20 kinds of thing: sky, buildings, trees, people, the ground and others. It looks at a small picture, 256 by 144, so thin things against the sky, a lamp post or a cable, are lost in it. Its answer is steadied from one look to the next, so what moves in front of the sky is followed a little late.

Where the camera has seen sky, the module remembers it all round, for as long as the session runs: what turns out of view is still known when it comes back.

The model needs WebAssembly with SIMD (Safari 16.4 or later, Chrome 91 or later). A first visit downloads about 16 MB, most of it MediaPipe's WebAssembly, or about 6.5 MB from a server that compresses what it sends.

## In A-Frame

`registerSkyAFrame(AFRAME, options)` registers `quar-sky`, which goes on a scene beside the AR session's `quar-ar`; `quar-sky-layer`, a sky of two colours, or of a panorama, where the real one is; and `quar-sky-mask`, which draws its entity only where the sky is.

## Try it

Open the page on a phone, outdoors or at a window, and point it at the sky. Turn away and back: the sky found stays where it was. Point the phone above a roof, and press "Bring the Moon here".

What has been tried: QUAR's sky demo, on the same module, was seen on a phone once, at dusk in a park, where the sky was found through bare trees and came out blotchy round their branches; this finished page has not been tried on a phone yet. The site's tests run the page in a desktop browser, its camera showing a park's panorama, and check that the sky is found where the panorama has it.

<!-- page: sky.html -->

Next: a slipper drawn over your own shoe, where the back camera sees your feet.
