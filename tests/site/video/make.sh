#!/bin/sh
# QUAR's marketing videos: each one's music, its shots, its cut put together
# and its contact sheets.
#
#   sh tests/site/video/make.sh quar       QUAR's own, wide (60 s) and upright (30 s)
#   sh tests/site/video/make.sh <demo>     a demo's own, upright (30 s), one of:
#     glasswell, skidway, icewell, feltway, kite, bees, brookboard,
#     hoverlea, mogsworth, quaylight, moara, gyrolane, highglass, testorace,
#     bangerdome, lacelight, roundkeep
#
# Needs the site served from this checkout on port 8813 first:
#   (cd tests/site && node serve.mjs ../../docs 8813)
# and ffmpeg. Everything goes to $QUAR_VIDEO_OUT (quar-video in the system's
# temporary folder unless set), never into the repository. Each step waits
# while a Playwright test run is going.
#
# The music (music/<name>.js) is synthesised in headless Chromium and
# mastered. Shots in the made-up room are taken on a faked clock, at 1080 by
# 2400; most cuts close on one or two of QUAR's other demos (portal, rocket).
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
name="${1:-}"

case "$name" in
  quar)
    node "$here/music/render.mjs"
    node "$here/shots-room.mjs"
    # The simulated cameras' shots, in real time: at 432 by 960 for the wide
    # cut's drawn phone, and at 1080 by 2400 (slowed and put back together)
    # for the upright cut's full frame.
    node "$here/shots-camera.mjs"
    node "$here/shots-camera.mjs" --hd qr sky watch
    # The landing page's live engine, frame by frame.
    node "$here/shot-engine.mjs"
    node "$here/render.mjs" wide vertical
    node "$here/sheet.mjs" wide vertical
    exit
    ;;
  glasswell)
    # Glasswell.
    room="glass-place glass-play glass-clear glass-round glass-close portal rocket"
    ;;
  skidway)
    # Skidway.
    room="kart-place kart-lights kart-drift kart-sticks kart-round portal rocket"
    ;;
  icewell)
    # Icewell. The strike's shot notes when its fish was struck
    # (shots/ice-strike.json), which the cut puts on the downbeat at 10 s.
    room="ice-cut ice-drop ice-strike ice-reel ice-landed portal rocket"
    ;;
  feltway)
    # Feltway. The putt's shot notes when its ball went into the cup
    # (shots/golf-putt.json), which the cut puts on the downbeat at 10 s.
    room="golf-place golf-putt golf-next golf-round portal rocket"
    ;;
  kite)
    # The kite. Its two shots are taken in the park's panorama (the made-up
    # room has no sky), in real time and slowed; the flight's notes when the
    # kite was launched and when it snagged (shots/kite-flight-hd.json), which
    # the cut puts on 1 s and on the downbeat at 10 s.
    camera="kite-flight kite-delta"
    room="portal rocket"
    ;;
  bees)
    # The bees. The life shot notes when its forager passed nearest the
    # camera (shots/bees-life.json) and the queen's when she was found
    # (shots/bees-queen.json), which the cut puts on 6.2 s and 10 s.
    room="bees-open bees-life bees-queen bees-drone bees-out portal rocket"
    ;;
  brookboard)
    # Brookboard. The glass is at its mark 6 s into the play shot (10 s of
    # the cut), and the gate opens 2 s into its own (14 s).
    room="brook-place brook-play brook-gate brook-green portal rocket"
    ;;
  hoverlea)
    # Hoverlea. The aircraft fly by their own physics: the shots note when
    # the flip, the crash and the cut motor came, and the cut is lined up by
    # them (hoverleaIns).
    room="fly-place fly-sticks fly-flip fly-wall fly-cut portal rocket"
    ;;
  mogsworth)
    # Mogsworth. The shots note when the cup went over the edge and when he
    # caught the feather (mogsworthIns).
    room="cat-in cat-stroke cat-cup cat-feather cat-bowl cat-floor portal"
    ;;
  quaylight)
    # Quaylight. The bridge's shot notes when its leaves began to rise
    # (quayIns).
    room="quay-place quay-life quay-flood quay-bridge quay-ship quay-helm quay-night portal"
    ;;
  moara)
    # Moara Roșie.
    room="mill-place mill-slide mill-open mill-floors mill-tap mill-evening mill-real"
    ;;
  gyrolane)
    # Gyrolane. The shots note when things happen, for the cut (gyrolaneIns).
    room="gyro-place gyro-lights gyro-loop gyro-cross gyro-roll gyro-tower gyro-fall gyro-sticks gyro-round"
    ;;
  highglass)
    # Highglass. The shots note when things happen, for the cut (highglassIns).
    room="high-place high-cars high-dusk high-ring high-open high-rain high-sticks high-round"
    ;;
  testorace)
    # TestoRace. The race's shots note when things happen, for the cut
    # (testoIns). The trucks in landscapes want five panoramas first:
    # shots-nature.mjs says which, and from where.
    nature="nat-quar nat-dill nat-granny nat-kettle nat-open"
    room="testo-place testo-lights testo-crush testo-flip testo-night testo-sticks"
    ;;
  bangerdome)
    # Bangerdome. The shots note when things happen, for the cut (bangerIns).
    room="banger-ram banger-out banger-place banger-lights banger-rocket banger-glove banger-pickles banger-crane banger-edge banger-tower banger-lava banger-sticks banger-replay"
    ;;
  lacelight)
    # Lacelight. Its shoes are drawn over photographs of feet, which want five
    # of them and two floors first: shots-feet.mjs says which, and from where.
    feet=1
    room=""
    ;;
  roundkeep)
    # Roundkeep. A real scan of a made-up room, step by step (shots-scan.mjs);
    # its training alone takes hours here, on the processor.
    scan=1
    room=""
    ;;
  *)
    echo "Which video? quar, or one of: glasswell, skidway, icewell, feltway, kite, bees, brookboard, hoverlea, mogsworth, quaylight, moara, gyrolane, highglass, testorace, bangerdome, lacelight, roundkeep" >&2
    exit 2
    ;;
esac

node "$here/music/render.mjs" --theme "$name"
# (Unquoted: a list of shots.)
if [ -n "${camera:-}" ]; then node "$here/shots-camera.mjs" --hd $camera; fi
if [ -n "${nature:-}" ]; then node "$here/shots-nature.mjs" $nature; fi
if [ -n "${feet:-}" ]; then node "$here/shots-feet.mjs"; fi
if [ -n "${scan:-}" ]; then node "$here/shots-scan.mjs" draw walk places train screen truck grow trim table stand shelf; fi
if [ -n "$room" ]; then node "$here/shots-room.mjs" $room; fi
node "$here/render.mjs" "$name"
node "$here/sheet.mjs" "$name"
