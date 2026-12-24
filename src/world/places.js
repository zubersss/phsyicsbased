// Fixed places that both the simulation and the shaders need to know about.
/** Hot springs: a warm hollow in the snow. Pools are [dx, dz, radius, level above base]. */
export const SPRINGS = { x: -126, z: -262, r: 44, y: 44, pools: [[-15, -15, 9.5, 6.6], [-1, -17, 6.5, 5.3], [-13, 1, 7, 4.4], [1, -5, 7.5, 3.4], [-6, 12, 6.5, 2.4], [9, 6, 7.5, 1.6], [3, 20, 7, 0.7], [27, -10, 8.5, 1.2]] };
/** Plank path across the mere. */
export const BOARDWALK = [[-292, 144], [-289, 129], [-303, 111], [-288, 92], [-301, 72], [-287, 52], [-299, 32], [-284, 13], [-268, -6], [-262, -24], [-254, -40]];
export const segDist = (x, z, pts, out) => { let m = 1e9; for (let i = 0; i < pts.length - 1; i++) { const [a, b] = pts[i], [c, d] = pts[i + 1], ux = c - a, uz = d - b, t = Math.max(0, Math.min(1, ((x - a) * ux + (z - b) * uz) / (ux * ux + uz * uz))), px = a + ux * t, pz = b + uz * t, q = Math.hypot(x - px, z - pz); if (q < m) { m = q; if (out) { out[0] = px; out[1] = pz; } } } return m; };
