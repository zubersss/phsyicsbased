# Verdigris

A physics sandbox that runs in the browser. You are a magus in a green robe, and the six tools you carry control wind, storm, time, space, gravity and water. The land around you is full of people with jobs and animals with appetites, and all of it can be blown over, burned, frozen, cut, flooded, dropped or taken back.

## Play

```
npm start          # then open http://localhost:5173
```

There is no build step and nothing to install. It needs a browser with WebGL 2. Phones get touch controls.

| | Keyboard and mouse | Touch |
|---|---|---|
| Move | `W` `A` `S` `D`, `Shift` to run | Drag on the left |
| Look | Mouse | Drag on the right |
| Jump, glide | `Space`, hold in the air to glide on the robe | Jump |
| Fly, land | `T`, then `Space` to climb, `B` to sink, `Shift` for speed | Fly, then Rise |
| Choose a tool | `1` to `6`, or `Q` and `R` | Tap one of the six on the left |
| Use it | Left click, right click, `F`, `G` | Tap the world where you want it, or use the buttons on the right |
| Reach further | Hold the button | Hold the button: the longer, the wider, up to 300 metres. Soft light on the ground shows how far |
| Talk | `E` | Tap the prompt |
| Map, powers, hide interface, pause | `M`, `J`, `H`, `Esc` | Menu button |

Each tool has its own controls on a touch screen. Wind is flicked the way it should blow. Tap to cut through that spot, swipe the big button to tilt the line, or hold it and draw the line with another finger; the longer you hold, the deeper it goes. Time is an hourglass on a rail, back to the left and ahead to the right. Gravity is a lever from floating to a thousand times the weight. Storm fills up as a bolt charges, and Water shows how much is in the gourd.

The game takes the whole screen on the first touch, click or key, and takes it back after you leave it. Settings can turn that off. Tap a place on the map to travel there.

## Speed

Phones run at a steady 30 frames a second, and Settings has 60 and no limit as well. When frames come late the game lowers resolution first, then quality, and it climbs back when there is time to spare.

**Settings, Speed test** plays seven scenes, four calm places and three heavy powers, in about 45 seconds. It shows the frame rate of each, what every part of the picture costs the graphics chip and what every system costs the processor, looks for the sharpest picture that holds your frame rate (it gives up pixels only where that really makes the game faster), and puts the valley back as it was. *Copy results* gives you the whole table as text.

## The tools

| Tool | On the back or belt | What it does |
|---|---|---|
| **Wind** | A folding war fan | Gusts that charge up until they flatten a forest, a tornado up to 300 metres across, an updraft to ride, a gale that turns round you |
| **Storm** | A forked rod | Lightning, a charged superbolt with fifteen times the damage, clouds seeded until they rain, a storm of bolts all round, a calmed sky |
| **Time** | An hourglass | A stretch of land up to 300 metres wide where nothing moves, rewind without a limit, the sun turned by hand, time up to 300 times faster |
| **Space** | A crescent blade | A cut through anything, the ground included; a pocket that folds up a piece of the valley, snow and all, and shows where it will stand; a bend that draws a far place towards you as far as you hold it, and a stretch that draws a road out without end; hold the cut for a thousand cuts at once |
| **Gravity** | A lodestar in brass rings | Lift and throw almost anything, people and houses too; a short and very hungry black hole; a field with its own weight that makes all that is loose float, felled trees and cut hills included, and that you can carry about; a meteor |
| **Water** | A gourd | A water dragon that you lead round you with the thumb before you let it strike, and that drinks rivers and ponds dry to grow; geysers; a maelstrom; arms of water that seize what comes near |

**A cut is only a cut.** It goes through whatever its line crosses, a house, a boulder, a traveller, the side of a hill, and breaks nothing. Cut level, the upper part stays until something pushes it. Cut on a slant, it slides off. Straight down, the blade opens the ground.

**A house stands as long as something holds it.** Every post, plank, pane and row of shingles is a part of its own. A blow takes out what it reaches. The rest looks for a way down to the ground through its neighbours: what finds one stands, what hangs too far out swings from its last nail, slides off the roof or drops, and takes with it whatever leaned on it.

**Weight shows.** Without it, stones and leaves rise and the grass stands up. With more of it, grass lies flat and boughs sag, and past fifty times the normal weight trees give way.

**Trees hold on.** They bend first, then break or come out with their roots, each kind in its own way: aspen, cypress and dead wood snap at the foot, others bring the root plate up with them, and an old oak takes real force. Hold the gravity grab to work one loose.

They combine. A tornado through fire becomes a firenado, over water a waterspout, inside a storm a supercell. Wind carries flames and turns the mill. Rain and floods put fires out. A trench cut from the river bank fills up. Water can be frozen, walked round and taken back. Strike a tornado and it carries the lightning; strike a lifted globe of water and the bolt is bottled in it; strike sand and it turns to glass. An upright cut parts a lake, a level one takes the top off a tornado. A black hole bursts into whatever it was fed. In stopped time gusts, bolts and blows wait, then all land at once. Water on fire goes up as steam that carries you, and on ashes it brings the green back. A word beside the reticle says when two powers can meet. Every tool also works on the clouds.

## The land

Four countries, 3.1 kilometres from edge to edge, with the valley of Hollowford in the middle:

- **Amberwood**: autumn forest, giant trees along a clear brook, and the village of Hollowford
- **Emberstone**: a red canyon running out to a gold savanna and sea cliffs
- **Mossmere**: a drowned cypress forest with a boardwalk, and a waterfall in the jungle behind it
- **Moonveil**: snow peaks, a frozen tarn, and hot springs under a wall of basalt

Trails lead out of the valley to twelve places worth finding, among them a lighthouse on an island, a ring of standing stones, red arches, a snow gate, a field of basalt pillars and a village on reeds. Seven plank bridges carry them over the rivers. Most of these places have someone living there, and herds and packs turn up along the way. The map in the menu zooms, and a tap takes you there.

Twenty-three villagers keep hours: baking, smithing, farming, felling, repairing, fishing, herding, painting, lighting lamps. The carpenter rebuilds what you knock down. Twenty kinds of animal eat, sleep, drink and flee. Nothing scripts a hunt: hunger, daylight, distance and fear decide it. Wolves take deer, lions take antelope, herons wait for frogs, and raccoons empty the bins at night.

## How it works

- `src/physics`: [Rapier](https://rapier.rs) solves contacts. On top of it sit one set of force fields (jet, vortex, well, lift, time and so on) shared by rigid bodies, trees, grass, cloth, water, particles, people and animals. The same formulas exist in JavaScript and in GLSL, so what you see bend is what gets pushed.
- `src/render`: a custom deferred WebGL 2 renderer on [three.js](https://threejs.org), physically based: GGX materials, light from the real sky, global illumination baked in Blender plus traced bounce light, cascaded soft shadows, volumetric fog and clouds, filmic exposure, and temporal upscaling so that a phone can carry it. The oil-paint filter of the first version is still in the settings.
- `src/world`: terrain, weather, plants, the village, and everything that breaks. `earth.js` lets the ground be dug and slide, `flood.js` runs shallow water over it.
- The whole land is held as one height field, and trees beyond a few hundred metres are drawn as pictures of themselves (`far.js`). The costly parts, digging, water, snow, fire, grass and collision, live on a stage of 800 metres that travels with you (`stage.js`). What you change stays changed when you leave and come back.
- Cutting is made to cost next to nothing. `blade.js` does its work in slices, so much a picture; `src/physics/light.js` lets most of what falls fall without the solver; what has come to rest costs nothing until what it lies on leaves; and `src/render/heap.js` draws all the pieces of a kind at once.
- `blade.js` cuts meshes and their solids along a plane, `peaks.js` takes whole hills down and moves so much stone, `woods.js` decides how each kind of tree gives way, `heft.js` lets weight show, and `src/player/weave.js` is where the powers meet.
- `veil.js` knows what the hills hide, so that it is never drawn.
- `src/life`: the food web, the villagers' days, and their animation rigs.
- `src/player`: the magus, the robe (a cloth simulation) and the tools.
- `src/audio.js`: every sound is synthesised.
- `assets`: the land, made by `tools/land` (relief, erosion, rivers, trails, forests), and the models and textures, made by the scripts in `tools/blender`, which sculpt, unwrap and bake in [Blender](https://www.blender.org) running as a Python module (`pip install bpy`).

**About the ray tracing.** Browsers cannot use a graphics card's ray tracing hardware, so the rays here are marched in shaders: bounce light and reflections against the depth buffer, long reflections against the terrain, and clouds and light shafts through volumes. What is off screen is approximated from the terrain and sky. High and Ultra march more finely, draw with more pixels and paint fuller grass, clouds and leaves; Ultra is built to hold 30 frames a second on a flagship phone. Auto lowers resolution first, then quality, to stay smooth.

## Test

```
npm i --no-save koffi jsdom @napi-rs/canvas
npm test
```

This runs the real game in Node on the system's software graphics driver, with no browser (`tools/native`; Linux with Mesa), uses every action of every tool, checks that a rewind puts a thrown crate and a drowned village back where they were, and fast-forwards village life. A second run travels the wide land at the same time: marks left behind, the twelve places, bridges, animals and the map. Three more try the powers on each other; cuts, weight and hundreds of slices in a row; and pillars of rock cut down, cut again and wound back. `npm test -- valley`, `wide`, `meet`, `heft` or `peaks` runs one of them. All also count the textures every shader asks for: phones allow sixteen in one shader and refuse to draw with more, while most computers allow twice that and never complain.

## Credits

[three.js](https://threejs.org) r180 (MIT) and [Rapier](https://rapier.rs) 0.20 with SIMD (Apache-2.0) are vendored in `vendor/`.

Bark, rock, soil, leaf litter, masonry, roof slates, fir twigs and fern fronds are made from photo scans by [Poly Haven](https://polyhaven.com) (CC0), prepared by `tools/blender/scan.py` and `tools/blender/twigs.py`.
