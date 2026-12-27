---
title: A model of your own
summary: An armchair from a glTF file, on the floor at its real size, facing you, with its shadow. What glTF is, where models come from, and how a page loads one, stands it on its base and sizes it.
page: model.html
---

The boxes of [Floors and tables](floors-and-tables.html) were made in the page. Most of what people want to see in AR is made elsewhere: a chair from a shop, a statue, a machine, drawn in a 3D program by someone else. This page loads such a model from a file, stands it on the floor where the ring lands, facing you, at its real size, with a shadow under it.

The model is an armchair from Poly Haven, 85 cm wide and 107 cm high. Every step works the same for a model of your own.

## glTF and GLB

glTF is the Khronos Group's open format for 3D models on the web: Three.js and A-Frame read it, and most 3D programs read and write it. A glTF model is a JSON file that describes its parts, their shapes, their materials and their animations, with the shapes' numbers in a binary file beside it and the materials' pictures as JPEG or PNG files. GLB (binary glTF) packs all of that into one file, which a page fetches in one request.

Three things glTF settles, and AR needs all three:

- distances are in metres: a model made right comes out at its real size in a world in metres;
- up is +y;
- a model's front faces +z.

## Where models come from

- **Poly Haven** publishes every model under CC0, so they can be used for anything, with no credit owed. Each comes in glTF, with its pictures at several sizes, from 1024 pixels across. The armchair is their "Arm Chair 01" by Kirill Sannikov, with the pictures 1024 across, packed into a GLB here; `model.txt`, beside it in the starter, says where it came from and what was changed.
- **Blender** exports glTF: File, Export, glTF 2.0, with the format glTF Binary (.glb). In a new Blender scene a unit is a metre, as in glTF, and the side that faces Blender's front view is the model's front in glTF.
- Other libraries have models under licences of their own: read each model's terms before you host it.

On a phone a model costs time to download and memory to draw. The pictures are most of it: a picture 4096 pixels across takes about 64 MB of the graphics chip's memory once decoded, and one 1024 across about 4 MB. The armchair's file is 0.77 MB, three pictures 1024 across and 5,626 triangles.

## The loader

Three.js reads glTF with `GLTFLoader`, which is not in `three.module.min.js` itself: it comes with Three.js's examples. QUAR's site hosts it as one file, made from the same release of Three.js as `three.module.min.js`, and the starter has it as `vendor/GLTFLoader.min.js`. The import map gives it the name Three.js's own manual uses, so code from the manual works as it is:

<!-- code: model.html#importmap -->

<!-- code: model.html#import -->

The loader imports Three.js itself, by the name `three`, and the import map makes that the page's own copy. Two copies of Three.js would not do: a model made with one is not drawn right by the other.

## Loading, with progress and errors

The model starts loading as the page opens, beside the session and before the person taps Start, so that it is ready by the time a floor is found. `loadAsync` reports how far it has come as it goes, and Place stays disabled until the model is in:

<!-- code: model.html#load -->

The share comes from the length the server says the file has. A server that compresses the file says how long it is compressed, and more arrives than that: the share stops at 99% rather than run past 100.

What goes wrong is said as it is, on the start screen and in the hint: a file not found ("responded with 404"), a file that is not glTF, a model compressed in a way this page cannot read (below).

## Standing it on its base

A model's own origin can be anywhere: at its feet, at its middle, or wherever its maker left it. The armchair's is at its feet, but nothing says yours will be. So the page measures the model once it is loaded: the box round its vertices, in metres.

<!-- code: model.html#measure -->

The base is the middle of the bottom of that box. The model goes into a holder, a group whose origin is that point, moved so that its base sits there:

<!-- code: model.html#holder -->

From then on the page deals with the holder only. Put where the ring is, the model stands on the floor, not in it or above it. Held by the session, the holder is what is kept in place. Made larger or smaller, it grows about its base, which stays on the floor.

## Placing it, facing you

The ring and the hit are those of [Floors and tables](floors-and-tables.html), on level ground only. Each frame, until the model is placed, the page asks where the middle of the view lands; Place needs a place and the model:

<!-- code: model.html#frame -->

`frame.delta` is the time since the last frame drawn, in seconds: what the model's animations, if it has any, move on by (below).

Placed, the holder goes where the ring is, turned about the vertical so that the model's front faces the person holding the phone, and is held. Which way that is comes from where the camera looks and where the top of the screen points, taken together: the first alone would leave a model placed from straight above facing any way at all. Move takes it up again.

<!-- code: model.html#place -->

## Its real size

The armchair is made in metres, so at a scale of 1 it is its real size in a world in metres. On the browser's own AR, on Android, the world is in metres, and so it is in the made-up room.

On the QUAR engine it is not, until the engine has measured distances from the phone's motion. Meanwhile `phoneHeight` sizes the world by the phone held 1.4 m above the floor when the session started, once the engine has found the floor:

<!-- code: model.html#height -->

Each time the world is made larger or smaller (sized by the floor and that height, then put in metres from the phone's motion, then measured again), the session makes what it holds as much larger, so that it keeps its size against the room: right for a box on a table, which should stay where it is in the picture. A model of known size should be its real size instead, so the page makes it so. Set at once, the armchair would jump from one size to the other; it grows or shrinks into its real size over 0.8 seconds instead, about its base, eased in and out, and at once where the person has asked their phone for less motion:

<!-- code: model.html#rescale -->

Growing on a log scale (the scale is `from` raised to a power that goes from 1 to 0) makes twice as large take as long, and look as quick, as half as large. The page calls `grow()` from its `onFrame`.

The hint says what the size goes by:

<!-- code: model.html#hint -->

> Sized by the phone's height, the model is its real size as nearly as that height is right: held at 1.2 m, not 1.4, it comes out a seventh too small. Until the real floor has been mapped, a table top can be taken for it. On the QUAR engine, distances in metres come once the phone has been slid side to side for a few seconds, and are right to a few percent at best: with version 0.7.2 an iPhone read a printed code of 14.5 cm as 14.9, 15.2 and once 22.8 (three live readings; what caused the last has been mended since), and on replays close to that code lengths came out typically 5% off, once 42%.

## Its own animations

A glTF model can carry animations: a fan that turns, a dog that wags its tail. The armchair has none, and the page works the same either way. Where there are some, an `AnimationMixer` plays them, all at once and from the start, moved on in each frame by `frame.delta`:

<!-- code: model.html#animate -->

`gltf.animations` holds them as clips, each with a name. To play only one, find it with `THREE.AnimationClip.findByName(gltf.animations, name)`.

## A light and a shadow

A shadow on the real floor is much of what makes a model look as if it stands there. Three.js draws shadows only when the renderer is told to:

<!-- code: model.html#renderer -->

A light shines from above, in front of the model and to its right, and casts the model's shadow on a floor that draws nothing but shadow (`ShadowMaterial`), so that the real floor shows through everywhere else. Both are in the holder: placed, held and sized with the model.

<!-- code: model.html#shadow -->

The light does not come from the room: the page does not know where the room's lamps or windows are, and a model in a dark room is drawn as brightly as in a light one. Nor does the model reflect anything. [Looking like it's there](looking-real.html) gives the same armchair a soft room to reflect, a softer shadow, and the room's own light where the browser measures it.

## Larger models, and compressed ones

A model's shapes and pictures can be compressed, which makes large models small enough for a phone:

- shapes with Draco (`KHR_draco_mesh_compression`) or meshoptimizer (`EXT_meshopt_compression`);
- pictures in KTX2 (`KHR_texture_basisu`), which also stay compressed in the graphics chip's memory.

Each needs a decoder beside the loader: `DRACOLoader` with Google's Draco decoder, `MeshoptDecoder`, or `KTX2Loader` with the Basis Universal transcoder, all from Three.js's examples, the Draco decoder and the transcoder as WebAssembly. This page has none of them, and neither does QUAR's site, so such a model is not loaded, and the page says why ("No DRACOLoader instance provided", for one). To use one, host its decoder with your page, as the loader is hosted, and hand it to the loader before loading.

## In A-Frame

A-Frame loads glTF itself: its `gltf-model` component takes a model's address, and is in the A-Frame file the starter has, with A-Frame's own copy of Three.js. The model then stands where its own origin is. Its box and its base are for a component of your own, once A-Frame's `model-loaded` event says the model is in: the same steps as here, done to the component's object. The decoders for compressed models are named on the scene, in its `gltf-model` system (`dracoDecoderPath`, `meshoptDecoderPath`, `basisTranscoderPath`). [The same in A-Frame](aframe.html) shows how QUAR's components hold what is placed.

## Your own model

Put your GLB beside the page as `model.glb`, or change the address the page loads. A glTF with its files beside it works as well: give the address of the `.gltf` file, and its binary file and pictures are fetched from beside it. If your model comes out a hundred times too large, it was made in centimetres: make it smaller in the program it came from, or scale it in the page before it is measured.

## Try it

In the made-up room (`?tracking=preview`) the world is in metres from the start. Walk back with S, drag the view down to the floor in front of the table, and Place: the armchair stands there at its real size, beside a table 75 cm high. Walk round it with A and D, and drag the view to keep it in sight.

On a phone, point at the floor and move the phone slowly from side to side until the ring appears, and Place. On the QUAR engine the armchair is at a guessed size until the floor is found, and the hint says so; once the floor is found, it is put at its real size where it stands.

> This page has not yet been tried on a phone. The demo "Your own 3D model", which loads the same armchair, works on an iPhone; how long a model takes to load and to draw on a phone has not been measured.

<!-- page: model.html -->

Next: moving, turning and sizing it with your fingers. A pinch makes the armchair larger or smaller, with a stop at its real size.
