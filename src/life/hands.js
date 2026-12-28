// Those aboard: one at the tiller of every boat, and on the larger ones a lookout and a hand who goes about the deck. They stand
// where the deck is, however it leans. When there is no more ship under them they swim, and say what they think of it.
import { V3, clamp, rand, rng } from '../core/util.js';
import { Person } from './folk.js';
import { PEOPLE } from './lines.js';

const HAIRS = ['short', 'beard', 'tail', 'curls', 'old', 'bun'], HATS = ['cap', 'scarf', 'none', 'cap', 'straw'], SKIN = ['#e0a884', '#8a5a40', '#c88a68', '#b87a5a', '#6e4632', '#e8b898'], LOCKS = ['#2c2224', '#7a3c24', '#c8c4bc', '#4a3028', '#b8803a'], COAT = ['#3a5a78', '#e8dcc0', '#a8482e', '#4a6a58', '#d8c8a0', '#5a3a4a'], LEGS = ['#3a3a44', '#4a3830', '#2c4858', '#6a5a48'];
const LIKE = [['f', ['agnes', 'dora', 'fern', 'juno', 'leila', 'nell', 'yara']], ['m', ['aldo', 'corin', 'jun', 'karim', 'omar', 'otto', 'rhys', 'osric']]]; // whose voice each of them has
const DECK = { ship: { helm: [-4.78, 1.68, 0, 'steer'], look: [5.0, 0.86, 0.15, 'scan'], walk: [[-2.6, 0.36, -0.5], [-1.5, 0.36, 0.95], [2.4, 0.38, 0.9], [2.9, 0.4, -0.6], [-0.4, 0.36, -1.2]] }, smack: { helm: [-2.75, 0.2, -0.2, 'angle'] } };
const _a = V3(), _b = V3();
export class Hands {
  constructor(sh) {
    this.sh = sh; const S = sh.S, F = S.folk, r = rng(515), pick = L => L[r() * L.length | 0]; this.list = [];
    for (const s of sh.list) for (const job of s.kind === 'ship' ? ['helm', 'look', 'walk'] : ['helm']) {
      const [sex, ids] = LIKE[r() < 0.45 ? 0 : 1], coat = pick(COAT); const id = pick(ids), a = new Person(F, { id, name: 'Sailor', job: 'Sailor', home: 'ranger', look: [sex, pick(sex === 'f' ? ['bun', 'long', 'tail', 'curls'] : HAIRS), pick(HATS), pick(SKIN), pick(LOCKS), coat, pick(LEGS), pick(COAT), pick(COAT), '#33302c'], day: [], talk: [] }, PEOPLE.findIndex(p => p.id === id)); a.inside = false; a.at = null; F.crew.push(a); this.list.push({ a, s, job, k: r() * 5 | 0, wait: r() * 6, over: 0 });
    }
  }
  spot(c, o) { const D = DECK[c.s.kind], p = c.job === 'walk' ? D.walk[c.k % 5] : D[c.job]; return o.set(p[0], p[1], p[2]); }
  overboard(c, why) { const S = this.sh.S, a = c.a; c.over = S.clock.t || 1e-3; a.v.copy(c.s.b.v).multiplyScalar(0.5); a.fling(V3((rand() - 0.5) * 4, 3 + rand() * 2, (rand() - 0.5) * 4)); if (S.folk.close?.(a, 70)) a.say(a.own(why), 5); }
  tick(dt) {
    const S = this.sh.S, F = S.fields, live = S.clock.rate > 0 && dt > 0;
    for (const c of this.list) {
      const { a, s } = c, b = s.b, near = b.p.distanceToSquared(S.focus) < 9e4, up = _a.set(0, 1, 0).applyQuaternion(b.q).y, sound = !b.gone && (b.enabled || b.away) && !b.held && up > 0.45; if (c.over) {
        if (!live) { if (sound && S.clock.t < c.over) { c.over = 0; a.tumbling = false; } continue; } // wound back to when there was a ship
        const age = S.clock.t - c.over; a.gone = age > 25 && a.p.distanceToSquared(S.focus) > 14400 || age > 240; if (sound && !(s.gone) && age > 60 && a.gone) { c.over = 0; a.tumbling = false; } if (a.gone) continue; if (!a.tumbling) { a.halt(); a.pose = 'wave'; if (rand() < dt * 0.06 && S.folk.close?.(a, 60)) a.say(a.own('water'), 4); } a.bubT = Math.max(0, a.bubT - dt); a.talking = Math.max(0, a.talking - dt); a.body(Math.min(dt, 0.05)); continue;
      }
      a.gone = !near || !sound && !b.away && b.gone; if (!sound) { if (live && near) { a.gone = false; this.overboard(c, b.held ? 'gravity' : b.gone || !b.enabled ? 'space' : 'water'); } continue; } if (!near) continue;
      this.spot(c, _b); a.ts = b.ts; const h = live ? dt * b.ts : 0; a.lt += h; a.bubT = Math.max(0, a.bubT - h); a.talking = Math.max(0, a.talking - h); a.at ||= _b.clone(); _a.set(1, 0, 0).applyQuaternion(b.q); const yaw = Math.atan2(_a.x, _a.z); let turn = 0; a.speed = 0;
      if (c.job === 'walk') { const dx = _b.x - a.at.x, dz = _b.z - a.at.z, l = Math.hypot(dx, dz); if (l > 0.08) { const v = Math.min(1.1, l * 3); a.at.x += dx / l * Math.min(l, v * h); a.at.z += dz / l * Math.min(l, v * h); a.speed = v; turn = Math.atan2(-dz, dx); a.pose = 'walk'; c.wait = 5 + rand() * 9; } else { turn = c.k * 1.7; a.pose = ['raise', 'scrub', 'idle', 'talk', 'raise'][c.k % 5]; if ((c.wait -= h) < 0) c.k = (c.k + 1 + (rand() * 3 | 0)) % 5; } a.at.y = _b.y; } else { a.at.copy(_b); a.pose = DECK[s.kind][c.job][3]; }
      a.p.copy(a.at).applyQuaternion(b.q).add(b.p); const want = yaw + turn; a.yaw = a.yaw + Math.atan2(Math.sin(want - a.yaw), Math.cos(want - a.yaw)) * (c.set ? clamp(dt * 6) : 1); c.set = true; a.roll = a.pitch = 0; a.v.copy(b.v);
      if (live && F.list.length) { const w = F.windAt(a.p, _b).length(); if (w > 20 || F.accelAt(a.p, _b) < 0.35) { this.overboard(c, w > 20 ? 'wind' : 'gravity'); continue; } if (w > 11 && a.bubT <= 0 && rand() < h) a.say(a.own('wind'), 4); }
    }
  }
}
