# Benchmarks

Scripts used to measure and to break the space cut. Each one drives the real game in Chromium through Playwright, with a software renderer, so compare only numbers from the same machine.

    node tools/bench/hud.cjs tools/bench/half.cjs phone 480 224

After the script come the quality setting (`low`, `phone`, `ultra` and so on) and the size of the page. `ROOT=/path/to/an/older/checkout` runs the same script on another version, which is how a before and after is made. Run one speed measurement at a time. Times are also given in units of a fixed sum done in between, which evens out a busy machine.

| Script | What it does |
| --- | --- |
| `half.cjs` | Half the map cut down: 80 strokes round the valley (`CUTS`, `GAP`), then stand still. The main number. |
| `big.cjs` | Fast cutting in one wood, or in the jungle with `J=1`, with the costs by part. |
| `shr.cjs` | The thousand cuts, in a wood and over a house. |
| `halft.cjs` | As `half.cjs`, then what each part costs for the half minute after. |
| `halfx.cjs` | As `half.cjs`, then switches things off group by group to find what the solver spends its time on. |
| `ops.cjs`, `prof.cjs`, `profr.cjs` | Cost of each operation, and profiles of the step and of the drawing. |
| `pic.cjs`, `gpu.cjs` | Triangles and draw calls by surface, and graphics time by surface. |
| `stg.cjs` | What it costs when the detailed stage moves on after cutting. |
| `chaos.cjs`, `crash.cjs` | Cuts, blasts, black holes, rewinds and travel at random, until something breaks or time is up. |
| `rew.cjs` | Does winding time back make everything whole, and do the powers move what lies still? |
| `hang.cjs` | Does any piece of a cut tree hang in the air? What it lists should be afloat, still moving, or no more than leaning. |
| `look.cjs`, `riv.cjs` | Pictures of a cut wood, hill or village (`PLACE=wood`, `hill`, `town`), and of a river let into a trench. They land in `shots`. |
