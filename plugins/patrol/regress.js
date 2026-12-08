// Patrol regression suite: run by tests/regress.js (never in production).
// The beats resolve to tiles, a unit spawns flagged and in the patrol state, walks onto a neighbouring beat tile,
// a shakedown lands its consequence, and a WARDEN alarm reaches the players on its tile.
import { world, setLivePlayer, removeLivePlayer, removeEnemyInstance } from '../../server/engine/world.js';
import { WARDEN_SITES } from '../../client/shared/warden-sites.js';
import { wardenScan, wardenTrackWindow, wardenAim } from '../../client/shared/warden.js';
import { _test } from './index.js';

export default async function regress({ check }) {
  _test.beats(0);
  const B = _test.beats();
  check('beats are read off the precinct', B.length >= 1, String(B.length));
  const foot = B.find((b) => b.id === 'slum_foot') || B[0];
  if (!foot) return;
  check('a beat has tiles', foot.tiles.length > 0, String(foot.tiles.length));

  // a unit, made from the template, flagged and on patrol
  const tpl = await _test.template('enemy_wanted_patrol_officer');
  check('the officer template is there', !!tpl);
  if (!tpl) return;
  const key = foot.tiles.find((k) => { const [x, y] = k.split(',').map(Number); return _test.nextTile(foot, x, y, null); });
  check('a beat tile with a neighbour on the beat', !!key);
  if (!key) return;
  const e = _test.spawnUnit(tpl, foot, key);
  try {
    check('the unit is passive with no graph', e.behavior === 'passive' && !e.behaviour_graph?._start);
    check('the unit is a badge', !!e.flags.police && e.flags.patrol === foot.id);
    check('the unit is on patrol in the street', e._street?.state === 'patrol');
    const z0 = e.zoneId;
    for (let i = 0; i < 80 && e.zoneId === z0; i++) { e._patrol.waitUntil = 0; _test.stepUnit(e, foot, Date.now()); }
    check('it walks onto another beat tile', e.zoneId !== z0 && foot.set.has(`${Math.round(e._street.x)},${Math.round(e._street.y)}`));

    // a shakedown: a stand-in NPC, roughed up
    const npc = { id: 'npc_patrol_test', name: 'Test Local', hp: 20, hp_max: 20, zone_id: e.zoneId, flags: {} };
    world.npcs.set(npc.id, npc);
    const { startShakedown } = await import('./index.js');
    const sd = startShakedown(e, npc, 'rough');
    check('a shakedown holds the officer', e._patrol.waitUntil >= sd.ends);
    _test.finish(sd);
    check('a rough-up takes hp', npc.hp < 20 && npc.hp >= 1, String(npc.hp));
    check('the shakedown is over', !_test.shakedowns.has(e.zoneId));
    world.npcs.delete(npc.id);
  } finally {
    removeEnemyInstance(e.instanceId); _test.units.delete(e.instanceId);
  }

  // WARDENs: the sites, the scan and the alarm
  check('WARDEN sites are listed', WARDEN_SITES.length > 0 && WARDEN_SITES.every((s) => world.zones.has(s.zone)));
  const s = WARDEN_SITES[0], a = wardenScan(s.id, wardenAim(s), 123.4), b = wardenScan(s.id, wardenAim(s), 123.4);
  check('the scan is a pure function of the clock', a.pan === b.pan && a.zoom === b.zoom && a.lit === b.lit);
  check('the scan stays inside its arc', Math.abs(a.pan - wardenAim(s)) <= 1);
  const w1 = wardenTrackWindow(s.id, 'p1', 1000), w2 = wardenTrackWindow(s.id, 'p1', 1001);
  check('tracking is one answer inside a window', JSON.stringify(w1) === JSON.stringify(w2));
  const PID = 'p_patrol_test';
  const p = { id: PID, handle: 'Walker', current_zone: s.zone, _footPos: { x: s.x, y: s.y } };
  setLivePlayer(PID, p);
  try {
    let threw = null;
    try { _test.alarm(s, p, Date.now()); } catch (err) { threw = err.message; }
    check('an alarm goes out without throwing', !threw, threw);
  } finally { removeLivePlayer(PID); }
}
