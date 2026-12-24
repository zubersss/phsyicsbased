# Verdigris

A physics sandbox that runs in the browser. You are a magus in a green robe, and the five tools you carry control wind, storm, time, space and gravity. The valley around you is painted in oils, full of people with jobs and animals with appetites, and all of it can be blown over, burned, frozen, cut, dropped or taken back.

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
| Choose a tool | `1` to `5`, or `Q` and `R` | Tap a tool |
| Use it | Left click, right click, `F` | The three round buttons |
| Talk | `E` | Tap the prompt |
| Field notes, hide interface, pause | `J`, `H`, `Esc` | Menu button |

## The tools

| Tool | On the back or belt | What it does |
|---|---|---|
| **Wind** | A folding war fan | Gusts and gales, a tornado that feeds on whatever it crosses, an updraft to ride |
| **Storm** | A forked rod | Lightning that arcs between metal, clouds seeded until they rain, a sky sent home |
| **Time** | An hourglass | A bubble where nothing moves, 14 seconds of rewind, the sun turned by hand |
| **Space** | A crescent blade | Two linked portals, a cut through wood, stone or cloud, a short blink |
| **Gravity** | A lodestar in brass rings | Lift and throw almost anything, a black hole, a dome without weight |

They combine. A tornado through fire becomes a firenado, over water a waterspout, inside a storm a supercell. Wind carries flames and turns the mill. Rain puts fires out. Portals pass wind, bolts, crates and villagers. Every tool also works on the clouds.

## The valley

Four countries, 800 metres across:

- **Amberwood**: autumn forest, giant trees along a clear brook, and the village of Hollowford
- **Emberstone**: a red canyon running out to a gold savanna and sea cliffs
- **Mossmere**: a drowned cypress forest with a boardwalk, and a waterfall in the jungle behind it
- **Moonveil**: snow peaks, a frozen tarn, and hot springs under a wall of basalt

Twenty-three villagers keep hours: baking, smithing, farming, felling, repairing, fishing, herding, painting, lighting lamps. The carpenter rebuilds what you knock down. Twenty kinds of animal eat, sleep, drink and flee. Nothing scripts a hunt: hunger, daylight, distance and fear decide it. Wolves take deer, lions take antelope, herons wait for frogs, and raccoons empty the bins at night.

## How it works

- `src/physics`: [Rapier](https://rapier.rs) solves contacts. On top of it sit one set of force fields (jet, vortex, well, lift, time and so on) shared by rigid bodies, trees, grass, cloth, water, particles, people and animals. The same formulas exist in JavaScript and in GLSL, so what you see bend is what gets pushed.
- `src/render`: a custom deferred WebGL 2 renderer on [three.js](https://threejs.org), with cascaded shadows, traced light, volumetric clouds and shafts, and an oil-paint pass that follows the edges of the picture.
- `src/world`: terrain, water, weather, plants, the village, and everything that breaks.
- `src/life`: the food web, the villagers' days, and their animation rigs.
- `src/player`: the magus, the robe (a cloth simulation) and the tools.
- `src/audio.js`: every sound is synthesised. There are no audio files, images or models in this repository.

**About the ray tracing.** Browsers cannot use a graphics card's ray tracing hardware, so the rays here are marched in shaders: bounce light and reflections against the depth buffer, long reflections against the terrain, and clouds and light shafts through volumes. What is off screen is approximated from the terrain and sky. High and Ultra trace more rays and need a strong graphics card. Auto lowers resolution first, then quality, to stay smooth.

## Test

```
npm i --no-save playwright && npx playwright install chromium
npm test
```

This boots the real game in a headless browser, uses every tool, checks that a rewind puts a thrown crate back where it was, and fast-forwards village life.

## Credits

[three.js](https://threejs.org) r180 (MIT) and [Rapier](https://rapier.rs) 0.19 (Apache-2.0) are vendored in `vendor/`.
