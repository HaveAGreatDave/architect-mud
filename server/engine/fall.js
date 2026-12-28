// WHAT HITTING THE GROUND DOES TO YOU: the hurt off a landing graded by client/shared/skydive.js `landing`. One place,
// for a fall out of the sky, a jump out of a moving truck and a passenger in one that hits a wall.
//
// It takes the health and breaks the leg. Dying of it is the caller's, who knows what killed them.
import { fireDamageToPlayer } from './damage-events.js';
import { sendToPlayer } from './messaging.js';

/** `l` is { frac, grade }. Water does the harm without the leg. Returns the health it cost. */
export function takeFall(p, l, { water = false, left = Math.random() < 0.5 } = {}) {
  const max = p.hp_max || 100, n = Math.round(Math.min(1, l.frac) * max);
  if (n <= 0) return 0;
  p.hp = Math.max(0, (p.hp ?? max) - n);
  p._resDirty = true;
  if (!water && (l.grade === 'hard' || l.grade === 'broken')) {
    fireDamageToPlayer(p, { part: left ? 'left_leg' : 'right_leg', damage: n, baseDamage: n, type: 'kinetic', critical: false, forceSeverity: l.grade === 'broken' ? 3 : 2, source: 'fall' });
  }
  sendToPlayer(p.id, { type: 'player_update', hp: p.hp });
  return n;
}
