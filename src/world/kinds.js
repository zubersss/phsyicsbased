// The kinds of plant and stone, in the order the planted land (assets/land-things.png) numbers them.
export const KINDS = [['oak', 11], ['oak', 29], ['oak', 53], ['aspen', 5], ['aspen', 17], ['pine', 3], ['pine', 8], ['pine', 21], ['snag', 4], ['snag', 9], ['snag', 15], ['sapling', 6], ['bush', 2], ['bush', 12], ['elder', 77],
  ['titan', 31], ['titan', 44], ['cypress', 7], ['cypress', 19], ['cypress', 33], ['jungle', 13], ['jungle', 27], ['treefern', 9], ['treefern', 22], ['reeds', 20], ['reeds', 35], ['brom', 25], ['acacia', 14], ['acacia', 26], ['acacia', 38], ['wind', 16], ['wind', 24], ['cactus', 3], ['cactus', 10], ['sage', 18], ['sage', 40]];
/** Stones: ROCK + sink * 6 + shape (6 shapes). Basalt columns: COLUMN + shape (3 shapes). */
export const ROCK = 100, COLUMN = 130, SINKS = [0.28, 0.34, 0.36, 0.42, 0.5];
/** Sizes are kept as one byte, on a curve from 0.25 to 10. */
export const size = b => 0.25 * Math.exp(b / 255 * 3.68888), unsize = s => Math.max(0, Math.min(255, Math.round(Math.log(s / 0.25) / 3.68888 * 255)));
