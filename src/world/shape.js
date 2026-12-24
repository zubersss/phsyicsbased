// The lie of the land: where its countries, waters, trails and places are. Plain numbers and functions, shared by
// the game and by the tool that shapes the ground ahead of time (tools/land/make.mjs).
import { clamp, lerp, smooth, noise2 } from '../core/util.js';
import { SPRINGS } from './places.js';
export { SPRINGS };

/** The whole land, a square of 3.1 km. Heights are known every 1.56 m. */
export const LAND = 3100, EDGE = LAND / 2, N = 1985, CELL = LAND / (N - 1);
/** The stage: the 800 m round the wearer in which ground can be dug, burnt and flooded and things have weight. It travels with them. */
export const WORLD = 800, HALF = WORLD / 2, TILE = 25, SPAN = 32;
/** The valley in the middle, where the village is. */
export const VALLEY = 400;

export const BIOMES = ['Amberwood', 'Emberstone', 'Mossmere', 'Moonveil'];
const CENTRES = [[10, 175], [275, 5], [-275, 0], [0, -285]];
export const VILLAGE = { x: 12, z: 168, r: 50, y: 11 };
export const LAKE = { x: -262, z: 56, r: 78, y: 4 };   // the mere: a cypress forest standing in water
export const TARN = { x: -24, z: -312, r: 34, y: 34 };
export const ELDER = { x: -158, z: -62 };        // hill with the ancient dead oak
export const OVERLOOK = { x: 262, z: -96 };      // canyon rim viewpoint
export const OBSERVATORY = { x: 74, z: -262 };
export const SEA = -4, COVE = { x: 304, z: 238 };
/** The jungle falls: P is the lip of the upper drop, u points downstream. */
export const CASCADE = { x: -352, z: -124, ux: 0.687, uz: 0.727, y: [46.4, 26.2, 8.6], s: [1.2, 17.5] };

/** How each country runs outward from the valley, as lines its ground stays close to. */
const SPINES = [
  [[[10, 175], [-20, 520], [-220, 1000], [-330, 1600]], [[-20, 520], [330, 900], [330, 1600]]],
  [[[275, 5], [640, -90], [1080, -330], [1600, -380]], [[640, -90], [1050, 60], [1600, 160]]],
  [[[-275, 0], [-640, 90], [-1100, 300], [-1600, 420]], [[-1100, 300], [-1300, 900]], [[-640, 90], [-1250, -420]]],
  [[[0, -285], [40, -640], [-120, -1100], [-160, -1600]], [[40, -640], [620, -1240]], [[-120, -1100], [-900, -1180]]],
];
const segs = SPINES.map(l => l.flatMap(p => p.slice(1).map((b, i) => [p[i][0], p[i][1], b[0], b[1]])));
const toSeg = (x, z, [a, b, c, d]) => { const ux = c - a, uz = d - b, t = clamp(((x - a) * ux + (z - b) * uz) / (ux * ux + uz * uz)); return Math.hypot(x - a - ux * t, z - b - uz * t); };
export const edgeOf = (x, z) => Math.max(Math.abs(x), Math.abs(z));

/** The bay: metres out to sea (positive) or inland (negative). In the valley the shore runs nearly straight; further off it bends round to both sides. */
const BAY = { x: 1330, z: 1240 };
export const ISLES = [[930, 780, 74], [1235, 640, 46], [1010, 1240, 96], [720, 1010, 30], [1330, 1010, 38]];
export function coast(x, z) {
  const e = edgeOf(x, z), k = smooth(390, 560, e), old = k < 1 ? x * 0.783 + z * 0.622 - 392 + 24 * noise2(x * 0.012, z * 0.012) + 8 * noise2(x * 0.05, z * 0.05) : 0; if (!k) return old;
  const dx = x - BAY.x, dz = z - BAY.z, d = Math.hypot(dx, dz), a = Math.atan2(dz, dx), m = Math.abs(Math.atan2(Math.sin(a + 2.368), Math.cos(a + 2.368))); // how far round from the side that faces the valley
  const R = lerp(1424, 790, smooth(0.02, 0.86, m)) + smooth(430, 700, e) * (150 * noise2(x * 0.0029 + 3, z * 0.0029) + 70 * noise2(x * 0.0083, z * 0.0083 + 5)) + 22 * noise2(x * 0.021, z * 0.021) + 9 * noise2(x * 0.05, z * 0.05);
  let o = R - d; for (const [ix, iz, r] of ISLES) { const q = Math.hypot(x - ix, z - iz); if (q < r + 90) o = Math.min(o, q - r + 16 * noise2(x * 0.021 + 9, z * 0.021) + 6 * noise2(x * 0.07, z * 0.07)); }
  return lerp(old, o, k);
}

const wd = [0, 0, 0, 0];
/** How much of each country a place belongs to. */
export function countries(x, z, out) {
  const e = edgeOf(x, z), k = smooth(330, 460, e), sea = coast(x, z), sh = 170 * smooth(-90, -10, sea) * (1 - k) + 420 * smooth(-420, -60, sea) * k;
  const wx = x + 34 * noise2(x * 0.011, z * 0.011) + 12 * noise2(x * 0.04 + 5, z * 0.04) + k * 95 * noise2(x * 0.0031 + 7, z * 0.0031) + k * 42 * noise2(x * 0.0087, z * 0.0087 + 3), wz = z + 34 * noise2(x * 0.011 + 40, z * 0.011 - 12) + 12 * noise2(x * 0.04, z * 0.04 + 9) + k * 95 * noise2(x * 0.0031, z * 0.0031 + 21) + k * 42 * noise2(x * 0.0087 + 6, z * 0.0087);
  let m = 1e9, s = 0; for (let i = 0; i < 4; i++) { let v = 0; if (k < 1) v = Math.hypot(wx - CENTRES[i][0], wz - CENTRES[i][1]); if (k > 0) { let q = 1e9; for (const g of segs[i]) q = Math.min(q, toSeg(wx, wz, g)); v = lerp(v, q, k); } if (i === 1) v -= sh; wd[i] = v; if (v < m) m = v; }
  const w = lerp(13, 26, k); for (let i = 0; i < 4; i++) { out[i] = Math.exp(-(wd[i] - m) / w); s += out[i]; } for (let i = 0; i < 4; i++) out[i] /= s; return out;
}

export const PATHS = {
  north: [[12, 160], [20, 134], [20, 98], [4, 60], [-14, 8], [6, -58], [-22, -128], [-52, -190], [-46, -240], [10, -262], [72, -258]],
  east: [[12, 166], [66, 156], [128, 134], [180, 104], [226, 62], [250, 10], [246, -48], [262, -92]],
  west: [[12, 170], [-44, 166], [-108, 146], [-168, 146], [-222, 146], [-250, 142]],
  elder: [[-14, 8], [-66, -10], [-112, -34], [-154, -54]],
  south: [[14, 172], [40, 212], [22, 262], [-34, 294], [-92, 262], [-88, 208], [-44, 166]],
  mere: [[-250, 142], [-318, 146], [-358, 92], [-352, 24], [-322, -20], [-296, -38], [-246, -42], [-154, -54]],
  falls: [[-296, -38], [-302, -64], [-298, -84], [-306, -98]],
  springs: [[-50, -214], [-72, -222], [-88, -238], [-84, -256], [-82, -274], [-92, -290]],
  coast: [[128, 134], [170, 158], [212, 180], [250, 206], [282, 222], [302, 235]],
};
export const RIVER = [[-20, -298, 34, 5], [22, -238, 31, 5], [62, -176, 26, 5], [112, -122, 20, 6], [172, -76, 15.5, 7], [206, -20, 13, 8], [186, 45, 11, 8], [132, 90, 9.2, 8], [75, 112, 8.2, 8], [20, 116, 7.4, 8], [-45, 100, 6.5, 8], [-110, 88, 5.4, 9], [-168, 72, 4.5, 11], [-225, 58, 4, 16]];
export const BROOK = [[-30, 268], [-40, 244], [-30, 220], [-46, 198], [-64, 180], [-70, 158], [-60, 134], [-66, 112], [-72, 97]];
export const RILL = [[-392, -168], [-372, -146], [-352, -124], [-338, -109], [-322, -92], [-307, -66], [-306, -44], [-291, -22], [-290, 2], [-276, 18]];
/** Building ground and landmarks beyond the valley. r is how far the ground is levelled. */
export const SITES = [
  { id: 'glass', name: 'Glasswater', x: -196, z: 712, r: 24 }, { id: 'light', name: 'Lantern Isle', x: 925, z: 775, r: 15 }, { id: 'stones', name: 'The Old Ring', x: 190, z: 1350, r: 20 },
  { id: 'gate', name: 'The Red Gate', x: 1010, z: -700, r: 16 }, { id: 'oasis', name: 'The Oasis', x: 1010, z: -120, r: 18 }, { id: 'arches', name: 'The Seven Arches', x: 1290, z: 330, r: 14 },
  { id: 'frost', name: 'Frostgate', x: -150, z: -1130, r: 20 }, { id: 'crown', name: 'The Crown', x: -900, z: -1130, r: 13 }, { id: 'high', name: 'Highwatch', x: 640, z: -900, r: 14 },
  { id: 'court', name: 'The Drowned Court', x: -980, z: 225, r: 17 }, { id: 'pillars', name: 'The Thousand Pillars', x: -1210, z: -650, r: 14 }, { id: 'stilts', name: 'Reedhythe', x: -790, z: 45, r: 20 },
];
