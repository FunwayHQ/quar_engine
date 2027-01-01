# The furnished made-up room

What the demos show in VR on a headset with no AR, and on a computer ("Try it
in a made-up room"): `docs/assets/models/made_up_room-1.bin`, drawn by
`docs/assets/quar-made-up-room.js`. This folder makes that file.

Needed again only when the room itself changes. All of it works in `work/`
here (or in `$ROOM_WORK`), which is not in git. Needs the site's tests'
Playwright (`tests/site/node_modules`), ffmpeg, and `meshoptimizer`
(0.22, MIT: `npm install --no-save meshoptimizer@0.22` in this folder).

```sh
(cd tests/site && node serve.mjs ../../docs 8813) &   # the site, for its models and Three.js
node tools/made-up-room/fetch.mjs   # Poly Haven's textures, models and panorama (CC0)
node tools/made-up-room/bake.mjs    # the light, by tracing paths: minutes on all cores
node tools/made-up-room/view.mjs    # what is seen from the window
node tools/made-up-room/pack.mjs    # the room as it is drawn, gathered
node tools/made-up-room/thin.mjs    # thinned, and written into docs/assets/models/
```

Then `python3 scripts/build-site.py`. A new room gets a new number in its
file's name (`made_up_room-2.bin`, in `quar-demo.js` too), for browsers keep
the old one. What it is made of, and whose, stands beside it in
`docs/assets/models/made_up_room-1.txt`.

`room.js` is the room: its walls, its furniture, its look in Three.js. Its
floor, walls and table must stay where the SDK's are
(`sdk/src/session/preview/room.ts`): hit tests go by those.
