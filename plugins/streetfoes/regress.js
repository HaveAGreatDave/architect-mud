// Streetfoes regression suite: run by tests/regress.js (never in production).
// Walkers are out of the zone roll; an enemy sees a walker inside NOTICE_M and not outside it; getting away inside the
// grace time sends it home with no target; staying close starts the fight; a kill keeps the body for its fall.
import { world, setLivePlayer, removeLivePlayer, zoneAtTile, isStreetLanding, removeEnemyInstance, fallenEnemies } from '../../server/engine/world.js';
import { zoneAggroAllowed, setCooldown } from '../../server/engine/combat.js';
import { fleeGate, cmdFlee, disengage } from '../weapon/index.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { _test, STREETFOE_TUNE as T } from './index.js';

export default async function regress({ check }) {
  // a street tile with walkable neighbours all round, so a step can't be refused by the ground
  let Z = null;
  for (const z of world.zones.values()) {
    if (z.map_id !== 'map_world' || (z.grid_z ?? 0) !== 0 || z.grid_x == null || !isStreetLanding(z.id) || z.flags?.is_building) continue;
    let ok = true;
    for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1 && ok; dx++) {
      const n = zoneAtTile('map_world', z.grid_x + dx, z.grid_y + dy, 0);
      ok = !!n && isStreetLanding(n.id) && !n.flags?.is_building && !n.flags?.building_type;
    }
    if (ok) { Z = z; break; }
  }
  check('a street tile to test on', !!Z);
  if (!Z) return;
  const PID = 'p_streetfoes_test', EID = 'ei_streetfoes_test';
  const walker = { id: PID, handle: 'Walker', current_zone: Z.id, _onFoot: true, _footPos: null };
  setLivePlayer(PID, walker);
  const e = { instanceId: EID, templateId: 'test', name: 'Test Thug', hp: 10, hp_max: 10, zoneId: Z.id, behavior: 'aggressive', flags: {}, targetId: null, lastAttack: 0 };
  world.enemies.set(EID, e); Z.enemies.add(EID);
  const m = (metres) => metres / TILE_M;
  try {
    check('a walker is out of the zone roll', zoneAggroAllowed(e, walker) === false);
    check('somebody not on foot is in it', zoneAggroAllowed(e, { id: 'x', _onFoot: false }) === true);
    const s = _test.streetOf(e);
    check('the enemy has a spot on its tile', !!s && Math.abs(s.x - Z.grid_x) <= 0.31 && Math.abs(s.y - Z.grid_y) <= 0.31, JSON.stringify(s));

    walker._footPos = { x: s.x + m(T.NOTICE_M + 3), y: s.y, t: Date.now() };
    _test.stepEnemy(e, Date.now());
    check('outside the notice range it stays put', s.state === 'idle', s.state);

    // staring: past its notice range but inside STARE_M, looking straight at it for STARE_MS, it comes over. The walker
    // is east of it, so west (270) is dead on and east (90) is away.
    const far = { x: s.x + m((T.NOTICE_M + T.STARE_M) / 2), y: s.y, t: Date.now() };
    const ts = Date.now();
    walker._footPos = { ...far, hdg: 90 };
    _test.stepEnemy(e, ts); _test.stepEnemy(e, ts + T.STARE_MS + 10);
    check('looking away out there, it stays put', s.state === 'idle', s.state);
    walker._footPos = { ...far, hdg: 270 };
    _test.stepEnemy(e, ts + 20000);
    check('a glance is not a stare', s.state === 'idle', s.state);
    _test.stepEnemy(e, ts + 20000 + T.STARE_MS + 10);
    check('stare at it and it comes over', s.state === 'spotted' && s.who === PID, s.state);
    walker._footPos = { ...far, x: s.x + m(T.STARE_M + 2), hdg: 270 };
    s.state = 'idle'; s.who = null; s.stare = null; s.cry = null;
    _test.stepEnemy(e, ts + 40000); _test.stepEnemy(e, ts + 40000 + T.STARE_MS + 10);
    check('past STARE_M a stare is nothing', s.state === 'idle', s.state);
    s.x = s.home.x; s.y = s.home.y;

    walker._footPos = { x: s.x + m(T.NOTICE_M - 1), y: s.y, t: Date.now() };
    const t0 = Date.now();
    _test.stepEnemy(e, t0);
    check('inside it, it sees you', s.state === 'spotted' && s.who === PID, s.state);
    _test.stepEnemy(e, t0 + 10);
    check('and comes at you', s.x > s.home.x, `${s.x} ${s.home.x}`);

    walker._footPos = { x: s.x + m(T.LOSE_M + 2), y: s.y, t: Date.now() };
    _test.stepEnemy(e, t0 + 1000);
    check('away inside the grace time, it gives up', s.state === 'return' && !e.targetId, s.state);

    walker._footPos = { x: s.x + m(T.NOTICE_M - 1), y: s.y, t: Date.now() };
    _test.stepEnemy(e, Date.now());
    walker._footPos = { x: s.x + m(1), y: s.y, t: Date.now() };
    _test.stepEnemy(e, Date.now());
    check('let it reach you and it fights', s.state === 'engaged' && e.targetId === PID, `${s.state} ${e.targetId}`);
    check('an engaged walker is in its pool', zoneAggroAllowed(e, walker) === true);

    // its engage line: said aloud as it engages, once a walker in the gap, and never holding back its swing
    _test.engagedAt.delete(PID); e.flags = { engage_lines: ['Come on then, $player.'] }; e.lastAttack = 0;
    check('an engage line is said aloud', _test.engageLine(e, walker) === 'Come on then, Walker.' && s.cry?.text === 'Come on then, Walker.', JSON.stringify(s.cry));
    check('not twice in the gap', _test.engageLine(e, walker) === null);
    check('the line holds nobody\'s swing', e.lastAttack === 0, String(e.lastAttack));
    e.flags = {}; if (s.cry) s.cry = null;

    // reach and facing (the swing seam): stood 1 m off facing it, a swing is plain; 6 m off it finds air; turned away it has your back
    const swing = (kind, x, hdg, ws = null) => { walker._footPos = { x: s.x + m(x), y: s.y, hdg, t: Date.now() }; const c = { kind, player: walker, enemy: e, weaponStats: ws, hitMod: 0, negate: false, lines: [] }; _test.swingCheck('pre', c); return c; };
    let c = swing('incoming', 1, 270);
    check('in reach, facing it, its swing is plain', !c.negate && c.hitMod === 0, JSON.stringify(c.hitMod));
    c = swing('incoming', 6, 270);
    check('out of reach, its swing finds air', c.negate === true);
    c = swing('incoming', 1, 90);
    check('turned away, it has your back', !c.negate && c.hitMod === T.BACK_HIT, String(c.hitMod));
    c = swing('outgoing', 6, 270);
    check('your fists out of reach find air', c.hitMod < -100);
    c = swing('outgoing', 6, 270, { weapon_skill: 'firearms' });
    check('a gun reaches', c.hitMod === 0, String(c.hitMod));
    walker._footPos = { x: s.x + m(1), y: s.y, t: Date.now() };

    const foes = _test.foesFor(walker);
    check('the walker is sent it', foes.some((f) => f.b?.id === EID && f.b.tg === 1), JSON.stringify(foes));

    // a gang: a second one seen with the first, the tougher of the two leads; the leader down, the other runs
    const E2 = 'ei_streetfoes_test2';
    const e2 = { instanceId: E2, templateId: 'test', name: 'Test Heavy', hp: 30, hp_max: 30, zoneId: Z.id, behavior: 'aggressive', flags: {}, targetId: null, lastAttack: 0 };
    world.enemies.set(E2, e2); Z.enemies.add(E2);
    const s2 = _test.streetOf(e2);
    s.gang = E2; s2.gang = E2;
    const rnd = Math.random; Math.random = () => 0;
    try { _test.leaderFell(e2); } finally { Math.random = rnd; }
    check('its leader down, the rest of a gang runs', s.state === 'rout' && !e.targetId, s.state);
    _test.stepEnemy(e, Date.now() + _test.GANG.routMs + 1);
    check('and comes back once it has run', s.state === 'return', s.state);
    world.enemies.delete(E2); Z.enemies.delete(E2);

    // the street: somebody stood on the tile when a fight starts watches it (the roll held high), and a tile reacts once
    const NID = 'npc_streetfoes_test';
    const npc = { id: NID, name: 'Test Onlooker', zone_id: Z.id, flags: {} };
    world.npcs.set(NID, npc); Z.npcs?.add(NID);
    Math.random = () => 0.99;
    try { _test.shaken.delete(Z.id); _test.bystanders(e, walker, Date.now()); } finally { Math.random = rnd; }
    check('a fight starting shakes its tile once', _test.shaken.has(Z.id));
    world.npcs.delete(NID); Z.npcs?.delete(NID); _test.shaken.delete(Z.id);

    // a leg off: a person on one leg hops at a fraction of their pace, and it's sent for the view to cut and lean over
    e.body_parts = [{ part: 'head' }, { part: 'torso' }, { part: 'left_arm' }, { part: 'right_arm' }, { part: 'left_leg' }, { part: 'right_leg' }];
    _test.loseLimb(e, 'left_leg');
    const mob = _test.mobilityOf(e);
    check('a leg off slows it', mob.speed < 0.5 && !mob.down, JSON.stringify(mob));
    check('and the view is told', _test.foesFor(walker).some((f) => f.b?.id === EID && f.b.ms?.some(([p]) => p === 'left_leg')));
    _test.loseLimb(e, 'right_leg');
    check('both legs off and it drags itself', _test.mobilityOf(e).down === true);
    delete e._missing; e._mob = null;

    e.hp = 0;
    removeEnemyInstance(EID);
    check('a kill keeps the body for its fall', fallenEnemies.has(EID) && e._beat?.c === 'die');
    check('and the walker is still sent it, dead', _test.foesFor(walker).some((f) => f.b?.id === EID && f.b.st === 'dead'));
  } finally {
    world.enemies.delete(EID);
    for (const z of world.zones.values()) z.enemies?.delete(EID);
    fallenEnemies.delete(EID);
    _test.bodies.delete(EID);
    _test.sent.delete(PID);
    _test.engagedAt.delete(PID);
    removeLivePlayer(PID);
  }

  // lurking (flags.foe_lurk): an authored spot, the wall's facing sent while it's at home, its own notice radius
  const LID = 'ei_streetfoes_lurk', was = Z.flags.foe_lurk;
  const lw = { id: PID, handle: 'Walker', current_zone: Z.id, _onFoot: true, _footPos: null };
  setLivePlayer(PID, lw);
  const L = { instanceId: LID, templateId: 'test_lurker', name: 'Test Lurker', hp: 10, hp_max: 10, zoneId: Z.id, behavior: 'aggressive', flags: {}, targetId: null, lastAttack: 0 };
  try {
    Z.flags.foe_lurk = { test_lurker: { notice_m: 4, spots: [{ x: Z.grid_x + 0.2, y: Z.grid_y - 0.2, face: 180 }] } };
    world.enemies.set(LID, L); Z.enemies.add(LID);
    const s = _test.streetOf(L);
    check('a lurker stands at its spot', Math.abs(s.x - (Z.grid_x + 0.2)) < 1e-9 && Math.abs(s.y - (Z.grid_y - 0.2)) < 1e-9, JSON.stringify(s));
    lw._footPos = { x: s.x + 5 / TILE_M, y: s.y, t: Date.now() };
    check('and leans there facing the way it says', Math.abs(_test.foesFor(lw).find((f) => f.b?.id === LID)?.b.ln - Math.PI) < 0.01);
    _test.stepEnemy(L, Date.now());
    check('outside its own notice_m it stays leaning', s.state === 'idle', s.state);
    lw._footPos = { x: s.x + 3 / TILE_M, y: s.y, t: Date.now() };
    _test.stepEnemy(L, Date.now());
    check('inside it, it does, and stops leaning', s.state === 'spotted' && _test.foesFor(lw).find((f) => f.b?.id === LID)?.b.ln === undefined, s.state);
  } finally {
    if (was === undefined) delete Z.flags.foe_lurk; else Z.flags.foe_lurk = was;
    world.enemies.delete(LID);
    for (const z of world.zones.values()) z.enemies?.delete(LID);
    _test.sent.delete(PID);
    _test.engagedAt.delete(PID);
    removeLivePlayer(PID);
  }
  // one on you: of three, the one you're fighting; the rest hold, one steps in for a swing, and a switch calls another
  {
    const tw = { id: PID, handle: 'Walker', current_zone: Z.id, _onFoot: true, _footPos: { x: Z.grid_x, y: Z.grid_y, hdg: 0, t: Date.now() } };
    setLivePlayer(PID, tw);
    const ids = ['ei_tok_a', 'ei_tok_b', 'ei_tok_c'];
    const es = ids.map((id) => ({ instanceId: id, templateId: 'test', name: id, hp: 10, hp_max: 10, zoneId: Z.id, behavior: 'aggressive', flags: {}, targetId: PID, lastAttack: 0 }));
    try {
      const now = Date.now();
      for (const o of es) { world.enemies.set(o.instanceId, o); Z.enemies.add(o.instanceId); const os = _test.streetOf(o); os.state = 'engaged'; os.who = PID; }
      es.forEach((o, i) => { o._street.waitFrom = now - 100 + i; });
      const step = (at) => es.map((o) => _test.tokenStep(o, o._street, tw, at));
      check('one of three is on you', JSON.stringify(step(now)) === '[true,false,false]', JSON.stringify(es.map((o) => o._street.tok)));
      check('the rest hold their swings', es[1].lastAttack > now - 5000 && es[2].lastAttack > now - 5000, String(es[2].lastAttack - now));
      es[0].lastAttack = now + 10;
      check('it stays on you after it has swung', step(now + 20)[0] === true);
      _test.assistAt.set(PID, now + 30);
      const st = step(now + 40);
      check('one of the rest steps in', st[0] && st.filter(Boolean).length === 2, JSON.stringify(st));
      check('and is sent as stepping in', _test.foesFor(tw).filter((f) => f.b.as).length === 1);
      const as = es.find((o) => o._street.tok && !o._street.tok.main);
      check('with time to see it coming', as.lastAttack + 5500 - (now + 40) > 2000, String(as.lastAttack - now));
      as.lastAttack = now + 3000;
      step(now + 3010);
      check('one swing and it goes back', !as._street.tok);
      tw.combatTargetId = 'ei_tok_c';
      const sw = step(now + 3020);
      check('turn on another and that one comes to you', sw[2] && !sw[0], JSON.stringify(sw));
      es[2]._dazedUntil = now + 9000;
      check('the one you are hitting stays in reach while it is dazed', step(now + 3030)[2] === true);
      const edge = _test.onTile({ x: Z.grid_x + 0.8, y: Z.grid_y }, tw);
      check('nobody circles off the tile', Math.round(edge.x) === Z.grid_x, JSON.stringify(edge));

      // held on the tile while they're on you; a step over the edge is refused and starts nothing; flee breaks it
      check('the fight holds you on its tile', _test.holdOf(tw)?.gx === Z.grid_x && _test.holdOf(tw)?.gy === Z.grid_y);
      tw._fleeIntent = null;
      const veto = await fleeGate({ player: tw, direction: 'east', opts: { footTo: 'x' } });
      check('a step over the edge is refused, and is no flee attempt', veto?.block === true && !tw._fleeIntent);
      setCooldown(PID, 'attack', 60000);
      const wait = await cmdFlee('', tw, () => {});
      check('flee on foot waits for your next cycle, and picks no exit', wait?.act === 'flee' && tw._fleeIntent?.direction === null, JSON.stringify(wait));
      tw._fleeIntent = null; setCooldown(PID, 'attack', 0);
      disengage(tw);   // a roll that worked (attemptFlee)
      check('a flee that works lets go of you where you stand', _test.holdOf(tw) === null && tw.current_zone === Z.id && !tw.combatTargetId, JSON.stringify(es.map((o) => o.targetId)));
      check('and they stand off', es.every((o) => o._street.state === 'broken'), es.map((o) => o._street.state).join());
      tw._footPos = { x: es[0]._street.x, y: es[0]._street.y, hdg: 0, t: Date.now() };
      const later = Date.now() + _test.BROKEN.stunMs + 10;
      for (const o of es) _test.stepEnemy(o, later);
      for (const o of es) _test.stepEnemy(o, later + 10);
      check('and leave you alone while you walk out', es.every((o) => !o.targetId && o._street.state !== 'spotted'), es.map((o) => o._street.state).join());
      _test.stepEnemy(es[0], Date.now() + _test.BROKEN.calmMs + 10);
      check('but not for ever', es[0]._street.state === 'spotted', es[0]._street.state);
    } finally {
      for (const id of ids) { world.enemies.delete(id); for (const z of world.zones.values()) z.enemies?.delete(id); }
      removeLivePlayer(PID);
    }
  }
  // spread out: three that start in one spot come at you from their own sides and never stand in each other
  {
    const sb = _test.spreadBearings;
    const three = sb([0, 0, 0]);
    const gaps = (a) => { const s = a.map((x) => ((x % 360) + 360) % 360).sort((p, q) => p - q); return s.map((x, i) => (i ? x - s[i - 1] : x + 360 - s[s.length - 1])); };
    check('three bearings on one line are pushed apart', Math.min(...gaps(three)) >= 99, JSON.stringify(three));
    const two = sb([10, 20]);
    check('two keep their order and part evenly', two[0] < 15 && two[1] > 15 && Math.abs((two[1] - two[0]) - 100) < 1, JSON.stringify(two));
    check('one on its own goes straight in', sb([42])[0] === 42);
    const sw = { id: PID, handle: 'Walker', current_zone: Z.id, _onFoot: true, _footPos: { x: Z.grid_x, y: Z.grid_y, hdg: 0, t: Date.now() } };
    setLivePlayer(PID, sw);
    const ids = ['ei_spread_a', 'ei_spread_b', 'ei_spread_c'];
    const es = ids.map((id) => ({ instanceId: id, templateId: 'test', name: id, hp: 10, hp_max: 10, zoneId: Z.id, behavior: 'aggressive', flags: {}, targetId: null, lastAttack: 0 }));
    try {
      let now = Date.now();
      for (const o of es) {
        world.enemies.set(o.instanceId, o); Z.enemies.add(o.instanceId);
        const os = _test.streetOf(o);
        os.x = Z.grid_x + m(6); os.y = Z.grid_y; os.home = { x: os.x, y: os.y, gx: Z.grid_x, gy: Z.grid_y };
        os.state = 'spotted'; os.who = PID; os.since = now;
      }
      const apart = () => Math.min(...es.flatMap((a, i) => es.slice(i + 1).map((b) => Math.hypot(a._street.x - b._street.x, a._street.y - b._street.y) * TILE_M)));
      const bear = () => es.map((o) => Math.atan2(o._street.x - Z.grid_x, Z.grid_y - o._street.y) * 180 / Math.PI);
      for (let t = 0; t < 3; t++) { now += 1000; for (const o of es) _test.stepEnemy(o, now); }
      check('coming in, they have already fanned out', Math.min(...gaps(bear())) > 30, JSON.stringify(bear()));
      for (let t = 0; t < 15; t++) { now += 1000; for (const o of es) _test.stepEnemy(o, now); }
      check('all three are on you', es.every((o) => o._street.state === 'engaged'), es.map((o) => o._street.state).join());
      check('from three sides', Math.min(...gaps(bear())) > 70, JSON.stringify(bear()));
      check('and none stands in another', apart() >= _test.SPREAD.apartM - 0.05, apart().toFixed(2));
    } finally {
      for (const id of ids) { world.enemies.delete(id); for (const z of world.zones.values()) z.enemies?.delete(id); }
      _test.assistAt.delete(PID); _test.engagedAt.delete(PID);
      removeLivePlayer(PID);
    }
  }
  // the Clonejackers' alley: every spot inside the leash of the zone they spawn on
  for (const z of world.zones.values()) for (const [, cfg] of Object.entries(z.flags?.foe_lurk || {})) for (const sp of cfg.spots || []) {
    check(`${z.id}'s lurk spot ${sp.x},${sp.y} is in its leash`, Math.abs(Math.round(sp.x) - z.grid_x) <= T.LEASH_TILES && Math.abs(Math.round(sp.y) - z.grid_y) <= T.LEASH_TILES);
  }
}
