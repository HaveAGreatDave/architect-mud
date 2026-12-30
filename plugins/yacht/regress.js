// Yacht plugin regression suite — run by tests/regress.js (never in production).
// Covers the invite verbs' admin gate and — the security-critical part — the
// yacht:board move gate + isInvited auth against the real loaded Echelon zones.
import { emit } from '../../server/engine/events.js';
import { runMoveGates } from '../../server/engine/movement-gates.js';
import { getZone, getMinimapData, getAllZones, addExitOverride, removeExitOverride } from '../../server/engine/world.js';
import { getFlag, setFlag, clearFlag } from '../../server/engine/flags.js';
import { query } from '../../server/models/db.js';
import { shipKnot, yachtFieldNear, moveParkedAircraftTo } from '../flight/state.js';
import { isInvited, isWater, _yachtTest as Y } from './index.js';
import { valueOf } from '../../client/shared/helm-console.js';

// Center the minimap on a tile beside the Echelon's CURRENT exterior position. She's a
// mobile vessel — a persisted `yacht_echelon_pos` (restored async at boot) or an in-run
// sail can leave her anywhere, so a hardcoded "home" tile makes this test position-racy.
// Derive her neighbour live; this asserts the ownership-visibility invariant (owner sees,
// others don't) regardless of where she's berthed.
const seesYacht = (viewer) => {
  const ext = getZone('zone_echelon_exterior');
  const near = getAllZones().find(z =>
    z.map_id === ext.map_id && !z.flags?.yacht && z.grid_x != null &&
    Math.abs(z.grid_x - ext.grid_x) <= 1 && Math.abs(z.grid_y - ext.grid_y) <= 1);
  return getMinimapData((near || ext).id, 8, viewer).some(n => n.id === 'zone_echelon_exterior');
};

// The suite gives her real orders, so where she lay, her gangway and the row that says so are put back afterwards.
const EXT = 'zone_echelon_exterior', POS = 'yacht_echelon_pos', DOCK = 'yacht_dock';
const gangways = async () => (await query('SELECT zone_id, direction, target_zone FROM zone_exit_overrides WHERE source=$1', [DOCK])).rows;
async function asSheLay() {
  const ext = getZone(EXT), s = Y.ship().state;
  return { x: ext.grid_x, y: ext.grid_y, heading: ext.flags.heading, entrance: ext.flags.entrance, at: [s.x, s.y], pos: await getFlag('world', POS), ways: await gangways() };
}
async function putBack(was) {
  Y.lay(was.x, was.y, was.heading, was.at);
  for (const g of await gangways()) await removeExitOverride(g.zone_id, g.direction, g.target_zone);
  for (const g of was.ways) await addExitOverride(g.zone_id, g.direction, g.target_zone, DOCK);
  const ext = getZone(EXT);
  ext.flags = { ...ext.flags }; if (was.entrance) ext.flags.entrance = was.entrance; else delete ext.flags.entrance;
  if (was.pos == null) await clearFlag('world', POS); else await setFlag('world', POS, was.pos);
  await moveParkedAircraftTo(EXT, was.x, was.y);
}
// Her clock run on till `until`, in one go and with nothing else let in: she's a sum of the time, so a passage of minutes
// takes a moment. How long it was, in seconds.
function hurry(until, most = 900) {
  let ms = 0;
  while (!until() && ms < most * 1000) { ms += 500; Y.skip(500); Y.engines.tick(); Y.ship().tick(); }
  return ms / 1000;
}
const soon = async (ok) => { for (let i = 0; i < 100 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 50)); return ok(); };

export default async function regress({ run, check, getPlayer }) {
  const lay = await asSheLay();
  try { await suite({ run, check, getPlayer }); } finally { Y.skip(0); Y.engines.wake(['one', 'two']); for (const m of ['port', 'stbd']) if (Y.engines.plant[m].st !== 'cold') { Y.engines.act('reset', [m]); Y.engines.act('stop', [m]); } await putBack(lay); }
}

async function suite({ run, check, getPlayer }) {
  // ── Navigable water: the predicate BOTH helm controls share ──
  // `sail <dir>` walks it per step and `sailto` builds its A* set from it, so if it drifts off
  // the world's real marker both controls die together and SILENTLY — the orders still parse,
  // they just never find a tile to move to. That is what happened: this read a `flags.water`
  // boolean deleted 2026-07-30, so it was `undefined` on all 862 water tiles and the Echelon
  // could not move at all. Cross-checked against terrain (the SSOT) rather than restated, so a
  // future migration of the marker fails HERE instead of at a stuck helm.
  const waterTiles = getAllZones().filter(z => z.map_id === 'map_world' && (z.grid_z ?? 0) === 0
    && z.flags?.terrain === 'water');
  check('the basin has water tiles to sail', waterTiles.length > 0, `found ${waterTiles.length}`);
  check('yacht agrees every water tile is navigable', waterTiles.every(isWater),
    `${waterTiles.filter(z => !isWater(z)).length} of ${waterTiles.length} rejected`);
  check('…and dry land is not', !isWater({ flags: { terrain: 'concrete' } }));
  check('…nor is an untagged tile', !isWater({ flags: {} }) && !isWater(null));
  // A pier's planks stand on water by their terrain, and she used to sail straight through them.
  const piers = getAllZones().filter((z) => z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && z.flags?.pier);
  check('she keeps off the piers', piers.length > 0 && piers.every((z) => !Y.isNavigable(z.grid_x, z.grid_y)),
    `${piers.filter((z) => Y.isNavigable(z.grid_x, z.grid_y)).length} of ${piers.length} are open water to her`);

  // ── Invite verbs: admin gate ──
  let r = await run('invite Somebody');
  check('invite refused for non-admin', r?.type === 'error' && /clearance/i.test(r.message || ''), r?.message);

  r = await run('invites');
  check('invites refused for non-admin', r?.type === 'error' && /clearance/i.test(r.message || ''), r?.message);

  // ── Access core: isInvited + the boarding move gate ──
  const p = getPlayer();
  const outside = getZone(p.current_zone);          // a plain, non-yacht harness zone
  const foyer = getZone('zone_echelon_foyer');       // a real yacht zone (loaded from DB)
  check('echelon foyer loaded', !!foyer?.flags?.yacht, `foyer=${!!foyer}`);

  check("non-admin isn't invited", (await isInvited(p)) === false);

  // The owner (Cyd) — and ONLY the owner or an invited player — is approved. An admin
  // who is not Cyd and not on the list is NOT approved: no access, no minimap boat.
  const owner = { id: 'cyd_rx', handle: 'Cyd', role: 'admin' };
  const plainAdmin = { id: 'adm_rx', handle: 'SomeAdmin', role: 'admin' };
  check('owner (Cyd) is approved', (await isInvited(owner)) === true);
  check('a non-Cyd admin is NOT approved', (await isInvited(plainAdmin)) === false);

  // Minimap visibility: hidden from a non-invitee AND from a non-Cyd admin; shown to the owner.
  check("non-invitee doesn't see the yacht on the minimap", seesYacht(p) === false);
  check("null viewer doesn't see the yacht", seesYacht(null) === false);
  check("a non-Cyd admin doesn't see the yacht", seesYacht(plainAdmin) === false);
  check('the owner sees the yacht on the minimap', seesYacht(owner) === true);

  let g = await runMoveGates({ player: p, from: outside, to: foyer, direction: 'in' });
  check('uninvited player is blocked at the gangway', g?.block === true && /gangway|Echelon/i.test(g?.message || ''), g?.message);

  g = await runMoveGates({ player: plainAdmin, from: outside, to: foyer, direction: 'in' });
  check('a non-Cyd admin is blocked at the gangway', g?.block === true, JSON.stringify(g));

  g = await runMoveGates({ player: owner, from: outside, to: foyer, direction: 'in' });
  check('the owner boards freely', g === null || !g?.block, JSON.stringify(g));

  // ── The waterline hole, and its edges ──
  // Her weather deck is `vessel`-flagged and reachable from the water by anyone (the
  // swimming plugin teleports a boarder onto it, so no gate runs). What must NOT leak
  // is the rest of her: the deck counts as OUTSIDE on the way in, and walking up the
  // gangway from a pier is still refused.
  const deck = getZone('zone_echelon_exterior');
  check('the weather deck is flagged as a boardable vessel', deck?.flags?.vessel === true, JSON.stringify(deck?.flags?.vessel));

  g = await runMoveGates({ player: p, from: deck, to: foyer, direction: 'in' });
  check('an uninvited swimmer on deck is still stopped at the hatch', g?.block === true, JSON.stringify(g));

  g = await runMoveGates({ player: p, from: outside, to: deck, direction: 'north' });
  check('walking aboard from the pier is still refused', g?.block === true, JSON.stringify(g));

  g = await runMoveGates({ player: owner, from: deck, to: foyer, direction: 'in' });
  check('the owner crosses his own deck freely', g === null || !g?.block, JSON.stringify(g));

  // ── OPEN HOUSE, AND THE CON ──
  // What a visitor may and may not do, by the same gate everybody's steps go through.
  {
    const { _yachtTest: T } = await import('./index.js'), H = T.house, was = H.open, z = (k) => getZone('zone_echelon_' + k), step = async (who, a, b) => (await runMoveGates({ player: who, from: a, to: b, direction: 'north' }))?.message || null;
    const v = { id: 'vis_rx', handle: 'SomeVisitor', role: 'player' }, refused = (m, re) => !!m && re.test(m);
    try {
      H.set(false); H.drop(v.id);
      check('open house: shut, a stranger stops at the gangway', refused(await step(v, outside, deck), /gangway/i));
      H.set(true);
      check('open house: open, they walk aboard', await step(v, outside, deck) === null && await step(v, deck, foyer) === null);
      check('open house: …and she\'s on their map', seesYacht(v) === true);
      check('open house: turning up in the saloon makes them a visitor', H.arrived(v.id, z('saloon')) === 'visitor' && H.has(v.id));
      const open = getAllZones().filter((q) => q.flags?.yacht && q.flags.open_house), shut = getAllZones().filter((q) => q.flags?.yacht && !q.flags.open_house && !q.flags.vessel);
      check('open house: the open rooms are open to them', open.length > 6 && (await Promise.all(open.map((q) => step(v, z('landing'), q)))).every((m) => m === null), String(open.length));
      check('open house: …and no others', shut.length > 6 && (await Promise.all(shut.map((q) => step(v, z('landing'), q)))).every((m) => refused(m, /isn't open to visitors/i)), String(shut.length));
      check('open house: a visitor somewhere private is lost, and can walk out', H.arrived(v.id, z('bridge')) === 'lost' && await step(v, z('bridge'), z('sky')) === null);
      check('open house: the owner goes anywhere', await step(owner, z('landing'), z('bridge')) === null);
      // every open room is reached through open rooms, or a visitor couldn't get to it
      const got = new Set([foyer.id]), next = [foyer.id], ways = (q) => Object.values(q.exits || {}).flat().map((e) => e?.zone || e?.to || e);
      while (next.length) for (const id of ways(getZone(next.pop()))) if (!got.has(id) && getZone(id)?.flags?.open_house) { got.add(id); next.push(id); }
      check('open house: every open room is reached through the others', open.every((q) => got.has(q.id)), open.filter((q) => !got.has(q.id)).map((q) => q.id).join(', '));
      // shut again with them aboard: told, given their two minutes, and only if there's a pier
      H.set(false);
      check('open house: shut at sea, nobody\'s put off', !H.tick(false).told.length && !H.tick(false).off.length);
      check('open house: alongside, they\'re told', H.tick(true).told.includes(v.id) && !H.tick(true).off.length && !H.tick(true).told.length);
      check('open house: …and may still go down the gangway', await step(v, foyer, deck) === null);
      check('open house: …but not back up it', refused(await step(v, outside, foyer), /gangway/i));
      const { createHouse, GRACE_MS } = await import('./house.js'); let t = 0; const h = createHouse({ now: () => t }); h.add('q'); h.tick(true); t = GRACE_MS - 1; const early = h.tick(true).off.length; t = GRACE_MS + 1;
      check('open house: two minutes, and then the pier', !early && h.tick(true).off.includes('q'));
    } finally { H.drop(v.id); H.set(was); }
    // the con
    const wasRole = p.role, wasZone = p.current_zone;
    try {
      p.role = 'player'; p.current_zone = 'zone_echelon_bridge';
      let q = await run('sail north'); check('con: without it her bridge won\'t answer', q?.type === 'error' && /haven't got the con/i.test(q.message), q?.message);
      q = await run('con ' + p.handle); check('con: nobody helps themselves to it', q?.type === 'error' && /only cyd/i.test(q.message), q?.message);
      T.giveCon(p); q = await run('helm'); check('con: with it they take the wheel', T.wheel.has(p.id), q?.message);
      check('con: …and are welcome aboard', await step(p, outside, foyer) === null && await step(p, z('landing'), z('bridge')) === null);
      q = await run('con'); check('con: and are told so', /you have the con/i.test(q?.message || ''), q?.message);
      p.role = 'admin'; q = await run('con back'); check('con: taken back, their hands come off the wheel', q?.type === 'system' && !T.wheel.holder, q?.message);
      p.role = 'player'; q = await run('helm'); check('con: …and stay off', q?.type === 'error' && !T.wheel.holder, q?.message);
    } finally { T.takeCon(); T.wheel.drop(p.id); H.drop(p.id); p.role = wasRole; p.current_zone = wasZone; }
  }

  // ── HER CREW ──
  {
    const { _yachtTest: T } = await import('./index.js'), C = T.crew, all = T.crewOf(), by = (d) => all.find((n) => n.flags.ship_crew.does === d);
    check('crew: there are five, and they live aboard', all.length === 5 && all.every((n) => getZone(n.home_zone)?.flags?.yacht && getZone(n.work_zone_id)?.flags?.yacht && n.flags.no_outing), all.map((n) => n.name).join(', '));
    const eng = by('engines');
    if (eng) {
      const { moveNpcToZone } = await import('../../server/engine/world.js'), sched = eng.vendor_schedule, at0 = eng.zone_id;
      try {
        eng.vendor_schedule = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, [{ from: 0, to: 24 }]]));
        moveNpcToZone(eng.id, 'zone_echelon_control'); C.release(eng.id);
        check('crew: the engineer at the board is there at once', C.eta('engines', 'zone_echelon_control') === 0);
        moveNpcToZone(eng.id, 'zone_echelon_plates');
        const ms = C.eta('engines', 'zone_echelon_control'); check('crew: …and from the plates it\'s a walk', ms > 0 && ms < 12000, String(ms));
        check('crew: sent for, they come', C.call('engines', 'zone_echelon_control')?.id === eng.id && C.called(eng.id));
        // …through a shut door, with nobody wired up to announce it, which is how this suite runs
        const { getBroadcast, setBroadcast } = await import('../../server/engine/messaging.js'), { getDoorForEdge, setDoorCache } = await import('../../server/engine/world.js');
        const next = 'zone_echelon_engineering', door = getDoorForEdge(next, 'zone_echelon_control'), open0 = door?.is_open, cast = getBroadcast(), wait = globalThis.setTimeout;
        let step = null, threw = null;
        C.release(eng.id); moveNpcToZone(eng.id, next);
        try {
          setBroadcast(null); if (door) { door.is_open = 0; setDoorCache(door.id, door); }
          globalThis.setTimeout = (fn) => { step = fn; return { unref() {} }; };
          C.call('engines', 'zone_echelon_control');
          for (let i = 0; i < 12 && step; i++) { const go = step; step = null; go(); }
        } catch (e) { threw = e.message; } finally { globalThis.setTimeout = wait; setBroadcast(cast); if (door) { door.is_open = open0; setDoorCache(door.id, door); } }
        check('crew: …and walk it through a shut door with no broadcaster', !!door && !threw && eng.zone_id === 'zone_echelon_control', threw || eng.zone_id);
        C.release(eng.id); moveNpcToZone(eng.id, 'zone_echelon_control');
        const now = Date.now(), saw = new Set(Array.from({ length: 12 }, (_, i) => C.describe(getZone('zone_echelon_control'), now + i * 50_000)));
        check('crew: the room says what they\'re at, and it changes', saw.size > 2 && [...saw].every((s) => s?.includes(eng.name + ' is ')), [...saw].join(' | '));
      } finally { eng.vendor_schedule = sched; C.release(eng.id); moveNpcToZone(eng.id, at0); }
    }
  }

  // Owner access: guest-list verbs answer to the OWNER (Cyd) even without admin role —
  // it's his boat. Prove it's ownership, not staff privilege, by using a non-admin Cyd.
  const ownerSavedHandle = p.handle, ownerSavedRole = p.role;
  p.handle = 'Cyd'; p.role = 'player';
  try {
    r = await run('invites');
    check('owner (Cyd) can list invites without admin', r?.type === 'system' && /invite list/i.test(r.message || ''), r?.message);
  } finally {
    p.handle = ownerSavedHandle; p.role = ownerSavedRole;
  }

  // Elevate the fake player to admin for the MANAGEMENT verbs (sail stays bridge+role
  // gated — an admin runs the helm even before being added to the invite list).
  const savedRole = p.role;
  p.role = 'admin';
  try {
    r = await run('invite');
    check('invite with no args prompts usage', r?.type === 'error' && /usage/i.test(r.message || ''), r?.message);

    r = await run('invite __nobody_nowhere__');
    check('invite of unknown player is refused', r?.type === 'error' && /no player named/i.test(r.message || ''), r?.message);

    r = await run('invites');
    check('invites lists for admin', r?.type === 'system' && /invite list/i.test(r.message || ''), r?.message);

    // Helm is bridge-gated: a non-admin can't sail, and an admin off the bridge can't either.
    r = await run('sail north');
    check('sail off the bridge is refused', r?.type === 'error' && /bridge/i.test(r.message || ''), r?.message);
  } finally {
    p.role = savedRole;
  }

  // Non-admin is refused the helm outright.
  r = await run('sail north');
  check('sail refused for non-admin', r?.type === 'error' && /clearance/i.test(r.message || ''), r?.message);

  r = await run('dock');
  check('dock refused for non-admin', r?.type === 'error' && /clearance/i.test(r.message || ''), r?.message);

  // ── AN EMP PULSE TAKES THE BRIDGE, AND SHE CAN STILL BE STEERED ─────────────
  //
  // The split is the feature: the plotter is a computer and goes, the compass is
  // not and stays. Collapsing them would strand whoever is aboard on the water
  // for the length of the blackout, which is the one thing a hero event that is
  // 'never fatal on its own' must not do.
  {
    const { _yachtTest } = await import('./index.js');
    if (!_yachtTest) {
      check('emp/yacht: the test seam is exported', false);
    } else {
      // ⚠ ON THE BRIDGE AND AN ADMIN, or the helm's own two gates answer first and
      // the plotter check passes for the wrong reason — a first cut asserted the
      // refusal from a harness zone and got "you can only steer her from her
      // bridge", which is a true sentence about something else entirely.
      const wasRole2 = p.role;
      const wasZone2 = p.current_zone;
      p.role = 'admin';
      p.current_zone = 'zone_echelon_bridge';
      try {
        check('emp/yacht: the bridge starts live', !_yachtTest.bridgeElecDead());
        _yachtTest.knockOutBridge(Date.now() + 60_000);
        check('emp/yacht: the pulse kills the bridge', _yachtTest.bridgeElecDead());

        // The radar plot must go EMPTY rather than stale — the helm client clears
        // its plot off an empty list, so a skipped push would freeze the last
        // contacts on the glass and show traffic that is no longer there.
        check('emp/yacht: the radar answers an empty plot', _yachtTest.helmContactsNow().length === 0,
          String(_yachtTest.helmContactsNow().length));

        r = await run('sailto 900 900');
        check('emp/yacht: the chart plotter refuses',
          r?.type === 'error' && /plotter/i.test(r.message || ''), r?.message);

        // …and the compass does not. Whatever this answers it must not be the
        // plotter's refusal: she is steerable by eye.
        r = await run('sail north');
        check('emp/yacht: …but she can still be steered by eye',
          !(r?.type === 'error' && /plotter/i.test(r.message || '')), r?.message);
      } finally {
        _yachtTest.clearBridgeEmp();
        p.role = wasRole2;
        p.current_zone = wasZone2;
      }
    }
  }

  // ── EVERY ROOM ABOARD CAN BE WALKED TO, AND OUT OF ──────────────────────────
  // (her concealed boudoir is behind the suite's wardrobe, and its way in is a verb)
  {
    const aboard = getAllZones().filter((z) => z.id.startsWith('zone_echelon_') && z.id !== EXT && !z.flags?.room?.behind);
    const to = (z) => Object.values(z.exits || {}).flat().map((e) => e?.zone || e?.to || e).filter((id) => aboard.some((q) => q.id === id));
    const seen = new Set(['zone_echelon_foyer']), next = [...seen];
    while (next.length) for (const id of to(getZone(next.pop()) || {})) if (!seen.has(id)) { seen.add(id); next.push(id); }
    const shut = aboard.filter((z) => !seen.has(z.id)).map((z) => z.id), oneWay = aboard.flatMap((z) => to(z).filter((id) => !to(getZone(id)).includes(z.id)).map((id) => `${z.id} > ${id}`));
    check('aboard: every room is reached from the foyer', aboard.length > 1 && !shut.length, shut.join(', '));
    check('aboard: …and every way there is a way back', !oneWay.length, oneWay.join(', '));
  }

  // ── SHE SAILS, AND SHE COMES ALONGSIDE ──────────────────────────────────────
  // The helm's own verbs on the real basin (how she handles is scripts/shapes/ship-motion.mjs and ship-passage.mjs). Off
  // Basin Jetty, which is the pier she's berthed at in content/.
  {
    const ext = getZone(EXT), jetty = getAllZones().find((z) => z.flags?.pier && z.name === 'Basin Jetty'), wasRole3 = p.role, wasZone3 = p.current_zone;
    check('sail: Basin Jetty is there to come alongside', !!jetty);
    const bx = jetty?.grid_x, by = jetty?.grid_y - 1;   // her berth, on its north side
    const exit = (z, dir, to) => [].concat(z.exits?.[dir] || []).some((e) => (e?.zone || e?.to || e) === to);
    const boardable = () => ext.flags.entrance === 'south' && exit(ext, 'south', jetty.id) && exit(jetty, 'north', EXT);
    const shut = () => !ext.flags.entrance && !exit(jetty, 'north', EXT);
    p.role = 'admin'; p.current_zone = 'zone_echelon_bridge';
    try {
      // ── HER ENGINES ──
      // Cold to begin with, so the first order's rung down and the watch below has them up before she goes.
      Y.lay(bx, by - 2, 270);
      const E = Y.engines, st = () => Object.values(E.now()).map((m) => m.s).join(' '), said0 = (q, re) => q?.type === 'system' && re.test(q.message || '');
      check('engines: cold when the server comes up, with the generators running', st() === 'cold cold running running', st());
      check('engines: cold ones are out of her orders', !!Y.ship().out?.port && !!Y.ship().out?.stbd, JSON.stringify(Y.ship().out));
      r = await run('sail 290 50');
      check('engines: an order that wants them is rung down', said0(r, /ring down\..*starts them/i) && !Y.ship().underway && Y.ringing(), r?.message);
      r = await run('stop'); check('engines: …and stop takes the order back', !Y.ringing() && !E.rung, r?.message);
      r = await run('sailto 0 0'); check('engines: no warming through for an order she couldn\'t carry out', r?.type === 'error' && !Y.ringing(), r?.message);
      r = await run('helm half ahead'); check('engines: the levers ring down too', said0(r, /half ahead.*starts them/i) && !Y.ship().underway, r?.message);
      const up = hurry(() => E.ready(), 120);
      check('engines: …and the watch has them up', E.ready() && up > 15 && up < 30, `${up} s, ${st()}`);
      check('engines: …and what was rung for is done', await soon(() => Y.ship().underway && Y.wayNow()?.hands === true), JSON.stringify([Y.wayNow(), Y.ship().out]));
      r = await run('engine start port'); check('engine: from the bridge it only rings down', said0(r, /both engines are ready/i), r?.message);
      // below: by hand, and what they'll refuse
      p.current_zone = 'zone_echelon_engine';
      hurry(() => Y.ship().state.u > 2, 120);
      r = await run('engine'); check('engine: the board says how they all are', said0(r, /port engine: running/i) && /generator: running/i.test(r.message), r?.message);
      r = await run('engine trip port');
      check('engine trip: she goes on with the other one', said0(r, /trip on the port engine/i) && Y.ship().underway && !Y.wayNow()?.stopping && !!Y.ship().knot.o.out?.port, JSON.stringify([r?.message, Y.ship().knot.o, Y.wayNow()]));
      r = await run('engine start port'); check('engine start: a tripped one wants resetting', r?.type === 'error' && /reset/i.test(r.message), r?.message);
      r = await run('engine trip starboard');
      check('engine trip: with neither, the anchor goes', Y.wayNow()?.stopping === true && Y.ship().job?.anchor === true, JSON.stringify(Y.wayNow()));
      const held = hurry(() => !Y.ship().underway, 200);
      check('engine trip: …and brings her up', !Y.ship().underway && held < 90, `${held} s`);
      r = await run('engine reset both'); check('engine reset', said0(r, /reset both engines/i) && st() === 'cold cold running running', st());
      r = await run('engine stop two'); check('engine stop: on one generator she has half her thruster', said0(r, /number two generator/i) && Y.ship().out?.thr === 0.5, JSON.stringify(Y.ship().out));
      r = await run('engine stop one'); check('engine stop: on none she\'s dark', said0(r, /dark/i) && E.dark() && Y.ship().out?.thr === 0, r?.message);
      r = await run('engine start port'); check('engine start: a main wants a generator first', r?.type === 'error' && /generator/i.test(r.message), r?.message);
      r = await run('engine start generators'); check('engine start: both generators at once', said0(r, /start both generators/i), r?.message);
      hurry(() => !E.dark(), 30);
      r = await run('engine start both'); check('engine start: both engines', said0(r, /start both engines.*20 seconds/i), r?.message);
      hurry(() => E.ready(), 60); check('engine start: …and they come up', E.ready() && !Y.ship().out, st());
      p.role = wasRole3; r = await run('engine stop both'); check('engine: a guest may only look', r?.type === 'error' && E.ready(), r?.message);
      r = await run('engine'); check('engine: …and can', said0(r, /port engine: ready/i), r?.message); p.role = 'admin';
      // tripped and left, with nobody below: the watch sees to it
      E.act('trip', ['port', 'one']); p.current_zone = 'zone_echelon_bridge';
      hurry(() => E.now().one.s === 'running', 200); check('engines: the watch clears a trip nobody\'s seeing to', st() === 'cold ready running running', st());
      E.act('start', ['port']); hurry(() => E.ready(), 60);

      Y.lay(bx, by - 2, 270);
      check('sail: lying still she sends no clock', shipKnot(EXT)?.still && !('sn' in shipKnot(EXT)), JSON.stringify(shipKnot(EXT)));

      r = await run('sail 290 50');
      check('sail: a bearing is an order', r?.type === 'system' && /290°/.test(r.message) && Y.wayNow()?.hdg === 290, r?.message);
      check('sail: under way every page is told her clock', !!shipKnot(EXT)?.sn && !shipKnot(EXT).still, JSON.stringify(shipKnot(EXT)));
      check('sail: …and her gangway is up', shut(), JSON.stringify(ext.flags.entrance));
      r = await run('dock');
      check('sail: she won\'t dock while she\'s moving', r?.type === 'error' && /under way/i.test(r.message), r?.message);
      const x0 = ext.grid_x;
      hurry(() => ext.grid_x <= x0 - 2, 240);
      check('sail: her tile goes with her', ext.grid_x <= x0 - 2, `${ext.grid_x},${ext.grid_y} from ${x0}`);
      check('sail: …and a pilot finds her pad there', yachtFieldNear(ext.grid_x, ext.grid_y, 0)?.id === EXT);
      r = await run('stop');
      check('sail: stop takes the way off her', Y.wayNow()?.stopping === true, JSON.stringify(Y.wayNow()));
      const took = hurry(() => !Y.ship().underway, 300);
      check('sail: …over a few lengths, as a ship does', !Y.ship().underway && took > 5 && took < 200, `${took} s`);
      check('sail: where she stopped is written down', await soon(async () => { const q = JSON.parse(await getFlag('world', POS) || '{}'); return q.x === ext.grid_x && q.y === ext.grid_y; }), await getFlag('world', POS));

      Y.lay(bx, by - 1, 90);
      r = await run(`sailto ${bx} ${jetty.grid_y}`);
      check('sailto: the jetty itself isn\'t water', r?.type === 'error' && /open water/i.test(r.message), r?.message);
      r = await run(`sailto ${bx} ${by} 40`);
      check('sailto: a berth names its pier', r?.type === 'system' && /alongside Basin Jetty/.test(r.message), r?.message);
      const inS = hurry(() => !Y.ship().underway, 600);
      check('sailto: she comes alongside', !Y.ship().underway && ext.grid_x === bx && ext.grid_y === by && Math.abs(ext.flags.heading - 90) < 4, `${ext.grid_x},${ext.grid_y} on ${ext.flags.heading} in ${inS} s`);
      check('sailto: …and her gangway goes down by itself', await soon(boardable), JSON.stringify([ext.flags.entrance, ext.exits?.south, jetty.exits?.north]));

      // her rooms go to everybody near her as a ship's, gangway down or not (as a building's too, sending either threw)
      const RS = await import('../roomstage/index.js'), sent = () => { try { return RS.buildingRoomsNear(bx, by, 0); } catch (e) { return e.message; } };
      check('dock: her rooms are still sent, once', Array.isArray(sent()) && sent().filter((q) => q.vessel).length === 1 && sent().find((q) => q.vessel).rooms.length > 20 && !RS.streetDoorsNear(bx, by, 0).length, JSON.stringify(sent()).slice(0, 160));
      r = await run('dock');
      check('dock: again brings the gangway in', r?.type === 'system' && /retracts/i.test(r.message) && shut(), r?.message);
      r = await run('dock');
      check('dock: …and again lets it down', r?.type === 'system' && /lowers to Basin Jetty/i.test(r.message) && boardable(), r?.message);
      r = await run('sail south');
      check('sail: no water that way is refused, and she stays tied up', r?.type === 'error' && !Y.ship().underway && boardable(), r?.message);

      // ── the wheel in the room, and the same controls said out loud ──
      // (what the keys and the levers send is scripts/client/helm-room.mjs)
      const o = () => Y.ship().knot.o, near = (a, b) => Math.abs(a - b) < 0.002, said = (q, re) => q?.type === 'system' && re.test(q.message || ''), way = () => JSON.stringify([o(), Y.wayNow(), r?.message]);
      Y.lay(bx, by - 2, 270);
      r = await run('helm');
      check('helm: you take the wheel', said(r, /take the wheel/i) && Y.wheel.has(p.id) && Y.plotNow().wheel?.name === p.handle, way());
      r = await run('helm wheel');
      check('helm wheel: asked for again it stays yours', r?.type === 'noop' && Y.wheel.has(p.id), r?.message);
      await emit('helm.hands', { playerId: p.id, rud: 0, port: 0, stbd: 0, thr: 0 });
      check('helm: a hand laid on it moves nothing', !Y.ship().underway, way());
      r = await run('helm slow ahead');
      check('helm: both engines on one bell', said(r, /both engines slow ahead/i) && near(o().port, valueOf(2)) && near(o().stbd, valueOf(2)) && Y.wayNow()?.hands === true, way());
      r = await run('helm port half astern');
      check('helm: one engine by itself', said(r, /port engine half astern/i) && near(o().port, valueOf(-3)) && near(o().stbd, valueOf(2)), way());
      r = await run('helm port 15');
      check('helm: so many degrees of wheel, and the engines left alone', said(r, /port, 15 degrees/i) && o().rud === -15 && near(o().port, valueOf(-3)), way());
      r = await run('helm midships'); check('helm: midships', said(r, /amidships/i) && o().rud === 0, way());
      r = await run('helm thruster starboard'); check('helm: the thruster', said(r, /thruster/i) && o().thr === 1, way());
      r = await run('helm thruster off'); check('helm: …and off', o().thr === 0, way());
      r = await run('helm slow'); hurry(() => Y.ship().state.u > 2, 120);
      await emit('helm.hands', { playerId: p.id, rud: 10, port: valueOf(2), stbd: valueOf(2), thr: 0 });
      check('helm: hands on the wheel in the room turn her', await soon(() => o().rud === 10), way());
      await emit('helm.hands', { playerId: 'somebody_else', rud: -30, port: 1, stbd: 1, thr: 0 });
      check('helm: …and nobody else\'s do', o().rud === 10, way());
      r = await run('helm auto');
      check('helm auto: holds what she\'s doing', said(r, /autopilot on/i) && Number.isFinite(Y.wayNow()?.hdg) && !Y.wayNow().hands, way());
      r = await run('helm auto'); check('helm auto: …and off again it\'s the wheel\'s', said(r, /autopilot off/i) && Y.wayNow()?.hands === true, way());
      r = await run('helm leave');
      check('helm leave: she carries on without you', said(r, /let go of the wheel\. she holds/i) && !Y.wheel.holder && Y.ship().underway && Number.isFinite(Y.wayNow()?.hdg), way());
      r = await run('helm stop'); check('helm stop: all stop', said(r, /all stop/i) && Y.wayNow()?.stopping === true, way());
      hurry(() => !Y.ship().underway, 300);
      r = await run('helm horn'); check('helm horn', said(r, /horn/i), r?.message);
      r = await run('helm berth');
      check('helm berth: she finds the nearest pier', said(r, /berth laid in: alongside/i) && !!Y.wayNow()?.to, way());
      hurry(() => !Y.ship().underway, 900);
      check('helm berth: …and brings herself in', !!Y.berthed()?.pier, JSON.stringify([ext.grid_x, ext.grid_y, ext.flags.heading]));
      r = await run('helm sideways'); check('helm: a word it doesn\'t know gets the list', /^usage: helm/i.test(r?.message || ''), r?.message);
      // the wheel's let go when whoever has it leaves the bridge, and only an admin can take it
      await run('helm'); p.current_zone = 'zone_echelon_landing';
      await emit('zone.entered', { actor: p, zone: 'zone_echelon_landing' });
      check('helm: leaving the bridge lets go of it', await soon(() => !Y.wheel.holder), JSON.stringify(Y.wheel.holder));
      // each wing has a console of its own: taken there, worked from there, and let go of when you go in to the bridge
      for (const wing of ['zone_echelon_wing_port', 'zone_echelon_wing_starboard']) {
        p.current_zone = wing; await emit('zone.entered', { actor: p, zone: wing });
        r = await run('helm'); check(`helm: ${wing} has the wheel to take`, said(r, /./) && Y.wheel.has(p.id), way());
        await emit('helm.hands', { playerId: p.id, rud: 0, port: 0, stbd: 0, thr: 1 });
        check('helm: …and its thruster pushes her', await soon(() => o().thr === 1), way());
        await emit('helm.hands', { playerId: p.id, rud: 0, port: 0, stbd: 0, thr: 0 });
        p.current_zone = 'zone_echelon_bridge'; await emit('zone.entered', { actor: p, zone: 'zone_echelon_bridge' });
        check('helm: …and going in lets go of it', await soon(() => !Y.wheel.holder), JSON.stringify(Y.wheel.holder));
      }
      p.current_zone = 'zone_echelon_bridge'; p.role = wasRole3;
      r = await run('helm'); check('helm: refused to a guest', r?.type === 'error' && !Y.wheel.holder, r?.message);
    } finally {
      Y.wheel.drop(p.id);
      p.role = wasRole3; p.current_zone = wasZone3;
    }
  }

}
