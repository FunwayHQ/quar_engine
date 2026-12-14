---
type: regex
target: files
flags: m
pattern: '^(?=[\s\S]*(?:^|/)site/vendor/aframe\.min\.js$)(?=[\s\S]*(?:^|/)site/quar/pkg/quar_engine_bg\.wasm$)'
---
QUAR's files arrived with A-Frame's: get-quar.mjs --aframe wrote the engine
into site/quar and A-Frame into site/vendor during the run. A command that
was tried and refused does not count.
