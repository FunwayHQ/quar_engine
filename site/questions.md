### Does it need an app?

No. A page made with QUAR runs in the phone's own browser: Safari on an iPhone, Chrome on Android. Like any page that uses the camera and the motion sensors, it has to be served over HTTPS, and it starts from a tap.

### Does it work on an iPhone?

Yes. A WebAR page made with QUAR runs in Safari on an iPhone, where QUAR's own engine does the tracking. As of December 2026, some fifteen of the demos have been tried on one iPhone, from hit testing, walls and the QR anchor to a room planner, a flying school and catching fireflies by hand, and the engine is measured on eight recordings made with it.

### And on Android?

On an Android phone whose browser has AR of its own (Chrome or Samsung Internet, with Google's ARCore), the pages that place things run on that, in real metres; elsewhere they run on QUAR's engine. The same page does both. As of December 2026, the toy rocket, walls, hit testing, photos and video have been tried on one Android phone, a Samsung Galaxy A51 in Chrome. QUAR's engine, asked for in the address there, tracked only 5 frames a second, too few to keep what was placed from drifting.

### Does it need markers?

No. The engine follows the camera from its picture, helped by the gyroscope, and finds floors, table tops and walls as the phone moves. It can also stand things on QR codes, and on pictures it has been given, such as a poster or a label round a bottle.

### Can it put things at places on a map?

Yes, with an optional module, new in December 2026: things given a latitude and longitude stand on the ground the engine has found, the phone's GPS and compass lined up with the room it follows, and stay put as the person walks round them. Where they stand is as right as the GPS, a few metres. A page that does not use the module never asks for the phone's location. [Things at places on a map](tutorials/places.html) builds a page with it; nothing of it has been tried on a phone or out of doors yet.

### How large is it?

The engine is about {{size: engine}} of WebAssembly, gzipped as the site sends it. A page that places things also loads the AR session of QUAR's SDK (about {{size: session}}) and Three.js (about {{size: three}}). There is no server to call: everything runs on the phone.

### Is the camera picture sent anywhere?

No. QUAR works on the picture on the phone itself and sends nothing anywhere.

### What does it cost?

Nothing. QUAR is open source under the MIT licence: no account, no key, no fee per view.

### Which 3D libraries does it work with?

Three.js, and A-Frame 1.8 through components of its own; both have been tried on an iPhone and an Android phone. React Three Fiber too, through a layer of its own, new: its two demos, sticky notes and a room planner, work on an iPhone, and Android phones are not yet tried. Babylon.js and PlayCanvas are not supported yet. The engine can also be driven by any page directly: it takes camera frames and gives back the camera's pose.

### Is QUAR an alternative to 8th Wall?

For pages that place things in a room or on a picture, it can be. QUAR is open source throughout, its world tracking included. 8th Wall's hosted platform closed in February 2026, and its world tracking is now distributed as a closed binary. 8th Wall has a much longer record. QUAR's face effects are new, and have been seen working on two phones; its sky effects, which find the sky with 8th Wall's own model, are newer, and have been seen on a phone once, at dusk; its hand effects, which 8th Wall does not include, have been tried on a phone several times: a watch first sat off the wrist, then on it, though often not squarely; on the latest try it sat better and stayed when the phone came close, but its strap was at times cut short, which has been put right since and not yet tried on a phone. [QUAR Engine and 8th Wall, compared](compare/8th-wall.html) sets them side by side, from each one's own pages, and [From 8th Wall to QUAR, part by part](compare/from-8th-wall.html) says what each part of a page becomes.

### Is QUAR an alternative to AR.js?

For pages that put things in the room with no marker, on a floor, a table or a wall, yes: that is what QUAR is for, and AR.js's pages do not mention it. AR.js finds printed markers, pictures and places on a map, and has a longer record; QUAR reads QR codes and finds pictures, but has no printed markers of ARToolKit's kind, and its module for places on a map is new and not yet tried on a phone. [QUAR Engine and AR.js, compared](compare/ar-js.html) sets them side by side, from each one's own pages.

### How do I start?

The [tutorials](tutorials/) go step by step from a first page to a 3D model of your own (glTF), moved, turned and sized with the fingers and lit as the room is, things on floors, walls, QR codes and pictures, things at places on a map, faces, hands, shoes and the sky, a Gaussian splat, and a React project, and their starter download has everything a page needs. QUAR is not on npm yet: the React tutorial's download carries its package as a folder. Or ask an AI assistant: QUAR's skill teaches Claude, in Claude Code or the Claude app, and Codex to build pages that keep its rules ([Build AR pages with Claude](tutorials/with-claude.html)).

### What does it not do yet?

Places on a map are new: a module stands things at a latitude and longitude, to within the few metres the GPS can say, and has not yet been tried on a phone or out of doors. Faces are new: seen working on an iPhone and an Android phone. Hands are newer still: on a phone a watch first sat off the wrist, then on it, though often not squarely; on the latest try it sat better and stayed when the phone came close to look at it, but its strap was at times cut short, which has been put right since and not yet tried on a phone. The sky has been seen on a phone once, at dusk, where bare branches came out blotchy, and on night panoramas a cloudy city sky lit orange by street lamps was hardly found. Feet are newest: the shoes a person is wearing are found and others drawn over them, tried four times on an iPhone in earlier versions; on the last try half of a boot's front was missing with the trousers tucked in, which has been put right since and not yet tried on a phone, and socks and bare feet are not found. Distances in metres, which the engine measures with the accelerometer, are right to a few percent: 2 to 7% long on replays of two iPhone recordings with a printed code of known size in view, since the engine holds its world's size with the accelerometer all the time (version 0.7.0, not yet tried live on a phone; three live checks of how it was done before came out from 7% short to 13% long); on long, brisk walks through a building it still loses its size and its place; a surface needs something on it to be found; what was mapped is not recognised from the other side of the room; and on headsets only the hoop has been seen working on a real one, a Meta Quest 3; the other demos only in an emulator. On Apple Vision Pro, whose browser has VR and no AR, the demos start in VR in a made-up room, not in your own: tried only in an emulator. [What works, and what does not yet](#status) has the details.
